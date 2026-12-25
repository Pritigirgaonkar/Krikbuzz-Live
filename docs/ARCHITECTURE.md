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
```

| Collection | Purpose |
| --- | --- |
| User | Identity, authentication, role |
| Match | Provider identity, teams, status, innings score and summaries, demo metadata |
| Ball | Match-scoped sequence, provider identity, innings, over, delivery outcome, runs, extras and wicket details |
| Prediction | Fan, match, innings/over, run bucket, outcome/status and awarded points |
| Chat | Fan, match and approved message |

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

Gemini moderation controls chat admission. If it fails or quota is exhausted, chat fails closed. The five-messages-per-ten-seconds fan limit applies independently of provider quota. Ask the Match uses stored facts and supported deterministic calculations, with Gemini-assisted wording where applicable. Unsupported/ambiguous queries return an unavailable response rather than inventing a fact. Demo commentary and demo innings highlights are deterministic and consume no Gemini quota. For a real innings, the server stores three local highlights before Gemini selects between two grounded versions. An atomic score fingerprint check prevents repeated requests for unchanged innings. Demo summaries reset each cycle. Gemini allows 15 attempts per minute and six concurrent requests per process, with a five-second timeout.

## Security and resilience

JWT and role checks are enforced server-side; the server checks WebSocket origins and applies per-IP Ask AI limits; chat is rendered as text. Provider keys, MongoDB URI and JWT secrets remain server-only. Use production HTTPS/WSS, restricted Atlas access and private authenticated Redis/TLS when applicable. Redis pub/sub is ephemeral: MongoDB replay is the source of recovery. Redis relays committed events between hubs. Origin IDs prevent echoes and event IDs suppress duplicates. The subscriber delivers locally without repeating settlement or AI work. Exactly one designated worker controls polling/simulation in the scaled topology; a lease guards ownership. Render free-instance sleep and external provider quota remain operational constraints.
