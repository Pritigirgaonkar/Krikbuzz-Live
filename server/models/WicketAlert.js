import mongoose from "mongoose";

const schema = new mongoose.Schema({
  match: { type: mongoose.Schema.Types.ObjectId, ref: "Match", required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  endpoint: { type: String, required: true },
  keys: {
    auth: { type: String, required: true },
    p256dh: { type: String, required: true }
  }
}, { timestamps: true });

schema.index({ match: 1, endpoint: 1 }, { unique: true });
export default mongoose.model("WicketAlert", schema);
