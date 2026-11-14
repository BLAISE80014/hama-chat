import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import {
    createStatus,
    deleteStatus,
    getStatuses,
    getStatusViewers,
    reactToStatus,
    recordStatusView,
} from "../controllers/status.controller.js";

const router = express.Router();

router.get("/", protectRoute, getStatuses);
router.post("/", protectRoute, createStatus);
router.post("/:id/view", protectRoute, recordStatusView);
router.post("/:id/reaction", protectRoute, reactToStatus);
router.get("/:id/viewers", protectRoute, getStatusViewers);
router.delete("/:id", protectRoute, deleteStatus);

export default router;
