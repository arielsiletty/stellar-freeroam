# Stellar Freeroam

A browser 3D low-poly open-world game where the city mirrors the Stellar
testnet. Every meaningful action (creating a wallet, sending coins, deploying a
contract) is a real testnet transaction. Learning happens by doing.

> **Testnet only.** Stellar Freeroam talks exclusively to the Stellar Testnet
> (SDF Testnet RPC, Horizon Testnet, Friendbot). There are no mainnet code paths,
> no mainnet funds, and no Freighter wallet integration in the MVP. Never send
> mainnet keys or funds to this app.

## Gameplay

- Explore the city of Kota Pertama across seven districts: Wallet Home, Friendbot
  Fountain, Ledger Tower, Post Office & Fee Booth, Contract Workshop & Contract
  Park, Observatory and the Soroswap market gate. The gate lets you preview a
  router quote and swap testnet XLM for testnet USDC.
- Walk, run and jump in third-person over an orbit camera that stays behind the
  player. Press **F** to fly, using **Space** to rise and **Shift** to descend;
  press **R** while grounded to mount and dismount a horse that moves faster and
  animates its own gallop.
- Interact with buildings and guide signposts to fund the wallet, send payments,
  swap testnet XLM→USDC on Soroswap, deploy and invoke Soroban contracts from
  verified templates, inspect history and unlock badges across mission chapters
  0–5. Every action shows a preview, cost
  and balance change before it runs.
- A minimal HUD keeps the world in view: a compass strip, current district and
  discovery count, travel-mode key hints, active mission guidance, minimap,
  interaction prompt and event notifications.
- The interface is **English-only** and uses calm serif typography over translucent
  panels, with a high-contrast theme, reduced-motion support, 100/125/150% text
  sizes and remappable controls in Settings.

## Controls

| Action | Default key |
| --- | --- |
| Move | `W` `A` `S` `D` |
| Orbit camera | Mouse |
| Jump / ascend while flying | `Space` |
| Run / descend while flying | `Shift` |
| Interact | `E` |
| Fly / stop flying | `F` |
| Mount / dismount horse | `R` |
| Journal | `J` |
| Map | `M` |
| Pause / back | `Esc` |

All keyboard actions can be remapped in Settings. Gamepads are also supported.

## Stack

- [Vite](https://vite.dev) + [TypeScript](https://www.typescriptlang.org) (strict, no `any`)
- [Preact](https://preactjs.com) + [`@preact/signals`](https://preactjs.com/guide/v10/signals/)
- [Three.js](https://threejs.org) for rendering (WebGL2)
- [Rapier](https://rapier.rs) for physics/collision (lazy-loaded chunk)
- [`@stellar/stellar-sdk`](https://stellar.github.io/js-stellar-sdk/) (lazily imported; testnet only)
- [Vitest](https://vitest.dev) + jsdom for unit tests
- [`@playwright/test`](https://playwright.dev) (headless Chromium) for E2E
- [ESLint](https://eslint.org) flat config with `typescript-eslint`
- Soroban contracts in Rust (`contracts/` workspace) with `soroban-sdk`

## Requirements

- Node.js `>= 22.12.0`
- npm (workspaces)
- For E2E: Playwright Chromium (`npx playwright install chromium`; use
  `--with-deps chromium` on Linux CI)
- For the optional demo video capture: `ffmpeg` and Playwright Chromium
- For contract work / live smoke: Rust + Stellar CLI (CI installs
  `stellar-cli 30.1.0`)

## How to run

```bash
npm install
npm run dev
```

The dev server listens on <http://localhost:5173>. The title screen opens onto
the low-poly city; start an adventure to create a character and enter the
third-person open world.

Production build and preview:

```bash
npm run build
npm run preview
```

`npm run preview` serves the built app on <http://localhost:4173>.

### Stellar backend modes

- **Mock (default):** `MockStellarService` simulates testnet latency, failures,
  ledgers and contract state deterministically with no network access. All
  automated tests and the demo capture use mock mode.
- **Live testnet:** build or run with `VITE_STELLAR_MODE=live` (for example
  `VITE_STELLAR_MODE=live npm run build`). The live service imports
  `@stellar/stellar-sdk` lazily after the world renders and talks only to SDF
  testnet RPC, Horizon Testnet and Friendbot. No API keys, env files or secrets
  are required; if the live SDK fails to load it falls back to the mock with a
  console warning.
- **Live smoke (opt-in, not in CI):** `STELLAR_LIVE_SMOKE=1 node
  apps/web/scripts/smoke-testnet.ts` creates/funds a testnet account, checks
  payment and deploys/invokes the contract templates. Without the env var or
  `--live` it prints usage and exits without touching the network. If your
  environment sets an HTTP proxy, unset `HTTP(S)_PROXY`/`ALL_PROXY` for direct
  testnet access.

The local testnet wallet generates a keypair in the browser and persists it under
`localStorage` key `stellar-freeroam.wallet.v1`. The secret is only used locally
to sign testnet transactions and is never transmitted to a game server. Never use
real keys or enter personal data; all contract data on testnet is public.

## Scripts

Run from the repository root:

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite dev server (mock Stellar service by default) |
| `npm run build` | Typecheck and produce the production build |
| `npm run preview` | Preview the production build on port 4173 |
| `npm run typecheck` | `tsc --noEmit` across the workspace |
| `npm run lint` | ESLint across the repository |
| `npm run content:lint` | Validate player-facing content catalogs and ID/EN parity |
| `npm run perf:budget` | Check performance budgets, quality tiers, fallback and audio budget |
| `npm run test` | Run Vitest unit tests once |
| `npm run test:watch` | Run unit tests in watch mode |
| `npm run test:e2e` | Run headless Playwright E2E against the production preview build (mock only) |
| `npm run test:contracts` | Run Soroban contract tests with Cargo |
| `npm run contracts:build` | Build the Soroban WASM artifacts into `apps/web/public/contracts/` |
| `npm run contracts:verify` | Verify manifest shape, WASM hashes/sizes and source previews |
| `node scripts/record-demo.mjs` | Capture the automated demo screenshots and assemble the silent and narrated MP4s (needs ffmpeg) |

## Deployment (GitHub Pages)

The `Deploy to GitHub Pages` workflow (`.github/workflows/deploy.yml`) runs on
pushes to `main` and publishes `apps/web/dist`. In the repository settings, open
**Pages**, set **Build and deployment → Source** to **GitHub Actions**, and keep
the default branch on `main`. The workflow builds with
`VITE_BASE_PATH=/<repository-name>/` for a project site; for a user/org site or
a custom domain, set `VITE_BASE_PATH: /` in the build step instead.

## Testing and quality gates

```bash
npm run typecheck
npm run lint
npm run content:lint
npm run perf:budget
npm run test
npm run build
npm run test:e2e
```

- **Unit tests:** 72 Vitest files, 820 passed (1 skipped) covering movement,
  camera, collision, stellar service/mock/live mapping, missions, actions,
  workshop validation/runtime, UI screens/accessibility/audio/quality, world
  budgets, perf scripts and content.
- **Content lint:** validates 640 locale keys each in `en.json`/`id.json`, 34 error
  keys each, 27 glossary terms, 6 missions, 6 badges and 19 learning cards (max 38
  words), plus no hard-coded player text in modules.
- **Performance gate:** `perf:budget` fails on triangles > 2,400,000, draw calls >
  400, materials > 40, p95 policy > 16.6 ms, fallback delay < 3 s, missing audio or
  audio > 3 MB (currently 10 files, 992 KB). Geometry assertion in
  `tests/world/budget.test.ts` and browser E2E assert the reference scene:
  2,200,506 visible scene triangles, 148 draw calls, 3 unique materials, 2 lights
  at 1280×720 Medium.
- **E2E (`tests/e2e/`):** 11 headless Chromium tests (~5–7 min, workers=1) run
  against `npm run build` + `npm run preview` in mock mode. Coverage:
  - `flow.spec.ts`: boot → onboarding → chapters 0–3 → deploy `counter` → invoke
    (36 s, zero page/console errors) and keyboard-only chapters 0–5 with all six
    badges (42 s);
  - `network.spec.ts`: offline screen/retry/continue offline + blocked action, slow
    RPC in-progress, timeout + hash + manual status check, connection reset + retry,
    simulated testnet reset offer;
  - `content.spec.ts`: content lint, EN/ID key parity/catalogs, rendered title and
    onboarding text with zero missing-key warnings;
  - `performance.spec.ts`: scene budgets and live Low/Medium/High tier switching
    plus 30 FPS fallback cue and Auto reset.
- **CI:** `.github/workflows/ci.yml` has `verify` (typecheck, content lint, lint,
  perf budget, unit tests, build), `contracts` (Cargo tests, WASM build, manifest
  hash verification) and `e2e` (Playwright Chromium install, headless mock E2E,
  report artifact on failure).
- **Live testnet smoke** is opt-in and separate from per-PR CI.

### E2E software-WebGL note

Headless CI has no GPU; Chromium renders through SwiftShader. Functional E2E
tests inject `installFastRenderer()` (see `tests/e2e/helpers.ts`) which replaces
only the final WebGL draw submission calls with no-ops. The full app, Three.js
scene graph, simulation, `renderer.info` counters, physics, DOM UI and mock
Stellar service still run, so budget and behaviour assertions remain meaningful.
Frame timings from SwiftShader are informational only; the 30 FPS fallback and
quality-tier transitions are still tested via live settings changes.

## Live testnet evidence

The following testnet-only transactions were recorded during live verification
(2026-12-24). Testnet state can be reset by the network at any time; these
hashes/IDs are historical evidence, not permanently live endpoints.

Wallet funding transaction: `5ccba8a3f45350c2b41e93dfa295a418bf5859751175c926cca89ad63ca78de6`
(Friendbot, 10,000 testnet XLM; a 1 XLM payment to game recipient
`GBDTU7...GQ6H` was also confirmed on Horizon testnet).

| Template | Contract ID | Deploy tx | Invoke tx | Readback |
| --- | --- | --- | --- | --- |
| Counter | `CB7WDHYQFQ5VAHTKA7XKGHS6262RKMPIKE5NBF2WFPUYLMACEQUIWHG7` | `52afb5507019930cf8b19cc5396cf9a5e76d74cfc42c07998db62433e9f06c44` | `23352917bd47f17882edd61e67299a7272c099a2ac8c719e1fea9c50e70ddaa9` | `1` |
| Lock Door | `CAMKD52GNHYRY7MJKTNRECM4QGWJ7FJY2WBGECMYGXEWBHFHYH4CRRH4` | `bf397efdcd8f46bfdff2aa700a63912d9af4d7a33dfcf60b3b5f16e5a547291b` | `345f7380a7fb9fa1e955e39ec6b63a77878157ccaeae81f4ccd4cc84753fca6d` | `true` |
| Message Board | `CBQKR3HM7FNHZM3UGOEA233BO2TE37NZFPHZRXL5PHM7JNH2T4ZKZTDU` | `227be60a24dac7e722af3403bc91eb01c02887bad69a44399bfc2df6101d8f8d` | `77cd9cc032d5841529a6e94fd8926418e4ac006740437f48d08587f54dc2bc45` | `Halo dari Contract Park!` |
| Ballot | `CBHV5IRRAIRJAXBJPFIINAXGUMQIHQK4GQSHHBNAVEKFRZ2YBQ4CF5OH` | `46ce056935186f42a8ea37fd55e77262600235c894fe3985f2ff16c894b82b36` | `cc3e685de675dd9f7719bb466882adc2a68d2a6bc387e8dfb4377133f6d3131a` | `1` |

The same live session completed chapters 0–3 on testnet (Friendbot funding, 1 XLM
payment, history detail expansion), proved reload persistence and collapsed
revisit cards, and recorded zero page errors.

## Assets and credits

In-game credits are loaded from `apps/web/public/content/credits.json` (About
screen). Full source/model hashes live in `apps/web/src/world/assets/manifest.json`.

- **Avramania Free Low-Poly Medieval Collection (CC0 1.0):** low-poly environment
  models baked into `apps/web/src/world/assets/city-models.json`; creator
  https://avramania.com/, source https://avramania.itch.io/free-collection.
  Baked, transformed runtime geometry only; source GLBs are not redistributed.
- **Poly Haven (CC0 1.0):** PBR textures and world prop models (grass, forest
  ground, mud, rock, wood, stone, water normals, boulders); https://polyhaven.com/.
- **Animated Deer by CDmir (CC0 1.0):** https://opengameart.org/content/old-deer-male
- **Animated Bird, Pigeon by dudecon (CC-BY-4.0):**
  https://sketchfab.com/3d-models/animated-bird-pigeon-797d27b68af3453e865149435df6aa30
  Attribution is required under CC-BY 4.0 and preserved here and in the in-game
  credits.
- **ez-tree by Daniel Greenheck (MIT):** procedural tree generator;
  https://github.com/dgreenheck/ez-tree
- **three.js authors (MIT):** WebGL renderer; https://threejs.org/
- **Synthesized audio (CC0 1.0):** original ambient loop (`ambient.ogg`, 150 s) and
  nine one-shots (`step`, `jump`, `land`, `interact`, `click`, `tx-submitted`,
  `success`, `fail`, `badge`) generated by `apps/web/scripts/generate-audio.py`
  with NumPy and encoded with ffmpeg. No third-party samples. ~992 KB total,
  within the 3 MB budget. Regenerate with `python3 apps/web/scripts/generate-audio.py`.
- Stellar, Soroban, SDF and ecosystem names are trademarks of their respective
  owners. This game is not affiliated with or endorsed by the Stellar Development
  Foundation.

## Repository layout

```
apps/web/            Vite + TypeScript browser app
  src/core/          loop, events, config, input, i18n, store, audio, quality
  src/world/         city, districts, procedural buildings, collision, physics
  src/player/        third-person controller, orbit camera, flight, horse mount
  src/stellar/       StellarService interface, wallet, live and mock services
  src/actions/       action orchestration for transactions and learnings
  src/missions/      mission engine, triggers, hints and chapter data
  src/workshop/      contract workshop templates and deployment flows
  src/ui/            HUD, screens, panels, design tokens and styles
  public/content/    English/Indonesian catalogs, missions, glossary, credits
  public/contracts/  Contract templates, WASM artifacts and source previews
  public/audio/      Synthesized ambient loop and SFX
  public/models/     Committed world/bird/deer models and textures
  tests/             Vitest unit tests
  scripts/           content lint, perf budget, contract verify, testnet smoke, audio gen
contracts/           Soroban template contracts (counter, lock-door, message-board, ballot)
scripts/             Automated demo capture/assembly (record-demo.mjs)
tests/e2e/           Headless Playwright E2E suite (mock mode)
docs/                Local-only planning/evidence (gitignored, not published)
```

## Content and localization

Player-facing text lives only in `apps/web/public/content/*.json`. The runtime UI
is English-only and ships no language switcher; Indonesian (`id.json`) and English
(`en.json`) catalogs are both complete with enforced key parity for tooling and
content lint, and error/glossary/mission/badge/card catalogs are validated in CI.
No player-visible strings are hard-coded in modules. Code, identifiers, comments
and documentation are written in English.

## Limitations and known constraints

- **Testnet only:** no mainnet, real-money features or Freighter wallet; testnet resets can
  erase accounts/contracts, in which case the game detects a missing account and
  offers a fresh adventure.
- **Language:** runtime UI is English-only. The original PRD envisioned a player
  language switch between Indonesian and English; the catalogs are kept in parity
  but the switch is not shipped in the MVP.
- **Screen readers and 3D:** all DOM UI has labels, focus management and
  reduced-motion/high-contrast/text-scale support, and the HUD exposes a
  screen-reader description of the 3D world, but the 3D scene itself is not
  navigable by screen reader. This is a known MVP limitation.
- **Performance measurement:** the repository/CI environment only has software
  WebGL (SwiftShader, ~1 FPS for the reference scene), so real-GPU p95 ≤ 16.6 ms at
  Medium on a reference laptop is **not verified here**. Hard polygon, draw-call,
  material, light, fallback-delay and audio budgets are enforced in CI/E2E, and a
  30 FPS fallback mode is implemented and tested; a real-GPU run remains a manual
  hardware check.
- **Bundle size:** production build emits a 6.9 MB main chunk (3.76 MB gzip), a
  lazy Rapier physics chunk (4.33 MB / 1.67 MB gzip) and a lazy live-SDK chunk
  (0.82 MB / 0.18 MB gzip); Vite warns that chunks exceed 900 kB. The app still
  boots to the title screen before the lazy network SDK loads.
- **Automated substitutes:** the 10-player human playtest was not run in this
  environment; the protocol is documented locally (not committed, as `docs/` is
  gitignored) and automated E2E + live testnet verification provide the evidence.
  The demo video was captured by `scripts/record-demo.mjs` in headless Chromium
  (software WebGL, Low tier) and assembled with ffmpeg; every slide is labeled as an
  automated capture, not a human playthrough. The video itself is generated
  locally under `docs/demo/` and is gitignored (the capture script is committed).
- **Gameplay scope:** the Soroswap market gate performs a testnet XLM→USDC router
  swap through the mock/live services, but it is not part of the mission chapters
  or shown in the demo; MVP contract deployment uses the four verified templates
  only; there is no free-form Rust compilation, multiplayer, chat, NFT or
  real-money economy.
- **Platform:** desktop browser target (keyboard + mouse + gamepad). Touch and
  mobile are best-effort bonus, not fully tested.
- **Network dependency of live mode:** live testnet calls can be blocked by a
  restrictive proxy environment; run CLI smoke with proxy env unset and Chromium
  with `--no-proxy-server`. Slow RPC, timeouts, connection resets, offline mode and
  testnet reset offers have dedicated UI handling and tests.

## License

MIT. See [LICENSE](LICENSE).
