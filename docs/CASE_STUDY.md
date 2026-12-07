# Engineering case study: real-time card game

A responsive multiplayer card game with private online rooms, local bots, configurable rule profiles and an immutable game engine.

## The problem

A real-time game must feel immediate while maintaining correct turn order, private hands and consistent state across unreliable connections. Visual effects cannot govern gameplay timing.

## Architecture

```mermaid
flowchart LR
    A[Player interface] --> B[Local controller]
    A --> C[Socket client]
    C --> D[Authoritative server]
    B --> E[Shared rule engine]
    D --> E
```

| Decision | Engineering rationale |
| --- | --- |
| Immutable state snapshots | Deterministic transitions, regression tests and predictable UI updates. |
| Authoritative online server | Validates membership, actions and turn ownership; exposes only recipient-specific hands. |
| Separate presentation layer | Sound and card motion follow state rather than delaying game actions. |
| Reconnect identity and seat ownership | A returning player resumes the original seat; stale transport events cannot evict the replacement. |
| Shared bot strategy | Local and server-driven opponents use the same legality rules. |

## Try the scenarios

```sh
npm ci
npm run dev
```

Open http://localhost:3004, play against bots, then open a separate browser session to create and join a private room. Test a refresh during an active turn, make a Wild color selection and complete a rematch. Inspect how the game handles invalid moves and private hands.

## Verification

```sh
npm run lint
npm run check:types
npm run check:game
npm run check:audio
npm run build
```

Start the socket service separately before running `npm run check:multiplayer`. The suite covers room membership, private-hand projections, reconnects, pacing, multiple editions and deck conservation. CI also checks production dependencies.

[Architecture and state model](ARCHITECTURE.md) · [Design](../DESIGN.md) · [Product](../PRODUCT.md)

## Trade-offs

Rooms are in memory and do not survive a socket server restart. A persistent process is required for online multiplayer; the serverless frontend alone cannot host sockets. Local progress is browser-specific. The project does not claim global rankings or tournament scoring.
