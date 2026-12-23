import Match from "../models/Match.js";

// Keep one public stream and one immutable sequence space across T20 cycles.
export const demoFilter = { isDemo: true, provider: { $ne: "sportmonks" } };
// Legacy databases may contain several test demos. Resolve one consistently.
export const findMatch = id => id === "demo"
  ? Match.findOne(demoFilter).sort({ _id: 1 })
  : Match.findOne({ _id: id });
export const cycleBalls = m => m.demoStart ? { seq: { $gte: m.demoStart } } : {};

// The deployed unique prediction index includes over. Reserve 20 slots per
// cycle so existing records and indexes never need rewriting.
export const overs = 20;
export const offset = m => (m.demoCycle ?? 0) * overs;
export const cyclePicks = m => m.isDemo ?
  { over: { $gte: offset(m), $lt: offset(m) + overs } } : {};
export function publicPick(p) {
  return p.demoCycle ? { ...p, over: p.over - offset(p) } : p;
}
