
# Krikbuzz Live — Final Project Walkthrough

Developer: Priti Girgaonkar
Assignment: BEEP Full Stack Developer Round 2
Target duration: 5–7 minutes, unless otherwise specified.

## Project links

- Live application: https://krikbuzz-live-lime.vercel.app
- Backend: https://krikbuzz-live-backend-zwo7.onrender.com
- GitHub: https://github.com/Pritigirgaonkar/Krikbuzz-Live
- Demo match: https://krikbuzz-live-lime.vercel.app/matches/demo

## 1. Introduction — 0:00 to 0:40

Show the deployed homepage.

"Hi, I am Priti Girgaonkar. This is Krikbuzz Live,
a real-time cricket engagement platform developed for
the BEEP Full Stack Developer Round 2 assignment.

The application combines live cricket scores, ball-by-ball
commentary, fan predictions, leaderboards, AI-powered
features and real-time notifications.

I used React and Vite for the frontend, Node.js and Express
for the backend, MongoDB for persistence, WebSocket and
Socket.IO for real-time communication, Sportmonks for cricket
data and Google Gemini for AI features.

The frontend is deployed on Vercel and the backend on Render."

## 2. Real cricket data — 0:40 to 1:20

Show All Matches, Live Matches, Upcoming fixtures,
a completed match and its scorecard.

"The application integrates actual cricket data through
Sportmonks. Fans can browse live, upcoming and completed
matches and view detailed batting and bowling statistics.

Deliveries are stored with sequence numbers, allowing
the application to maintain ordered delivery history.

When real matches are unavailable, a clearly labelled
demo simulator generates deliveries approximately every
three seconds while its worker is active."

## 3. Real-time communication — 1:20 to 2:10

Open the demo match in two browser tabs.
Show score updates and ball-by-ball commentary.

"Native WebSocket provides the ordered delivery stream.
Socket.IO handles additional real-time match events,
commentary, chat and prediction-related updates.

The client remembers its latest processed sequence.
After reconnecting, it sends that cursor to the backend
and receives missed deliveries from MongoDB.

In a production acceptance test, 50 concurrent clients
received all 1,000 expected deliveries across 20 balls.

There were zero missing, duplicate or out-of-order
deliveries. Five disconnected clients also successfully
recovered all ten expected replay receipts.

Maximum inter-client arrival spread was 24.82 milliseconds.
This is not an absolute server-to-client latency measurement."

## 4. Authentication and predictions — 2:10 to 3:00

Show authenticated fan access, predictions and leaderboard.

"The application supports secure JWT authentication
and server-side fan and administrator authorization.

Fans predict the next over's total runs using three
categories: zero to five, six to ten, or eleven and above.

Predictions are locked when the over starts.
Duplicate predictions are prevented by backend validation
and database constraints.

Correct predictions receive ten points, adjacent predictions
receive three points, and incorrect predictions receive zero.

Settlement results are reflected in personal prediction
history and leaderboards."

## 5. Fan Chat and AI guardrails — 3:00 to 3:45

Show a previously approved chat message and rejection evidence.

"Fan Chat supports real-time conversations within a match.

Messages are limited to 500 characters and five messages
per user within ten seconds.

Gemini moderation is applied before messages are accepted.
Unsafe messages are rejected rather than stored and broadcast.

If moderation becomes unavailable, the system fails closed
instead of automatically approving messages."

## 6. Ask AI and innings summaries — 3:45 to 4:35

Show Ask AI using a completed match.

Example:
"What was the winning margin?"

"Ask AI is grounded in stored match data. For example,
India scored 191 runs and Sri Lanka scored 161 runs.
The application calculates the winning margin as 30 runs.

The system does not rely on the language model to invent
numerical cricket statistics. Unsupported questions receive
an unavailable response.

I also implemented three-highlight summaries for completed
innings. Demo summaries use deterministic local generation
to conserve Gemini quota.

A real Melbourne Stars innings displayed an AI-labelled
summary containing 179 runs, nine wickets and a run rate
of 8.95 across 20 overs."

## 7. Additional features — 4:35 to 5:35

### Voice Ask the Match

Show microphone input and Listen playback.

"Fans can ask questions using voice recognition,
edit the transcript and listen to the returned answer.
Text-based interaction remains available."

### Offline PWA

Show a previously viewed scorecard with the browser offline.

"The application caches its shell and previously viewed
public scorecards. Fans can access saved scorecards without
an internet connection, including the last-synced timestamp.

Private authentication and user responses are excluded
from offline scorecard caching."

### Wicket notifications

Show a previously received notification.

"Fans can opt in to match-specific wicket notifications.
The backend uses authenticated subscriptions and Web Push
with VAPID authentication.

Actual wicket notification receipt was confirmed during
production testing."

## 8. Engineering, scaling and conclusion — 5:35 to 6:30

Show GitHub, architecture documentation and testing report.

"I implemented Redis pub/sub for cross-instance real-time
broadcasting and verified two local backend instances.

The deployed application currently uses one backend instance.
Multi-instance production deployment remains a future
infrastructure step.

The final automated verification recorded 40 backend passes,
including a separately executed real Redis integration test,
and 49 frontend passes, for 89 passing tests.

The production build, lint checks and 50-client acceptance
test also passed.

The repository contains architecture documentation,
deployment instructions, API documentation and test evidence.

The main operational limitations are free hosting cold starts,
external API quotas and unverified large-scale capacity.

Thank you."

---

# Technical walkthrough questions

## Q1. How does a reconnecting fan receive missed balls?

Every delivery has a sequence number.

The client retains its latest applied sequence and reconnects
using a cursor:

`/ws?matchId=demo&since=7814`

The server retrieves deliveries after that sequence from
MongoDB and returns them in order. Live events received
during replay are buffered and reconciled using sequence
numbers to avoid duplicates and gaps.

Production testing confirmed that five reconnecting clients
recovered all ten expected missed-delivery receipts.

## Q2. How do you prevent AI from inventing cricket statistics?

The backend retrieves stored match and delivery records.

Statistics such as total runs, wickets, overs, run rate
and winning margin are derived from available match data.

Gemini assists with wording and supported AI tasks rather
than acting as the authoritative source of cricket statistics.

Unsupported or ambiguous requests return a safe unavailable
response. Deterministic fallbacks are used where appropriate.

## Q3. What breaks first at 100,000 fans?

The likely first bottlenecks include connection memory,
network bandwidth, WebSocket fanout and event-loop pressure.
Database replay traffic and external API quotas can also
become bottlenecks.

To scale further, I would:

1. Deploy multiple backend instances behind a load balancer.
2. Use Redis pub/sub to distribute committed match events.
3. Keep one designated worker for provider polling and simulation.
4. Cache frequently accessed public match snapshots.
5. Index MongoDB replay queries by match and sequence.
6. Apply backpressure and disconnect slow consumers safely.
7. Monitor socket counts, CPU, memory, latency and queue depth.
8. Introduce incremental load tests before increasing capacity.

Redis cross-instance broadcasting has been verified locally.
The application has not been benchmarked at 100,000 fans.

## Q4. Why use MongoDB and Redis together?

MongoDB is responsible for durable match history and replay.

Redis distributes events between active backend instances.
Redis pub/sub is not durable storage.

If a client misses an event, MongoDB provides the recovery
source through sequence-based replay.

## Q5. Why use native WebSocket and Socket.IO?

Native WebSocket provides a lightweight ordered delivery stream.

Socket.IO provides convenient match-room events,
chat broadcasting, commentary and prediction notifications.

Both protocols serve separate responsibilities within
the real-time architecture.

## Q6. How are predictions protected against manipulation?

The backend validates the authenticated user, target match,
innings, over and prediction category.

It checks whether the prediction window is still open,
prevents duplicates and calculates points from stored
delivery data rather than trusting frontend values.

## Q7. How do you control Gemini usage?

The application uses a shared per-process request limiter.

Demo commentary and demo innings summaries use deterministic
local generation instead of calling Gemini for every delivery.

Provider failures are logged safely. Chat moderation
fails closed when the AI service is unavailable.

## Q8. How does offline mode protect private user data?

Offline storage is restricted to the application shell
and public scorecard information.

Private profiles, JWTs and authenticated API responses
are excluded from offline scorecard caching.

Saved data carries its last-synced timestamp so fans
can distinguish offline information from current live data.

## Q9. How do wicket notifications work?

A fan explicitly grants notification permission and
subscribes to a particular match.

The server stores the authenticated push subscription.
When a committed wicket delivery is processed, the backend
sends a Web Push message using VAPID authentication.

Duplicate notifications are prevented, and expired
subscriptions can be removed.

The notification worker supports opening the match page
when the notification is clicked.

Actual delivery was user-confirmed in production.
Click navigation was covered by automated tests.

---

# Before recording or presenting

- [ ] Warm up the Render backend.
- [ ] Confirm the deployed frontend loads.
- [ ] Prepare a completed real match.
- [ ] Prepare two demo match tabs.
- [ ] Sign in with an existing test fan.
- [ ] Prepare prediction settlement evidence.
- [ ] Prepare Fan Chat moderation evidence.
- [ ] Prepare real innings summary evidence.
- [ ] Verify microphone and speaker permissions.
- [ ] Prepare a saved offline scorecard.
- [ ] Prepare wicket notification evidence.
- [ ] Keep GitHub and the testing report ready.
- [ ] Hide API keys, credentials and environment variables.
- [ ] Check screen recording and audio quality.

Never present demo data as real cricket data.
Never claim unmeasured production latency or capacity.
Use previously recorded evidence if external services
are temporarily unavailable.

See [TESTING.md](TESTING.md) for verification details.
