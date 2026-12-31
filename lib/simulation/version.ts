// Versions stamped on every simulation result so a saved run can be
// reproduced later (spec 0025). Rule (see docs/simulation/README.md): any
// change to a formula, a default or a range bumps these and adds or updates a
// regression case in tests/simulation/fixtures/.
//
// The dataset versions a result used are part of the result itself (see
// dataset-version.ts), not a constant.
export const MODEL_VERSION = "0.2.0";
export const REGISTRY_VERSION = "2";
