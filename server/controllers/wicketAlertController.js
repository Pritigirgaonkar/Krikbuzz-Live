import WicketAlert from "../models/WicketAlert.js";
import { findMatch } from "../services/demo.js";
import { validEndpoint, vapidConfig } from "../services/wicketAlerts.js";

const validKey = (s, bytes) => typeof s === "string" && s.length <= 88 &&
  /^[\w-]+$/.test(s) && Buffer.from(s, "base64url").length === bytes;

export async function wicketAlerts(req, res) {
  const { id } = req.params;
  const { endpoint, keys } = req.body ?? {};
  if (!/^(demo|[a-f\d]{24})$/i.test(id) || !validEndpoint(endpoint))
    return res.status(400).json({ message: "Invalid match or push endpoint." });
  try {
    const match = await findMatch(id).select("_id status isDemo").lean();
    if (!match) return res.sendStatus(404);
    const scope = { match: match._id, user: req.user._id, endpoint };
    if (req.method === "DELETE") {
      await WicketAlert.deleteOne(scope);
      return res.json({ enabled: false });
    }
    if (req.method === "POST") return res.json({ enabled: !!await WicketAlert.exists(scope) });
    if (!vapidConfig()) return res.sendStatus(503);
    if (!match.isDemo && match.status === "completed") return res.sendStatus(409);
    if (!validKey(keys?.auth, 16) || !validKey(keys?.p256dh, 65) ||
        Buffer.from(keys.p256dh, "base64url")[0] !== 4) return res.sendStatus(400);
    await WicketAlert.updateOne(scope, { $set: {
      keys: { auth: keys.auth, p256dh: keys.p256dh }
    } }, { upsert: true, runValidators: true });
    return res.json({ enabled: true });
  } catch (error) {
    return res.sendStatus(error.code === 11000 ? 409 : 503);
  }
}
