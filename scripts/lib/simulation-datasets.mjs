// Simulation dataset tooling (spec 0029): strict parsing of ILOSTAT downloads,
// snapshot building and verification. Everything downloaded is untrusted data:
// it is parsed against a fixed schema, never evaluated or interpolated, and
// written only inside the data directory, never over an existing file.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const DATASET_ID = "ilostat-employment-by-sector";
export const INDICATOR_ID = "EMP_TEMP_SEX_ECO_NB_A";
// Employment-to-population ratio (spec 0030).
export const RATE_DATASET_ID = "ilostat-employment-to-population";
export const RATE_INDICATOR_ID = "EMP_DWAP_SEX_AGE_RT_A";
export const RATE_AGE_BAND = "AGE_YTHADULT_YGE15";
export const DATASET_IDS = [DATASET_ID, RATE_DATASET_ID];
export const SOURCE_PAGE = "https://ilostat.ilo.org/data/";
export const API_HOST = "rplumber.ilo.org";
export const WINDOW_YEARS = 5;
export const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
export const MAX_ROWS = 200_000;

export const ISIC_SECTIONS = Array.from({ length: 21 }, (_, i) =>
  String.fromCharCode(65 + i),
);

const OBS_COLUMNS = [
  "ref_area",
  "source",
  "indicator",
  "sex",
  "classif1",
  "time",
  "obs_value",
  "obs_status",
  "note_classif",
  "note_indicator",
  "note_source",
];
const NAME_COLUMNS = ["ref_area", "ref_area.label"];
// ILO's own code for Kosovo is not an ISO 3166-1 alpha-3 code.
const NON_ISO_CODES = new Set(["KOS"]);
const MAX_VALUE = 1e7; // thousands of persons: ten billion people
const MAX_PERCENT = 100;

const CLASSIF_CODES = [
  "ECO_ISIC4_TOTAL",
  ...ISIC_SECTIONS.map((s) => `ECO_ISIC4_${s}`),
  "ECO_ISIC4_X",
];

export function dataUrl(from, to) {
  return (
    `https://${API_HOST}/data/indicator?id=${INDICATOR_ID}&sex=SEX_T` +
    `&classif1=${CLASSIF_CODES.join("+")}&timefrom=${from}&timeto=${to}` +
    `&format=.csv`
  );
}

export function rateUrl(from, to) {
  return (
    `https://${API_HOST}/data/indicator?id=${RATE_INDICATOR_ID}&sex=SEX_T` +
    `&classif1=${RATE_AGE_BAND}&timefrom=${from}&timeto=${to}&format=.csv`
  );
}

export function namesUrl() {
  return `https://${API_HOST}/metadata/dic?var=ref_area&lang=en&format=.csv`;
}

// ---------------------------------------------------------------- parsing --

/** RFC 4180 CSV into rows of cells. Rejects control characters. */
export function parseCsv(text) {
  if (typeof text !== "string") throw new Error("CSV input must be text");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    throw new Error("CSV contains control characters");
  }
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  let cellStarted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === "" && !cellStarted) {
      quoted = true;
      cellStarted = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
      cellStarted = false;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      if (rows.length > MAX_ROWS + 1) throw new Error("CSV has too many rows");
      row = [];
      cell = "";
      cellStarted = false;
    } else {
      cell += ch;
      cellStarted = true;
    }
  }
  if (quoted) throw new Error("CSV has an unterminated quoted cell");
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function requireColumns(header, expected) {
  if (
    header.length !== expected.length ||
    header.some((name, i) => name !== expected[i])
  ) {
    throw new Error(
      `Unexpected CSV columns: expected "${expected.join(",")}", got "${header.join(",")}"`,
    );
  }
}

function parseValue(raw, where, max = MAX_VALUE) {
  if (raw === "") return null;
  if (!/^\d{1,9}(\.\d{1,9})?$/.test(raw)) {
    throw new Error(`${where}: "${raw.slice(0, 20)}" is not a plain number`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > max) {
    throw new Error(`${where}: value out of range`);
  }
  return value;
}

/**
 * Parse the ILOSTAT indicator CSV. Only the expected columns, codes and plain
 * non-negative numbers are accepted; anything else throws.
 */
export function parseObservations(text, window) {
  const rows = parseCsv(text);
  if (rows.length === 0) throw new Error("Empty CSV");
  requireColumns(rows[0], OBS_COLUMNS);
  const out = [];
  for (let n = 1; n < rows.length; n++) {
    const cells = rows[n];
    if (cells.length === 1 && cells[0] === "") continue; // blank line
    const where = `row ${n + 1}`;
    if (cells.length !== OBS_COLUMNS.length) {
      throw new Error(`${where}: expected ${OBS_COLUMNS.length} cells`);
    }
    const r = Object.fromEntries(OBS_COLUMNS.map((c, i) => [c, cells[i]]));
    if (!/^[A-Z0-9]{3}$/.test(r.ref_area)) {
      throw new Error(`${where}: bad ref_area`);
    }
    if (!/^[A-Za-z0-9_.:-]{1,40}$/.test(r.source)) {
      throw new Error(`${where}: bad source`);
    }
    if (r.indicator !== INDICATOR_ID.replace(/_A$/, "")) {
      throw new Error(`${where}: unexpected indicator`);
    }
    if (r.sex !== "SEX_T") throw new Error(`${where}: unexpected sex`);
    if (!CLASSIF_CODES.includes(r.classif1)) {
      throw new Error(`${where}: unexpected classification`);
    }
    if (!/^\d{4}$/.test(r.time)) throw new Error(`${where}: bad year`);
    const year = Number(r.time);
    if (window && (year < window.from || year > window.to)) {
      throw new Error(`${where}: year outside the requested window`);
    }
    if (!["", "B", "U"].includes(r.obs_status)) {
      throw new Error(`${where}: unexpected obs_status`);
    }
    for (const note of ["note_classif", "note_indicator", "note_source"]) {
      if (r[note].length > 500) throw new Error(`${where}: oversized ${note}`);
    }
    out.push({
      area: r.ref_area,
      source: r.source,
      year,
      key: r.classif1.slice("ECO_ISIC4_".length),
      value: parseValue(r.obs_value, where),
      status: r.obs_status,
    });
  }
  return out;
}

/**
 * Parse the ILOSTAT employment-to-population CSV (total sexes, age 15+). Same
 * strictness as parseObservations; values are percentages 0-100.
 */
export function parseRateObservations(text, window) {
  const rows = parseCsv(text);
  if (rows.length === 0) throw new Error("Empty CSV");
  requireColumns(rows[0], OBS_COLUMNS);
  const out = [];
  for (let n = 1; n < rows.length; n++) {
    const cells = rows[n];
    if (cells.length === 1 && cells[0] === "") continue; // blank line
    const where = `row ${n + 1}`;
    if (cells.length !== OBS_COLUMNS.length) {
      throw new Error(`${where}: expected ${OBS_COLUMNS.length} cells`);
    }
    const r = Object.fromEntries(OBS_COLUMNS.map((c, i) => [c, cells[i]]));
    if (!/^[A-Z0-9]{3}$/.test(r.ref_area)) {
      throw new Error(`${where}: bad ref_area`);
    }
    if (!/^[A-Za-z0-9_.:-]{1,40}$/.test(r.source)) {
      throw new Error(`${where}: bad source`);
    }
    if (r.indicator !== RATE_INDICATOR_ID.replace(/_A$/, "")) {
      throw new Error(`${where}: unexpected indicator`);
    }
    if (r.sex !== "SEX_T") throw new Error(`${where}: unexpected sex`);
    if (r.classif1 !== RATE_AGE_BAND) {
      throw new Error(`${where}: unexpected age band`);
    }
    if (!/^\d{4}$/.test(r.time)) throw new Error(`${where}: bad year`);
    const year = Number(r.time);
    if (window && (year < window.from || year > window.to)) {
      throw new Error(`${where}: year outside the requested window`);
    }
    if (!["", "B", "U"].includes(r.obs_status)) {
      throw new Error(`${where}: unexpected obs_status`);
    }
    for (const note of ["note_classif", "note_indicator", "note_source"]) {
      if (r[note].length > 500) throw new Error(`${where}: oversized ${note}`);
    }
    out.push({
      area: r.ref_area,
      source: r.source,
      year,
      value: parseValue(r.obs_value, where, MAX_PERCENT),
      status: r.obs_status,
    });
  }
  return out;
}

/** Parse the ref_area dictionary into a code -> name map. */
export function parseCountryNames(text) {
  const rows = parseCsv(text);
  if (rows.length === 0) throw new Error("Empty CSV");
  requireColumns(rows[0], NAME_COLUMNS);
  const names = new Map();
  for (let n = 1; n < rows.length; n++) {
    const cells = rows[n];
    if (cells.length === 1 && cells[0] === "") continue;
    if (cells.length !== NAME_COLUMNS.length) {
      throw new Error(`row ${n + 1}: expected ${NAME_COLUMNS.length} cells`);
    }
    const [code, label] = cells;
    if (!/^[A-Z0-9]{3}$/.test(code)) throw new Error(`row ${n + 1}: bad code`);
    if (
      label.length > 100 ||
      !/^\p{L}[\p{L}\p{N} ,.:'’()\-/&]*$/u.test(label)
    ) {
      throw new Error(`row ${n + 1}: unexpected characters in name`);
    }
    if (names.has(code)) throw new Error(`row ${n + 1}: duplicate code`);
    names.set(code, label);
  }
  return names;
}

// --------------------------------------------------------------- building --

export function isAggregate(code) {
  return code.startsWith("X");
}

export function conservationCheck(country, tolerance) {
  let sum = 0;
  for (const s of ISIC_SECTIONS) sum += country.sections[s] ?? 0;
  sum += country.unallocated ?? 0;
  const difference = Math.round((sum - country.total) * 1e6) / 1e6;
  const allowed = Math.max(
    tolerance.absolute,
    tolerance.relative * country.total,
  );
  return { ok: Math.abs(difference) <= allowed + 1e-9, difference, allowed };
}

function candidateFor(group) {
  const total = group.values.TOTAL ?? null;
  const sections = {};
  const unreliable = [];
  for (const s of ISIC_SECTIONS) {
    sections[s] = group.values[s] ?? null;
    if (sections[s] !== null && group.flags[s] === "U") unreliable.push(s);
  }
  const unallocated = group.values.X ?? null;
  if (unallocated !== null && group.flags.X === "U") unreliable.push("X");
  return {
    year: group.year,
    source: group.source,
    total,
    sections,
    unallocated,
    unreliable,
  };
}

/**
 * Pick, for every country, the latest valid reference year: the total is
 * reported and positive and the sections plus the unclassified part add up to
 * it within the tolerance. Countries with no such year are excluded and listed
 * with a reason. Aggregates are dropped.
 */
export function selectCountries({ observations, names, tolerance }) {
  const groups = new Map();
  for (const o of observations) {
    const id = `${o.area}|${o.year}|${o.source}`;
    let g = groups.get(id);
    if (!g) {
      g = {
        area: o.area,
        year: o.year,
        source: o.source,
        values: {},
        flags: {},
      };
      groups.set(id, g);
    }
    if (o.key in g.values || o.key in g.flags) {
      throw new Error(`Duplicate observation ${id}|${o.key}`);
    }
    g.values[o.key] = o.value;
    g.flags[o.key] = o.status;
  }

  const byArea = new Map();
  for (const g of groups.values()) {
    if (isAggregate(g.area)) continue;
    if (!byArea.has(g.area)) byArea.set(g.area, []);
    byArea.get(g.area).push(g);
  }
  for (const code of byArea.keys()) {
    if (!names.has(code)) throw new Error(`No name for area ${code}`);
  }

  const countries = [];
  const excluded = [];
  const universe = [...new Set([...names.keys(), ...byArea.keys()])]
    .filter((code) => !isAggregate(code))
    .sort();
  for (const code of universe) {
    const name = names.get(code);
    if (NON_ISO_CODES.has(code) || !/^[A-Z]{3}$/.test(code)) {
      excluded.push({ code, name, reason: "not_iso_3166_alpha3" });
      continue;
    }
    const candidates = (byArea.get(code) ?? [])
      .map(candidateFor)
      .sort((a, b) => b.year - a.year || a.source.localeCompare(b.source));
    const valid = candidates.find(
      (c) =>
        c.total !== null && c.total > 0 && conservationCheck(c, tolerance).ok,
    );
    if (valid) {
      countries.push({ code, name, ...valid });
    } else {
      excluded.push({
        code,
        name,
        reason:
          candidates.length === 0
            ? "no_isic4_data_in_window"
            : "failed_conservation_check",
      });
    }
  }
  return { countries, excluded };
}

/**
 * Employment-to-population ratio: per country the latest year in the window
 * with a reported value (ties between sources go to the alphabetically first
 * source). Aggregates are dropped; countries with no value are excluded and
 * listed with a reason.
 */
export function selectRateCountries({ observations, names }) {
  const seen = new Set();
  const byArea = new Map();
  for (const o of observations) {
    const id = `${o.area}|${o.year}|${o.source}`;
    if (seen.has(id)) throw new Error(`Duplicate observation ${id}`);
    seen.add(id);
    if (isAggregate(o.area) || o.value === null) continue;
    if (!byArea.has(o.area)) byArea.set(o.area, []);
    byArea.get(o.area).push(o);
  }
  for (const code of byArea.keys()) {
    if (!names.has(code)) throw new Error(`No name for area ${code}`);
  }
  const countries = [];
  const excluded = [];
  const universe = [...new Set([...names.keys(), ...byArea.keys()])]
    .filter((code) => !isAggregate(code))
    .sort();
  for (const code of universe) {
    const name = names.get(code);
    if (NON_ISO_CODES.has(code) || !/^[A-Z]{3}$/.test(code)) {
      excluded.push({ code, name, reason: "not_iso_3166_alpha3" });
      continue;
    }
    const best = (byArea.get(code) ?? []).sort(
      (a, b) => b.year - a.year || a.source.localeCompare(b.source),
    )[0];
    if (best) {
      countries.push({
        code,
        name,
        year: best.year,
        source: best.source,
        ratio: best.value,
        flag: best.status === "" ? null : best.status,
      });
    } else {
      excluded.push({ code, name, reason: "no_value_in_window" });
    }
  }
  return { countries, excluded };
}

export function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** One country per line keeps refresh diffs readable. */
export function serializeSnapshot(countries) {
  const lines = countries.map((c) => `    ${JSON.stringify(c)}`);
  return `{\n  "countries": [\n${lines.join(",\n")}\n  ]\n}\n`;
}

export function windowFor(retrievedOn) {
  const year = Number(retrievedOn.slice(0, 4));
  return { from: year - WINDOW_YEARS, to: year };
}

export function buildManifest({
  retrievedOn,
  dataText,
  countries,
  excluded,
  mapping,
}) {
  const window = windowFor(retrievedOn);
  return {
    id: DATASET_ID,
    version: retrievedOn,
    dataFile: `${retrievedOn}.json`,
    title:
      "Employment by sex and economic activity (ISIC Rev. 4 sections), total sexes",
    source: {
      name: "ILOSTAT",
      publisher: "International Labour Organization (ILO)",
    },
    sourceUrl: dataUrl(window.from, window.to),
    sourcePage: SOURCE_PAGE,
    indicator: INDICATOR_ID,
    retrievedOn,
    unit: "thousand persons employed (not full-time equivalents)",
    referenceWindow: window,
    selectionRule:
      "Per country, the latest reference year inside the window whose total is reported and whose ISIC sections A-U plus X (not classified) add up to the total within the tolerance. Sections ILOSTAT does not report are null, never 0.",
    conservationTolerance: mapping.tolerance,
    license: {
      name: "Creative Commons Attribution 4.0 International (CC BY 4.0)",
      url: "https://creativecommons.org/licenses/by/4.0/",
      termsUrl: "https://www.ilo.org/rights-and-permissions",
      termsNote:
        "The ILO states that databases and datasets published on or after 3 May 2023, with their referential metadata, are covered by CC BY 4.0 and may be reproduced, distributed and adapted for any purpose with credit to the ILO. ILOSTAT's own terms-of-use page was not reachable from this tool on the retrieval date (bot challenge), so the ILO rights-and-permissions page was used.",
    },
    attribution:
      "Source: ILOSTAT, International Labour Organization (ILO), indicator EMP_TEMP_SEX_ECO_NB_A (Employment by sex and economic activity), https://ilostat.ilo.org/data/, licensed under CC BY 4.0. Retrieved " +
      retrievedOn +
      " and regrouped into model sectors by Win-Win Approach. Not endorsed by the ILO.",
    checksum: `sha256:${sha256(dataText)}`,
    countryCount: countries.length,
    excludedCountries: excluded,
    limitations: [
      "Employment is the number of persons employed as reported by ILOSTAT, not full-time equivalents (FTE) and not hours worked.",
      "The ecology sector has no reference data: it is part of ISIC section E and cannot be separated at section level. Its value is unavailable, never 0.",
      "Science is part of ISIC section M and cannot be separated from trade_services at section level.",
      "Reference years differ by country (the latest valid year in the window) and sources differ by country (labor force surveys, censuses, administrative records).",
      "Sections that ILOSTAT does not report for a country are null; the country is kept only when the reported sections plus not classified (X) still add up to the reported total within the tolerance.",
      "Values flagged unreliable by ILOSTAT (obs_status U) are kept as reported and listed per country in the unreliable field.",
      "ISIC section X (not classified) is kept as unallocated and never assigned to a sector.",
      "Aggregates (regions, income groups) are excluded; ILO's code KOS (Kosovo) is excluded because it is not an ISO 3166-1 alpha-3 code.",
    ],
  };
}

export function buildRateManifest({
  retrievedOn,
  dataText,
  countries,
  excluded,
}) {
  const window = windowFor(retrievedOn);
  return {
    id: RATE_DATASET_ID,
    version: retrievedOn,
    dataFile: `${retrievedOn}.json`,
    title:
      "Employment-to-population ratio by sex and age, total sexes, aged 15 and over",
    source: {
      name: "ILOSTAT",
      publisher: "International Labour Organization (ILO)",
    },
    sourceUrl: rateUrl(window.from, window.to),
    sourcePage: SOURCE_PAGE,
    indicator: RATE_INDICATOR_ID,
    sex: "SEX_T",
    ageBand: RATE_AGE_BAND,
    ageBandLabel: "Total, persons aged 15 and over (working-age population)",
    retrievedOn,
    unit: "percent (0-100) of the population aged 15 and over; persons employed, not full-time equivalents",
    referenceWindow: window,
    selectionRule:
      "Per country, the latest reference year inside the window for which ILOSTAT reports a value; when several sources report the same latest year, the alphabetically first source id is used.",
    license: {
      name: "Creative Commons Attribution 4.0 International (CC BY 4.0)",
      url: "https://creativecommons.org/licenses/by/4.0/",
      termsUrl: "https://www.ilo.org/rights-and-permissions",
      termsNote:
        "The ILO states that databases and datasets published on or after 3 May 2023, with their referential metadata, are covered by CC BY 4.0 and may be reproduced, distributed and adapted for any purpose with credit to the ILO (https://www.ilo.org/rights-and-permissions, checked on the retrieval date). Same basis as the ilostat-employment-by-sector dataset. The licence does not cover microdata, which this dataset does not contain.",
    },
    attribution:
      "Source: ILOSTAT, International Labour Organization (ILO), indicator EMP_DWAP_SEX_AGE_RT_A (Employment-to-population ratio by sex and age, %), https://ilostat.ilo.org/data/, licensed under CC BY 4.0. Retrieved " +
      retrievedOn +
      " and processed by Win-Win Approach. Not endorsed by the ILO.",
    checksum: `sha256:${sha256(dataText)}`,
    countryCount: countries.length,
    excludedCountries: excluded,
    limitations: [
      "The ratio is persons employed as a percent of the population aged 15 and over, not full-time equivalents (FTE) and not hours worked.",
      "Reference years differ by country (the latest year with a value in the window) and can differ from the reference year of the employment-by-sector dataset for the same country.",
      "Sources differ by country (labor force surveys, censuses, administrative records); ILOSTAT's source id is kept per country.",
      "The ratio is a national average over all sectors; it says nothing about any single sector.",
      "Observations ILOSTAT flags (for example B, break in series) are kept as reported and the flag is stored per country.",
      "Aggregates (regions, income groups) are excluded; ILO's code KOS (Kosovo) is excluded because it is not an ISO 3166-1 alpha-3 code.",
    ],
  };
}

// ----------------------------------------------------------- verification --

const MANIFEST_STRINGS = [
  "id",
  "version",
  "dataFile",
  "title",
  "sourceUrl",
  "sourcePage",
  "indicator",
  "retrievedOn",
  "unit",
  "selectionRule",
  "attribution",
  "checksum",
];

export function validateMapping(mapping) {
  const errors = [];
  const seen = new Map();
  const ids = new Set();
  for (const sector of mapping.sectors) {
    if (ids.has(sector.id)) errors.push(`duplicate sector id ${sector.id}`);
    ids.add(sector.id);
    for (const s of sector.isic) {
      if (!ISIC_SECTIONS.includes(s)) {
        errors.push(`${sector.id}: ${s} is not an ISIC section A-U`);
      }
      if (seen.has(s)) {
        errors.push(`section ${s} is in both ${seen.get(s)} and ${sector.id}`);
      }
      seen.set(s, sector.id);
    }
  }
  for (const s of ISIC_SECTIONS) {
    if (!seen.has(s)) errors.push(`section ${s} belongs to no sector`);
  }
  if (mapping.unallocatedSection !== "X" || seen.has("X")) {
    errors.push("section X must stay unallocated");
  }
  return errors;
}

function validateSectorCountries(data, window, tolerance, fail) {
  const keys = [
    "code",
    "name",
    "year",
    "source",
    "total",
    "sections",
    "unallocated",
    "unreliable",
  ];
  const isNum = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  let previous = "";
  const codes = new Set();
  for (const c of data.countries) {
    const label = c?.code ?? "?";
    if (
      typeof c !== "object" ||
      c === null ||
      Object.keys(c).join() !== keys.join()
    ) {
      fail(`${label}: unexpected fields`);
      continue;
    }
    if (!/^[A-Z]{3}$/.test(c.code) || isAggregate(c.code)) {
      fail(`${label}: not a country code (aggregates are excluded)`);
    }
    if (c.code <= previous) fail(`${label}: not sorted or duplicated`);
    previous = c.code;
    codes.add(c.code);
    if (typeof c.name !== "string" || c.name === "") fail(`${label}: no name`);
    if (
      !Number.isInteger(c.year) ||
      c.year < window.from ||
      c.year > window.to
    ) {
      fail(`${label}: year ${c.year} outside ${window.from}-${window.to}`);
    }
    if (typeof c.source !== "string" || c.source === "")
      fail(`${label}: no source`);
    if (!isNum(c.total) || c.total <= 0) fail(`${label}: bad total`);
    if (
      typeof c.sections !== "object" ||
      c.sections === null ||
      Object.keys(c.sections).join("") !== ISIC_SECTIONS.join("")
    ) {
      fail(`${label}: sections must be exactly A-U`);
      continue;
    }
    for (const s of ISIC_SECTIONS) {
      const v = c.sections[s];
      if (v !== null && !isNum(v)) fail(`${label}: bad value for section ${s}`);
    }
    if (c.unallocated !== null && !isNum(c.unallocated)) {
      fail(`${label}: bad unallocated value`);
    }
    if (
      !Array.isArray(c.unreliable) ||
      c.unreliable.some((s) => ![...ISIC_SECTIONS, "X"].includes(s))
    ) {
      fail(`${label}: bad unreliable list`);
    }
    if (isNum(c.total)) {
      const check = conservationCheck(c, tolerance);
      if (!check.ok) {
        fail(
          `${label}: sections + unallocated differ from the total by ${check.difference} (allowed ${check.allowed})`,
        );
      }
    }
  }
  return codes;
}

function validateRateCountries(data, window, fail) {
  const keys = ["code", "name", "year", "source", "ratio", "flag"];
  let previous = "";
  const codes = new Set();
  for (const c of data.countries) {
    const label = c?.code ?? "?";
    if (
      typeof c !== "object" ||
      c === null ||
      Object.keys(c).join() !== keys.join()
    ) {
      fail(`${label}: unexpected fields`);
      continue;
    }
    if (!/^[A-Z]{3}$/.test(c.code) || isAggregate(c.code)) {
      fail(`${label}: not a country code (aggregates are excluded)`);
    }
    if (c.code <= previous) fail(`${label}: not sorted or duplicated`);
    previous = c.code;
    codes.add(c.code);
    if (typeof c.name !== "string" || c.name === "") fail(`${label}: no name`);
    if (
      !Number.isInteger(c.year) ||
      c.year < window.from ||
      c.year > window.to
    ) {
      fail(`${label}: year ${c.year} outside ${window.from}-${window.to}`);
    }
    if (typeof c.source !== "string" || c.source === "") {
      fail(`${label}: no source`);
    }
    if (
      typeof c.ratio !== "number" ||
      !Number.isFinite(c.ratio) ||
      c.ratio < 0 ||
      c.ratio > MAX_PERCENT
    ) {
      fail(`${label}: ratio must be a number from 0 to 100`);
    }
    if (c.flag !== null && !["B", "U"].includes(c.flag)) {
      fail(`${label}: bad flag`);
    }
  }
  return codes;
}

/** Validate one snapshot against its manifest. Returns a list of errors. */
export function validateDataset({ manifest, dataText, mapping }) {
  const errors = [];
  const fail = (msg) => errors.push(msg);
  if (typeof manifest !== "object" || manifest === null) {
    return ["manifest is not an object"];
  }
  for (const key of MANIFEST_STRINGS) {
    if (typeof manifest[key] !== "string" || manifest[key] === "") {
      fail(`manifest.${key} is missing`);
    }
  }
  for (const [obj, keys] of [
    ["source", ["name", "publisher"]],
    ["license", ["name", "url", "termsUrl"]],
  ]) {
    for (const k of keys) {
      if (typeof manifest[obj]?.[k] !== "string" || manifest[obj][k] === "") {
        fail(`manifest.${obj}.${k} is missing`);
      }
    }
  }
  if (
    !Array.isArray(manifest.limitations) ||
    manifest.limitations.length === 0
  ) {
    fail("manifest.limitations is missing");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(manifest.retrievedOn ?? "")) {
    fail("manifest.retrievedOn is not a YYYY-MM-DD date");
    return errors;
  }
  if (manifest.version !== manifest.retrievedOn) {
    fail("manifest.version must equal retrievedOn");
  }
  if (manifest.checksum !== `sha256:${sha256(dataText)}`) {
    fail("checksum does not match the data file");
  }
  const window = windowFor(manifest.retrievedOn);
  if (
    manifest.referenceWindow?.from !== window.from ||
    manifest.referenceWindow?.to !== window.to
  ) {
    fail("manifest.referenceWindow does not match retrievedOn");
  }
  const tolerance = mapping.tolerance;
  if (manifest.id === DATASET_ID) {
    if (
      manifest.conservationTolerance?.absolute !== tolerance.absolute ||
      manifest.conservationTolerance?.relative !== tolerance.relative
    ) {
      fail("manifest tolerance differs from the mapping tolerance");
    }
  } else if (manifest.id === RATE_DATASET_ID) {
    if (manifest.indicator !== RATE_INDICATOR_ID) {
      fail("manifest.indicator is not the employment-to-population indicator");
    }
    if (manifest.sex !== "SEX_T") fail("manifest.sex must be SEX_T");
    if (manifest.ageBand !== RATE_AGE_BAND) {
      fail(`manifest.ageBand must be ${RATE_AGE_BAND}`);
    }
    if (typeof manifest.ageBandLabel !== "string" || !manifest.ageBandLabel) {
      fail("manifest.ageBandLabel is missing");
    }
  } else {
    return [...errors, `unknown dataset id "${manifest.id}"`];
  }

  let data;
  try {
    data = JSON.parse(dataText);
  } catch {
    return [...errors, "data file is not valid JSON"];
  }
  if (
    typeof data !== "object" ||
    data === null ||
    Object.keys(data).join() !== "countries" ||
    !Array.isArray(data.countries)
  ) {
    return [...errors, 'data file must be { "countries": [...] }'];
  }
  const codes =
    manifest.id === DATASET_ID
      ? validateSectorCountries(data, window, tolerance, fail)
      : validateRateCountries(data, window, fail);
  if (manifest.countryCount !== data.countries.length) {
    fail("manifest.countryCount does not match the data file");
  }
  if (!Array.isArray(manifest.excludedCountries)) {
    fail("manifest.excludedCountries is missing");
  } else {
    for (const e of manifest.excludedCountries) {
      if (codes.has(e?.code)) fail(`${e.code} is both included and excluded`);
    }
  }
  return errors;
}

/** Check every bundled snapshot under `root`. */
export function verifyAll({ root, mapping }) {
  const problems = validateMapping(mapping).map((m) => `mapping: ${m}`);
  const checked = [];
  const dirs = fs.existsSync(root)
    ? fs
        .readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory())
    : [];
  if (dirs.length === 0) problems.push("no datasets found");
  for (const dir of dirs) {
    const dirPath = path.join(root, dir.name);
    const files = fs.readdirSync(dirPath);
    const manifests = files.filter((f) => f.endsWith(".manifest.json"));
    if (manifests.length === 0) problems.push(`${dir.name}: no manifest`);
    for (const f of files) {
      const isManifest = f.endsWith(".manifest.json");
      const base = isManifest
        ? f.slice(0, -".manifest.json".length)
        : f.slice(0, -".json".length);
      if (!f.endsWith(".json") || !/^\d{4}-\d{2}-\d{2}$/.test(base)) {
        problems.push(`${dir.name}/${f}: unexpected file`);
      } else if (!isManifest && !files.includes(`${base}.manifest.json`)) {
        problems.push(`${dir.name}/${f}: data file without a manifest`);
      }
    }
    for (const m of manifests) {
      const version = m.slice(0, -".manifest.json".length);
      const label = `${dir.name}/${version}`;
      const dataPath = path.join(dirPath, `${version}.json`);
      if (!fs.existsSync(dataPath)) {
        problems.push(`${label}: data file is missing`);
        continue;
      }
      let manifest;
      try {
        manifest = JSON.parse(fs.readFileSync(path.join(dirPath, m), "utf8"));
      } catch {
        problems.push(`${label}: manifest is not valid JSON`);
        continue;
      }
      if (manifest.id !== dir.name)
        problems.push(`${label}: manifest id differs from the folder`);
      if (manifest.version !== version)
        problems.push(`${label}: manifest version differs from the file name`);
      const errors = validateDataset({
        manifest,
        dataText: fs.readFileSync(dataPath, "utf8"),
        mapping,
      });
      problems.push(...errors.map((e) => `${label}: ${e}`));
      checked.push(label);
    }
  }
  return { ok: problems.length === 0, problems, checked };
}

// ------------------------------------------------------------------ fetch --

export async function downloadText(url, fetchFn = fetch) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.hostname !== API_HOST) {
    throw new Error(`Refusing to download from ${parsed.origin}`);
  }
  const res = await fetchFn(url, { redirect: "error" });
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_DOWNLOAD_BYTES) throw new Error("Download is too large");
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_DOWNLOAD_BYTES) {
      await reader.cancel();
      throw new Error("Download is too large");
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Buffer.concat(chunks),
  );
}

export function assertSafeSegment(value, pattern, what) {
  if (!pattern.test(value)) throw new Error(`Unsafe ${what}: ${value}`);
}

/**
 * Write a new snapshot. Never overwrites: a refresh is a new version file and
 * an existing version stays as it was released.
 */
export function writeSnapshot({ root, id, version, dataText, manifest }) {
  assertSafeSegment(id, /^[a-z0-9-]+$/, "dataset id");
  assertSafeSegment(version, /^\d{4}-\d{2}-\d{2}$/, "version");
  const dir = path.resolve(root, id);
  if (path.relative(path.resolve(root), dir).startsWith("..")) {
    throw new Error("Refusing to write outside the data directory");
  }
  fs.mkdirSync(dir, { recursive: true });
  const dataPath = path.join(dir, `${version}.json`);
  const manifestPath = path.join(dir, `${version}.manifest.json`);
  if (fs.existsSync(dataPath) || fs.existsSync(manifestPath)) {
    throw new Error(
      `Version ${version} already exists; snapshots are immutable (use a later date)`,
    );
  }
  fs.writeFileSync(dataPath, dataText, { flag: "wx" });
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {
    flag: "wx",
  });
  return { dataPath, manifestPath };
}

export async function runFetch({
  root,
  mapping,
  retrievedOn,
  fetchFn,
  log,
  datasetId = DATASET_ID,
}) {
  if (!DATASET_IDS.includes(datasetId)) {
    throw new Error(`Unknown dataset ${datasetId}`);
  }
  const isRate = datasetId === RATE_DATASET_ID;
  const window = windowFor(retrievedOn);
  const obsText = await downloadText(
    isRate ? rateUrl(window.from, window.to) : dataUrl(window.from, window.to),
    fetchFn,
  );
  const namesText = await downloadText(namesUrl(), fetchFn);
  const names = parseCountryNames(namesText);
  const { countries, excluded } = isRate
    ? selectRateCountries({
        observations: parseRateObservations(obsText, window),
        names,
      })
    : selectCountries({
        observations: parseObservations(obsText, window),
        names,
        tolerance: mapping.tolerance,
      });
  if (countries.length === 0) throw new Error("No usable countries found");
  const dataText = serializeSnapshot(countries);
  const manifest = isRate
    ? buildRateManifest({ retrievedOn, dataText, countries, excluded })
    : buildManifest({ retrievedOn, dataText, countries, excluded, mapping });
  const errors = validateDataset({ manifest, dataText, mapping });
  if (errors.length > 0) {
    throw new Error(`Built snapshot failed validation:\n${errors.join("\n")}`);
  }
  const written = writeSnapshot({
    root,
    id: datasetId,
    version: retrievedOn,
    dataText,
    manifest,
  });
  log(`Wrote ${written.dataPath}`);
  log(`Wrote ${written.manifestPath}`);
  log(
    `${countries.length} countries, ${excluded.length} excluded, window ${window.from}-${window.to}, ${manifest.checksum}`,
  );
  return { countries, excluded, manifest };
}
