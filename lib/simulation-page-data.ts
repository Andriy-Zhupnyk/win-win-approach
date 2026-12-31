import { isDatabaseError, logDatabaseError } from "@/lib/database-error";
import {
  getSharedScenario,
  listMyScenarios,
  type ScenarioSummary,
  type SharedScenario,
} from "@/lib/simulation-scenarios";

// The Simulation page's data (spec 0028). The simulator itself needs no
// database, so a failing scenario query must only switch the saving features
// off, never take the page down. Only database errors are absorbed; anything
// else is a bug and propagates.

export type SimulationPageData = {
  scenarios: ScenarioSummary[];
  sharedScenario: SharedScenario | null;
  scenariosUnavailable: boolean;
  sharedUnavailable: boolean;
};

async function attempt<T>(
  context: string,
  query: () => Promise<T>,
): Promise<{ value: T; unavailable: false } | { unavailable: true }> {
  try {
    return { value: await query(), unavailable: false };
  } catch (error) {
    if (!isDatabaseError(error)) throw error;
    logDatabaseError(context, error);
    return { unavailable: true };
  }
}

export async function loadSimulationPageData({
  userId,
  sharedToken,
}: {
  userId: string | null;
  sharedToken: string;
}): Promise<SimulationPageData> {
  const [mine, shared] = await Promise.all([
    userId
      ? attempt("simulation scenarios", () => listMyScenarios(userId))
      : { value: [] as ScenarioSummary[], unavailable: false as const },
    sharedToken
      ? attempt("simulation shared scenario", () =>
          getSharedScenario(sharedToken),
        )
      : { value: null, unavailable: false as const },
  ]);
  return {
    scenarios: mine.unavailable ? [] : mine.value,
    sharedScenario: shared.unavailable ? null : shared.value,
    scenariosUnavailable: mine.unavailable,
    sharedUnavailable: shared.unavailable,
  };
}
