// Versions stamped on every simulation result so a saved run can be
// reproduced later (spec 0025). Rule (see docs/simulation/README.md): any
// change to a formula, a default or a range bumps these and adds or updates a
// regression case in tests/simulation/fixtures/.
export const MODEL_VERSION = "0.1.0";
export const REGISTRY_VERSION = "1";
// Version of the external datasets a result was calculated with. v0.1 uses no
// datasets; a stored scenario records this value so it can be reproduced.
export const DATASET_VERSION = "none";
