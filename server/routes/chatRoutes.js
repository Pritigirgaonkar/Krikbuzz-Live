
import express from "express";
import { getChatMessages, sendChatMessage } from "../controllers/chatController.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/:id/chat", getChatMessages);
router.post("/:id/chat", protect, sendChatMessage);

export default router;
