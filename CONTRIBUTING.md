# Contributing

Thanks for helping make this free UNO game better!

## Local Setup

Requires **Node.js 22+** and **npm**.

```sh
npm ci
npm run dev
```

- Frontend (Next.js 16.5): `http://localhost:3004`
- Realtime server (Socket.IO): `http://localhost:3001`

## Architecture Boundaries

- `lib/` — Pure, immutable TypeScript game logic (no React imports). Every function takes `GameState` and returns a new `GameState`.
- `types/` — Shared JSON-serializable state, card, rule, and multiplayer contracts.
- `server/` — Authoritative Socket.IO server (`zod` validation, private per-seat views, reconnect tokens, rate limiting).
- `components/` & `hooks/` — React 19 UI, presentation motion, audio, and keyboard/touch controls.
- `assets/audio-src/` — Source `.wav` masters used by `npm run audio:prepare` to rebuild compact MP3 clips into `public/audio/voice/` (kept outside `public/` so raw masters aren't deployed).

## Verification Before Opening a PR

```sh
npm run lint
npm run check:types
npm run test:unit
npm run check:game
npm run check:audio
npm run build
```

With the socket server running (`npm run dev:socket`), also run:

```sh
npm run check:multiplayer
```

For two-browser online flows (starts its own servers):

```sh
npm run test:e2e
```

## Guidelines

- Read `AGENTS.md`, `PRODUCT.md`, and `DESIGN.md` before large changes.
- Keep commits focused and formatted with `npm run format`.
- Sound must never gate turns; private hands must never leak in `toGameView()`.
- Do not add a new test framework (use Vitest for unit tests and Playwright for E2E).
- Do not label unimplemented editions (e.g. UNO Flex) as playable until their deck and engine actions exist.
