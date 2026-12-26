# Stellar Freeroam

A browser-based 3D low-poly open-world game built on Stellar Testnet. Explore the
city of Kota Pertama, complete guided missions, and learn Stellar by creating a
wallet, sending testnet XLM, swapping on Soroswap, and deploying Soroban smart
contracts directly from the browser.

> **Network scope:** Stellar Freeroam is configured for Stellar Testnet and uses
> SDF Testnet RPC, Horizon Testnet, and Friendbot. Mainnet support and external
> browser wallet integrations are outside the MVP scope. Use only dedicated
> Stellar Testnet keys with this application.

## Screenshots

![Stellar Freeroam landing page](media/landing.webp)

| Character creation | Exploring Kota Pertama |
| --- | --- |
| ![Character creation screen with nickname and outfit options](media/onboarding.webp) | ![Third-person view of the player character in the city plaza](media/gameplay.webp) |

| Flight with the winged avatar | Contract Workshop |
| --- | --- |
| ![Player character gliding above the plaza with wings spread](media/flight.webp) | ![Contract Workshop with template shelf and deployment form](media/workshop.webp) |

![Deployment confirmation panel for the Counter contract template](media/deploy-preview.webp)

## Highlights

- **Sky-inspired landing page:** a scrollable presentation with a sticky header,
  hero artwork, platform availability badges, feature cards, highlights, gallery,
  community section, and the Stellar Freeroam brand logo throughout the game.
- **Rigged winged avatar:** a low-poly character with procedural feathered wings,
  flight animation, and configurable flight tuning for pitch, banking, flapping,
  and gliding.
- **Open-world exploration:** walk, run, jump, fly, or ride a horse across Kota
  Pertama and its seven districts: Wallet Home, Friendbot Fountain, Ledger Tower,
  Post Office & Fee Booth, Contract Workshop & Contract Park, Observatory, and
  the Soroswap market gate.
- **Real Stellar Testnet actions:** every meaningful action maps to a Stellar
  Testnet transaction, including wallet creation, Friendbot funding, payments,
  Soroswap quotes and swaps, and Soroban contract deployment, invocation, and
  readback.
- **Contract Workshop:** deploy and interact with four verified Soroban contract
  templates (`counter`, `lock-door`, `message-board`, and `ballot`) with typed
  parameter forms, source previews, cost estimates, and state readback.
- **Guided learning:** six mission chapters, six badges, interactive guide
  signposts, learning cards, a glossary, journal, minimap, and transaction history.
- **Accessible interface:** high-contrast theme, reduced-motion support,
  remappable keyboard controls, gamepad support, adjustable text size, quality
  tiers, adaptive pixel ratio, and a 30 FPS fallback mode.
- **Testable architecture:** a deterministic mock Stellar service powers tests
  and offline demos, while a lazily loaded live service connects to Stellar
  Testnet.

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

## Tech stack

- [Vite](https://vite.dev) + [TypeScript](https://www.typescriptlang.org) (strict, no `any`)
- [Preact](https://preactjs.com) + [`@preact/signals`](https://preactjs.com/guide/v10/signals/)
- [Three.js](https://threejs.org) for WebGL2 rendering
- [Rapier](https://rapier.rs) for physics and collision (lazy-loaded chunk)
- [`@stellar/stellar-sdk`](https://stellar.github.io/js-stellar-sdk/) (lazily imported for Stellar Testnet)
- [Vitest](https://vitest.dev) + jsdom for unit tests
- [`@playwright/test`](https://playwright.dev) (headless Chromium) for end-to-end tests
- [ESLint](https://eslint.org) flat config with `typescript-eslint`
- Soroban contracts in Rust (`contracts/` workspace) with `soroban-sdk`

## Requirements

- Node.js `>= 22.12.0`
- npm (workspaces)
- For E2E: Playwright Chromium (`npx playwright install chromium`; use
  `--with-deps chromium` on Linux CI)
- For optional demo video generation: `ffmpeg` and Playwright Chromium
- For contract development and live smoke tests: Rust and Stellar CLI
  (CI installs `stellar-cli 30.1.0`)

## Getting started

```bash
npm install
npm run dev
```

The development server listens on <http://localhost:5173>. The title screen opens
onto the low-poly city; start an adventure to create a character and enter the
third-person open world.

Production build and local preview:

```bash
npm run build
npm run preview
```

`npm run preview` serves the production build on <http://localhost:4173>.

### Stellar service modes

- **Mock (default):** `MockStellarService` simulates Testnet latency, failures,
  ledgers, and contract state deterministically without network access. All
  automated tests and demo captures use mock mode.
- **Stellar Testnet:** run or build with `VITE_STELLAR_MODE=live`
  (for example `VITE_STELLAR_MODE=live npm run build`). The live service imports
  `@stellar/stellar-sdk` lazily after the world renders and communicates with
  SDF Testnet RPC, Horizon Testnet, and Friendbot. No API keys, environment
  files, or server secrets are required. If the SDK fails to load, the app falls
  back to mock mode with a console warning.
- **Live smoke (opt-in, not run in CI):**
  `STELLAR_LIVE_SMOKE=1 node apps/web/scripts/smoke-testnet.ts` creates and
  funds a Testnet account, checks a payment, and deploys and invokes the contract
  templates. Without the environment variable or `--live`, it prints usage and
  exits without touching the network. If your environment uses an HTTP proxy,
  unset `HTTP(S)_PROXY` and `ALL_PROXY` for direct Testnet access.

The browser-local wallet generates a keypair and stores it under `localStorage`
key `stellar-freeroam.wallet.v1`. The secret is used only in the browser to sign
Stellar Testnet transactions and is never sent to a game server. Use only
dedicated Stellar Testnet keys, never enter mainnet secret keys, and avoid
personal data because Testnet contract data is public.

## Deployment

### Vercel (recommended)

1. Push the repository to GitHub.
2. In the Vercel dashboard, choose **Add New → Project** and import the repository.
3. Configure the project:
   - **Framework Preset:** Vite
   - **Root Directory:** `./` (or `apps/web`)
   - **Build Command:** `npm run build`
   - **Output Directory:** `apps/web/dist` when Root Directory is `./`, or `dist`
     when Root Directory is `apps/web`
   - **Install Command:** `npm ci` (the repository uses npm and commits `package-lock.json`)
4. Add the environment variable `VITE_STELLAR_MODE=live` to enable live Stellar
   Testnet actions. Leave it unset to run the deterministic mock service.
5. Deploy. Every subsequent push to `main` produces a new production deployment.

Do not add `VITE_BASE_PATH` on Vercel, and never place private keys or secrets in
`VITE_*` variables because Vite embeds them into the public browser bundle.

### GitHub Pages (optional)

The `Deploy to GitHub Pages` workflow (`.github/workflows/deploy.yml`) runs on
pushes to `main` and publishes `apps/web/dist`. In the repository settings, open
**Pages** and set **Build and deployment → Source** to **GitHub Actions**. Keep
the default branch on `main`.

The workflow builds with `VITE_BASE_PATH=/<repository-name>/` for a project site.
For a user or organization site, or a custom domain, set `VITE_BASE_PATH: /` in
the build step instead. Add `VITE_STELLAR_MODE: live` to the build environment
to enable live Stellar Testnet actions on Pages.

## Scripts

Run from the repository root:

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server (mock service by default) |
| `npm run build` | Typecheck and create the production build |
| `npm run preview` | Preview the production build on port 4173 |
| `npm run typecheck` | Run `tsc --noEmit` across the workspace |
| `npm run lint` | Run ESLint across the repository |
| `npm run content:lint` | Validate player-facing content catalogs and EN/ID parity |
| `npm run perf:budget` | Check performance budgets, quality tiers, fallback, and audio budget |
| `npm run test` | Run Vitest unit tests once |
| `npm run test:watch` | Run unit tests in watch mode |
| `npm run test:e2e` | Run headless Playwright E2E against the production preview build |
| `npm run test:contracts` | Run Soroban contract tests with Cargo |
| `npm run contracts:build` | Build Soroban WASM artifacts into `apps/web/public/contracts/` |
| `npm run contracts:verify` | Verify manifest shape, WASM hashes and sizes, and source previews |
| `node scripts/record-demo.mjs` | Capture demo screenshots and assemble the silent and narrated MP4s (requires `ffmpeg`) |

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

- **Unit tests:** 72 Vitest files with 820 passed and 1 skipped test, covering
  movement, camera, collision, Stellar service, mock and live mappings, missions,
  actions, workshop validation and runtime, UI screens, accessibility, audio,
  quality settings, world budgets, performance scripts, and content.
- **Content lint:** validates 640 locale keys in both `en.json` and `id.json`,
  34 error keys each, 27 glossary terms, 6 missions, 6 badges, and 19 learning
  cards (maximum 38 words), plus checks that no player-facing text is hard-coded
  in modules.
- **Performance gate:** `perf:budget` fails when triangles exceed 2,400,000, draw
  calls exceed 400, materials exceed 40, p95 policy exceeds 16.6 ms, fallback delay
  is below 3 s, or audio is missing or exceeds 3 MB (currently 10 files, 992 KB).
  The reference scene is asserted in `tests/world/budget.test.ts` and browser E2E:
  2,200,506 visible scene triangles, 148 draw calls, 3 unique materials, and
  2 lights at 1280×720 Medium quality.
- **E2E (`tests/e2e/`):** 11 headless Chromium tests (approximately 5 to 7
  minutes, single worker) run against `npm run build` and `npm run preview` in
  mock mode:
  - `flow.spec.ts`: boot, onboarding, chapters 0 to 3, `counter` deployment, and
    invocation (36 s, zero page or console errors), plus keyboard-only chapters
    0 to 5 with all six badges (42 s);
  - `network.spec.ts`: offline screen, retry, continue-offline and blocked
    actions, slow RPC progress state, timeout with transaction hash and manual
    status check, connection reset with retry, and simulated Testnet reset offer;
  - `content.spec.ts`: content lint, EN/ID key parity and catalogs, rendered title
    and onboarding text, and zero missing-key warnings;
  - `performance.spec.ts`: scene budgets, live Low/Medium/High tier switching,
    30 FPS fallback indication, and Auto reset.
- **CI:** `.github/workflows/ci.yml` runs `verify` (typecheck, content lint, lint,
  performance budget, unit tests, build), `contracts` (Cargo tests, WASM build,
  manifest hash verification), and `e2e` (Playwright Chromium install, headless
  mock E2E, and report artifact on failure). `.github/workflows/deploy.yml` handles
  optional GitHub Pages deployment.
- **Live Testnet smoke:** opt-in and separate from per-PR CI.

### E2E software-WebGL note

Headless CI environments do not have a GPU, so Chromium renders through
SwiftShader. Functional E2E tests inject `installFastRenderer()` (see
`tests/e2e/helpers.ts`), which replaces only the final WebGL draw submission calls
with no-ops. The full application, Three.js scene graph, simulation,
`renderer.info` counters, physics, DOM UI, and mock Stellar service still run, so
budget and behavior assertions remain meaningful. Frame timings from SwiftShader
are informational only; the 30 FPS fallback and quality-tier transitions are
tested through live settings changes.

## Live Stellar Testnet verification

The following Stellar Testnet transactions were recorded during live verification
on 2026-12-24. Testnet state can be reset by the network at any time; these hashes
and IDs are historical verification evidence, not permanent endpoints.

Wallet funding transaction:
`5ccba8a3f45350c2b41e93dfa295a418bf5859751175c926cca89ad63ca78de6`
(Friendbot, 10,000 testnet XLM). A 1 XLM payment to game recipient
`GBDTU7...GQ6H` was also confirmed on Horizon Testnet.

| Template | Contract ID | Deploy tx | Invoke tx | Readback |
| --- | --- | --- | --- | --- |
| Counter | `CB7WDHYQFQ5VAHTKA7XKGHS6262RKMPIKE5NBF2WFPUYLMACEQUIWHG7` | `52afb5507019930cf8b19cc5396cf9a5e76d74cfc42c07998db62433e9f06c44` | `23352917bd47f17882edd61e67299a7272c099a2ac8c719e1fea9c50e70ddaa9` | `1` |
| Lock Door | `CAMKD52GNHYRY7MJKTNRECM4QGWJ7FJY2WBGECMYGXEWBHFHYH4CRRH4` | `bf397efdcd8f46bfdff2aa700a63912d9af4d7a33dfcf60b3b5f16e5a547291b` | `345f7380a7fb9fa1e955e39ec6b63a77878157ccaeae81f4ccd4cc84753fca6d` | `true` |
| Message Board | `CBQKR3HM7FNHZM3UGOEA233BO2TE37NZFPHZRXL5PHM7JNH2T4ZKZTDU` | `227be60a24dac7e722af3403bc91eb01c02887bad69a44399bfc2df6101d8f8d` | `77cd9cc032d5841529a6e94fd8926418e4ac006740437f48d08587f54dc2bc45` | `Halo dari Contract Park!` |
| Ballot | `CBHV5IRRAIRJAXBJPFIINAXGUMQIHQK4GQSHHBNAVEKFRZ2YBQ4CF5OH` | `46ce056935186f42a8ea37fd55e77262600235c894fe3985f2ff16c894b82b36` | `cc3e685de675dd9f7719bb466882adc2a68d2a6bc387e8dfb4377133f6d3131a` | `1` |

The same live session completed chapters 0 to 3 on Stellar Testnet (Friendbot
funding, 1 XLM payment, history detail expansion), confirmed reload persistence
and collapsed revisit cards, and recorded zero page errors.

## Assets and credits

In-game credits are loaded from `apps/web/public/content/credits.json` and shown
on the About screen. Full source and model hashes are stored in
`apps/web/src/world/assets/manifest.json`.

- **Quaternius Animated Women: Female Casual rigged avatar (CC0 1.0):** player
  character model (`player.glb`) with procedural feathered wings; creator
  https://quaternius.com/, license CC0 1.0.
- **Avramania Free Low-Poly Medieval Collection (CC0 1.0):** low-poly environment
  models baked into `apps/web/src/world/assets/city-models.json`; creator
  https://avramania.com/, source https://avramania.itch.io/free-collection.
  Baked and transformed runtime geometry only; source GLBs are not redistributed.
- **Poly Haven (CC0 1.0):** PBR textures and world prop models (grass, forest
  ground, mud, rock, wood, stone, water normals, boulders);
  https://polyhaven.com/.
- **Animated Deer by CDmir (CC0 1.0):**
  https://opengameart.org/content/old-deer-male
- **Animated Bird, Pigeon by dudecon (CC-BY-4.0):**
  https://sketchfab.com/3d-models/animated-bird-pigeon-797d27b68af3453e865149435df6aa30.
  Attribution is required under CC-BY 4.0 and preserved here and in the in-game
  credits.
- **ez-tree by Daniel Greenheck (MIT):** procedural tree generator;
  https://github.com/dgreenheck/ez-tree
- **three.js authors (MIT):** WebGL renderer; https://threejs.org/
- **Synthesized audio (CC0 1.0):** original ambient loop (`ambient.ogg`, 150 s)
  and nine one-shots (`step`, `jump`, `land`, `interact`, `click`, `tx-submitted`,
  `success`, `fail`, `badge`) generated by
  `apps/web/scripts/generate-audio.py` with NumPy and encoded with ffmpeg. No
  third-party samples. Approximately 992 KB total, within the 3 MB budget.
  Regenerate with `python3 apps/web/scripts/generate-audio.py`.
- Stellar, Soroban, SDF, and ecosystem names are trademarks of their respective
  owners. This game is not affiliated with or endorsed by the Stellar Development
  Foundation.

## Repository structure

```text
apps/web/            Vite + TypeScript browser application
  src/core/          loop, events, config, input, i18n, store, audio, quality
  src/world/         city, districts, procedural buildings, collision, physics
  src/player/        third-person controller, orbit camera, flight, horse mount
  src/stellar/       StellarService interface, wallet, live and mock services
  src/actions/       action orchestration for transactions and learning cards
  src/missions/      mission engine, triggers, hints, and chapter data
  src/workshop/      contract workshop templates and deployment flows
  src/ui/            HUD, screens, panels, design tokens, and styles
  public/content/    English and Indonesian catalogs, missions, glossary, credits
  public/contracts/  Contract templates, WASM artifacts, and source previews
  public/audio/      Synthesized ambient loop and sound effects
  public/models/     Committed world, bird, and deer models and textures
  tests/             Vitest unit tests
  scripts/           content lint, perf budget, contract verify, testnet smoke, audio generation
contracts/           Soroban template contracts (counter, lock-door, message-board, ballot)
scripts/             Automated demo capture and assembly (record-demo.mjs)
media/               Documentation screenshots used in this README
tests/e2e/           Headless Playwright E2E suite (mock mode)
docs/                Local-only planning and evidence (gitignored, not published)
```

## Content and localization

Player-facing text lives only in `apps/web/public/content/*.json`. The runtime UI
is English-only and ships no language switcher; Indonesian (`id.json`) and English
(`en.json`) catalogs are both complete with enforced key parity for tooling and
content lint. Error, glossary, mission, badge, and learning card catalogs are
validated in CI. No player-visible strings are hard-coded in modules. Code,
identifiers, comments, and documentation are written in English.

## Known constraints

- **Network scope:** the application is configured for Stellar Testnet. Mainnet
  support, external browser wallet integrations, and production-network features
  are outside the MVP scope. Testnet resets can clear accounts or contracts; the
  app detects missing accounts and offers a fresh adventure.
- **Language:** the runtime UI is English-only. The original product requirements
  included an in-game Indonesian/English switcher; both catalogs are maintained in
  parity, but the switcher is not included in the MVP.
- **Screen readers and 3D:** all DOM UI has labels, focus management, and
  reduced-motion, high-contrast, and text-scale support. The HUD exposes a
  screen-reader description of the 3D world, but the 3D scene itself is not
  screen-reader navigable.
- **Performance measurement:** the repository and CI environments use software
  WebGL (SwiftShader, approximately 1 FPS for the reference scene), so a real-GPU
  p95 of 16.6 ms or lower at Medium quality is not verified here. Polygon,
  draw-call, material, light, fallback-delay, and audio budgets are enforced in
  CI and E2E, and the 30 FPS fallback mode is implemented and tested. A real-GPU
  run remains a manual hardware check.
- **Bundle size:** the production build emits a 6.9 MB main chunk (3.76 MB gzip),
  a lazy Rapier physics chunk (4.33 MB / 1.67 MB gzip), and a lazy live SDK chunk
  (0.82 MB / 0.18 MB gzip). Vite warns that chunks exceed 900 kB. The app boots to
  the title screen before the lazy network SDK loads.
- **Automated validation:** the planned 10-player human playtest was not run in
  this environment. Automated E2E tests and live Stellar Testnet verification
  provide the recorded evidence, and the playtest protocol is documented locally
  under `docs/`. Demo videos are produced locally by `scripts/record-demo.mjs`
  from headless Chromium captures, with a silent variant and an optional narrated
  variant built from the local narration mix under `docs/demo/narration/`. The
  generated videos and planning documents in `docs/` are gitignored.
- **Gameplay scope:** the Soroswap market gate supports a Testnet XLM→USDC router
  swap through the mock and live services, but it is not part of the mission
  chapters or the demo. Contract deployment uses the four verified templates only;
  free-form Rust compilation, multiplayer, chat, NFT features, and production
  network features are outside the MVP.
- **Platform:** the primary target is desktop browsers with keyboard, mouse, and
  gamepad support. Touch and mobile layouts are supported on a best-effort basis
  and are not fully tested.
- **Network dependency in live mode:** live Testnet calls can be blocked by a
  restrictive proxy environment. Run CLI smoke tests with proxy environment
  variables unset and Chromium with `--no-proxy-server`. Slow RPC, timeouts,
  connection resets, offline mode, and Testnet reset offers have dedicated UI
  handling and tests.

## License

MIT. See [LICENSE](LICENSE).
