// Input schemas shared by server actions, route handlers and services. Never trust client input:
// everything entering the server is parsed here first.
import { z } from "zod";
import { CONTEST_NAME_MAX, GROUP_NAME_MAX, MAX_PARLAY_LEGS, MAX_SGP_LEGS, MAX_TEASER_LEGS, MIN_SGP_LEGS, MIN_TEASER_LEGS, RR_MAX_SELECTIONS, RR_MIN_SELECTIONS, POOL_NAME_MAX, PROP_ENTRY_MAX, REACTION_KINDS, REACTION_TARGETS, TAIL_MODES } from "@alg/core";
import { DISPLAY_NAME_HELP, DISPLAY_NAME_RE } from "./validation";

/** Opaque ids (events, markets, selections, bets, groups). Provider ids are not always UUIDs. */
export const idSchema = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/, "Invalid id.");

/** Group invite codes are short lowercase alphanumerics; accept a little slack, normalised to lowercase. */
export const inviteCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9]+$/, "Invalid invite code.")
  .transform((s) => s.toLowerCase());

const MAX_STAKE_INPUT = 1_000_000_000; // sanity cap; the real limit is the wallet balance

export const slipLegSchema = z.object({
  selectionId: idSchema,
  eventId: idSchema,
  americanOdds: z.number().int().min(-100_000).max(100_000),
  line: z.number().finite().min(-1000).max(1000).nullable(),
});

export const slipSchema = z.object({
  stake: z.number().int().min(1).max(MAX_STAKE_INPUT),
  legs: z.array(slipLegSchema).min(1).max(MAX_PARLAY_LEGS),
});

/** Betting from a contest wallet: same slip plus the contest id (omitted/null = season wallet). */
export const tailModeSchema = z.enum(TAIL_MODES as unknown as [string, ...string[]]) as z.ZodType<"tail" | "fade">;

/** Optionally marks the slip as a tail / fade of another bet: both fields or neither (the server re-verifies). */
export const placeBetSchema = slipSchema
  .extend({ contestId: idSchema.nullish(), tailedFromBetId: idSchema.nullish(), tailMode: tailModeSchema.nullish() })
  .refine((v) => (v.tailedFromBetId == null) === (v.tailMode == null), { message: "Invalid bet slip." });

export const tailRequestSchema = z.object({ betId: idSchema, mode: tailModeSchema });

export const reactionSchema = z.object({
  targetType: z.enum(REACTION_TARGETS as unknown as [string, ...string[]]) as z.ZodType<"activity" | "bet">,
  targetId: idSchema,
  kind: z.enum(REACTION_KINDS as unknown as [string, ...string[]]) as z.ZodType<(typeof REACTION_KINDS)[number]>,
});

export const seasonIdSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Invalid season.");

/** Opaque feed cursor from a previous page; malformed values are treated as "first page" by the caller. */
export const feedCursorSchema = z.string().max(200).optional();

export const windowPresetSchema = z.enum(["tonight", "weekend", "week"], { error: "Pick a time window." });
export const leagueFilterSchema = z.enum(["all", "NBA", "NFL"], { error: "Pick a league." });

/** Challenge form: blank opponent = open challenge anyone can accept. */
export const challengeSchema = z.object({
  opponent: z
    .string()
    .trim()
    .max(40)
    .transform((s) => (s === "" ? undefined : s))
    .pipe(z.string().regex(DISPLAY_NAME_RE, `Display name: ${DISPLAY_NAME_HELP}`).optional()),
  window: windowPresetSchema,
  league: leagueFilterSchema,
});

export const contestNameSchema = z.string().trim().min(1, "Enter a tournament name.").max(CONTEST_NAME_MAX, `Names are at most ${CONTEST_NAME_MAX} characters.`);

export const groupTournamentSchema = z.object({
  groupId: idSchema,
  name: contestNameSchema,
  window: windowPresetSchema,
  league: leagueFilterSchema,
});

export const displayNameSchema = z.string().trim().regex(DISPLAY_NAME_RE, `Display name: ${DISPLAY_NAME_HELP}`);

export const signUpSchema = z.object({
  displayName: displayNameSchema,
  email: z.string().trim().min(1, "Enter your email address.").max(254).pipe(z.email("Enter a valid email address.")),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128, "Password is too long (128 max)."),
  age: z.literal("on", { error: "You must confirm you are 18 or older." }),
  invite: inviteCodeSchema.optional(),
  betaCode: z.string().trim().max(40).optional(),
});

export const signInSchema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(128),
});

export const groupNameSchema = z.string().trim().min(1, "Enter a group name.").max(GROUP_NAME_MAX, `Group names are at most ${GROUP_NAME_MAX} characters.`);

export const formString = (fd: FormData, key: string): string | undefined => {
  const v = fd.get(key);
  return typeof v === "string" ? v : undefined;
};

export function firstIssue(e: z.ZodError): string {
  return e.issues[0]?.message ?? "Invalid input.";
}

// --- Pools (ADR 0006) ---

export const roundKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid round.");
export const pickSideSchema = z.enum(["home", "away"], { error: "Pick a team." });

export const survivorPickSchema = z.object({ poolId: idSchema, eventId: idSchema, side: pickSideSchema });

export const pickemSaveSchema = z.object({
  poolId: idSchema,
  roundKey: roundKeySchema,
  picks: z
    .array(
      z.object({
        eventId: idSchema,
        side: pickSideSchema,
        confidence: z.number().int().min(1).max(64).nullish(),
      }),
    )
    .max(64),
});

export const propSaveSchema = z.object({
  poolId: idSchema,
  roundKey: roundKeySchema,
  selectionIds: z.array(idSchema).max(PROP_ENTRY_MAX, `An entry can have at most ${PROP_ENTRY_MAX} picks.`),
});

export const groupPoolSchema = z.object({
  groupId: idSchema,
  name: z.string().trim().min(1, "Enter a pool name.").max(POOL_NAME_MAX, `Names are at most ${POOL_NAME_MAX} characters.`),
  kind: z.enum(["survivor", "pickem", "prop_pickem"], { error: "Pick a pool type." }),
  league: z.enum(["NFL", "NBA"], { error: "Pick a league." }),
  window: z.enum(["week", "month"], { error: "Pick a duration." }),
  confidence: z.boolean(),
});

// --- Advanced bet types (ADR 0008) ---

const stakeSchema = z.number().int().min(1).max(MAX_STAKE_INPUT);

/** Same-game parlay: 2 to 6 legs on one game. Price is computed by the server. */
export const sgpSlipSchema = z.object({
  stake: stakeSchema,
  legs: z.array(slipLegSchema).min(MIN_SGP_LEGS).max(MAX_SGP_LEGS),
  contestId: idSchema.nullish(),
});

/** Teaser: 2 to 6 spread/total legs, sent at their CURRENT (untouched) line and odds; the server moves the line. */
export const teaserSlipSchema = z.object({
  stake: stakeSchema,
  legs: z.array(slipLegSchema).min(MIN_TEASER_LEGS).max(MAX_TEASER_LEGS),
  contestId: idSchema.nullish(),
});

/** Round robin: N selections played as every k-leg parlay, `stakePerBet` coins on each parlay. */
export const roundRobinSchema = z.object({
  stakePerBet: stakeSchema,
  legsPerParlay: z.number().int().min(2).max(RR_MAX_SELECTIONS - 1),
  legs: z.array(slipLegSchema).min(RR_MIN_SELECTIONS).max(RR_MAX_SELECTIONS),
  contestId: idSchema.nullish(),
});

/** Live bet: one in-play leg at the quoted price; `quotedAt` is when the client's quote was issued (ms epoch). */
export const liveSlipSchema = z.object({
  stake: stakeSchema,
  legs: z.array(slipLegSchema).length(1),
  quotedAt: z.number().int().min(0).max(8_640_000_000_000_000),
  contestId: idSchema.nullish(),
});

export const futureBetSchema = z.object({
  selectionId: idSchema,
  americanOdds: z.number().int().min(-100_000).max(100_000),
  stake: stakeSchema,
});

/** `expectedValue` (optional): the value the player saw; the close is refused if the value has moved. */
export const closeBetSchema = z.object({
  betId: idSchema,
  expectedValue: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullish(),
});

// --- Brackets and leagues (ADR 0009) ---------------------------------------------------------
const competitionNameSchema = z.string().trim().min(1, "Enter a name.").max(CONTEST_NAME_MAX, `Names are at most ${CONTEST_NAME_MAX} characters.`);

export const bracketCreateSchema = z.object({
  /** Blank = invite-link bracket. */
  groupId: z
    .string()
    .trim()
    .transform((s) => (s === "" ? undefined : s))
    .pipe(idSchema.optional()),
  name: competitionNameSchema,
  league: z.enum(["NBA", "NFL"], { error: "Pick a league." }),
  size: z.coerce.number().pipe(z.union([z.literal(4), z.literal(8), z.literal(16)], { error: "Pick 4, 8 or 16 players." })),
  start: z.string().max(40).pipe(z.coerce.date({ error: "Pick a start date." })),
});

export const leagueCreateSchema = z.object({
  groupId: idSchema,
  name: competitionNameSchema,
  month: seasonIdSchema,
  league: leagueFilterSchema,
});
