# Stellar Freeroam

A browser 3D low-poly game where the city mirrors the Stellar testnet. Every
meaningful action — creating a wallet, sending coins, deploying a contract — is a
real testnet transaction. Learning happens by doing.

> **Testnet only.** Stellar Freeroam talks exclusively to the Stellar Testnet
> (SDF Testnet RPC, Horizon Testnet, Friendbot). There are no mainnet code paths,
> no real money, and no Freighter wallet integration in the MVP. Never send
> mainnet keys or funds to this app.

## Stack

- [Vite](https://vite.dev) + [TypeScript](https://www.typescriptlang.org) (strict, no `any`)
- [Preact](https://preactjs.com) + [`@preact/signals`](https://preactjs.com/guide/v10/signals/)
- [Three.js](https://threejs.org) for rendering (WebGL2)
- [Rapier](https://rapier.rs) for physics/collision
- [`@stellar/stellar-sdk`](https://stellar.github.io/js-stellar-sdk/) (lazily imported; testnet only)
- [Vitest](https://vitest.dev) + jsdom for tests
- [ESLint](https://eslint.org) flat config with `typescript-eslint`

The shipped build renders a placeholder WebGL2 canvas with a live FPS counter.
The city, renderer, player controller, missions, workshop and UI arrive in later
work packages.

## Requirements

- Node.js `>= 22.12.0`
- npm (workspaces)

## How to run

```bash
npm install
npm run dev
```

The dev server listens on <http://localhost:5173>. You should see a full-window
canvas cleared to the sky colour and a numeric FPS counter in the top-right.

The default Stellar mode is **mock**: `MockStellarService` simulates testnet
latency and ledgers without any network access. Live testnet calls are enabled
only by explicitly setting `VITE_STELLAR_MODE=live` (planned for WP03). No API
keys or secrets are required and none should ever be committed.

## Scripts

Run from the repository root:

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Typecheck and produce the production build |
| `npm run preview` | Preview the production build on port 4173 |
| `npm run typecheck` | `tsc --noEmit` across the workspace |
| `npm run lint` | ESLint across the repository |
| `npm run test` | Run unit tests once (Vitest) |
| `npm run test:watch` | Run unit tests in watch mode |
| `npm run test:contracts` | Run Soroban contract tests with Cargo (when `contracts/` exists) |

## Repository layout

```
apps/web/            Vite + TypeScript browser app
  src/core/          loop, events, config, i18n, store
  src/stellar/       StellarService interface and mock implementation
  src/world/         Interactable contract and, later, city generation
  tests/             Vitest unit tests
contracts/           Soroban contracts (later work packages)
```

## Content and localization

Player-facing text lives only in `apps/web/public/content/*.json` (Indonesian
`id` and English `en`). Code, identifiers, comments and documentation are written
in English; no player-visible strings are hardcoded in modules.

## License

MIT
