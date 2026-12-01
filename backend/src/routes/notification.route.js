import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import { arcjetProtection } from "../middleware/arcjet.middleware.js";
import {
    getVapidPublicKey,
    removePushSubscription,
    savePushSubscription,
    updateNotificationSettings,
} from "../controllers/notification.controller.js";

const router = express.Router();

router.use(arcjetProtection, protectRoute);
router.get("/vapid-public-key", getVapidPublicKey);
router.put("/preferences", updateNotificationSettings);
router.post("/subscriptions", savePushSubscription);
router.delete("/subscriptions", removePushSubscription);

export default router;
