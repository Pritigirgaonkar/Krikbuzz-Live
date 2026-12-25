# Demo walkthrough — recording guide

Target length: 5–7 minutes, unless the assignment specifies another duration. Use the actual deployed website; never present simulated data as real. Complete final acceptance first and avoid displaying credentials, tokens, IP allowlists or other private configuration.

| Segment | Show / explain |
| --- | --- |
| 0:00–0:35 | Introduce Krikbuzz Live, BEEP assignment, purpose and stack; show homepage |
| 0:35–1:20 | All Matches filters, completed real fixture, scorecard, dynamic route refresh |
| 1:20–2:15 | Demo side-by-side tabs, ordered deliveries, disconnect/reconnect, native WS and Socket.IO distinction |
| 2:15–3:10 | Fan login, over prediction bucket, lock, settlement and rankings; use a previously verified result if an over is still running |
| 3:10–4:00 | Approved and rejected chat, only after quota reset and successful acceptance; show rate-limit and fail-closed design |
| 4:00–4:40 | Grounded Ask AI, India vs Sri Lanka result; 191 − 161 = 30 runs |
| 4:40–5:15 | Three innings highlights and demo source label; Redis bonus with actual local test output, not a production claim |
| 5:15–6:15 | Architecture diagram, GitHub docs, 37/37 backend tests, frontend retry results, actual limitations and conclusion |

Suggested opening: “Hi, I am Priti Girgaonkar. Krikbuzz Live is a real-time cricket engagement application built for the BEEP Full Stack Developer Round 2 assignment. It combines a Sportmonks-powered match feed, ordered delivery replay, fan predictions and Gemini-assisted features, with an independently labeled demo simulator.”

Suggested closing: “The backend is deployed on Render and the frontend on Vercel. Native WebSocket delivers ordered updates, while Socket.IO handles additional match events. MongoDB persists the authoritative data. I implemented the two bonus modules and verified Redis across two local hubs. The README describes the tested scope, operational limitations and final production validation.”

Before recording: warm up Render, use no sensitive personal data, prepare two browser tabs, select a real completed match and a demo, verify AI quota, capture actual evidence, and check audio/video readability. If a real live match or Gemini is unavailable, state that fact and show prior verified evidence without pretending the current test passed.
