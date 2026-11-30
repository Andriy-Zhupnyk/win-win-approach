// @vitest-environment node
//
// Role matrix and validation of the image upload action (spec 0018) against a
// real database (the role is re-read from it). Storage is mocked.
import { randomUUID } from "node:crypto";
import { PrismaClient, Role } from "@prisma/client";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const mockSession = vi.hoisted(() => ({
  current: null as null | { user: { id: string; role: string } },
}));
const storeImage = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth", () => ({ auth: async () => mockSession.current }));
vi.mock("@/lib/image-storage", () => ({ storeImage }));

import { uploadImageAction } from "@/app/[locale]/admin/image-actions";
import { IMAGE_MAX_BYTES } from "@/lib/image-limits";
import { GIF, JPEG, PNG, SVG, WEBP } from "./helpers/images";

const prisma = new PrismaClient();
const runId = randomUUID().slice(0, 8);
let adminId: string;
let memberId: string;
let expertId: string;

function upload(bytes: Buffer | Uint8Array, name = "pic.png", locale = "en") {
  const formData = new FormData();
  formData.set("locale", locale);
  formData.set("file", new File([new Uint8Array(bytes)], name));
  return uploadImageAction(formData);
}

const signInAs = (id: string, role: Role) => {
  mockSession.current = { user: { id, role } };
};

beforeAll(async () => {
  const make = (name: string, role: Role) =>
    prisma.user.create({
      data: {
        email: `${name}-img-${runId}@test.winwinapproach.invalid`,
        displayName: name,
        role,
      },
    });
  [adminId, memberId, expertId] = (
    await Promise.all([
      make("admin", Role.ADMIN),
      make("member", Role.MEMBER),
      make("expert", Role.EXPERT),
    ])
  ).map((u) => u.id);
});

beforeEach(() => {
  mockSession.current = null;
  storeImage.mockReset();
  storeImage.mockResolvedValue("/api/dev-images/image-aa.png");
});

afterAll(async () => {
  await prisma.user.deleteMany({
    where: { id: { in: [adminId, memberId, expertId] } },
  });
  await prisma.$disconnect();
});

describe("uploadImageAction", () => {
  it("stores a valid image for an administrator and returns its URL", async () => {
    signInAs(adminId, Role.ADMIN);
    for (const bytes of [PNG, JPEG, WEBP, GIF]) {
      expect(await upload(bytes)).toEqual({
        url: "/api/dev-images/image-aa.png",
      });
    }
    expect(storeImage).toHaveBeenCalledTimes(4);
    expect(storeImage.mock.calls[0][1]).toEqual({
      mime: "image/png",
      ext: "png",
    });
  });

  it("rejects visitors, members and experts without storing anything", async () => {
    expect(await upload(PNG)).toHaveProperty("error");
    signInAs(memberId, Role.MEMBER);
    expect(await upload(PNG)).toHaveProperty("error");
    signInAs(expertId, Role.EXPERT);
    expect(await upload(PNG)).toHaveProperty("error");
    expect(storeImage).not.toHaveBeenCalled();
  });

  it("rejects a forged session whose JWT claims ADMIN but whose stored role is not", async () => {
    signInAs(memberId, Role.ADMIN);
    expect(await upload(PNG)).toHaveProperty("error");
    mockSession.current = { user: { id: randomUUID(), role: Role.ADMIN } };
    expect(await upload(PNG)).toHaveProperty("error");
    expect(storeImage).not.toHaveBeenCalled();
  });

  it("refuses files that are not real images, whatever their name", async () => {
    signInAs(adminId, Role.ADMIN);
    for (const [bytes, name] of [
      [Buffer.from("MZ\x90\x00 evil", "latin1"), "photo.png"],
      [SVG, "logo.svg"],
      [SVG, "logo.png"],
      [Buffer.from("plain text"), "notes.jpg"],
    ] as const) {
      const result = await upload(bytes, name);
      expect(result).toHaveProperty("error");
      expect((result as { error: string }).error).toMatch(/PNG, JPEG/);
    }
    expect(storeImage).not.toHaveBeenCalled();
  });

  it("refuses an empty request and files over 3 MB, in the requested locale", async () => {
    signInAs(adminId, Role.ADMIN);
    expect(await uploadImageAction(new FormData())).toHaveProperty("error");

    const big = Buffer.concat([PNG, Buffer.alloc(IMAGE_MAX_BYTES)]);
    const en = (await upload(big)) as { error: string };
    expect(en.error).toMatch(/larger than 3 MB/);
    const uk = (await upload(big, "pic.png", "uk")) as { error: string };
    expect(uk.error).toMatch(/МБ/);
    expect(storeImage).not.toHaveBeenCalled();
  });

  it("accepts a file exactly at the limit", async () => {
    signInAs(adminId, Role.ADMIN);
    const exact = Buffer.concat([
      PNG,
      Buffer.alloc(IMAGE_MAX_BYTES - PNG.length),
    ]);
    expect(exact.length).toBe(IMAGE_MAX_BYTES);
    expect(await upload(exact)).toHaveProperty("url");
  });

  it("returns a translated error when storage fails", async () => {
    signInAs(adminId, Role.ADMIN);
    storeImage.mockRejectedValue(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = (await upload(PNG)) as { error: string };
    expect(result.error).toMatch(/could not be uploaded/);
    spy.mockRestore();
  });
});
