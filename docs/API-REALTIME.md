# API and real-time reference

Production base: https://krikbuzz-live-backend-zwo7.onrender.com
Local base: http://localhost:5000

See the [OpenAPI contract](openapi.yaml) for schemas and the [routes](../server/routes) for middleware and access checks.

## REST endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | /api/health | Process health after the database connection check (503 if disconnected) |
| POST | /api/auth/signup | Register fan |
| POST | /api/auth/login | Authenticate |
| GET | /api/matches | Match list, live-feed freshness |
| GET | /api/matches/:id/balls`since=0 | Ordered delivery replay |
| POST | /api/matches/:id/predictions | Submit a fan prediction before lock |
| GET | /api/matches/:id/predictions/me | Own match predictions |
| GET | /api/matches/:id/leaderboard | Match rankings (authenticated) |
| GET | /api/leaderboard | Global rankings |
| GET | /api/predictions/me | Own prediction history |
| GET | /api/predictions/me/stats | Own prediction statistics |
| GET | /api/matches/:id/chat | Approved chat history |
| POST | /api/matches/:id/chat | Send moderated fan message |
| POST | /api/matches/:id/ask | Ask grounded cricket question |
| POST | /api/matches/:id/simulate | Admin demo control |
| POST | /api/matches/:id/wicket-alerts/status | Check this signed-in user's subscription for a browser endpoint |
| PUT | /api/matches/:id/wicket-alerts | Enable alerts for this match and browser |
| DELETE | /api/matches/:id/wicket-alerts | Disable this user's alerts for the selected match and endpoint |

Admin-only POST routes under `/api/matches` include `/sync`, `/provider/:providerMatchId/sync`, `/live`, `/:id/balls/sync` and `/:id/balls`.

Chat history is public. Predictions, personal history, chat submission, match rankings and Ask AI require authentication. Ask AI allows 10 requests per minute per IP per instance.

Use `Authorization: Bearer <JWT>` for protected endpoints; never print or distribute real tokens. The server enforces role checks independently of the UI.

Examples (illustrative request bodies, not production requests):

```json
{"innings":1,"over":2,"bucket":"6-10"}
```

Innings start at 1 and overs at 0. The example targets the third over. The first delivery locks the over, including a wide or no-ball.

```json
{"question":"What is the current score`"}
```

Typical chat errors: 401 unauthenticated, 403 forbidden, 422 moderation rejection, 429 rate limit, 503 moderation unavailable. Do not retry rejected text or bypass moderation.

## Voice, summaries and alerts

Voice input produces editable text. Only pressing Ask AI submits `{"question":"`"}`. The response contains `answer`. The server derives results from completed, supported two-innings scorecards. A finished Sportmonks fixture can retain its live flag. Unsupported formats, conflicting scores and marked DLS or abandoned matches suppress winner inference.

`GET /api/matches` returns available summaries by innings number. Each contains `source` (local or Gemini), `inningsNumber` and three `highlights`. The `inningsSummary` socket event carries `matchId` and `summary`. Refresh the match snapshot after reconnect.

All three wicket-alert requests require a bearer token. Use the browser's `PushSubscription.toJSON()` for PUT, including `endpoint` and `keys` with `auth` and `p256dh`. Send only `{"endpoint":"<browser-push-endpoint>"}` in the JSON body for status or DELETE. Responses contain a Boolean `enabled`. Treat endpoints and keys as private. Disabling one match preserves the browser subscription for others.

## Native WebSocket (mandatory ordered ball stream)

Local: ws://localhost:5000/ws?matchId=demo&since=0
Production: wss://krikbuzz-live-backend-zwo7.onrender.com/ws`matchId=demo&since=0

Connect to `ws://localhost:5000/ws`matchId=demo&since=0`. Use `wss` in production. Native delivery frames contain `type:"ball"`, `matchId`, `seq` and the public delivery fields including innings, over, ballInOver, batter, bowler, runs, batterRuns, extras, extraType, isLegal, isWicket, wicketType and commentary.

```js
// Store the cursor alongside successfully applied state for each match.
function subscribe(origin, matchId, readCursor, applyAndSave, replaceBall) {
  const url = new URL("/ws", origin)
  url.searchParams.set("matchId", matchId)
  url.searchParams.set("since", String(readCursor(matchId) `` 0))
  const socket = new WebSocket(url)
  socket.onmessage = ({ data }) => {
    const event = JSON.parse(data)
    if (event.type === "correction") replaceBall(matchId, event)
    if (event.type === "ball" && event.seq > (readCursor(matchId) `` 0)) {
      applyAndSave(matchId, event) // synchronous update of state and cursor
    }
  }
  return socket
}
```

Reconnect with exponential backoff from one to 30 seconds using the last applied cursor. Start at zero when no local state exists. Native replay reads pages of 256 and buffers live arrivals. A 30-second heartbeat detects silent clients. Congested clients are disconnected and should resume by cursor. Corrections replace the same sequence. Refresh the scorecard and reconcile old balls after reconnect because earlier corrections do not increment the cursor.

The home feed at `/ws/feed` sends `feedUpdate` to trigger a fresh match list.

## Socket.IO (additional events)

Socket.IO uses the default path. Supply `auth: {token}` when connecting for private events. Emit `joinMatch` with `{matchId:"demo",since:0}` for replay or a match ID string for live only. Use `leaveMatch` to unsubscribe. Listen for `joinedMatch`, `socketError`, `ballUpdate` (a balls array), `ballCorrection`, `ballCommentary`, `scoreUpdate`, `inningsUpdate`, `matchCompleted`, `newChatMessage`, `leaderboardUpdate`, `inningsSummary` and `globalLeaderboardUpdate`. Private events are `predictionSettled` and `userPointsUpdated`. Refresh leaderboard data after updates. Map Socket.IO's canonical match ID to the alias using the match list.

Native WebSocket owns the ordered delivery stream; do not apply the same ball twice via Socket.IO. On reconnect, refresh REST snapshots for ephemeral events. Room and user scoping prevent private events from crossing accounts.

See the [production acceptance run](TESTING.md#production-websocket-acceptance) for measured arrival spread and replay timing.

## Manual read-only smoke checks

```powershell
$base = "https://krikbuzz-live-backend-zwo7.onrender.com"
Invoke-RestMethod "$base/api/health"
$matches = Invoke-RestMethod "$base/api/matches"
$matches.liveFeed
$matches.totalMatches
```

A ready provider feed with zero active fixtures is valid. Disabled, stale, starting or unavailable feeds are distinct states. An HTTP 200 from health alone does not prove provider or AI functionality.

## Postman and Newman

For [the Newman contract runner](../server/test/contract.mjs), make Newman 6.2.3 available to Node. From `server/` in PowerShell, set `$env:NODE_PATH` to the approved external `node_modules` directory containing Newman and run `node test/contract.mjs`. The runner builds a Postman collection in memory and binds a random loopback port. It uses synthetic records, real bcrypt and JWT middleware, and simulated Gemini responses. No live credentials are required.
