// Spec 0029: sector / ISIC mapping.
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import uk from "@/messages/uk.json";
import {
  SECTOR_IDS,
  SECTOR_SECTIONS,
  UNALLOCATED_SECTION,
  sectorOfSection,
  sectorTranslationKey,
} from "@/lib/simulation/datasets/sectors";
import { ISIC_SECTIONS } from "@/lib/simulation/datasets/types";
import { sectorEmployment } from "@/lib/simulation/datasets/employment";
import type { CountryEmployment } from "@/lib/simulation/datasets/types";
import { validateMapping } from "../../scripts/lib/simulation-datasets.mjs";
import mapping from "@/lib/simulation/datasets/isic-mapping.json";

describe("sector mapping", () => {
  it("has the 13 sectors of the design", () => {
    expect([...SECTOR_IDS].sort()).toEqual(
      [
        "agriculture",
        "construction",
        "culture_sport",
        "ecology",
        "education_science",
        "energy",
        "health_care",
        "industry",
        "it_communications",
        "public_admin",
        "trade_services",
        "transport",
        "utilities",
      ].sort(),
    );
  });

  it("maps every ISIC section A-U to exactly one sector", () => {
    for (const section of ISIC_SECTIONS) {
      const owners = SECTOR_IDS.filter((id) =>
        SECTOR_SECTIONS[id].includes(section),
      );
      expect(owners, `section ${section}`).toHaveLength(1);
      expect(sectorOfSection(section)).toBe(owners[0]);
    }
    const all = SECTOR_IDS.flatMap((id) => [...SECTOR_SECTIONS[id]]);
    expect(all).toHaveLength(ISIC_SECTIONS.length);
  });

  it("follows the documented table", () => {
    expect(SECTOR_SECTIONS.industry).toEqual(["B", "C"]);
    expect(SECTOR_SECTIONS.trade_services).toEqual([
      "G",
      "I",
      "K",
      "L",
      "M",
      "N",
      "S",
      "T",
    ]);
    expect(SECTOR_SECTIONS.public_admin).toEqual(["O", "U"]);
    expect(SECTOR_SECTIONS.utilities).toEqual(["E"]);
  });

  it("never maps X (not classified) to a sector", () => {
    expect(UNALLOCATED_SECTION).toBe("X");
    for (const id of SECTOR_IDS) {
      expect(SECTOR_SECTIONS[id] as readonly string[]).not.toContain("X");
    }
  });

  it("gives ecology no sections, so it has no reference data", () => {
    expect(SECTOR_SECTIONS.ecology).toEqual([]);
  });

  it("is accepted by the dataset tool's own mapping check", () => {
    expect(validateMapping(mapping)).toEqual([]);
  });

  it("rejects a mapping with a gap, a double count or X in a sector", () => {
    const clone = () => structuredClone(mapping);
    const gap = clone();
    gap.sectors[0].isic = ["B"];
    expect(validateMapping(gap).join()).toContain(
      "section C belongs to no sector",
    );
    const dup = clone();
    dup.sectors[1].isic = ["Q", "A"];
    expect(validateMapping(dup).join()).toContain("section A is in both");
    const x = clone();
    x.sectors[1].isic = ["Q", "X"];
    expect(validateMapping(x).join()).toContain("X");
  });

  it("has translation keys for every sector in both locales", () => {
    for (const id of SECTOR_IDS) {
      expect(sectorTranslationKey(id)).toBe(`simulation.sectors.${id}`);
      expect(en.simulation.sectors[id], `en ${id}`).toBeTruthy();
      expect(uk.simulation.sectors[id], `uk ${id}`).toBeTruthy();
    }
    expect(Object.keys(en.simulation.sectors).sort()).toEqual(
      [...SECTOR_IDS].sort(),
    );
    expect(Object.keys(uk.simulation.sectors).sort()).toEqual(
      [...SECTOR_IDS].sort(),
    );
  });
});

describe("sectorEmployment", () => {
  const sections = Object.fromEntries(
    ISIC_SECTIONS.map((s) => [s, 1]),
  ) as CountryEmployment["sections"];
  const country: CountryEmployment = {
    code: "XXX",
    name: "Testland",
    year: 2024,
    source: "BA:1",
    total: 21.5,
    sections,
    unallocated: 0.5,
    unreliable: [],
  };

  it("sums sections per sector and keeps ecology and unallocated apart", () => {
    const result = sectorEmployment(country);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sectors.industry).toBe(2);
    expect(result.sectors.trade_services).toBe(8);
    expect(result.sectors.public_admin).toBe(2);
    expect(result.sectors.ecology).toBeNull();
    expect(result.unallocated).toBe(0.5);
    expect(result.total).toBe(21.5);
    expect(result.missingSections).toEqual([]);
  });

  it("keeps a sector without reported sections null, never 0", () => {
    const result = sectorEmployment({
      ...country,
      total: 20.5,
      sections: { ...sections, R: null },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sectors.culture_sport).toBeNull();
    expect(result.missingSections).toEqual(["R"]);
  });

  it("rejects a country whose sectors do not add up to the total", () => {
    const result = sectorEmployment({ ...country, total: 30 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("conservation_failed");
    expect(result.difference).toBe(-8.5);
  });
});
