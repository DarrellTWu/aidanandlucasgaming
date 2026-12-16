import { americanToDecimal } from "./odds";
import { MAX_SGP_LEGS, MIN_SGP_LEGS } from "./tuning";
import {
  MAX_PARLAY_LEGS,
  MIN_STAKE,
  type BetLegInput,
  type Market,
  type Selection,
  type SportEvent,
} from "./types";

export function parlayDecimalOdds(legs: { americanOdds: number }[]): number {
  return legs.reduce((p, l) => p * americanToDecimal(l.americanOdds), 1);
}

/** Total return including stake, rounded down. Uncapped. */
export function potentialPayout(stake: number, legs: { americanOdds: number }[]): number {
  return Math.floor(stake * parlayDecimalOdds(legs));
}

export type SlipError =
  | { code: "stake_not_integer"; message: string }
  | { code: "stake_too_low"; message: string; min: number }
  | { code: "insufficient_balance"; message: string }
  | { code: "no_legs"; message: string }
  | { code: "too_many_legs"; message: string; max: number }
  | { code: "duplicate_event"; message: string; eventId: string }
  | { code: "too_few_legs"; message: string; min: number }
  | { code: "sgp_multiple_events"; message: string }
  | { code: "duplicate_selection"; message: string }
  | { code: "contradictory_legs"; message: string }
  | { code: "redundant_legs"; message: string }
  | { code: "unknown_player_team"; message: string }
  | { code: "price_too_short"; message: string }
  | { code: "teaser_invalid"; message: string }
  | { code: "round_robin_invalid"; message: string }
  | { code: "quote_stale"; message: string }
  | { code: "not_live"; message: string }
  | { code: "event_not_found"; message: string; eventId: string }
  | { code: "event_started"; message: string; eventId: string }
  | { code: "market_unavailable"; message: string; selectionId: string }
  | { code: "selection_not_found"; message: string; selectionId: string }
  | {
      code: "odds_changed";
      message: string;
      selectionId: string;
      currentOdds: number;
      currentLine: number | null;
    }
  | {
      code: "line_changed";
      message: string;
      selectionId: string;
      currentOdds: number;
      currentLine: number | null;
    };

export type SlipValidation = { ok: true } | { ok: false; errors: SlipError[] };

export interface SlipInput {
  /** "sgp": legs may share an event (all of them must; checked by the SGP rules); default "standard" */
  mode?: "standard" | "sgp";
  /** In-play bet: every event must be live (not scheduled); the board's stored prices are not used for the price check. */
  live?: boolean;
  stake: number;
  balance: number;
  legs: BetLegInput[];
  now: Date;
  events: Map<string, SportEvent>;
  /**
   * Markets keyed by market id. A leg's selection is found by searching every
   * market's `selections` for the leg's selectionId (legs carry no marketId).
   */
  markets: Map<string, Market>;
}

export function validateSlip(input: SlipInput): SlipValidation {
  const { stake, balance, legs, now, events, markets } = input;
  const sgp = input.mode === "sgp";
  const maxLegs = sgp ? MAX_SGP_LEGS : MAX_PARLAY_LEGS;
  const errors: SlipError[] = [];

  if (!Number.isInteger(stake)) {
    errors.push({ code: "stake_not_integer", message: "Stake must be a whole number of coins." });
  } else {
    if (stake < MIN_STAKE)
      errors.push({ code: "stake_too_low", message: `Minimum stake is ${MIN_STAKE} coins.`, min: MIN_STAKE });
    if (stake > balance)
      errors.push({ code: "insufficient_balance", message: "Stake exceeds your balance." });
  }

  if (legs.length === 0) errors.push({ code: "no_legs", message: "Add at least one selection." });
  if (sgp && legs.length > 0 && legs.length < MIN_SGP_LEGS)
    errors.push({ code: "too_few_legs", message: `A same-game parlay needs at least ${MIN_SGP_LEGS} legs.`, min: MIN_SGP_LEGS });
  if (legs.length > maxLegs)
    errors.push({
      code: "too_many_legs",
      message: `A slip can have at most ${maxLegs} legs.`,
      max: maxLegs,
    });

  const selectionIndex = new Map<string, { selection: Selection; market: Market }>();
  for (const market of markets.values())
    for (const selection of market.selections) selectionIndex.set(selection.id, { selection, market });

  const seenEvents = new Set<string>();
  const dupReported = new Set<string>();
  const startedReported = new Set<string>();

  for (const leg of legs) {
    if (!sgp && seenEvents.has(leg.eventId)) {
      if (!dupReported.has(leg.eventId)) {
        dupReported.add(leg.eventId);
        errors.push({
          code: "duplicate_event",
          message: "Only one selection per event is allowed (no same-game parlays).",
          eventId: leg.eventId,
        });
      }
    }
    seenEvents.add(leg.eventId);

    const event = events.get(leg.eventId);
    if (!event) {
      errors.push({ code: "event_not_found", message: "Event not found.", eventId: leg.eventId });
    } else if (input.live) {
      if ((event.status !== "live" || event.startsAt.getTime() > now.getTime()) && !startedReported.has(leg.eventId)) {
        startedReported.add(leg.eventId);
        errors.push({ code: "not_live", message: `${event.awayTeam} @ ${event.homeTeam} is not in play.` });
      }
    } else if (
      (event.status !== "scheduled" || event.startsAt.getTime() <= now.getTime()) &&
      !startedReported.has(leg.eventId)
    ) {
      startedReported.add(leg.eventId);
      errors.push({
        code: "event_started",
        message: `${event.awayTeam} @ ${event.homeTeam} has already started.`,
        eventId: leg.eventId,
      });
    }

    const found = selectionIndex.get(leg.selectionId);
    if (!found) {
      errors.push({ code: "selection_not_found", message: "Selection not found.", selectionId: leg.selectionId });
      continue;
    }
    const { selection, market } = found;
    if (market.status !== "open") {
      errors.push({ code: "market_unavailable", message: "Market is not open for betting.", selectionId: leg.selectionId });
      continue;
    }
    const current = { selectionId: leg.selectionId, currentOdds: selection.americanOdds, currentLine: selection.line };
    if (selection.line !== leg.line)
      errors.push({ code: "line_changed", message: "The line has changed.", ...current });
    if (selection.americanOdds !== leg.americanOdds)
      errors.push({ code: "odds_changed", message: "The odds have changed.", ...current });
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
