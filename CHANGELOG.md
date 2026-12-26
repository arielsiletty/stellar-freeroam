# Changelog

All notable changes to Stellar Freeroam are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres
to [Semantic Versioning](https://semver.org/) for tagged releases.

## [v0.1.0-mvp] - 2026-12-25

First MVP release. Browser-based 3D low-poly open-world game built on Stellar Testnet.

### Added

- **Open world:** low-poly medieval city (Kota Pertama) built on Three.js/Rapier
  with seven districts (Wallet Home, Friendbot Fountain, Ledger Tower, Post Office
  & Fee Booth, Contract Workshop & Contract Park, Observatory, Soroswap Gate),
  terrain, sky, water, vegetation, creatures, deterministically baked buildings,
  contract buildings in the Contract Park and live district signs/labels.
- **Player:** third-person capsule controller, orbit camera with collision,
  coyote time/jump buffer, procedural avatar animation, flight (`F`), horse mount
  (`R`) and keyboard/gamepad input with remapping; procedural motion/tuning values
  in `core/config.ts`.
- **Stellar layer:** frozen `StellarService` interface, browser-local testnet
  wallet, deterministic `MockStellarService`, lazy live testnet service
  (`VITE_STELLAR_MODE=live`) with SDF testnet RPC/Horizon/Friendbot only, error
  mapping, transaction pipeline, account/wallet/ledger sync and testnet-reset offer.
- **Actions and missions:** preview → hold-to-confirm → status action flow for
  Friendbot funding, payments, swaps and contract operations; learning cards with
  audio ducking; chapters 0 to 5 and six badges with persistent progress, hints and
  guide markers; English and Indonesian content catalogs.
- **Contract workshop:** four verified Soroban templates (`counter`, `lock-door`,
  `message-board`, `ballot`), WASM upload/deploy/invoke/readback, typed validated
  parameter forms, source preview, cost/result panels and live contract buildings;
  Rust workspace with unit tests, WASM builds and manifest hash verification.
- **UI:** title, onboarding, HUD, pause, settings, journal, map, history, action
  panels, learning cards, workshop, glossary, about/credits, offline and
  testnet-reset screens; calm serif open-world presentation; keyboard, gamepad and
  pointer navigation.
- **Polish and accessibility:** Low/Medium/High quality tiers, adaptive pixel ratio,
  30 FPS fallback (Auto/60/30), gesture-gated synthesized ambient loop + nine SFX
  with three volume sliders and ducking, reduced motion, high-contrast theme
  (≥7:1), 100/125/150% text sizes, non-colour district cues, visual success/fail
  cues, focus management, screen-reader labels, photosensitivity limits, loading
  screen, offline grey city with disabled blockchain actions and retry.
- **QA and tooling:** Vitest suite (71 files, 818 passed, 1 skipped), CI
  (`verify`, `contracts`, `e2e`), content lint, performance budget, contract
  verify, headless Playwright E2E (11 tests on mock: full pointer/keyboard flows,
  network failure UX, content parity, performance/quality tiers), opt-in live
  testnet smoke script, automated demo capture (`scripts/record-demo.mjs`) and
  README/Licence.

### Fixed

- Workshop deploy/invoke wallet-default fields now fill when the wallet is created
  after the template manifest loads.
- `InputManager` no longer prevents default on UI shortcuts (`Esc`, `J`, `M`) or
  captures keys typed into editable controls.
- Live workshop preview and contract readback hardened for testnet RPC responses.
- Added the missing Contract Workshop screen styles (template shelf cards, form/
  preview/WASM/readback/source layout, responsive columns) after QA screenshots
  exposed unstyled overlapping controls.

### Security

- Content Security Policy active in `apps/web/index.html` (self plus SDF testnet
  RPC/Horizon/Friendbot only; no third-party scripts; `object-src 'none'`).
- Stellar Testnet code paths exclusively; mainnet support, Freighter integration, and committed secrets or environment files are out of scope.
- Transitive `axios` pinned to `1.23.0` via root override (fixes high/moderate
  advisories under `@stellar/stellar-sdk@17.5.0`); `npm audit --omit=dev` clean.

### Known limitations

- Real-GPU p95 ≤ 16.6 ms at Medium is not measured in the headless SwiftShader
  environment; hard geometry/draw-call/material/audio budgets and the 30 FPS
  fallback are enforced, and a real-GPU check remains manual.
- Runtime UI is English-only (ID/EN catalogs kept in parity for tooling/content
  lint); no in-game language switch.
- The 3D world is not screen-reader navigable; DOM UI is labelled and the HUD
  includes a screen-reader world description.
- 10-player human playtest and human-narrated demo were not run; documented
  substitutes (automated E2E + live testnet evidence, automated demo capture) and
  the playtest protocol are recorded locally in `docs/`.
- Production bundle exceeds Vite's 900 kB chunk warning (main ~6.9 MB / 3.76 MB
  gzip; lazy Rapier and live-SDK chunks).
- Soroswap swap is available from the world gate but not part of mission chapters;
  contract templates only; free-form Rust compilation, multiplayer, and production-network features are outside the MVP.

### Live testnet evidence

Contract IDs and transaction hashes for all four templates, plus the Friendbot
funding transaction, are listed in [README.md](README.md#live-testnet-evidence).
Testnet state may reset; hashes are historical evidence.
