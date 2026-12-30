# UNO — Small cards. Big rivalry.

A responsive multiplayer UNO game for solo play against bots or private online rooms up to six players, built with **Next.js 16.5**, **React 19**, **TypeScript**, and **Socket.IO**.

[**Play now →**](https://uno-wheat-ten.vercel.app) &nbsp;·&nbsp; [Deployment & Ops](docs/DEPLOYMENT.md) &nbsp;·&nbsp; [Architecture](docs/ARCHITECTURE.md) &nbsp;·&nbsp; [Case Study](docs/CASE_STUDY.md)

![UNO gameplay preview showing Classic UNO, No Mercy, and live cut-paper card play](docs/screenshots/uno-hero.gif)

_Captured directly from the live Next.js build (`1280×720`)._

## Quickstart

Requires **Node.js 22+** and **npm**.

```sh
npm ci
npm run dev
```

Open **[http://localhost:3004](http://localhost:3004)**. The Next.js frontend runs on `:3004` and the Socket.IO server runs on `:3001` with zero configuration.

## Highlights

- **Four game editions + house rules**: **Classic UNO**, **UNO Show ’Em No Mercy** (Mercy Rule knockouts, draw stacking, Color Roulette), **UNO All Wild**, and **UNO Flip** (112 double-sided Light/Dark cards with 3D table-flip animation), plus customizable rule profiles, **Wild Draw Four challenge**, **official points match**, **2v2 Teams**, and end-to-end **pair play**.
- **Smart local & online bots**: Casual, Standard, and Tactical bot levels with public-info strategy, pair-play support, and catchable missed UNO calls.
- **Private 6-seat online rooms**: Room codes, friend codes & invites, private per-player hands (never leaking opponent cards), `reconnectToken` session recovery, quick table reactions (mutable & rate-limited), and cold-start `/health` server wake UX.
- **Cut-paper craft & accessibility**: crisp SVG cut-paper cards, reduced-motion parity, roving keyboard navigation (`D` draw, `P` pass, `U` UNO, `M` menu), and live-region screen-reader turn announcements.

## Verification

```sh
npm run lint
npm run check:types
npm run check:game
npm run check:audio
npm run check:mobile
npm run test:unit
npm run build
```

For multiplayer protocol & 2-browser Playwright E2E tests:

```sh
# Start socket server for check:multiplayer:
npm run dev:socket
npm run check:multiplayer

# Run 2-browser online create/join/play/reconnect E2E (starts servers automatically):
npm run test:e2e
```

## Documentation

- [Deployment, Environment & Project Map](docs/DEPLOYMENT.md)
- [Mobile Release Guide](MOBILE_RELEASE.md)
- [Engineering Architecture](docs/ARCHITECTURE.md)
- [Product Case Study](docs/CASE_STUDY.md)
- [Repository Audit & PR Triage](docs/AUDIT.md)
- [Product Spec](PRODUCT.md) · [Design System](DESIGN.md) · [Agent Guidelines](AGENTS.md) · [Contributing](CONTRIBUTING.md)

## Disclaimer

This is an independent, free-to-play fan-made card game project built for fun and learning. It is not affiliated with, endorsed by, or sponsored by Mattel, Inc. UNO is a trademark of Mattel, Inc.
