# Live fleet map

**Live demo:** https://live-fleet-map.vercel.app (accounts in [server/src/seed.ts](server/src/seed.ts)). The API sleeps when idle, so the first visit can take about a minute.

A dispatch dashboard that follows 300 simulated drivers in Cairo in real time. Dispatchers assign and cancel rides; everyone signed in sees the change at once.

![Dashboard with the driver list, clustered map and selected driver](docs/dashboard.png)

It is a demo project, built with Claude Code, that focuses on three problems: keeping a busy map fast, keeping real-time data correct when the connection drops, and signing in with HttpOnly cookies.

**Stack:** Next.js 16, React 19, TypeScript, TanStack Query and Virtual, MapLibre, Tailwind CSS 4, Express 5, Socket.IO 4, SQLite, Vitest, Playwright.

## Run it

Needs Node.js 22.13 or later. No API keys.

```bash
npm ci
npm run dev
```

Open http://localhost:3210. The two demo accounts, a dispatcher and a viewer, are in [server/src/seed.ts](server/src/seed.ts).

| Command | What it does |
|---|---|
| `npm test` | Unit and integration tests, using real HTTP and Socket.IO connections |
| `npm run build && npm run e2e` | Browser tests against the production build |
| `npm run lint`, `npm run typecheck` | Static checks |

## How it is built

```
web (UI) ──HTTP──▶ api (controllers) ──▶ services ──▶ data (repositories) ──▶ SQLite
    ▲                                       │
    └──────Socket.IO── realtime (gateway) ◀─┘
```

Each layer calls only the one below it. Controllers check the request, session and permission. Services hold the rules. Repositories hold the SQL. `shared` has the types and event names used by both sides.

### A map with hundreds of moving drivers

- Each driver sends its own GPS fix every second. The browser buffers them and applies one update per second ([fleet-store.ts](web/src/lib/fleet-store.ts)).
- React never renders a marker. The store sends all drivers to one MapLibre source, drawn with WebGL and clustered when zoomed out ([fleet-map.tsx](web/src/components/fleet-map.tsx)).
- Ride changes skip the buffer and appear immediately.
- A driver silent for 10 seconds is shown as "No signal".
- The list renders only the visible rows.

### Correct after a dropped connection

- Events sent while a browser is offline are lost, so every reconnect loads a full snapshot. The header says "Live" only after it arrives ([fleet-connection.ts](web/src/lib/fleet-connection.ts)).
- Each fix and ride change carries a growing number. Late or repeated events, and older snapshots, never overwrite newer data.
- While the socket is down, the dashboard polls every 5 seconds.
- Sockets open with a single-use ticket that lasts 30 seconds, because the cookie does not reach an API on another site.
- Commands include the version the dispatcher saw. If two dispatchers act on one driver, the second gets a conflict instead of overwriting the first.

### Security

| OWASP Top 10:2025 | In this project |
|---|---|
| A01 Broken Access Control | The API checks session and role on every request. CSRF token and origin check on every change. Sockets need a single-use ticket and the right origin |
| A02 Security Misconfiguration | Unsafe production settings stop the server. Security headers, one allowed origin |
| A03 Supply Chain Failures | Lockfile, audit in CI and weekly, Dependabot, CI actions pinned to commits |
| A04 Cryptographic Failures | scrypt at OWASP's cost, random 256-bit tokens, session ids stored hashed |
| A05 Injection | Parameterised SQL, Zod validation, content security policy |
| A06 Insecure Design | Version checks on commands, sign-in limits, request size limits |
| A07 Authentication Failures | HttpOnly, SameSite cookie; Secure in production. New session at each sign-in; sign-out and expiry also close open sockets |
| A08 Integrity Failures | Ride rules are enforced on the server and in the database, not trusted from the client |
| A09 Logging and Alerting | JSON security log with an `alert` level, and an audit table of ride changes |
| A10 Exceptional Conditions | One error handler that hides details, transactions that roll back, access refused by default |

## Limits

- Drivers are simulated and do not follow roads.
- On the live demo, sign-ins reach the API through Vercel, so the per-address limit counts Vercel's servers rather than each visitor. The per-account limit is not affected.
- Positions are kept in memory and one API process is assumed. More processes would need Redis for Socket.IO, sign-in limits and positions.
- The log marks events that need an alert but sends none. That needs a log service.
- The web page's content security policy still allows inline scripts, which Next.js needs unless each request gets a nonce.
- Every browser receives every driver. A larger fleet should send only the visible area.
- On a free host the API sleeps when idle, so the first sign-in can take about a minute, and restarting resets the database.
- SQLite support in Node.js 22 is marked experimental and prints a warning.
- There is no sign-up, password reset or multi-factor sign-in.

Map tiles by [OpenFreeMap](https://openfreemap.org), data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
