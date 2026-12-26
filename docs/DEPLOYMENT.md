# Deployment and operations

## Current topology

| Service | Configuration |
| --- | --- |
| Vercel | Frontend only, root client, Vite, npm ci, npm run build, dist |
| Render | Backend web service, root server, npm ci, npm start, health /api/health |
| MongoDB Atlas | Persistent database, authorized deployment network ranges |
| GitHub | main branch, reviewed changes only |

Frontend: https://krikbuzz-live-lime.vercel.app  
Backend: https://krikbuzz-live-backend-zwo7.onrender.com

The submission source includes the combined bonus release at `0665078`. Confirm the actual revision in each hosting dashboard independently. Keep Vercel's SPA rewrite for deep links and serve the manifest, worker scripts and icons as static files.

## Environment templates

Replace the placeholders below in local, untracked files or the hosting provider's environment settings. Omit unused optional values. Never use literal angle-bracket placeholders as credentials.

### Frontend ` Vercel or client/.env

```dotenv
VITE_API_BASE_URL=<backend-origin-without-api-suffix>
VITE_VAPID_PUBLIC_KEY=<public-application-server-key>
```

Vite exposes these values to the browser. Use the backend origin above for production. The client appends `/api` and derives WebSocket URLs. Rebuild after changing either value. The alert control is hidden without the public key.

### Backend ` Render or server/.env

```dotenv
NODE_ENV=<runtime-mode>
PORT=<http-port>
MONGO_URI=<mongodb-replica-set-uri>
JWT_SECRET=<private-random-signing-secret>
CLIENT_URL=<exact-frontend-origin>
SPORTMONKS_API_TOKEN=<private-provider-token>
LIVE_POLL_ENABLED=<true-or-false>
LIVE_POLL_INTERVAL_MS=<polling-interval-ms>
LIVE_POLL_HOURLY_BUDGET=<requests-per-hour>
GEMINI_ENABLED=<true-or-false>
GEMINI_API_KEY=<private-model-key>
GEMINI_MODEL=<supported-model-id>
DEMO_AUTO_START=<true-or-false>
DEMO_WORKER=<true-or-false>
REDIS_URL=<private-redis-url>
REDIS_CHANNEL=<environment-specific-channel>
REDIS_WORKER=<true-or-false>
VAPID_SUBJECT=<mailto-contact-or-https-url>
VAPID_PUBLIC_KEY=<same-public-key-as-frontend>
VAPID_PRIVATE_KEY=<server-only-private-key>
```

- The server requires a replica set URI and JWT secret. Production requires at least 32 bytes for the secret and an exact HTTPS client origin without a trailing slash. Render supplies the port and `RENDER` flag. The local port defaults to 5000.
- Enable polling only with a provider token. Defaults are 60,000 ms and 120 requests per hour. Confirm the account quota. Enable Gemini separately with a key and a model available to that account.
- For push, generate one VAPID pair with `npx web-push generate-vapid-keys` in `server/` after installing dependencies. Keep the private key on the backend and share the same pair across instances. Avoid recording or publishing key output.
- Enable automatic simulation only on the designated demo worker. For single-instance operation omit the Redis URL. For multiple instances set exactly one Redis worker. `REDIS_TEST_URL` is for an isolated test Redis only.

## Browser prerequisites

Use HTTPS or localhost. In the production build, check `/manifest.webmanifest`, `/sw.js`, the three PNG icons and `/wicket-alerts/sw.js`. The root worker owns the shell and bypasses the more specific push scope. Neither worker should receive an HTML rewrite in place of JavaScript. Voice and notification permissions are requested only through user actions.

For isolated local development, explicitly disable live polling, Gemini, demo auto-start and demo worker. Do not enable production integrations just to run unit tests. Never put a secret into a VITE_ variable.

On Render, production Express trusts one proxy hop when `RENDER=true`. Verify the rightmost forwarded address against the actual ingress before relying on IP limits.

## Operational checks

- Atlas: allow the deployment's outbound ranges, use a least-privilege database user; do not disable TLS validation.
- Render: inspect startup, MongoDB connection and health; no repeated TLS or proxy errors.
- Vercel: verify production domain, API base URL and direct route refresh.
- When live matches are absent, a ready feed can legitimately have no activeIds.
- If chat returns 503, inspect sanitized Gemini quota/timeout/model logs; moderation stays fail closed.
- Demo worker: verify deliveries and summary updates only when running.
- Free Render can spin down; wake-up delays and interrupted continuous work are disclosed limitations.

## Optional Redis scale-out

See [Redis setup](../server/REDIS.md) for exact setup. Use private Redis 7, shared MongoDB and JWT configuration, a common channel and one designated worker. Route manual sync/simulation to that worker. Prefer WebSocket transport or sticky sessions if Socket.IO long polling is enabled. Production two-instance hosting has not yet been validated; do not claim a deployed load balancer.

## Release process

Review git status and explicit staged files; do not stage .env, node_modules, dist, temporary screenshots or unrelated local edits. Push only after approval. Confirm both relevant dashboards report successful deployment, then perform the final checklist. To roll back, use a known-good deployment/commit and verify health; do not reset database data as part of routine rollback.
