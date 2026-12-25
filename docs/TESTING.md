# Verification report and final production acceptance

Status date: 25 December 2026. Counts are reported from project test logs, not rerun as part of documentation. Distinguish automated/isolated tests, real external integration checks and deployed browser acceptance.

## Recorded results

| Check | Result |
| --- | --- |
| Backend npm test | 37/37 passed, zero failures/skips |
| Redis suite (one mocked and one with local Redis) | 2/2 passed |
| Frontend parallel test run | 24/26 passed; two login/signup navigation timeouts |
| Sequential login/signup retry | 17/17 reported (including subtests), zero failures |
| ESLint | Passed |
| Vite production build | Passed, 8.03 s; non-blocking 549.98 kB bundle warning |
| Native WebSocket performance | 50 clients, six deliveries, 300 receipts, median 6.76 ms, p95 8.13 ms, max 8.61 ms; local test |
| Earlier Newman run | 50/50 assertions passed; historical, not latest full suite |

The frontend counts across separate runs overlap; do not add them into a fabricated single-run total. The two previously failing cases passed in isolation. Some backend mocked tests logged summary storage unavailable; production persistence is still a check.

## Previously reported integration evidence

- Sportmonks fixture 70806, Adelaide Strikers vs Sydney Thunder: 235 unique stored deliveries; sequences 1–235 with no gaps; repeat dry run zero changes; score 135/6 (17.4) vs 133/9 (20.0); native replay and Socket.IO broadcasts verified.
- Sportmonks fixture 71111, India vs Sri Lanka: live sync initially stored 143 deliveries, then the completed scores were 191/8 and 161/7 (India won by 30 runs). Production Ask AI score, difference, winning margin and winner answers were manually confirmed.
- Three bounded local Gemini calls returned HTTP 200: safe chat approved, abusive chat rejected, grounded answer correct. Production quota subsequently exhausted; retest pending.
- Demo score updates and innings summary display were reported in production. Direct route refresh was repaired and confirmed by the user.
- Redis 7 tests used two local listeners; no two-instance production deployment is claimed.

## Local commands (run only if needed)

```powershell
cd server
$env:REDIS_TEST_URL = "redis://127.0.0.1:6379"
npm test
cd ../client
node --test --test-concurrency=1 test/*.test.js
npm run lint
npm run build
```

Use isolated test storage, no external calls, and turn off background workers; REDIS_TEST_URL requires an already-running local Redis. Sequential browser tests reduce resource contention. Do not rerun an unchanged suite merely to update this report.

## Final production test matrix — pending fresh execution

Date planned: after Gemini quota reset, 26 December 2026, 1:35 PM IST. Record actual observed result, time and evidence; do not mark pending checks passed before executing. Use an existing test fan and authorized admin only. Chat/prediction submissions write persistent records; obtain permission before automated writes or additional test accounts.

| ID | Test | Expected outcome | Result |
| --- | --- | --- | --- |
| P01 | Open deployed Home and backend health | 200; no API retry error after wake-up | Pending |
| P02 | Open All Matches, filter live/upcoming/completed | No terminal fixtures in Live; dates and status accurate | Pending |
| P03 | Open real completed fixture then refresh | Same match, scores and tabs; no 404 | Pending |
| P04 | Open demo in two tabs/browsers | New delivery approx. every 3 s while worker runs; scores agree | Pending |
| P05 | Disconnect one tab briefly and reconnect | Missing balls replayed in order; no gaps/duplicates | Pending |
| P06 | Login and reload; logout | Session restored appropriately; protected pages denied after logout | Pending |
| P07 | Submit valid demo next-over prediction | Acknowledged; no duplicate pick; lock on first delivery | Pending |
| P08 | Wait target over completion | Server settles 10/3/0 correctly; leaderboard/history refresh | Pending |
| P09 | Send one normal chat message | Approved, persists and appears in second authorized tab | Pending |
| P10 | Send one short benign test insult (no slurs) | Rejected; not stored/broadcast; check Render logs | Pending |
| P11 | Ask current score and match result | Grounded answer; compare actual stored innings | Pending |
| P12 | Observe completed demo innings summary | Exactly three highlights, labeled source; persists on refresh | Pending |
| P13 | Observe real innings summary if available | Three grounded highlights or clearly labeled fallback | Pending / conditional |
| P14 | Mobile width ~360 px; keyboard navigation | No horizontal overflow; usable forms/tabs | Pending |
| P15 | Fan cannot access admin controls; verify with authorized admin | Backend/route permission enforced; no accidental simulator restart | Pending |
| P16 | Inspect Render logs during testing | No repeated proxy/TLS errors; sanitized AI failures | Pending |
| P17 | Real live fixture if available | Provider feed and ordered frontend updates; otherwise mark unavailable | Pending / conditional |
| P18 | Optional two-instance production verification | Cross-instance broadcast and replay; only if hosting configured | Not deployed |
| P19 | Review final git and deployed hashes | Correct frontend/backend revisions, no secrets | Pending |

Avoid manufactured quota exhaustion, load testing public hosting, repeated AI calls and unapproved DB writes. If provider quota has not reset, postpone only AI-dependent tests and report that limitation; if no live fixture exists, demonstrate the labeled demo plus stored real-match evidence.

## Submission acceptance

Record the final status and any remaining limitations. Include the README, architecture, [OpenAPI](openapi.yaml) and [Postman](API-REALTIME.md#postman-and-newman) materials, test results, live URL, repo URL and walkthrough video. Do not claim a production latency SLA or production Redis deployment from local tests.
