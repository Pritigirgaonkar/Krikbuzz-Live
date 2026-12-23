
import mongoose from "mongoose";

import { setTimeout as delay } from "node:timers/promises";

const connectDB = async (signal) => {
  mongoose.connection.on("disconnected", () => console.warn("MongoDB disconnected"));
  mongoose.connection.on("connected", () => console.log("MongoDB connected"));
  // The driver reconnects after a successful initial connection only.
  let retry = 1000;
  while (!signal.aborted) {
    try {
      await mongoose.connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 3500,
        heartbeatFrequencyMS: 2500,
        bufferCommands: false
      });
      return;
    } catch (error) {
      if (signal.aborted) return;
      if (error.name === "MongoParseError" || error.code === 18) throw error;
      const first = error.reason?.servers?.values().next().value;
      console.warn("MongoDB unavailable, retrying", first?.error?.cause?.code || error.code || error.name);
      await delay(retry, undefined, { signal }).catch(err => {
        if (!signal.aborted) throw err;
      });
      retry = Math.min(retry * 2, 15000);
    }
  }
};

export default connectDB;
