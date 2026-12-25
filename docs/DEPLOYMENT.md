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

The reported combined-feature deployment used commit 8140b9638b03687eb8f9926a3e43ede144716b23. SPA refresh fix f7dbcb2 added client/vercel.json. Confirm actual deployed revisions in both dashboards before final acceptance.

## Public frontend configuration

Set VITE_API_BASE_URL to https://krikbuzz-live-backend-zwo7.onrender.com (no /api suffix). Native WebSocket and Socket.IO derive URLs from the base. Rebuild frontend when this changes. Keep Vercel root client and the existing SPA rewrite to index.html, so direct navigation and refresh reach React Router.

## Backend environment reference

Use the committed example and server configuration as authoritative. Values below describe the intended configuration; do not print private values or copy them to Vercel.

| Variable | Purpose / recommended configuration |
| --- | --- |
| NODE_ENV | production on Render |
| NODE_VERSION | 24.20.0, previously tested |
| PORT | Injected by Render; local 5000 |
| MONGO_URI | Private Atlas URI |
| JWT_SECRET | Private random secret of at least 32 bytes in production |
| CLIENT_URL | Exact frontend HTTPS origin, no trailing slash |
| SPORTMONKS_API_TOKEN | Private provider token |
| LIVE_POLL_ENABLED | true for intentionally activated live service |
| LIVE_POLL_INTERVAL_MS | 60000 |
| LIVE_POLL_HOURLY_BUDGET | 120 |
| GEMINI_API_KEY | Private Gemini key |
| GEMINI_MODEL | Configured supported model; recorded default gemini-3.5-flash-lite |
| GEMINI_ENABLED | true for AI moderation; verify quota and model |
| DEMO_AUTO_START | Enable only on designated demo worker |
| DEMO_WORKER | true on designated simulator instance |
| REDIS_URL | Optional private Redis URL; omit for single instance |
| REDIS_CHANNEL | Environment-specific pub/sub channel |
| REDIS_WORKER | Designate exactly one worker when Redis enabled |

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
