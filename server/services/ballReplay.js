import { replayCommentary } from "./commentaryService.js";
import Ball from "../models/Ball.js";

export const publicBall = ball => ({
  id: ball._id,
  providerBallId: ball.providerBallId,
  seq: ball.seq,
  innings: ball.innings,
  over: ball.over,
  ballInOver: ball.ballInOver == null ? undefined : Number(ball.ballInOver),
  batter: ball.batter,
  bowler: ball.bowler,
  runs: ball.runs,
  batterRuns: ball.batterRuns,
  extras: ball.extras,
  extraType: ball.extraType,
  isLegal: ball.isLegal,
  isWicket: ball.isWicket,
  wicketType: ball.wicketType,
  commentary: ball.commentary
});

export async function replayBalls(matchId, since, limit) {
  const query = Ball.find({ match: matchId, seq: { $gt: since } }).sort({ seq: 1 });
  const balls = await (limit ? query.limit(limit) : query).lean();
  return balls.map(ball => ({ ...publicBall(ball), commentary: replayCommentary(matchId, ball) }));
}
