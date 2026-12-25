# Krikbuzz Live — Real-time Cricket Engagement Platform

**BEEP Full Stack Developer Round 2 assignment** | Priti Girgaonkar

Krikbuzz Live combines live cricket scores and ordered ball-by-ball updates with over predictions, rankings, moderated fan chat and grounded cricket AI. An explicitly labeled simulated demo makes the experience available when no real match is live.

- [Live frontend](https://krikbuzz-live-lime.vercel.app)
- [Backend health](https://krikbuzz-live-backend-zwo7.onrender.com/api/health)
- [Match API](https://krikbuzz-live-backend-zwo7.onrender.com/api/matches)
- [GitHub repository](https://github.com/Pritigirgaonkar/Krikbuzz-Live)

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

## Stack

React, Vite, JavaScript, Tailwind CSS, React Router, Axios, Context API and Lucide React; Node.js, Express, MongoDB Atlas/Mongoose, JWT, native WebSocket and Socket.IO; Sportmonks Cricket API, Google Gemini and optional Redis.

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

Create client/.env with:

    VITE_API_BASE_URL=http://localhost:5000

Start the frontend with `npm run dev`.

Open http://localhost:5173 (or the port Vite prints). Backend health: http://localhost:5000/api/health.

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

## Verification status — 25 December 2026

The supplied verification report records both deployments. Latest recorded backend regression: **37/37 passed**, including real local Redis tests. Frontend: 24/26 passed in a parallel run, with both login/signup timeouts passing when rerun sequentially (17/17 reported including subtests). ESLint and production build passed. Local performance test measured 300 receipts across 50 native WebSocket clients and six deliveries: median 6.76 ms, p95 8.13 ms, max 8.61 ms.

Real Sportmonks fixtures 70806 and 71111 were synchronized and checked. Production result questions and client-side route refresh were manually confirmed. Full production acceptance remains pending, especially post-quota-reset Gemini moderation and deployment-level reconnect/settlement checks.

## Known limitations

- Free Render hosting may sleep during inactivity; uninterrupted polling, demo delivery and sub-second production latency are not guaranteed.
- A real match may not be available at every moment; the demo is simulation, not a real sporting event.
- Sportmonks and Gemini availability, coverage and quotas are external dependencies. Missing data is not silently fabricated.
- Redis scaling is implemented and tested locally; two production instances have not been demonstrated.
- AI answers depend on stored data and supported question routing. Specialized or ambiguous match results may be unavailable.
- No payment, betting or real-money functionality is provided.

Before submission, complete the production checklist and record the actual outcomes rather than marking untested cases as passed.
