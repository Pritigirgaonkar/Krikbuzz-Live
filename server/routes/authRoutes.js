
import express from "express";

import {
  signupUser,
  loginUser
} from "../controllers/authController.js";

import { rateLimit } from "express-rate-limit";

const router = express.Router();
const limit = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

// Signup API
router.post("/signup", limit, signupUser);

// Login API
router.post("/login", limit, loginUser);

export default router;
