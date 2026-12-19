import { SimulatedOddsProvider, type OddsProvider } from "@alg/odds";
import { resolveOddsSeed } from "./odds-seed";

const g = globalThis as unknown as { __algProvider?: OddsProvider };

/** The odds provider. Throws in production when ODDS_SEED is missing, public or short (see odds-seed.ts). */
export function getProvider(): OddsProvider {
  return (g.__algProvider ??= new SimulatedOddsProvider({ seed: resolveOddsSeed() }));
}
