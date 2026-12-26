# Krikbuzz Live — Real-time Cricket Engagement Platform

**BEEP Full Stack Developer Round 2 assignment** | Priti Girgaonkar

Krikbuzz Live combines live cricket scores and ordered ball-by-ball updates with over predictions, rankings, moderated fan chat and grounded cricket AI. An explicitly labeled simulated demo makes the experience available when no real match is live.

- [Live frontend](https://krikbuzz-live-lime.vercel.app)
- [Production backend](https://krikbuzz-live-backend-zwo7.onrender.com) ` [Backend health](https://krikbuzz-live-backend-zwo7.onrender.com/api/health)
- [Match API](https://krikbuzz-live-backend-zwo7.onrender.com/api/matches)
- [GitHub repository](https://github.com/Pritigirgaonkar/Krikbuzz-Live)

**Final review** ` [89/89 automated checks and production evidence](docs/TESTING.md) ` [Six-minute walkthrough](docs/WALKTHROUGH.md)

To try the app, open the [demo match](https://krikbuzz-live-lime.vercel.app/matches/demo). Watch the scorecard without signing in. Sign in as a fan to predict an over, join chat or ask a question. The demo repeats independently of the Sportmonks schedule.

## Features

| Module | Functionality |
| --- | --- |
| Authentication | Signup, login, JWT, fan/admin access, protected pages |
| Matches | Live, upcoming and completed listings, dynamic match details, scorecard and commentary |
| Real-time | Native WebSocket delivery stream with cursor replay; Socket.IO for scores, chat and other events |
| Predictions | Next-over run buckets (0–5, 6–10, 11+), server-side lock and settlement; 10/3/0 points |
| Rankings | Match and global leaderboards, personal prediction history and accuracy |
| Fan chat | Authenticated fan messages, AI moderation, rate limit and fail-closed moderation |
| Ask the Match | Grounded score, wicket, overs, run rate, scorer and supported match-result questions |
| Demo | Backend-generated delivery every three seconds while the worker is running; repeated match cycles |
| G1 bonus | Redis pub/sub across two hubs, worker exclusion and shared fan rate limiting |
| G2 bonus | Three grounded highlights for completed innings, with explicitly labeled fallback |
| B1 ` Voice Ask the Match | Dictate, edit and confirm a question of up to 500 characters. Listen to the returned answer or stop playback. |
| B2 ` Offline PWA | Install the app and reopen up to 15 viewed scorecards with sync times. Reconnect to refresh. |
| B3 ` Wicket notifications | Opt into Web Push per match and device. Tap a real or demo wicket alert to open that match. |

## Stack and architecture

React, Vite, JavaScript, Tailwind CSS, React Router, Axios, Context API and Lucide React; Node.js, Express, MongoDB Atlas/Mongoose, JWT, native WebSocket and Socket.IO; Sportmonks Cricket API, Google Gemini and optional Redis.

Sportmonks polling and the demo simulator both feed the delivery pipeline. MongoDB transactions coordinate delivery writes and prediction settlement. After commit, native WebSocket publishes ordered balls and Socket.IO delivers score changes, chat and user-scoped updates. Redis can relay those events between instances. [Architecture](docs/ARCHITECTURE.md) explains gap recovery, AI grounding and a proposed path to 100,000 fans.

The browser uses Web Speech, service workers and Cache Storage. The server uses `web-push` with VAPID for notifications.

## Run locally

Prerequisites: Git, Node.js and npm (Node.js 24.20.0 was tested), a MongoDB replica set/Atlas connection, and optional provider credentials for real integrations.

    git clone https://github.com/Pritigirgaonkar/Krikbuzz-Live.git
    cd Krikbuzz-Live

Backend (first terminal):

    cd server
    npm ci

Copy `server/.env.example` to `server/.env` and configure the variables in [Deployment](docs/DEPLOYMENT.md). Never commit secrets. For initial local development, keep live polling, Gemini and simulator workers disabled.

    npm run dev

Frontend (second terminal, from repository root):

    cd client
    npm ci

Copy `client/.env.example` to `client/.env`. Set `VITE_API_BASE_URL` to the local backend origin without the `/api` suffix. The development default is `http://localhost:5000`.

Start the frontend with `npm run dev`.

Open http://localhost:5173 (or the port Vite prints). Backend health: http://localhost:5000/api/health.

To run the demo locally, enable `DEMO_AUTO_START` and `DEMO_WORKER` on one backend with a writable development replica set. Leave Sportmonks polling disabled for demo-only use. Fan Chat rejects submissions when moderation is unavailable. To check offline behavior, run `npm run build` and `npm run preview` in `client/` and use the preview origin for `CLIENT_URL`. The offline worker registers in production builds only.

## Project structure

    client/                   React frontend
      src/                    Pages, components, auth, hooks, services, utilities
      public/                 Local public assets
      test/                   Frontend tests
      vercel.json             SPA rewrite configuration
    server/                   Express backend
      controllers/            Request handling
      routes/                 REST route definitions
      models/                 Mongoose schemas
      services/               Live sync, AI, predictions, simulator, Redis and WebSocket
      sockets/                Native WebSocket transport
      test/                   Backend tests
      REDIS.md                Two-instance setup and verification
    docs/                     Documentation and OpenAPI contract

## Architecture and API

- [Architecture and data model](docs/ARCHITECTURE.md)
- [API and real-time integration](docs/API-REALTIME.md)
- [OpenAPI contract](docs/openapi.yaml) — existing repository contract; authoritative for exact schemas.
- [Deployment and configuration](docs/DEPLOYMENT.md)
- [Testing and final acceptance checklist](docs/TESTING.md)
- [Video walkthrough guide](docs/WALKTHROUGH.md)
- [Postman and Newman](docs/API-REALTIME.md#postman-and-newman)
- [Redis setup](server/REDIS.md)

## Release evidence

**89/89 automated checks passed** across 40 backend and 49 sequential frontend cases. ESLint and the production build passed. The [verification report](docs/TESTING.md) separates local and mocked coverage from production observations.

The production demo delivered **1,000/1,000** expected receipts across 50 native WebSocket clients and 20 balls. There were zero missing, duplicate or out-of-order deliveries. Five reconnecting clients recovered all 10 missed receipts. Maximum replay completion was 50.63 ms after socket open.

Across 45 continuously connected clients, first-to-last arrival spread per ball was **4.32 ms median, 16.82 ms p95 and 24.82 ms maximum**. Frames lack a server send timestamp, so absolute server-to-client latency remains unmeasured.

## Limits

- Free-tier Render cold starts can interrupt the simulator and polling. Sportmonks coverage and Gemini quotas affect live scores and moderation.
- Redis fanout between two instances was verified locally only. Production capacity at 100,000 fans remains a design target.
- Voice, installation and background notifications depend on browser support and permissions. Offline scores show the last saved state and can be evicted by the browser.
- Points are for participation only. There is no betting or payment flow.



## Test Login

The deployed application supports public fan registration.

1. Open https://krikbuzz-live-lime.vercel.app.
2. Select Sign Up and create a test fan account.
3. Sign in using the registered credentials.
4. Open the demo match to test predictions, Fan Chat,
   Ask AI and wicket notifications.

Public scorecards and match listings can be viewed
without authentication.

Administrator credentials are not published.
Existing personal account credentials are not shared.

## AI Usage Log

AI-assisted development tools used: ChatGPT and OpenAI Codex.

| Area | AI assistance |
| --- | --- |
| Architecture | System design, data model and API planning |
| Backend | Code generation, implementation and debugging |
| Frontend | React components, UI integration and bug fixes |
| Testing | Automated test generation and regression analysis |
| Deployment | Configuration guidance and troubleshooting |
| Documentation | README, architecture and walkthrough preparation |

Development used an iterative AI-assisted workflow with
manual testing, deployment verification and review of results.

Google Gemini is also integrated into the application for
supported cricket answers, commentary, innings summaries
and chat moderation.

Stored cricket data remains the authoritative source for
numerical statistics. Demo commentary and summaries use
deterministic local generation to conserve AI quota.
