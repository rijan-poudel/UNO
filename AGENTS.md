# AGENTS.md

## Project Overview

UNO multiplayer card game built with Next.js 16.5 (App Router) frontend and Socket.IO real-time multiplayer server. Uses TypeScript in strict mode, React 19, Tailwind CSS 4, native dialog primitives, and lucide-react icons.

## Build & Development Commands

```bash
npm install                  # Install dependencies
npm run dev                  # Start both frontend (Next.js) and socket server concurrently
npm run dev:web              # Start Next.js dev server only (uses webpack)
npm run dev:socket           # Watch and restart Socket.IO server
npm run build                # Production build (next build)
npm run lint                 # Run ESLint
npm run start:socket         # Start socket server in production
npm run test:unit            # Vitest unit tests (tests/unit)
npm run test:e2e             # Playwright two-browser online journey (tests/e2e)
npm run format               # Prettier
```

**Verification**: Run `npm run lint`, `npm run check:types`, `npm run check:game` (Node assertion scripts under `scripts/`, including the seeded engine fuzz check), `npm run check:audio`, `npm run test:unit`, and `npm run build`. With the socket server running, run `npm run check:multiplayer`; `npm run test:e2e` starts its own servers. Do not add another test framework without asking.

## Project Structure

```
app/           # Next.js App Router pages and layouts
components/    # React components (PascalCase .tsx files)
  ui/          # Shared page primitives (PageChrome.tsx)
hooks/         # Custom React hooks (use*.ts)
lib/           # Pure game logic, utilities - no React dependencies
server/        # Socket.IO multiplayer server (socketServer.ts, schemas, stores)
types/         # TypeScript type definitions and interfaces
scripts/       # Node assertion checks, demos and browser journeys
tests/         # Vitest unit tests and Playwright e2e specs
docs/          # Architecture, deployment, audit and case study
```

Path alias: `@/*` maps to the project root (e.g., `@/lib/gameRules`, `@/components/GameBoard`).

## TypeScript & Imports

- **Strict mode enabled** - all code must pass `tsc` strict checks
- Type-only imports: `import type { Card } from '../types/card'`
- Group imports: external packages first, then internal relative paths
- Named exports preferred; default exports reserved for React components
- All game state (`GameState`, `Player`, `Card`) must be JSON-serializable

## Naming Conventions

- **Components**: PascalCase files & exports (`GameBoard.tsx`, `UnoCard.tsx`)
- **Hooks**: camelCase with `use` prefix (`useUnoGame.ts`, `useAudioManager.ts`)
- **Types/Interfaces**: PascalCase (`GameState`, `CardColor`, `GameRules`)
- **Constants**: SCREAMING_SNAKE_CASE (`BOT_TURN_MS`, `MAX_DRAW_UNTIL_PLAYABLE`)
- **Functions**: camelCase (`playCard`, `getPlayableCards`, `advanceTurn`)

## Code Patterns

### Pure game logic (`lib/`)

- Every function accepts a `GameState` and returns a **new** `GameState`
- No mutation of input objects - spread operator for immutable updates
- Throw `Error` with descriptive messages on illegal inputs
- See `lib/gameActions.ts` for the canonical pattern

### React components

- Use `"use client"` directive for client components
- Prefer `useReducer` for complex state (see `hooks/useUnoGame.ts`)
- Memoize with `memo()` + explicit comparator for expensive renders
- Use `useCallback` / `useMemo` for stable references in deps arrays
- Inline styles common for game animations and dynamic values

### Error handling

- Game logic: throw on invalid state, callers catch and log
- Hooks: `reportHookError()` helper logs in dev only
- Socket server: `try/catch` with `ackError()` pattern for acknowledgements

### Validation helpers

- Use inline validation functions for runtime checks (e.g., `requireChosenColor()` in `lib/gameActions.ts`)
- Replace TypeScript non-null assertions (`!`) with runtime validation when the value comes from external input
- Example: `requireChosenColor()` validates and returns `CardColor`, throws with clear message if invalid

### Multiplayer server patterns

- Use `crypto.randomBytes()` for generating secure IDs (room codes, invite IDs)
- Implement periodic cleanup intervals for memory management (presence records, invites, orphaned sockets)
- Add timeouts for user interactions that can block the game (e.g., pending color choice)
- Pass `io` server instance to handlers that need to broadcast updates

### Bot logic patterns

- Use `useRef` to access latest state in async callbacks (avoid stale closures)
- Read from `gameRef.current` inside timeout callbacks instead of captured state variables
- Cap iteration limits to prevent infinite loops (e.g., `MAX_DRAW_UNTIL_PLAYABLE`)

### ESLint compliance

- Avoid calling `setState` synchronously within `useEffect` bodies
- Use lazy `useState` initializers for values derived from localStorage or window
- Derive computed state with `useMemo` or simple const instead of `useState` + `useEffect`
- Move `setState` calls into `setTimeout` callbacks when they need to run after effects

## Formatting & Style

- Single quotes in server code, double quotes in components (match adjacent code)
- Semicolons at statement ends
- Trailing commas in multiline structures
- File headers: `//` comment block describing module purpose
- Section separators: `// ── Section Name ──` style dividers

## CSS / Theming

- Tailwind CSS 4 via PostCSS (`postcss.config.mjs`)
- Theme colors as CSS custom properties (`--ui-bg`, `--ui-text`, `--ui-accent-red`, etc.)
- Design authority: `DESIGN.md`; product intent: `PRODUCT.md`; boundaries and state flow: `docs/ARCHITECTURE.md`.
- Shared tokens live in `app/globals.css`; theme overrides in `app/club.css`, selected with `data-theme` on the root.
- Keep card faces in `UnoCard`, state-transition motion/audio in `useGamePresentation`, and dialogs in the native `Modal` primitive.
- Sound never gates turns. Do not queue voice or wait for clip durations.
- Online bots advance one published snapshot at a time; reconnect callbacks recheck live state.
- Match the tactile card world: Outfit UI lettering, Space Grotesk card numerals, Swiss Minimal faces, a colorful room-free arena whose mood follows the edition, and a bottom-cropped held hand. Cards live in UnoCard; direct tap/drag interaction lives in HandCard and canonical arena styling in app/arena.css (legacy geometry remains in app/table.css). Legal cards play on first activation; the shared cardGesture release predicate also drives drag readiness. Preserve historical table material assets and their provenance in public/textures; do not restore the rejected poker felt/rail or giant blue orbit background. Artwork and exact prompt provenance live in public/artwork; app/arena.css owns responsive sizing. Keep routine turn/color status accessible without a visible HUD; sound and room copy live in Menu. Do not add blocking splashes, mixed font systems, or another parallel component library.
- Presets compose only engine-supported rules in `lib/rulePresets.ts`. Classic, No Mercy and All Wild are shipped editions; do not label Flip or Flex playable until their decks and actions exist.
- Progress is honest device-local completed-round history (`lib/playerProgress.ts`), with idempotent result recording.
- Check phone layouts with six seats and a large scrolling hand, keyboard navigation, and reduced motion.
- Use `npm run format` for formatting. Do not edit managed `.delta/` worktrees as part of this checkout.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
