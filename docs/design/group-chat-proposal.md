# Group chat: proposal

_Status: **proposal for owner review** (2026-12-18). Nothing built. Research basis: `research/engagement-tactics.md` (friend leagues and group chat are the strongest retention levers; Sleeper is about 90% viral, with chat at its centre)._

## Why
Groups exist today (invites, group boards, group tournaments, leagues), but there is nowhere to talk. Players trash-talk in an outside group chat that we don't see, can't enrich with bets, and that doesn't pull anyone back into the app. Bringing the chat in-app turns every settled bet into a conversation starter.

## Scope (v1)
| Piece | Detail |
|---|---|
| Where | A **Chat** tab on each group page; unread dot on Social in the nav |
| Messages | Text (500 chars), emoji reactions, replies (one level) |
| **Bet cards in chat** | "Share to group" from the slip or a settled bet posts a rich card (legs, odds, payout, WON/LOST). One tap: **Tail** (uses the existing tail rules) |
| System posts | Auto-posts for group events: a member hits a 4+ leg parlay, a duel result between members, weekly group board winner, someone levels up to a milestone, a new member joins. Each type can be muted per group |
| Live-ish | Polling every 5–10 s while the tab is open (simple; no websocket infrastructure). Upgrade to SSE later |
| Notifications | In-app + push (from the push work) for @mentions and replies only by default. Each group has a "Notify on every message" toggle, off by default |

## Moderation (required before public launch)
- **Report** a message; **group owner** can delete messages and **remove** members. This needs kick/ban, which groups don't have today (social-and-progression.md: "No kick or ban"), and **invite code rotation**.
- **Filters:** a slur/profanity list, link blocking for new accounts (under level 5, or under 24 h old), and rate limits (e.g. 10 messages per 30 s).
- **Global moderation:** an admin view of reported messages, and a per-user mute (shadow) that platform admins can apply.
- **Age:** all users attest 18+. The minimum here is reactive moderation plus filters. Proactive AI moderation (e.g. a classifier on each message) is optional, and would mean sending message text to a model provider; it needs owner sign-off and a privacy note.
- **Data retention:** keep messages 12 months (tunable); deleting your account deletes your messages.

## XP / metagame tie-ins (ADR 0011: XP only, never coins)
- Daily mission templates: "Share a bet to your group", "Reply in group chat".
- Achievement: "Group Hype" (10 reactions on one shared bet), "Commissioner" (run a group league to the end).
- Nothing pays for message volume (to avoid spam farming).

## Build estimate
About 2–3 agent-days: schema (messages, reactions, read cursors, moderation), API with rate limits, UI, system posts hooked to existing feed events, moderation tools, tests. Kick/ban and code rotation are a prerequisite (about half a day).

## Open questions for the owner
1. Build chat now, or keep trash talk external (Discord/iMessage) and only add the "share bet to group" cards?
2. Moderation level for v1: reactive (report + owner tools + filters), or also AI pre-screening?
3. Should public groups (team fan clubs, creator groups) exist? They raise the moderation bar substantially.
