# Deployment, Operations & Project Map

This document covers hosting, environment configuration, audio asset preparation, and system boundaries for **UNO**.

---

## Architecture Overview

UNO pairs a static/SSR **Next.js 16.5 + React 19** client (`app/page.tsx`, hosted on Vercel) with a stateful **Socket.IO** Node server (`server/socketServer.ts`, hosted on Render or any container host supporting WebSockets).

See [ARCHITECTURE.md](ARCHITECTURE.md) for engine/state flow details and [CASE_STUDY.md](CASE_STUDY.md) for design trade-offs.

---

## Environment Configuration

### Frontend (Vercel / Next.js)

| Variable | Description |
| :--- | :--- |
| `NEXT_PUBLIC_SOCKET_URL` | Full HTTPS origin of the persistent Socket.IO server (e.g., `https://uno-411x.onrender.com`). If omitted in production, online room creation shows an unavailable fallback with local bot play. Localhost/LAN dev resolves `:3001` automatically. |

### Socket Server (`server/socketServer.ts`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` / `UNO_SOCKET_PORT` | `3001` | HTTP + WebSocket listen port (exposes `/health` JSON). |
| `UNO_CORS_ORIGINS` | `""` | Comma-separated allowed frontend origins (e.g., `https://uno-wheat-ten.vercel.app`). Once set, socket connections from any other browser origin are refused (preview URLs included). Unset accepts every page. |
| `UNO_TRUST_PROXY` | unset | Set to `true` behind a proxy you control so per-address room limits count real clients instead of the proxy. |
| `UNO_ALLOW_LOCAL_CORS` | unset | Set to `true` to allow localhost/LAN origins when testing with `NODE_ENV=production`. |
| `UNO_MAX_ROOMS` | `1000` | Concurrent room cap before evicting idle rooms / rejecting new creates. |
| `UNO_ROOM_SNAPSHOT_FILE` | unset | Optional file path for atomic JSON room snapshot persistence across graceful shutdowns (`SIGINT`/`SIGTERM`). Defaults to pure in-memory storage for zero-config local dev. |
| `UNO_RATE_LIMIT_ROOM` / `_SOCIAL` / `_ACTION` / `_EMOTE` | env-scaled | Optional overrides for per-socket sliding-window rate limits. |
| `UNO_RATE_LIMIT_IP` | `120` | Room create/join attempts per 10 s per client address; survives reconnects. |

---

## Docker & Render Hosting

`Dockerfile.socket` packages the standalone multiplayer server:

```sh
docker build -f Dockerfile.socket -t uno-socket .
docker run --rm -p 3001:3001 \
  -e UNO_CORS_ORIGINS=https://uno-wheat-ten.vercel.app \
  uno-socket
```

Requirements for the host:
- Support persistent WebSocket connections (`transports: ['websocket']`)
- Expose `/health` (`GET /health` returns `{ ok: true, rooms, uptimeSeconds }`, pinged automatically on landing to wake sleeping free-tier instances)
- Allow the frontend origin in `UNO_CORS_ORIGINS`

---

## Audio Asset Pipeline

Compressed playable voice clips are served from `public/audio/voice/` alongside `public/audio/music.mp3`. Raw source recordings live in `public/audios/` (excluded from Vercel uploads via `.vercelignore`).

To regenerate normalized clips (requires `ffmpeg`):

```sh
npm run audio:prepare
```

Sound effects use a single lazy `AudioContext` (`lib/tableChimes.ts`) with procedural Web Audio / buffer playback that never blocks turn advancement.

---

## Project Map

- `app/` — Next.js App Router entry (`page.tsx`, `layout.tsx`), stylesheets (`globals.css`, `arena.css`, `home.css`, `club.css`, `settings.css`).
- `components/` — React UI (`GameBoard.tsx`, `UnoCard.tsx`, `HandCard.tsx`, `OpponentSeat.tsx`, `OnlineLobby.tsx`, `SettingsModal.tsx`, `Modal.tsx`, `HowToPlayModal.tsx`).
- `hooks/` — State & presentation controllers (`useUnoGame.ts`, `useUnoOnlineGame.ts`, `useGamePresentation.ts`, `useAudioManager.ts`).
- `lib/` — Pure, JSON-serializable UNO rules, setup, deck builder, bot logic, pair-play choices, onboarding, and emotes.
- `server/` — Authoritative Socket.IO server (`socketServer.ts`), Zod schemas (`socketSchemas.ts`), sliding-window rate limiter (`rateLimiter.ts`), friend graph (`friendStore.ts`), optional snapshot store (`roomSnapshotStore.ts`).
- `tests/` — Vitest unit/integration tests (`tests/unit/`) and Playwright 2-browser online E2E tests (`tests/e2e/`).
- `scripts/` — Verification scripts (`check-game.ts`, `check-audio.ts`, `check-multiplayer.ts`, `demo.ts`).

---

## System Boundaries

- **Single-process rooms**: Rooms live in memory on one socket process (with optional single-node snapshot reload via `UNO_ROOM_SNAPSHOT_FILE`). Horizontal multi-instance scaling would require shared pub/sub + external store.
- **Edition scope**: Classic UNO, UNO Show ’Em No Mercy, and UNO All Wild have distinct rules and decks, plus end-to-end pair play (`allowDoublePlaySameNumber`). Flip and Flex are not implemented.
- **Reconnect security**: Seats issue per-session random `reconnectToken` secrets alongside `deviceId`, with a 45-second absent-player bot takeover window.
- **Local progress**: Completed-round stats and saved unfinished solo games remain device-local in `localStorage`.
