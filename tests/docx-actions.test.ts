// @vitest-environment node
//
// Role matrix and validation of the Word import action (spec 0019) against a
// real database (the role is re-read from it). Storage is mocked.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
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

import { importDocxAction } from "@/app/[locale]/admin/docx-actions";
import { DOCX_MAX_BYTES } from "@/lib/docx-limits";
import { IMAGE_MAX_BYTES, IMAGES_PER_BODY_MAX } from "@/lib/image-limits";
import { buildDocx } from "./helpers/docx";
import { GIF, PNG } from "./helpers/images";

const prisma = new PrismaClient();
const runId = randomUUID().slice(0, 8);
let adminId: string;
let memberId: string;
let expertId: string;

const fixture = (name: string) =>
  readFileSync(path.join(__dirname, "fixtures", "docx", name));

function importFile(bytes: Buffer, name = "doc.docx", locale = "en") {
  const formData = new FormData();
  formData.set("locale", locale);
  formData.set("file", new File([new Uint8Array(bytes)], name));
  return importDocxAction(formData);
}

const signInAs = (id: string, role: Role) => {
  mockSession.current = { user: { id, role } };
};

beforeAll(async () => {
  const make = (name: string, role: Role) =>
    prisma.user.create({
      data: {
        email: `${name}-docx-${runId}@test.winwinapproach.invalid`,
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

describe("importDocxAction", () => {
  it("converts a document for an administrator and saves nothing", async () => {
    signInAs(adminId, Role.ADMIN);
    const versionsBefore = await prisma.informationVersion.count();
    const result = await importFile(fixture("one-image.docx"));
    expect(result).toHaveProperty("html");
    const { html, warnings } = result as { html: string; warnings: number };
    expect(html).toContain("<h2>Imported Heading</h2>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain(
      '<img alt="Imported red square" src="/api/dev-images/image-aa.png"',
    );
    expect(warnings).toBe(0);
    expect(storeImage).toHaveBeenCalledTimes(1);
    expect(await prisma.informationVersion.count()).toBe(versionsBefore);
  });

  it("rejects visitors, members and experts without converting or storing", async () => {
    const bytes = fixture("one-image.docx");
    expect(await importFile(bytes)).toHaveProperty("error");
    signInAs(memberId, Role.MEMBER);
    expect(await importFile(bytes)).toHaveProperty("error");
    signInAs(expertId, Role.EXPERT);
    expect(await importFile(bytes)).toHaveProperty("error");
    expect(storeImage).not.toHaveBeenCalled();
  });

  it("rejects a forged session whose JWT claims ADMIN but whose stored role is not", async () => {
    signInAs(memberId, Role.ADMIN);
    expect(await importFile(fixture("one-image.docx"))).toHaveProperty("error");
    mockSession.current = { user: { id: randomUUID(), role: Role.ADMIN } };
    expect(await importFile(fixture("one-image.docx"))).toHaveProperty("error");
    expect(storeImage).not.toHaveBeenCalled();
  });

  it("refuses files that are not real .docx files, whatever their name", async () => {
    signInAs(adminId, Role.ADMIN);
    for (const [bytes, name] of [
      [Buffer.from("plain text"), "notes.docx"],
      [PNG, "photo.docx"],
      [Buffer.from("\xd0\xcf\x11\xe0 old binary .doc", "latin1"), "old.docx"],
      [fixture("one-image.docx").subarray(0, 3000), "cut.docx"],
    ] as const) {
      const result = (await importFile(bytes, name)) as { error: string };
      expect(result.error).toMatch(/not a valid Word/);
    }
    // A real .docx under another name is still accepted (content decides).
    expect(
      await importFile(fixture("one-image.docx"), "renamed.txt"),
    ).toHaveProperty("html");
    expect(storeImage).toHaveBeenCalledTimes(1);
  });

  it("refuses an empty request and files over 4 MB, in the requested locale", async () => {
    signInAs(adminId, Role.ADMIN);
    expect(await importDocxAction(new FormData())).toHaveProperty("error");

    const big = Buffer.alloc(DOCX_MAX_BYTES + 1);
    const en = (await importFile(big)) as { error: string };
    expect(en.error).toMatch(/larger than 4 MB/);
    const uk = (await importFile(big, "doc.docx", "uk")) as { error: string };
    expect(uk.error).toMatch(/МБ/);
    expect(storeImage).not.toHaveBeenCalled();
  });

  it("refuses a document over the image limits and stores nothing", async () => {
    signInAs(adminId, Role.ADMIN);
    const tooMany = (await importFile(
      buildDocx(Array.from({ length: IMAGES_PER_BODY_MAX + 1 }, () => GIF)),
    )) as { error: string };
    expect(tooMany.error).toMatch(/at most 20 images/);

    const big = Buffer.concat([PNG, Buffer.alloc(IMAGE_MAX_BYTES)]);
    const tooBig = (await importFile(buildDocx([PNG, big]))) as {
      error: string;
    };
    expect(tooBig.error).toMatch(/larger than 3 MB/);

    const notImage = (await importFile(
      buildDocx([Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")]),
    )) as { error: string };
    expect(notImage.error).toMatch(/PNG, JPEG, WebP or GIF/);
    expect(storeImage).not.toHaveBeenCalled();
  });

  it("returns a translated error when storage fails", async () => {
    signInAs(adminId, Role.ADMIN);
    storeImage.mockRejectedValue(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = (await importFile(fixture("one-image.docx"))) as {
      error: string;
    };
    expect(result.error).toMatch(/could not be uploaded/);
    spy.mockRestore();
  });
});
