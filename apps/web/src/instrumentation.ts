// Runs once when a server instance starts. Fails fast on configuration that must never reach production.
import { resolveOddsSeed } from "./server/odds-seed";

export function register(): void {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  resolveOddsSeed(); // throws in production when ODDS_SEED is missing, publicly known or too short
}
