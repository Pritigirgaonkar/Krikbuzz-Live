# Krikbuzz Live backend

Node.js cricket scores, live delivery replay, moderated fan chat and over predictions. The REST contract is in [docs/openapi.yaml](docs/openapi.yaml). The server also supports native WebSocket and Socket.IO clients on one HTTP port.

## Architecture

- Express routes in [server/routes](server/routes) apply authentication and role checks before controllers. [Mongoose models](server/models) represent users, matches, balls, predictions and chat.
- Sportmonks fixture mapping, delivery reconciliation and the demo simulator share a transactional scoring path. A match write serializes prediction submission and settlement. Committed deliveries flow through `publishCommit` to both transports. A failed transaction must produce no live notification.
- Replay reads stored balls ordered by `seq`. The unique keys cover user email, provider fixture identity, match and sequence, match and provider ball ID, and match/user/innings/over predictions. Provider keys use partial indexes. Verify the actual database indexes before serving traffic.
- Ask computes facts locally. Gemini can select among supplied sentences. Commentary runs asynchronously after publication. Moderation must approve a message before storage or broadcast.

## Setup

Use Node 24 (tested with 24.20.0), npm and a transaction-capable MongoDB replica set or Atlas cluster. Use an isolated development database. Starting Mongoose can create collections and indexes.

1. From the repository root run `cd server` and `npm ci` on a fresh checkout.
2. Create `server/.env` from [the example](server/.env.example) only if absent. Keep credentials outside version control. Leave polling and automatic simulation disabled during setup.
3. Set the required connection and signing secrets, then run `npm start` or `npm run dev`. Default HTTP origin is `http://localhost:5000`.
4. Check `GET /api/health` and `GET /api/matches`. Health reports process liveness. It does not prove Atlas, Sportmonks or Gemini availability.

| Variable | Use |
|---|---|
| `MONGO_URI` | Required MongoDB connection string. Use TLS, a restricted database user and approved network access. |
| `JWT_SECRET` | Required independent high-entropy signing secret. Production enforces at least 32 bytes. |
| `NODE_ENV`, `PORT` | Set production mode explicitly. Port defaults to 5000. |
| `CLIENT_URL` | Exact browser origin. Production requires HTTPS with no path or trailing slash. Development allows all origins when unset. |
| `SPORTMONKS_API_TOKEN` | Needed for Sportmonks requests. |
| `LIVE_POLL_ENABLED`, `LIVE_POLL_INTERVAL_MS`, `LIVE_POLL_HOURLY_BUDGET` | Opt-in provider polling on one process. Defaults are off, 60000 ms and 120 attempts per hour. |
| `GEMINI_ENABLED`, `GEMINI_API_KEY`, `GEMINI_MODEL` | Enable only with approved API access. Default model is `gemini-3.5-flash-lite`. Chat moderation needs Gemini. |
| `DEMO_WORKER`, `DEMO_AUTO_START` | Designate one production instance. Automatic startup is opt-in and writes continuously. |

## REST for clients

Send JSON and use `Authorization: Bearer <token>` for protected operations. Signup creates fans only. Login returns a seven-day HS256 JWT. The server reads the current role from the database. Passwords use bcrypt cost 12. Signup accepts at least 6 characters and at most 72 UTF-8 bytes. Never send secrets in query strings.

Paths below are relative to `/api`. Use a MongoDB match ID or `demo` for `:id`. Responses may include extra fields. Errors normally contain `message`. Handle 400 for invalid requests, 401 for missing or invalid identity, 403 for insufficient role, 404 for missing resources, 409 for conflicts and 429 for throttling.

| Method and path | Access | Request and successful response |
|---|---|---|
| GET `/health` | Public | 200 `{status,message}` |
| POST `/auth/signup` | Public | `{name,email,password}` -> 201 `{token,user:{id,name,email,role}}` |
| POST `/auth/login` | Public | `{email,password}` -> 200 same envelope |
| GET `/matches` | Public | Optional `status=live, upcoming, completed` -> 200 `{totalMatches,matches:[...]}`. Use `id` for the public alias and `_id` for canonical room events. |
| GET `/matches/:id/balls?since=0` | Public | 200 `{balls:[...]}` ordered by sequence, strictly after the cursor |
| POST `/matches/:id/predictions` | Fan | `{innings,over,bucket}` -> 201 `{message,prediction}`. Duplicate or started over returns 409. |
| GET `/matches/:id/leaderboard` | Bearer | 200 `{leaderboard:[{rank,user:{id,name},totalPoints,correctPredictions,totalPredictions,...}]}` |
| POST `/matches/:id/chat` | Fan | `{text}` -> 201 `{message,chat:{id,user,text,createdAt,moderationStatus}}`. Rejection returns 422. Unavailable moderation returns 503. |
| POST `/matches/:id/ask` | Bearer | `{question}` -> 200 `{answer}`. Examples include "Current score?", "Who scored the most runs?" and "How many runs has India scored?" |
| POST `/matches/:id/simulate` | Admin | Demo only. 200 `{message,matchId,status}`. Already active or a non-designated production worker returns 409. |

Additional routes include public `GET /matches/:id/chat` (latest 50 approved messages in chronological order) and `GET /leaderboard`. Authenticated history is available at `GET /matches/:id/predictions/me`, `GET /predictions/me?page=1&limit=25` and `GET /predictions/me/stats`. Admin-only POST paths include `/matches/sync`, `/matches/provider/:providerMatchId/sync`, `/matches/live`, `/matches/:id/balls/sync` and manual demo insertion at `/matches/:id/balls`.

Overs are zero-based for predictions. Buckets are `0-5`, `6-10` and `11+`. Exact, adjacent and other guesses award 10, 3 and 0 points. Wides and no-balls start an over but do not advance the legal-ball count. A score contains runs, wickets and legalBalls. Display overs as completed overs followed by remaining legal balls. Run rate is runs * 6 / legalBalls, or zero before the first legal ball.

Auth shares 20 requests per minute per IP. Ask allows 10 per minute per IP. Chat reserves five attempts per fan in a rolling ten seconds. Chat and Ask accept up to 500 trimmed characters. Treat all displayed text as untrusted and render it as text.

## Live stream and reconnect

Connect to `ws://localhost:5000/ws?matchId=demo&since=0`. Use `wss` in production. Native delivery frames contain `type:"ball"`, `matchId`, `seq` and the public delivery fields including innings, over, ballInOver, batter, bowler, runs, batterRuns, extras, extraType, isLegal, isWicket, wicketType and commentary.

```js
// Store the cursor alongside successfully applied state for each match.
function subscribe(origin, matchId, readCursor, applyAndSave, replaceBall) {
  const url = new URL("/ws", origin)
  url.searchParams.set("matchId", matchId)
  url.searchParams.set("since", String(readCursor(matchId) ?? 0))
  const socket = new WebSocket(url)
  socket.onmessage = ({ data }) => {
    const event = JSON.parse(data)
    if (event.type === "correction") replaceBall(matchId, event)
    if (event.type === "ball" && event.seq > (readCursor(matchId) ?? 0)) {
      applyAndSave(matchId, event) // synchronous update of state and cursor
    }
  }
  return socket
}
```

Reconnect with exponential backoff and jitter using the last applied cursor. Start at zero when no local state exists. Native replay reads pages of 256 and buffers live arrivals. A 30-second heartbeat detects silent clients. Congested clients are disconnected and should resume by cursor. Corrections replace the same sequence. Refresh the scorecard and reconcile old balls after reconnect because earlier corrections do not increment the cursor.

Socket.IO uses the default path. Supply `auth: {token}` when connecting for private events. Emit `joinMatch` with `{matchId:"demo",since:0}` for replay or a match ID string for live only. Use `leaveMatch` to unsubscribe. Listen for `joinedMatch`, `socketError`, `ballUpdate` (a balls array), `ballCorrection`, `ballCommentary`, `scoreUpdate`, `inningsUpdate`, `matchCompleted`, `newChatMessage`, `leaderboardUpdate` and `globalLeaderboardUpdate`. Private events are `predictionSettled` and `userPointsUpdated`. Refresh leaderboard data after updates. Map Socket.IO's canonical match ID to the alias using the match list.

## Demo and deployment

1. Deploy a single backend instance for the current in-process broadcasting design. Set `NODE_ENV=production`, configure secrets, enable TLS at the proxy, forward WebSocket upgrades on both paths and use idle timeouts longer than the heartbeat. Configure proxy IP handling only for verified proxy hops. Monitor 429 responses.
2. Validate Atlas access, transactional writes and indexes in a separate approved environment. Keep Sportmonks polling on one designated instance. Monitor provider budget, sequence lag, connection counts, moderation failures and delivery latency.
3. Only with continuous-write approval, set `DEMO_WORKER=true` and `DEMO_AUTO_START=true` on **one** instance. Startup reuses the lowest-ID non-Sportmonks demo or creates a simulation fixture if absent. Confirm the selected fixture before enabling. Manual starts require an administrator and an existing demo.
4. The two-second scheduler skips overlapping ticks. A transaction checks a ten-second per-match ownership lease before writing. Synchronize worker clocks. After an abrupt restart the replacement may wait for the lease. The simulator reads the highest stored sequence and starts a fresh T20 cycle after completion. Historical deliveries remain available. Each cycle reserves 20 prediction over slots internally while public over numbers remain zero-based.
5. Send SIGTERM or SIGINT for shutdown. Allow in-flight simulation and polling to finish before closing sockets and MongoDB. Disable automatic startup and restart to stop an automatic simulator. No public stop route exists.

### Production live polling

On 23 December 2026, both livescores and fixture responses reported an `X-RateLimit-Limit` of 180. Treat this as a shared ceiling until the account window and bucket scope are confirmed. The [Cricket API v2 rate-limit guide](https://docs.sportmonks.com/v2/cricket-api/api-rate-limit) describes hourly windows but its default quota differs from the observed headers.

Serve the Home Page API and WebSocket on the worker instance. Its feed state and notifications are process-local. Route upgrades for `/ws/feed` as well as `/ws` and Socket.IO. After a cycle, `{"type":"feedUpdate"}` tells browsers to refresh `GET /api/matches`. Individual ball streams and Socket.IO score events still publish after transaction commit. The Home Page also refreshes from Express every 30 seconds to recover missed notifications.

The response's `liveFeed` contains `state`, verified `activeIds` (provider IDs), and `lastSuccess` (UTC or null since restart). Only a ready feed with no active fixtures confirms an empty list. Disabled, starting, partial, unavailable and stale states are distinct. Partial cycles expose only verified matches and do not advance the full synchronization time. Scores expire after twice the adaptive interval plus ten seconds without verification. Discovery follows newly listed fixtures and continues following pending ones through completion. Restart recovery considers stored live fixtures started within the last seven days.

Leave `LIVE_POLL_ENABLED=false` during local development and on every process except one designated worker. After approval, start with `LIVE_POLL_INTERVAL_MS=60000` and `LIVE_POLL_HOURLY_BUDGET=120` if the subscription has sufficient remaining quota. Check the account's actual plan and reserve capacity for manual imports and other clients. The code's maximum of 150 attempts per rolling hour is a local guard, not a confirmed provider entitlement.

Each cycle uses one livescores discovery request plus one detail request per pending fixture, including previously live matches awaiting a final result. At a 120-attempt budget the worker waits at least the following intervals after each cycle, before retries or backoff.

| Pending fixtures | Minimum delay | Approximate attempts/hour |
| ---: | ---: | ---: |
| 0 | 60 s | 60 |
| 1 | 60 s | 120 |
| 2 | 90 s | 120 |
| 4 | 150 s | 120 |

The worker uses the larger of the configured interval and `ceil((1 + pending) × 3600000 / budget)` milliseconds. Accepted intervals range from 10 seconds to one hour, and budgets from 2 to 150. Each retry counts against the budget. HTTP 429 pauses requests for Retry-After or one hour. The counter lives in memory and resets on restart, so monitor aggregate usage across restarts and separate API callers. Browser refreshes read Express and do not trigger provider polling.

## Verification

From `server` run the regression suites together.

```sh
node --test test/phase6.test.js test/phase7.test.js test/predictions.test.js test/liveSync.test.js
```

For [the Newman contract runner](server/test/contract.mjs), make Newman 6.2.3 available to Node. In PowerShell, set `$env:NODE_PATH` to the approved external `node_modules` directory containing Newman and run `node test/contract.mjs`. The runner builds a Postman collection in memory and binds a random loopback port. It uses synthetic records, real bcrypt and JWT middleware, and simulated Gemini responses. No live credentials are required.

These tests verify local contracts, timeouts/fallback behavior, replay, roles, settlement, worker ownership and 50-client latency. They cannot establish production latency, durable Atlas storage, or model quality. Live acceptance needs separately authorized test identities, writes, API usage and a restart check. Verify that a prediction settles once, the owner's private event arrives, leaderboard totals agree, approved chat can be read after restart and the next demo sequence exceeds the previous maximum.

### Phase 8 integration blockers

Local verification passed 21 Node tests and 50 Newman assertions across 25 requests. These results used isolated storage. Production acceptance remains open.

- **MongoDB Atlas** returned `ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR` on all three nodes, including an IPv4 retry. Restore connectivity with certificate verification enabled, then check the existing records and indexes. Confirm the approved administrator and fan credential sources before testing authenticated delivery, permanent settlement, leaderboard updates, chat persistence and sequence recovery after a restart. Obtain approval for writes and separate approval for continuous simulation.
- **Gemini** returned HTTP 200 for the default model metadata and advertised `generateContent` support. All four generation requests timed out at five seconds. Local score and commentary fallbacks worked, and chat rejected unmoderated messages. Verify successful generation and moderation with an approved API budget before enabling live chat.

## Limitations and scaling to 100,000 fans

- Gemini has a five-second request deadline and process-local limits of six active calls and 30 calls per minute. Unsupported questions return an unavailable answer. Generated commentary wording is cached in memory. After restart replay uses stored delivery text. Chat fails closed when moderation is unavailable. Budget moderation separately from commentary before scaling.
- The cadence depends on database latency. REST replay from zero grows with history. Native subscriptions and Socket.IO rooms currently live in the serving process. A lease coordinates writers but does not distribute events to other servers.
- For 100,000 fans, put stateless gateways behind a WebSocket-aware load balancer. Partition an ordered durable event stream by match. Publish via a transactional outbox and deduplicate by match and sequence. Use shared Socket.IO room distribution and native gateway subscriptions. Keep private events on authenticated user channels. Use sticky routing if polling is enabled.
- Cache score snapshots and ranked pages, share rate limits across instances, isolate AI queues, index replay ranges and archive cold history with a preserved replay path. At one 500-byte frame every two seconds for 100,000 subscribers, raw payload traffic alone is about 25 MB/s before protocol overhead. Validate capacity with sustained traffic, slow clients, rolling restarts and reconnect bursts before claiming this scale.
