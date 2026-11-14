import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import {
    createStatus,
    deleteStatus,
    getStatuses,
    getStatusById,
    getPopularMusic,
    getStatusViewers,
    searchMusic,
    reactToStatus,
    recordStatusView,
} from "../controllers/status.controller.js";

const router = express.Router();

router.get("/", protectRoute, getStatuses);
router.get("/music/search", protectRoute, searchMusic);
router.get("/music/popular", protectRoute, getPopularMusic);
router.post("/", protectRoute, createStatus);
router.post("/:id/view", protectRoute, recordStatusView);
router.post("/:id/reaction", protectRoute, reactToStatus);
router.get("/:id/viewers", protectRoute, getStatusViewers);
router.get("/:id", protectRoute, getStatusById);
router.delete("/:id", protectRoute, deleteStatus);

export default router;
