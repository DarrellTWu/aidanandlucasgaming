# ADR 0003 — Odds source

**Decision (MVP):** All odds flow through an `OddsProvider` interface. We ship a deterministic **SimulatedOddsProvider** that generates realistic fictional fixtures, prices them (with vig), and later produces results. This makes the product fully playable and testable now.

**Next:** add a real provider (candidate: The Odds API — cheap, broad coverage; results via its scores endpoint) behind the same interface once the owner approves the spend/licence and provides an API key. Licensing for public redistribution of odds must be checked before launch.

**Why not in-house market-making or P2P now:** both are bigger product bets; revisit with prediction-market expansion.
