// Spec 0031 — country names for the reference-country choice.
import { describe, expect, it } from "vitest";
import {
  ALPHA3_TO_ALPHA2,
  countryName,
} from "@/lib/simulation/datasets/countries";
import { referenceCountries } from "@/lib/simulation/datasets/employment-rate";

describe("ALPHA3_TO_ALPHA2", () => {
  it("covers every reference country", () => {
    const countries = referenceCountries();
    expect(countries.length).toBeGreaterThan(100);
    const missing = countries
      .filter((c) => !ALPHA3_TO_ALPHA2[c.code])
      .map((c) => c.code);
    expect(missing).toEqual([]);
  });

  it("maps to well-formed, unique alpha-2 codes", () => {
    const codes = Object.values(ALPHA3_TO_ALPHA2);
    for (const code of codes) expect(code).toMatch(/^[A-Z]{2}$/);
    expect(new Set(codes).size).toBe(codes.length);
    for (const key of Object.keys(ALPHA3_TO_ALPHA2)) {
      expect(key).toMatch(/^[A-Z]{3}$/);
    }
  });

  it("only maps countries a name exists for in the runtime", () => {
    const english = new Intl.DisplayNames(["en"], { type: "region" });
    for (const [alpha3, alpha2] of Object.entries(ALPHA3_TO_ALPHA2)) {
      const name = english.of(alpha2);
      expect(name, alpha3).toBeTruthy();
      expect(name, alpha3).not.toBe(alpha2);
    }
  });
});

describe("countryName", () => {
  it("localizes in English and Ukrainian", () => {
    expect(countryName("DEU", "en", "Germany")).toBe("Germany");
    expect(countryName("DEU", "uk", "Germany")).toBe("Німеччина");
    expect(countryName("UKR", "uk", "Ukraine")).toBe("Україна");
    expect(countryName("USA", "uk", "x")).not.toBe("x");
  });

  it("falls back to the dataset name for an unmapped code", () => {
    expect(countryName("XXX", "en", "Nowhere")).toBe("Nowhere");
  });

  it("falls back for a locale the runtime rejects", () => {
    expect(countryName("DEU", "not a locale!", "Germany")).toBe("Germany");
  });
});
