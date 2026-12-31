#!/usr/bin/env node
// Simulation datasets (specs 0029, 0030).
//   node scripts/simulation-datasets.mjs fetch ilostat-employment-by-sector
//   node scripts/simulation-datasets.mjs fetch ilostat-employment-to-population
//   node scripts/simulation-datasets.mjs verify
// `fetch` downloads from ILOSTAT's public API and writes a NEW dated snapshot
// under data/simulation/; it never overwrites one. `verify` re-checks every
// bundled snapshot offline (checksum, schema, conservation, mapping).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DATASET_IDS,
  runFetch,
  verifyAll,
} from "./lib/simulation-datasets.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.join(repo, "data", "simulation");
const mapping = JSON.parse(
  fs.readFileSync(
    path.join(repo, "lib", "simulation", "datasets", "isic-mapping.json"),
    "utf8",
  ),
);

const [command, target] = process.argv.slice(2);

if (command === "verify" && target === undefined) {
  const result = verifyAll({ root, mapping });
  if (result.ok) {
    console.log(`OK: ${result.checked.join(", ")}`);
  } else {
    console.error(result.problems.map((p) => `FAIL ${p}`).join("\n"));
    process.exit(1);
  }
} else if (command === "fetch" && DATASET_IDS.includes(target)) {
  const retrievedOn = new Date().toISOString().slice(0, 10);
  try {
    await runFetch({
      root,
      mapping,
      datasetId: target,
      retrievedOn,
      fetchFn: fetch,
      log: console.log,
    });
  } catch (error) {
    console.error(`FAIL ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
} else {
  console.error(
    `Usage: simulation-datasets.mjs verify | fetch <${DATASET_IDS.join("|")}>`,
  );
  process.exit(2);
}
