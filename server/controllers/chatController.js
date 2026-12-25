import { findMatch } from "../services/demo.js";

import mongoose from "mongoose";
import Match from "../models/Match.js";
import Chat from "../models/Chat.js";
import { moderateChatMessage } from "../services/chatModerationService.js";
import { emitToMatch, sharedHub } from "../services/websocketService.js";

// Reserve before awaiting moderation so parallel requests cannot share a slot.
const attempts = new Map();
function reserve(user) {
  const now = Date.now();
  const recent = (attempts.get(user) ?? []).filter(time => time > now - 10000);
  if (recent.length >= 5) return false;
  recent.push(now);
  attempts.set(user, recent);
  setTimeout(() => {
    if (attempts.get(user) === recent) attempts.delete(user);
  }, 10000).unref();
  return true;
}

async function findChatMatch(id, res) {
  if (id !== "demo" && !mongoose.isObjectIdOrHexString(id)) {
    res.status(400).json({ message: "Invalid match ID." });
    return null;
  }
  const match = await (id === "demo" ? findMatch(id) : Match.findById(id));
  if (!match) res.status(404).json({ message: "Match not found." });
  return match;
}

export async function getChatMessages(req, res) {
  try {
    const match = await findChatMatch(req.params.id, res);
    if (!match) return;
    const messages = await Chat.find({ match: match._id, moderationStatus: "approved" })
      .select("match user text createdAt moderationStatus").populate("user", "name")
      .sort({ createdAt: -1, _id: -1 }).limit(50).lean();
    return res.json({ messages: messages.reverse() });
  } catch {
    return res.status(500).json({ message: "Failed to load chat." });
  }
}

export const sendChatMessage = async (req, res) => {
  try {
    const { id } = req.params;
    const { text } = req.body ?? {};

    // Validate message
    if (!text || typeof text !== "string" || !text.trim()) {
      return res.status(400).json({
        message: "Please enter a valid message."
      });
    }

    if (text.length > 500) {
      return res.status(400).json({
        message: "Message cannot exceed 500 characters."
      });
    }

    // Only fans can chat
    if (req.user.role !== "fan") {
      return res.status(403).json({
        message: "Only fans can send chat messages."
      });
    }

    const match = await findChatMatch(id, res);
    if (!match) return;

    const userId = String(req.user._id);
    const hub = sharedHub();
    const allowed = hub ? await hub.reserveChat(userId) : reserve(userId);
    if (!allowed || await Chat.countDocuments({
      user: req.user._id,
      moderationStatus: "approved",
      createdAt: { $gt: new Date(Date.now() - 10000) }
    }) >= 5) {
      return res.status(429).json({
        message: "You can send only 5 messages every 10 seconds."
      });
    }

    // Moderate message
    const moderation = await moderateChatMessage(text.trim());

    if (moderation.unavailable) {
      return res.status(503).json({ message: "Chat moderation unavailable. Try again later." });
    }
    if (!moderation.approved) {
      return res.status(422).json({
        message: "Message was rejected by moderation.",
        reason: moderation.reason
      });
    }

    // Save approved message
    const chat = await Chat.create({
      match: match._id,
      user: req.user._id,
      text: text.trim(),
      moderationStatus: "approved"
    });

    // Broadcast approved message to match room
    emitToMatch(match._id.toString(), "newChatMessage", {
      id: chat._id,
      matchId: match._id,
      user: {
        id: req.user._id,
        name: req.user.name
      },
      text: chat.text,
      moderationStatus: chat.moderationStatus,
      createdAt: chat.createdAt
    });

    return res.status(201).json({
      message: "Message sent successfully",
      chat: {
        id: chat._id,
        user: {
          id: req.user._id,
          name: req.user.name
        },
        text: chat.text,
        moderationStatus: chat.moderationStatus,
        createdAt: chat.createdAt
      }
    });

  } catch (error) {
    console.error("Send Chat Error:", error.name);

    return res.status(500).json({
      message: "Failed to send chat message."
    });
  }
};
