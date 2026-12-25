# Two backend instances

Omit Ioredis configuration (`REDIS_URL`) for the original single process.
For a local test, start Redis 7 with `docker run --rm -p 127.0.0.1:6379:6379 redis:7-alpine`.
From `server`, run `npm ci`, then in PowerShell:

```powershell
$env:REDIS_TEST_URL = "redis://127.0.0.1:6379"
node --test test/redisHub.test.js
```

This runs two HTTP/socket listeners with mocked MongoDB, no provider calls, and a unique test channel.

For two full servers, use separate terminals with the same local MongoDB replica set
(`MONGO_URI`), shared `JWT_SECRET`, `CLIENT_URL`, `REDIS_URL=redis://127.0.0.1:6379`
and `REDIS_CHANNEL=krikbuzz:local`. Use separate channels per environment. Keep
`GEMINI_ENABLED=false` and `LIVE_POLL_ENABLED=false` for offline testing.
Run `npm start` in each terminal with these additional variables:

| PORT | REDIS_WORKER | DEMO_WORKER | DEMO_AUTO_START |
| --- | --- | --- | --- |
| 5000 | true | true | true |
| 5001 | false | false | false |

Connect to `ws://127.0.0.1:5001/ws?matchId=demo&since=0` and join
`demo` via Socket.IO on either port. Reconnect with the last received sequence.
Use WebSocket transport or sticky sessions for Socket.IO polling.

Keep Redis private, with restricted access and TLS (`rediss://`) outside localhost.
Only the designated worker runs background jobs. Route manual simulation/live sync
to it. A second worker fails startup while the 30-second lease is held. Restart
the designated worker after a crash and lease expiry. Redis connection loss
triggers shutdown, so use process supervision. Pub/sub is ephemeral. Replay
deliveries from MongoDB and refresh other snapshots on reconnect.
