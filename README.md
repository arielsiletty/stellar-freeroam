# Stellar Freeroam

A browser 3D low-poly open-world game where the city mirrors the Stellar
testnet. Every meaningful action — creating a wallet, sending coins, deploying a
contract — is a real testnet transaction. Learning happens by doing.

> **Testnet only.** Stellar Freeroam talks exclusively to the Stellar Testnet
> (SDF Testnet RPC, Horizon Testnet, Friendbot). There are no mainnet code paths,
> no real money, and no Freighter wallet integration in the MVP. Never send
> mainnet keys or funds to this app.

## Gameplay

- Explore seven districts of the low-poly testnet city: Friendbot fountain, Ledger
  Tower observatory, wallet house, Post Office fee booth, contract workshop park,
  Soroswap market and the surrounding wilds.
- Walk, run and jump in third-person over an orbit camera that stays behind the
  player. Press **F** to fly, using **Space** to rise and **Shift** to descend;
  press **R** while grounded to mount and dismount a horse that moves faster and
  animates its own gallop.
- Interact with buildings and signposts to fund the wallet, send payments, deploy
  and invoke contracts, swap on Soroswap and unlock badges across the mission
  chapters. Every action shows a preview, cost and balance change before it runs.
- A minimal HUD keeps the world in view: a compass strip, current district and
  discovery count, travel-mode key hints, active mission guidance, minimap,
  interaction prompt and event notifications.
- The interface is **English-only** and uses calm serif typography over translucent
  panels, with a high-contrast theme and reduced-motion support in Settings.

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
- [Rapier](https://rapier.rs) for physics/collision
- [`@stellar/stellar-sdk`](https://stellar.github.io/js-stellar-sdk/) (lazily imported; testnet only)
- [Vitest](https://vitest.dev) + jsdom for tests
- [ESLint](https://eslint.org) flat config with `typescript-eslint`

## Requirements

- Node.js `>= 22.12.0`
- npm (workspaces)

## How to run

```bash
npm install
npm run dev
```

The dev server listens on <http://localhost:5173>. The title screen opens onto
the low-poly city; start an adventure to create a character and enter the
third-person open world.

The default Stellar mode is **mock**: `MockStellarService` simulates testnet
latency and ledgers without any network access. The live service
(`createLiveStellarService`) is available as an injectable factory and is used by
the opt-in testnet smoke script. No API keys or secrets are required and none
should ever be committed.

## Scripts

Run from the repository root:

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Typecheck and produce the production build |
| `npm run preview` | Preview the production build on port 4173 |
| `npm run typecheck` | `tsc --noEmit` across the workspace |
| `npm run lint` | ESLint across the repository |
| `npm run content:lint` | Validate player-facing content and parity |
| `npm run test` | Run unit tests once (Vitest) |
| `npm run test:watch` | Run unit tests in watch mode |
| `npm run test:contracts` | Run Soroban contract tests with Cargo |
| `npm run contracts:build` | Build the Soroban WASM artifacts into `apps/web/public/contracts/` |
| `npm run contracts:verify` | Verify manifest shape, WASM hashes/sizes and source previews |

## Repository layout

```
apps/web/            Vite + TypeScript browser app
  src/core/          loop, events, config, input, i18n, store
  src/world/         city, districts, procedural buildings, collision, physics
  src/player/        third-person controller, orbit camera, flight, horse mount
  src/stellar/       StellarService interface, wallet, live and mock services
  src/actions/       action orchestration for transactions and learnings
  src/missions/      mission engine, triggers, hints and chapter data
  src/workshop/      contract workshop templates and deployment flows
  src/ui/            HUD, screens, panels, design tokens and styles
  public/content/    English player-facing text and catalogs
  public/contracts/  Contract templates, WASM artifacts and source previews
  tests/             Vitest unit tests
contracts/           Soroban template contracts (counter, lock-door, message-board, ballot)
```

## Content and localization

Player-facing text lives only in `apps/web/public/content/*.json`. The game UI is
English-only at runtime and ships no language switcher; code, identifiers,
comments and documentation are written in English. No player-visible strings are
hardcoded in modules.

## License

MIT
