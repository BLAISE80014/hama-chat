import express from "express";
import { getIceServers } from "../controllers/call.controller.js";
import { arcjetProtection } from "../middleware/arcjet.middleware.js";
import { protectRoute } from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/ice-servers", arcjetProtection, protectRoute, getIceServers);

export default router;
