// Spec 0029: the dataset tool. Downloads are untrusted, so the parser is tested
// with hostile input; verify is tested against tampered snapshots in a temp
// directory (the committed snapshot is covered by simulation/datasets.test.ts).
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import mapping from "@/lib/simulation/datasets/isic-mapping.json";
import {
  DATASET_ID,
  MAX_DOWNLOAD_BYTES,
  downloadText,
  parseCountryNames,
  parseCsv,
  parseObservations,
  runFetch,
  selectCountries,
  verifyAll,
  writeSnapshot,
} from "../../scripts/lib/simulation-datasets.mjs";

const HEADER =
  "ref_area,source,indicator,sex,classif1,time,obs_value,obs_status,note_classif,note_indicator,note_source";
const row = (
  area: string,
  year: number,
  key: string,
  value: string,
  status = "",
  source = "BA:1",
) =>
  `${area},${source},EMP_TEMP_SEX_ECO_NB,SEX_T,ECO_ISIC4_${key},${year},${value},${status},,,`;
const csv = (...rows: string[]) => [HEADER, ...rows].join("\n");

/** A country where every section is 1 and X is 0.5, so the total is 21.5. */
function country(area: string, year: number, total = "21.5", source = "BA:1") {
  const sections = Array.from({ length: 21 }, (_, i) =>
    row(area, year, String.fromCharCode(65 + i), "1", "", source),
  );
  return [
    row(area, year, "TOTAL", total, "", source),
    ...sections,
    row(area, year, "X", "0.5", "", source),
  ];
}
const NAMES =
  "ref_area,ref_area.label\nAAA,Alpha\nBBB,Beta\nCCC,Gamma\nX01,World";
const WINDOW = { from: 2021, to: 2026 };
const tolerance = mapping.tolerance;

describe("strict parser: hostile input", () => {
  it("parses quoted cells, CRLF and a final line without newline", () => {
    expect(parseCsv('a,"b,c"\r\n"d""e",f')).toEqual([
      ["a", "b,c"],
      ['d"e', "f"],
    ]);
  });

  it("rejects extra or missing columns", () => {
    expect(() => parseObservations(`${HEADER},extra\n`, WINDOW)).toThrow(
      /Unexpected CSV columns/,
    );
    expect(() => parseObservations("ref_area,source\n", WINDOW)).toThrow(
      /Unexpected CSV columns/,
    );
    expect(() =>
      parseObservations(
        csv("AAA,BA:1,EMP_TEMP_SEX_ECO_NB,SEX_T,ECO_ISIC4_A,2024,1"),
        WINDOW,
      ),
    ).toThrow(/expected 11 cells/);
  });

  it.each([
    ["negative", "-5"],
    ["NaN", "NaN"],
    ["Infinity", "Infinity"],
    ["exponent", "1e308"],
    ["formula", "=1+1"],
    ["formula with cmd", '=CMD|"/c calc"!A1'],
    ["plus sign", "+5"],
    ["hex", "0x10"],
    ["thousands separator", "1,000"],
    ["too large", "99999999999"],
  ])("rejects a %s value", (_name, value) => {
    const text = csv(
      row(
        "AAA",
        2024,
        "A",
        value.includes(",") || value.includes('"')
          ? `"${value.replace(/"/g, '""')}"`
          : value,
      ),
    );
    expect(() => parseObservations(text, WINDOW)).toThrow();
  });

  it("rejects formulas and odd text in code columns", () => {
    expect(() =>
      parseObservations(csv(row("=AA", 2024, "A", "1")), WINDOW),
    ).toThrow(/ref_area/);
    expect(() =>
      parseObservations(csv(row("AAA", 2024, "A", "1", "=1")), WINDOW),
    ).toThrow(/obs_status/);
    expect(() =>
      parseObservations(csv(row("AAA", 2024, "A", "1", "", "=BA")), WINDOW),
    ).toThrow(/source/);
    expect(() =>
      parseObservations(
        csv("AAA,BA:1,EMP_TEMP_SEX_ECO_NB,SEX_T,ECO_ISIC4_Z,2024,1,,,,"),
        WINDOW,
      ),
    ).toThrow(/classification/);
    expect(() =>
      parseObservations(csv(row("AAA", 1999, "A", "1")), WINDOW),
    ).toThrow(/window/);
  });

  it("rejects control characters and unterminated quotes", () => {
    expect(() => parseCsv("a,b\u0000c")).toThrow(/control/);
    expect(() => parseCsv('a,"b')).toThrow(/unterminated/);
  });

  it("rejects too many rows and oversized notes", () => {
    const many = `${HEADER}\n${`${row("AAA", 2024, "A", "1")}\n`.repeat(200_100)}`;
    expect(() => parseObservations(many, WINDOW)).toThrow(/too many rows/);
    const note = `AAA,BA:1,EMP_TEMP_SEX_ECO_NB,SEX_T,ECO_ISIC4_A,2024,1,,${"x".repeat(501)},,`;
    expect(() => parseObservations(csv(note), WINDOW)).toThrow(/oversized/);
  });

  it("accepts empty values as null (not reported)", () => {
    const [obs] = parseObservations(
      csv(row("AAA", 2024, "A", "", "U")),
      WINDOW,
    );
    expect(obs.value).toBeNull();
  });

  it("rejects formulas and markup in country names", () => {
    expect(() =>
      parseCountryNames("ref_area,ref_area.label\nAAA,=SUM(A1)"),
    ).toThrow(/name/);
    expect(() =>
      parseCountryNames("ref_area,ref_area.label\nAAA,<script>"),
    ).toThrow(/name/);
    expect(() =>
      parseCountryNames("ref_area,ref_area.label,x\nAAA,Alpha,1"),
    ).toThrow(/columns/);
    expect(
      parseCountryNames(
        'ref_area,ref_area.label\nBOL,"Bolivia, Plurinational State of"',
      ).get("BOL"),
    ).toBe("Bolivia, Plurinational State of");
  });
});

describe("country selection", () => {
  const names = parseCountryNames(NAMES);

  it("takes the latest valid year and drops aggregates", () => {
    const observations = parseObservations(
      csv(
        ...country("AAA", 2022),
        ...country("AAA", 2024),
        ...country("X01", 2024),
      ),
      WINDOW,
    );
    const { countries, excluded } = selectCountries({
      observations,
      names,
      tolerance,
    });
    expect(countries.map((c) => [c.code, c.year])).toEqual([["AAA", 2024]]);
    expect(countries[0].unallocated).toBe(0.5);
    expect(excluded.map((e) => [e.code, e.reason])).toEqual([
      ["BBB", "no_isic4_data_in_window"],
      ["CCC", "no_isic4_data_in_window"],
    ]);
  });

  it("falls back to an earlier year when the latest fails the check", () => {
    const observations = parseObservations(
      csv(...country("AAA", 2023), ...country("AAA", 2025, "99")),
      WINDOW,
    );
    const { countries } = selectCountries({ observations, names, tolerance });
    expect(countries[0].year).toBe(2023);
  });

  it("excludes a country that never adds up and says why", () => {
    const observations = parseObservations(
      csv(...country("AAA", 2024, "99")),
      WINDOW,
    );
    const { countries, excluded } = selectCountries({
      observations,
      names,
      tolerance,
    });
    expect(countries).toEqual([]);
    expect(excluded.find((e) => e.code === "AAA")?.reason).toBe(
      "failed_conservation_check",
    );
  });

  it("keeps a missing section as null and flags unreliable ones", () => {
    const rows = country("AAA", 2024, "20.5").filter(
      (r) => !r.includes("ECO_ISIC4_U,"),
    );
    const flagged = rows.map((r) =>
      r.includes("ECO_ISIC4_T,") ? r.replace(",1,,", ",1,U,") : r,
    );
    const { countries } = selectCountries({
      observations: parseObservations(csv(...flagged), WINDOW),
      names,
      tolerance,
    });
    expect(countries[0].sections.U).toBeNull();
    expect(countries[0].unreliable).toEqual(["T"]);
  });

  it("rejects a duplicated observation and an unnamed area", () => {
    const dup = parseObservations(
      csv(row("AAA", 2024, "A", "1"), row("AAA", 2024, "A", "2")),
      WINDOW,
    );
    expect(() =>
      selectCountries({ observations: dup, names, tolerance }),
    ).toThrow(/Duplicate/);
    const unnamed = parseObservations(csv(row("ZZZ", 2024, "A", "1")), WINDOW);
    expect(() =>
      selectCountries({ observations: unnamed, names, tolerance }),
    ).toThrow(/No name/);
  });
});

describe("download and write safety", () => {
  const dirs: string[] = [];
  const tmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "wwa-datasets-"));
    dirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of dirs.splice(0))
      fs.rmSync(d, { recursive: true, force: true });
  });

  const respond = (
    body: string,
    init: { status?: number; headers?: Record<string, string> } = {},
  ) =>
    (async () =>
      new Response(body, {
        status: init.status ?? 200,
        headers: init.headers,
      })) as unknown as typeof fetch;

  it("refuses any host other than ILOSTAT's API and plain http", async () => {
    await expect(
      downloadText("https://evil.example/data.csv", respond("")),
    ).rejects.toThrow(/Refusing/);
    await expect(
      downloadText("http://rplumber.ilo.org/x", respond("")),
    ).rejects.toThrow(/Refusing/);
  });

  it("rejects an oversized or failed download", async () => {
    const url = "https://rplumber.ilo.org/data/indicator?id=x";
    await expect(
      downloadText(
        url,
        respond("x", {
          headers: { "content-length": String(MAX_DOWNLOAD_BYTES + 1) },
        }),
      ),
    ).rejects.toThrow(/too large/);
    await expect(
      downloadText(url, respond("", { status: 500 })),
    ).rejects.toThrow(/HTTP 500/);
    await expect(downloadText(url, respond("ok"))).resolves.toBe("ok");
  });

  it("fetch writes a new, valid, immutable snapshot", async () => {
    const root = tmp();
    const fetchFn = (async (url: string) =>
      new Response(
        url.includes("/metadata/") ? NAMES : csv(...country("AAA", 2024)),
      )) as unknown as typeof fetch;
    const logs: string[] = [];
    const { countries } = await runFetch({
      root,
      mapping,
      retrievedOn: "2026-12-31",
      fetchFn,
      log: (m: string) => logs.push(m),
    });
    expect(countries).toHaveLength(1);
    expect(verifyAll({ root, mapping })).toMatchObject({ ok: true });
    const file = path.join(root, DATASET_ID, "2026-12-31.json");
    const before = fs.readFileSync(file, "utf8");
    await expect(
      runFetch({
        root,
        mapping,
        retrievedOn: "2026-12-31",
        fetchFn,
        log: () => {},
      }),
    ).rejects.toThrow(/already exists/);
    expect(fs.readFileSync(file, "utf8")).toBe(before);
    // A later date is a new version next to the old one.
    await runFetch({
      root,
      mapping,
      retrievedOn: "2027-01-02",
      fetchFn,
      log: () => {},
    });
    expect(fs.readFileSync(file, "utf8")).toBe(before);
    expect(fs.readdirSync(path.join(root, DATASET_ID))).toHaveLength(4);
  });

  it("refuses unsafe ids and versions when writing", () => {
    const root = tmp();
    const args = { root, dataText: "{}", manifest: {} };
    expect(() =>
      writeSnapshot({ ...args, id: "../evil", version: "2026-01-01" }),
    ).toThrow(/Unsafe/);
    expect(() =>
      writeSnapshot({ ...args, id: "ok", version: "../../x" }),
    ).toThrow(/Unsafe/);
  });

  it("verify fails on a tampered file, a wrong total and a stray file", async () => {
    const root = tmp();
    const fetchFn = (async (url: string) =>
      new Response(
        url.includes("/metadata/") ? NAMES : csv(...country("AAA", 2024)),
      )) as unknown as typeof fetch;
    await runFetch({
      root,
      mapping,
      retrievedOn: "2026-12-31",
      fetchFn,
      log: () => {},
    });
    const dir = path.join(root, DATASET_ID);
    const dataFile = path.join(dir, "2026-12-31.json");
    const original = fs.readFileSync(dataFile, "utf8");

    fs.writeFileSync(
      dataFile,
      original.replace('"total":21.5', '"total":22.5'),
    );
    const tampered = verifyAll({ root, mapping });
    expect(tampered.ok).toBe(false);
    expect(tampered.problems.join("\n")).toMatch(/checksum/);
    expect(tampered.problems.join("\n")).toMatch(/differ from the total/);

    fs.writeFileSync(dataFile, original);
    fs.writeFileSync(path.join(dir, "notes.txt"), "x");
    expect(verifyAll({ root, mapping }).problems.join("\n")).toMatch(
      /unexpected file/,
    );
    fs.rmSync(path.join(dir, "notes.txt"));

    fs.rmSync(path.join(dir, "2026-12-31.manifest.json"));
    expect(verifyAll({ root, mapping }).problems.join("\n")).toMatch(
      /without a manifest/,
    );
  });

  it("verify fails when a snapshot holds an aggregate or a bad value", async () => {
    const root = tmp();
    const fetchFn = (async (url: string) =>
      new Response(
        url.includes("/metadata/") ? NAMES : csv(...country("AAA", 2024)),
      )) as unknown as typeof fetch;
    await runFetch({
      root,
      mapping,
      retrievedOn: "2026-12-31",
      fetchFn,
      log: () => {},
    });
    const dir = path.join(root, DATASET_ID);
    const original = fs.readFileSync(path.join(dir, "2026-12-31.json"), "utf8");
    const manifestPath = path.join(dir, "2026-12-31.manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    // Re-sign the doctored data so only the content checks can catch it.
    const sign = (text: string) => {
      fs.writeFileSync(path.join(dir, "2026-12-31.json"), text);
      manifest.checksum = `sha256:${createHash("sha256").update(text).digest("hex")}`;
      fs.writeFileSync(manifestPath, JSON.stringify(manifest));
      return verifyAll({ root, mapping }).problems.join("\n");
    };
    expect(sign(original.replace('"code":"AAA"', '"code":"X01"'))).toMatch(
      /aggregates/,
    );
    expect(sign(original.replace('"A":1,', '"A":-1,'))).toMatch(
      /bad value for section A/,
    );
    expect(sign(original.replace('"year":2024', '"year":2010'))).toMatch(
      /outside/,
    );
    expect(
      sign(original.replace('"unallocated":0.5', '"unallocated":null')),
    ).toMatch(/differ from the total/);
  });
});
