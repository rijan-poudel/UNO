# UNO Repository Audit

Audit conducted against commit `501d1c2` (`main`) by direct code inspection, static/build checks, and multiplayer suite execution.

## Baseline Verification Snapshot

| Check | Result | Notes |
| --- | --- | --- |
| `npm run lint` | Passed | Zero ESLint errors or warnings |
| `npm run check:types` | Passed | `tsc --noEmit` clean |
| `npm run check:game` | **Failed** | Fails at `scripts/check-lobby.tsx:349` (`AssertionError` expecting `aria-label="Card style"` after commit `501d1c2` retired the selector in `components/SettingsModal.tsx`) |
| `npm run check:audio` | Passed | WebAudio + sample checks passed |
| `npm run check:multiplayer` | Passed | All 6 network suites passed against `server/socketServer.ts` |
| `npm run build` | Passed | Next.js 16.5.0 Turbopack static build (`1.3M` `.next/static`) |
| `npm audit --omit=dev` | Passed | 0 production vulnerabilities (`9` dev-only vulnerabilities) |

---

## 1. Backend Architecture & Resilience

**Claim: Rooms are stored in-memory in `server/socketServer.ts` — VERIFIED (True).**

- **In-memory state (`server/socketServer.ts:158-175`)**: `rooms`, `turnClocks`, `orphanedRoomTimers`, `playerBySocket`, `presenceBySocket`, `presenceByFriendCode`, `pendingInvites`, `lastSocialStatuses`, and `botTimers` (`:915`) all live in process memory. Only friendships/profiles persist to disk via `FriendStore` (`server/friendStore.ts`, default `.data/friends.json` or `UNO_SOCIAL_FILE`).
- **Restart & deploy impact**: Any process restart, crash, or Render deploy immediately wipes all active rooms, games, table scores, pending invitations, and turn timers. There is **no `SIGTERM`/`SIGINT` graceful shutdown handler** to notify connected players or clear timers before exit.
- **Render cold-start behavior**: On sleeping/free tiers, cold boots take tens of seconds. The client (`hooks/useUnoOnlineGame.ts:172-175`) opens a WebSocket-only Socket.IO connection (`transports: ['websocket']`) directly on mount with no `/health` pre-warm ping, no retry/backoff UI, and `connect_error` (`:255-261`) immediately surfaces `ONLINE_UNAVAILABLE_MESSAGE` ("Online tables are unavailable right now. You can still play with bots.").
- **Memory leaks & abandoned rooms**:
  - `orphanedRoomTimers` (`server/socketServer.ts:679-696`) only runs 45s after *all* connected humans leave. An idle lobby or finished game with at least one connected socket (or a tab left open indefinitely) **never expires**.
  - Unbounded room creation: There is no global `MAX_ROOMS` cap and no per-socket/per-IP creation limit, allowing a single client opening multiple sockets to exhaust memory.
  - `prepareWild` creates an untracked 30s `setTimeout` (`server/socketServer.ts:819-828`) that retains a closure over `room` even if the room is deleted or the server shuts down.
  - `lastSocialStatuses` (`server/socketServer.ts:175, 202`) deletes entries only on `removePresence`; if `FriendStore` grows across many ephemeral devices, `.data/friends.json` has no profile pruning (only pending requests expire after 30 days).
- **Single-process scalability**: Socket.IO rooms, `turnClocks`, `botTimers`, and `FriendStore` (`writeFileSync` + `renameSync` on `.data/friends.json`) are strictly single-process (`server/friendStore.ts:39`). Scaling horizontally would split room state and corrupt or race the JSON file without a shared store/adapter.

---

## 2. Security & Robustness

- **Payload validation — PARTIAL (Mostly Missing)**:
  - Manual `typeof` checks exist only on `social:request`, `social:respond`, `social:remove` (`server/socketServer.ts:1034-1102`), and `profile:avatar` (`:1104-1148`).
  - **Missing validation**: `presence:update`, `room:create`, `room:join`, `room:start`, `room:set-rules`, `room:add-bot`, `room:kick`, `room:leave`, `room:ready`, `room:return-to-lobby`, `friend:invite`, `friend:invite:accept`, `friend:invite:decline`, and `game:action` do **not** verify that `payload` is a non-null object or enforce field types/lengths. Sending `null` or malformed fields (e.g., `payload.action` missing in `game:action`, or multi-megabyte `playerName` in `room:create`/`room:join` which lack `.slice(0, 18)`) throws runtime `TypeError`s or stores oversized strings.
- **Rate limiting — MISSING (True)**:
  - Zero per-socket or per-event rate limiting on `server/socketServer.ts`. Any socket can flood `room:create`, `room:join` (brute-force room codes), `social:request`, `friend:invite`, or `game:action`.
- **Room-code entropy — VERIFIED (30 bits)**:
  - `makeRoomId()` (`server/socketServer.ts:209-215`) picks 6 characters from a 32-character alphabet (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`) using `crypto.randomBytes(6)`. Since `256 % 32 === 0`, sampling is uniform ($32^6 = 2^{30} \approx 1.07 \times 10^9$ codes). Adequate for casual private rooms *only* when paired with `room:join` rate limiting, which is currently absent.
- **CORS config — WEAK IN PRODUCTION**:
  - `isAllowedOrigin()` (`server/socketServer.ts:76-91`) permits `localhost`, `127.0.0.1`, and all RFC1918 LAN IP patterns (`192.168.*`, `10.*`, `172.16-31.*`) unconditionally—even when `NODE_ENV=production`. Missing `Origin` headers are also allowed (`:978-981`), which is fine for Node/CLI checks but relies on non-cookie auth.
- **Host-only enforcement — VERIFIED (Implemented)**:
  - `room:start` (`:1551-1555`), `room:set-rules` (`:1644-1648`), `room:add-bot` (`:1694-1698`), `room:kick` (`:1740-1744`), and `room:return-to-lobby` (`:1864-1870`) all verify `actor.playerId === room.hostPlayerId` against server-side `socket.id` membership.
- **Player ID / device ID / reconnect token spoofing — VULNERABLE**:
  - Game actions derive `actorPlayerId` from `playerBySocket` (`server/socketServer.ts:719-740`), so in-game `playerId` spoofing is blocked.
  - **However**, `deviceId` is both a public-facing identity key and the **sole reconnect credential** (`server/socketServer.ts:439-442, 1252-1254`). Any client passing another user's `deviceId` to `room:join` or `presence:update` atomically takes over their seat and emits `room:kicked` to the legitimate tab (`:449-452`). There is no server-issued reconnect secret/token.
  - Client `friendCode` generation (`hooks/useUnoOnlineGame.ts:74-78`) uses `Math.random()` instead of `crypto.getRandomValues()`.
- **Reconnect-window abuse — LOW/MODERATE**:
  - The 45s `orphanedRoomTimers` grace window (`server/socketServer.ts:679-696`) pauses bots when all humans disconnect. A client repeatedly joining and disconnecting before 45s could keep a room alive in memory indefinitely without an overall room TTL.

---

## 3. Dead / Unfinished Code

- **Pair-play (`allowDoublePlaySameNumber`, `allowDoublePlayExactMatchOnly`) — SURPRISING FINDING (Mostly Implemented, Stale Docs, Missing Bot Support)**:
  - Contrary to `README.md:118` ("playing a pair is not implemented as an action. The interface deliberately does not offer that rule"), pair-play **is** implemented end-to-end across:
    - Engine rules & combos: `lib/gameRules.ts:186-309` (`getPlayableMultiCardCombos`, `getCardPlayChoices`, `getCardPlayHint`, `getCardPlayBlockReason`)
    - Engine execution: `lib/gameActions.ts:462-628` (`playCard` with `options.secondCardId`)
    - Server validation: `server/socketServer.ts:861-871` (`action.secondCardId`)
    - UI: `components/GameBoard.tsx:484-501`, `components/CardPlayDialog.tsx`, `components/SettingsModal.tsx:116-128`, `components/RulesSummary.tsx:50-56`
    - Checks: `scripts/check-card-plays.ts` and `scripts/check-card-network.ts`
  - **Remaining gaps**: (1) `lib/botSupport.ts` (`getBotMove` / `playBotStep`) ignores `getCardPlayChoices` and never plays pairs; (2) `README.md:118` and `docs/ARCHITECTURE.md` contain contradictory stale text claiming pair-play is unexposed.
- **Retired `cardStyle` (`swiss`/`nordic`) — BROKEN CHECK & LEFTOVER CODE**:
  - Commit `501d1c2` removed the `Card style` `<select>` from `components/SettingsModal.tsx:541-556`, but left `scripts/check-lobby.tsx:349-358` asserting `aria-label="Card style"` / `Swiss Minimal` / `Nordic Frost`, breaking `npm run check:game`.
  - Dead/vestigial `CARD_STYLE_KEY` / `CardStyle` (`'swiss' | 'nordic'`) still exists in `lib/displaySettings.ts:3-26`, `app/layout.tsx:43`, and `app/page.tsx:137`.
- **Unused utility & dependencies**:
  - `lib/utils.ts` (`cn` helper) is unreferenced anywhere in `app/`, `components/`, `hooks/`, `lib/`, `server/`, or `scripts/`.
  - `clsx` and `tailwind-merge` in `package.json` are used *only* by the unused `lib/utils.ts`.
- **Stale `agent/` references**:
  - `package.json:6` defines `"agent": "tsx agent/agent.ts"`, `eslint.config.mjs:15` ignores `"agent/**"`, `tsconfig.json:33` excludes `"agent"`, and `README.md:119` documents `agent/`, yet the `agent/` directory does **not** exist in the repository.
- **Unused UI theme selector & custom avatar builder**:
  - `app/page.tsx:103` has `const [theme] = useState<ThemeName>(getInitialTheme);` with no setter in UI (while `app/globals.css` and `app/club.css` maintain 4 theme blocks).
  - `components/CustomAvatar.tsx` & `lib/avatarCustomization.ts` are not selectable in `components/AvatarPicker.tsx` (deferred per `PRODUCT.md`), though rendered if an existing/network `custom:` avatar ID arrives (`components/PlayerAvatar.tsx:28`).
- **Legacy stylesheet**:
  - `app/table.css` (`36 KB`) is still imported in `app/layout.tsx:5` before `app/arena.css` (`52 KB`), duplicating/overriding older arena selectors.

---

## 4. Repo Hygiene & Open PR Triage

| Item | Size / Location | Audit Finding & Recommendation |
| --- | --- | --- |
| `build.log` | 1.3 KB at repo root | Stale Next.js 16.1.6 build log output. **Delete**. |
| `demo.ts` | 7.6 KB at repo root | Standalone engine walkthrough (`npx tsx uno/demo.ts` — stale path). **Move to `scripts/demo.ts`** (or delete if redundant with `check-game.ts`). |
| `agent/` refs | `package.json`, `eslint.config.mjs`, `tsconfig.json`, `README.md` | Directory does not exist. **Remove stale `"agent"` script and references**. |
| `.opencode/`, `opencode.json` | 4 KB (`agents/ask.md`) | Tooling artifact not used by app/CI. **Delete or document**. |
| `.agents/`, `skills-lock.json` | 28 KB (`emil-design-eng` skill) | Local AI skill metadata. **Keep or `.gitignore` / document** (not part of app runtime). |
| `.impeccable/` | 68 MB (review mocks/screenshots/contracts) | Referenced by `DESIGN.md` and `.github/workflows/browser-preview.yml` (`scripts/test-full-journey.mjs`). **Document & exclude from Vercel/Docker deploys** (`.vercelignore` / `.dockerignore`). |
| `public/audios/` | 35 MB (uncompressed WAVs, e.g. 33 MB `background_music.wav`) | Source files; runtime uses `public/audio/` (`2.7 MB`). **Keep source out of Vercel runtime or document clearly** (currently deployed via `public/`). |
| Lint / `npm audit` advisory | `npm audit` | Production audit (`npm audit --omit=dev`) is **0 vulnerabilities**. `README.md:120` mentions a `braces` advisory, while current dev audit reports **9 dev-only vulnerabilities** (1 critical `cross-spawn`, 8 moderate `minimatch`/`semver`/`@typescript-eslint/*` via `eslint-config-next`). **Document accurately; do NOT run `npm audit fix --force`** (which breaks ESLint config). |

### Open PR Triage (Do Not Merge Directly)

| PR | Title | Checks / Status | Recommendation |
| --- | --- | --- | --- |
| **#2** | `chore(deps): bump the workflow-updates group with 2 updates` | CI (`check`) **PASS**; mergeable | **Merge** (safe GitHub Actions bumps). |
| **#4** | `chore(deps-dev): bump typescript from 5.9.3 to 7.0.2` | CI (`check`) **FAIL**; TypeScript 7 (`tsgo`/major breaking jump) | **Close** (incompatible major jump; stay on TS 5.x until Next/ESLint ecosystems support TS 7). |
| **#5** | `chore(deps-dev): bump concurrently from 9.2.5 to 10.1.0` | CI (`check`) **PASS**; mergeable | **Merge** (dev-only runner bump, green CI). |
| **#6** | `chore(deps): bump the patch-and-minor group across 1 directory with 15 updates` | CI (`check`) **FAIL** (Vercel preview OK); fails `check:game` due to `scripts/check-lobby.tsx:349` on `main` + `tsx`/Next minor bumps | **Rebase/hold until `check:game` is fixed on `main`**, then re-run CI and **Merge** if green. |

---

## 5. UX Audit

- **First-time-user flow**: New visitors land on `components/home/HomeScreen.tsx` with `Play`, `Create a room`, `Join a room`, and 3 mode pills (`Classic UNO`, `No Mercy`, `All Wild`). There is **no lightweight onboarding** or visible "How to play" entry on Home (`HowToPlayModal` is hidden inside `Avatar → Game settings → Game rules → How to play` or in-game `Menu → How to play`).
- **Quick play vs Create/Join discoverability**: The primary yellow CTA reads `"Play"` (`HomeScreen.tsx:180`), not `"Play vs Bots"` or `"Solo vs Bots"`. New users cannot tell `Play` launches a local bot match without clicking or inspecting.
- **Rules complexity**: 3 editions + 12 custom rule slots + 15 toggles in `SettingsModal.tsx` are cleanly gated behind `Game rules`, keeping Home uncluttered, though `All Wild` / `No Mercy` differences aren't surfaced until opening the tiny `Info` popover (`HomeScreen.tsx:163-174`).
- **Online waiting states**: `OnlineLobby.tsx` shows `"Waiting for the host to deal"` / `"Waiting for another player"`, and `GameBoard.tsx` shows `"{name} is choosing a color…"`. However, there is **no persistent "Connected" indicator** when online (`OnlineLobby.tsx:212-217` only shows `"Connecting…"` when `!connected`, and `GameBoard.tsx:614` only shows a banner when disconnected).
- **Background-tab turn notifications**: **Missing.** Neither `GameBoard.tsx` nor `useUnoOnlineGame.ts` updates `document.title` (or fires a subtle cue) when `document.hidden` and it becomes the local player's turn.
- **Error / offline / reconnecting states**:
  - No Render cold-start "Waking up the server…" state; immediate `connect_error` displays `"Online tables are unavailable right now"` (`useUnoOnlineGame.ts:255-261`) even during normal 20–50s server spin-up.
  - `GameBoard.tsx:614-623` shows `.reconnect-banner` and `.game-error`, which work, though `online.error` is cleared only on the next `room:update`.
- **Empty states**: `FriendsPanel.tsx:241-245` ("Add a friend with their code, or from your room.") and `FriendInvitePicker.tsx:40-43` ("Add a friend to invite them to your table." + `"Add friends"` primary button) are clear and actionable.

---

## 6. UI, Contrast, Responsive Layout & Motion Audit

- **Mobile layout (360px & 390px widths)**:
  - Home (`app/home.css:273-298`) and Setup/Lobby (`app/club.css:863-906`, `app/settings.css:356-383`) adapt cleanly to 360px/390px portrait widths.
  - Live gameplay (`hooks/usePhonePortrait.ts:18-20`) intentionally enforces landscape on phones (`width <= 700 && height > width`), showing `.rotate-phone` in portrait and rendering the centered board at landscape sizes (`568×320`, `844×390`).
  - Minor narrow-width risk: at `360px` width in `HomeScreen.tsx`, 3 preset buttons (`Classic UNO`, `No Mercy`, `All Wild`) + `44px` Info button inside `.launch-mode-picker` sit in a tight `312px` content lane (`overflow-wrap: anywhere` can wrap `"Classic UNO"` awkwardly).
- **Hand overflow with 15+ cards**:
  - `lib/handLayout.ts:2-21` enforces a minimum `44px` exposed strip (`Math.max(44, width * 0.4)`) and switches to horizontal scrolling inside `.hand-scroll` without shrinking cards or overflowing the document. `.hand-navigation` paging buttons (`ChevronLeft`/`ChevronRight`) appear automatically.
- **Contrast & Focus States across 4 Themes (`paper`, `midnight`, `forest`, `sunset`) and 3 Editions (`classic`, `no_mercy`, `all_wild`) — VERIFIED FAILURES**:
  1. **`midnight` theme (`app/club.css:34`)**: `--ui-accent-red: #ff637c` on `--ui-surface: #153765` yields **4.15:1** contrast (< 4.5:1 WCAG AA for normal text, used on `.game-leave-control` and error/remove actions).
  2. **`OpponentSeat` Mercy Danger / Warning (`app/arena.css:2218-2224`)**:
     - `.mercy-count-danger` (`#ff3355`) on inactive seat (`#09285c`) = **3.99:1** (< 4.5:1); on active cream seat (`#fff7e7`) = **3.37:1** (< 4.5:1).
     - `.mercy-count-warning` (`#ffaa00`) on active cream seat (`#fff7e7`) = **1.79:1** (severe WCAG AA fail).
  3. **Focus ring leakage inside in-game Modals (`app/arena.css:54-57` & `:788-791`)**:
     - `.game-page :focus-visible { outline: 2px solid var(--club-paper); }` overrides `app/globals.css:102` for every descendant of `.game-page` — including `<Modal>` dialogs (`game-menu-modal`, `HowToPlayModal`, `CardPlayDialog`, `RoundSummary`, `ChoiceDialog`) which render *inside* `.game-page` (`components/GameBoard.tsx:1044-1365`)! On light themes (`paper`, `forest`, `sunset`), `--club-paper` (`#fff7e7`) on `--ui-surface` (`#fffcf4`/`#f5fff3`/`#fff5ed`) has **~1.05:1** contrast!
     - Similarly, `.game-menu-modal .game-menu > button:focus-visible` (`app/arena.css:788-791`) hardcodes `#ffe329` yellow outline, which on light modal surfaces has **~1.4:1** contrast, and `.game-sort-control` (`app/arena.css:1611`) hardcodes `#263a50` dark background even when `club.css` switches `.game-menu > button` to light `transparent` / `--ui-text`.
- **Motion polish & reduced-motion parity**:
  - `hooks/useGamePresentation.ts` uses WAAPI transform-only flights (`lib/cardMotion.ts`), cleans up on unmount/visibility change, and suppresses flights when `document.hidden || isReducedMotion()`.
  - `app/settings.css:2-9` enforces zero animation/transition durations under `html[data-reduced-motion="true"]`, and CSS media queries `@media (prefers-reduced-motion: reduce)` cover `.uno-ready`, `.catch-seat`, `.turn-urgent`, `.thinking-dots`, and modals.
  - Note: `.game-main .draw-pile:hover` has two competing transform rules (`app/arena.css:163` and `:863`).

---

## 7. Accessibility Audit

- **Screen-reader announcements (`components/GameBoard.tsx:754-771`)**:
  - `describeGameAction(game)` is rendered in `<div className="sr-only" role="status">` (`:754-756`) and `turnTitle` in `<h1 aria-live="polite">` (`:765`).
  - **Gap**: `<div role="status">` lacks `aria-atomic="true"` and when two consecutive actions produce identical text (e.g., two `"Alex drew 1 card"` turns in a row) or when an online player reconnects/joins/leaves, the status region text does not change and is not re-announced. Also `TurnCue.tsx:128` has `<strong role="status" aria-atomic="true">` which updates every time the active player changes, potentially competing with `GameBoard`'s `sr-only` polite region.
- **Keyboard-only full game**:
  - Cards support `Tab` (roving `tabIndex` via `hooks/useHandNavigation.ts`), `ArrowLeft`/`ArrowRight`/`Home`/`End`, and `Enter`/`Space` to play/inspect.
  - Shortcuts `D` (draw), `P` (pass), `U` (UNO), and `R`/`Y`/`G`/`B` + arrows in `ColorPicker.tsx` work.
  - **Gap**: `UnoCard.tsx:104` uses `aria-disabled={disabled || undefined}` on the active hand button (`tabIndex=0`), which is good for roving focus, and `GameBoard.tsx:233-248` moves focus to `[data-target]` when selecting a target for `7`/`wildForcedSwap`/`wildTargetDraw2`. However, if an active turn expires while a card is focused or `CardPlayDialog` is open, focus recovery isn't explicitly verified for `CardPlayDialog` cancellation.
- **Focus return from modals**:
  - `components/Modal.tsx:26-37` captures `opener = document.activeElement` and restores focus in cleanup if `opener.isConnected`.
  - `components/GameBoard.tsx:149-165` provides a microtask fallback focusing `.game-menu-trigger` when menu destinations replace the opener.
  - `components/ProfileMenu.tsx:34-38` focuses `trigger` before opening settings so `Modal` restores to the avatar button cleanly.

---

## 8. Performance Audit

- **Bundle size (`npm run build`)**:
  - Total `.next/static`: **1.3 MB**; largest JS chunks: `224 KB`, `179 KB`, `156 KB`, `110 KB`. CSS bundles: `106 KB`, `53 KB`, `34 KB` (includes `app/table.css` 36 KB legacy rules + `app/arena.css` 52 KB + ~26 KB inline base64 WOFF2 `"Cut Paper"` font in `components/UnoCard.module.css:157`).
  - `SettingsModal` and `FriendsPanel` are dynamically imported in `app/page.tsx:25-34`; `FriendInvitePicker` in `OnlineLobby.tsx:34`; `HowToPlayModal` in `SettingsModal.tsx:50`. (In `GameBoard.tsx:73`, `HowToPlayModal` is **statically** imported, inflating the game chunk even when Help is never opened.)
- **Audio loading strategy**:
  - `lib/tableChimes.ts` uses a single lazy `AudioContext`, immediate procedural noise/oscillator fallbacks, and warms `/audio/card-play.wav` + `UNO!.mp3` only on user gesture.
  - `hooks/useAudioManager.ts` loads `/audio/music.mp3` (`2.4 MB`) on user gesture with `preload: "none"`.
  - `lib/voiceAnnouncer.ts` defaults `voiceInGame: false`; when enabled, `preloadBoardVoiceovers()` (`:67-77`) eagerly fetches all 29 MP3s from `public/audio/voice/`.
  - `public/audios/` (`35 MB` of source WAVs) is unused at runtime.
- **Re-render hotspots**:
  - **Zero `React.memo()` usage** across `components/` and `hooks/`.
  - `components/GameBoard.tsx:342-394`: `useEffect(() => { ... window.addEventListener("keydown", onKey); ... });` has **no dependency array**, detaching and re-attaching the global `keydown` listener on every single render.
  - `GameBoard.tsx` allocates a new `Map` (`cardChoices`), inline `onFocus`/`onInspect`/`onPlay`/`onPreview` closures for every `HandCard` (`:968-994`), and calls `getCardPlayHint(...)` per card on every render.
  - `TurnCue.tsx:38-41` runs a `200ms` `setInterval` (`5 Hz`) — well-isolated inside `TurnCue`, though it ticks even during bot turns when `turnDeadlineAt` is absent.
  - `hooks/useGamePresentation.ts:106-518`: `useLayoutEffect` has **no dependency array**, running DOM `querySelectorAll` and `getComputedStyle`/`getBoundingClientRect` measurements on every `GameBoard` re-render (e.g., opening a dialog, toggling `inspectedId`, `draggingCard`, or `previewedId`), even when `game` did not change (`const changed = before !== game`).
- **Mobile Lighthouse**: Not executed in this CLI audit (requires live Chrome Lighthouse run against production build).

---

## 9. Testing Gaps

- **Broken baseline check**: `npm run check:game` fails on `main` (`scripts/check-lobby.tsx:349`).
- **Unit/integration tests**: No Vitest/Jest test suite exists; all checks are monolithic imperative `tsx` scripts under `scripts/`. Coverage gaps include:
  - Exhaustive deck depletion / impasse edge cases, 2-player Reverse +4, No Mercy elimination + turn advancement when eliminated mid-chain, `botSupport.ts` pair-play (unused), and `socketServer.ts` rate limiting / schema validation / graceful shutdown.
- **E2E tests in CI**:
  - `.github/workflows/ci.yml` runs `lint`, `check:types`, `check:game`, `check:audio`, `check:multiplayer` (Node socket client), and `build`, plus `npm audit --omit=dev`.
  - Browser E2E (`scripts/test-multiplayer-browser.mjs` and `scripts/test-full-journey.mjs`) is **not wired into `.github/workflows/ci.yml`** (`browser-preview.yml` only runs `test-full-journey.mjs` manually or on path changes, and does not run multi-browser online room flows).

---

## 10. Open Pull Request Triage & Lint Advisory Note

> Triage performed without merging any PRs.

| PR | Title | CI `check` Status | Recommendation | Rationale |
| :--- | :--- | :--- | :--- | :--- |
| **#2** | `chore(deps): bump the workflow-updates group with 2 updates` | `SUCCESS` | **Merge** | GitHub Actions workflow action bumps; CI passes cleanly. |
| **#4** | `chore(deps-dev): bump typescript from 5.9.3 to 7.0.2` | `FAILURE` | **Close** | Major TypeScript 7 upgrade fails `check` and breaks `@typescript-eslint` / Next 16 compatibility; stay on TypeScript 5.x. |
| **#5** | `chore(deps-dev): bump concurrently from 9.2.5 to 10.1.0` | `SUCCESS` | **Merge** | Dev-only process runner used by `npm run dev`; CI passes cleanly. |
| **#6** | `chore(deps): bump the patch-and-minor group across 1 directory with 15 updates` | `FAILURE` | **Close / Rebase** | Fails CI on base `main` and conflicts with updated `package.json` / `package-lock.json` (`zod`, `@types/node`, Vitest/Playwright, `npm audit fix`); close or ask Dependabot to rebase on the new `main`. |

### Lint / `npm audit` Advisory Resolution

- Non-forced `npm audit fix` (without `--force`) upgraded `@typescript-eslint/*` to `8.76.0`, `cross-spawn` to `7.1.2`, `semver`, and `minimatch` while preserving `eslint@9` and `eslint-config-next@16.5.0`.
- Both `npm audit --omit=dev` and `npm audit` now report **0 vulnerabilities**.

