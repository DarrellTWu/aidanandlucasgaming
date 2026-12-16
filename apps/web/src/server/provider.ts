import { SimulatedOddsProvider, type OddsProvider } from "@alg/odds";

const g = globalThis as unknown as { __algProvider?: OddsProvider };

export function getProvider(): OddsProvider {
  return (g.__algProvider ??= new SimulatedOddsProvider({ seed: process.env.ODDS_SEED ?? "alpha" }));
}
