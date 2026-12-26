# Architecture and engineering decisions

## System overview

```mermaid
flowchart LR
    U[Browser / React on Vercel] -->|HTTPS REST + JWT| E[Express on Render]
    E -->|Native WSS ordered deliveries| U
    E -->|Socket.IO events| U
    E <-->|Mongoose / transactions| M[(MongoDB Atlas)]
    S[Sportmonks] -->|Scheduled fixture sync| E
    E <-->|Moderation and grounded AI| G[Google Gemini]
    D[Demo simulator] --> E
    E <-->|Optional pub/sub + worker lease| R[(Redis)]
    E -->|VAPID-signed Web Push| P[Browser push service]
    P -->|Wicket alert| U
    U -->|Public scorecards only| C[(Cache Storage)]
    E2[Optional second Express instance] <-->|Pub/sub| R
    E2 <-->|Replay / persistence| M
```

Current deployment is a single Render backend and Vercel frontend. The second instance and Redis are an optional scale-out topology verified locally, not a claimed production deployment.

## Frontend modules

| Screen | Responsibility |
| --- | --- |
| Home | Match highlights, demo entry, upcoming fixtures, results |
| All Matches | Live/upcoming/completed filters; no finished fixtures in live |
| Login and Signup | Validation, authentication, session restoration |
| Match Details | Dynamic match ID; Overview, Scorecard, Commentary, Predictions, Fan Chat, Ask AI, match rankings |
| Global Leaderboard | Global ranking |
| My Predictions and Profile | Personal points, history and accuracy |
| Admin | Role-protected simulator controls |

The client uses REST snapshots for initial hydration and reconnect recovery. Native WebSocket applies ordered deliveries, while Socket.IO handles score/status, commentary, chat and ranking/prediction-related events. The UI does not award authoritative points or invent missing figures.

## Logical data model

```mermaid
erDiagram
    USER ||--o{ PREDICTION : submits
    USER ||--o{ CHAT : sends
    MATCH ||--o{ BALL : contains
    MATCH ||--o{ PREDICTION : receives
    MATCH ||--o{ CHAT : hosts
    MATCH ||--o{ WICKETALERT : scopes
    USER ||--o{ WICKETALERT : authorizes
```

| Collection | Purpose |
| --- | --- |
| User | Identity, authentication, role |
| Match | Provider identity, teams, status, innings score and summaries, demo metadata |
| Ball | Match-scoped sequence, provider identity, innings, over, delivery outcome, runs, extras and wicket details |
| Prediction | Fan, match, innings/over, run bucket, outcome/status and awarded points |
| Chat | Fan, match and approved message |
| WicketAlert | User, match, browser endpoint and subscription keys. Unique by match and endpoint. |

Exact field names, indexes and constraints belong to the Mongoose schemas. Match/provider identity and match delivery sequence/provider-delivery identity are used for duplicate protection. Demo-cycle identity prevents old picks from affecting a new cycle.

## Delivery pipeline

1. Discover active Sportmonks fixtures under a bounded polling budget.
2. Normalize provider status, team identity and deliveries. Completed provider status takes precedence over stale live flags.
3. Reconcile scores, legal balls and extras without inventing missing information.
4. Commit match and delivery changes with settlement effects through the existing transaction.
5. Publish committed changes; clients receive ordered deliveries or recover using the last applied sequence.
6. At innings completion, claim summary generation once and persist three grounded highlights with fallback if necessary.

## Predictions

- One eligible fan pick for a target over, using 0-5, 6-10 or 11+.
- Lock when the over starts, including an illegal first delivery.
- Server settles from authoritative over runs: exact 10, adjacent 3, otherwise 0.
- Short/unused overs, cancellations and corrections follow backend rules; reconciliation is idempotent.
- Private settlement events must not leak to other fans.

## AI and moderation

Gemini moderation controls chat admission. If it fails or quota is exhausted, chat fails closed. The limit of five attempts per fan in ten seconds applies independently of provider quota. Ask the Match uses stored facts and supported deterministic calculations, with Gemini-assisted wording where applicable. Unsupported/ambiguous queries return an unavailable response rather than inventing a fact. Demo commentary and demo innings highlights are deterministic and consume no Gemini quota. For a real innings, the server stores three local highlights before Gemini selects between two grounded versions. An atomic score fingerprint check prevents repeated requests for unchanged innings. Demo summaries reset each cycle. The application limits Gemini to 15 attempts per minute and six concurrent requests per process, with a five-second timeout.

## Reconnect and replay

A client resumes with the last applied `seq` for that match. An illegal ball can repeat an over position, so the UI deduplicates by sequence. On subscription the native server registers the client before reading MongoDB in pages of 256. It buffers concurrent commits, drains them in order and skips sequences already delivered. On reconnect the client refreshes REST history to reconcile earlier corrections. A stored cursor alone cannot replace missing local history.

The browser merges REST, native and Socket.IO deliveries into a contiguous stream. A gap triggers another read. Commentary arriving ahead of its ball waits for that sequence. Demo cycles retain increasing sequences and use `demoStart` to separate the current innings history. A connected socket alone does not prove freshness. The UI treats a demo without a recent update as a snapshot after 30 seconds.

## Browser features and privacy

- **B1** starts recognition only on request. The user can edit the transcript before submitting it through the same authenticated Ask AI route. Speech synthesis reads only the returned text. Browser recognition may use the browser vendor`s speech service.
- **B2** uses a versioned root worker for the built shell. The client saves a restricted set of public team, innings and ball fields for up to 15 viewed matches. Cache Storage excludes API responses, account details, JWTs, questions, chat and predictions. Session authentication remains separate. Reconnecting remounts the live data views.
- **B3** uses a dedicated `/wicket-alerts/` worker. The origin queues only inserted wickets after commit. An atomic flag on the match delivery prevents duplicate processing. Corrections, reconnect replay and Redis subscribers do not enqueue alerts. Sending runs asynchronously. A failed send after the claim may be lost. Expired endpoints returning 404 or 410 are removed.

## Security and resilience

JWT and role checks are enforced server-side; the server checks WebSocket origins and applies per-IP Ask AI limits; chat is rendered as text. Provider keys, MongoDB URI and JWT secrets remain server-only. Use production HTTPS/WSS, restricted Atlas access and private authenticated Redis/TLS when applicable. Redis pub/sub is ephemeral: MongoDB replay is the source of recovery. Redis relays committed events between hubs. Origin IDs prevent echoes and event IDs suppress duplicates. The subscriber delivers locally without repeating settlement or AI work. Exactly one designated worker controls polling/simulation in the scaled topology; a lease guards ownership. Render free-instance sleep and external provider quota remain operational constraints.

## Scaling to 100,000 fans

**Implemented G1.** The designated worker renews a Redis lease. Two local hubs verified native and Socket.IO fanout, worker exclusion and shared chat admission. The current deployment has no demonstrated two-instance production result.

**Proposed capacity plan.** Start with a hot match. One 500-byte ball frame every three seconds to 100,000 subscribers requires about 16.7 MB/s of outbound payload before TLS, heartbeats, commentary and other events. Connection count, burst fanout and reconnect reads need separate budgets.

1. Put WebSocket gateways behind a load balancer. Route each match event once to each gateway with subscribers, then fan out locally. Keep private events in authenticated user rooms.
2. Partition durable event streams by match. Record an outbox entry in the delivery transaction so a crash after commit can be recovered. Keep consumers idempotent by match and sequence.
3. Cache public snapshots and leaderboard pages, coalesce refreshes and retain indexed MongoDB replay. Apply shared request budgets across replicas and isolate moderation and push work from score delivery.
4. Load-test hot rooms, slow readers, worker failure and reconnect bursts. Measure memory per connection, event-loop lag, replay backlog and p95/p99 end-to-end latency with synchronized timestamps before setting a capacity target.
