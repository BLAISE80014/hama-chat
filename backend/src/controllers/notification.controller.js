import User from "../models/User.js";
import PushSubscription from "../models/PushSubscription.js";
import { vapidIsConfigured } from "../lib/webPush.js";

const preferenceFields = [
    "desktopNotifications",
    "messageSounds",
    "callSounds",
    "voiceCallNotifications",
    "videoCallNotifications",
    "muteAllNotifications",
];

const isAllowedPushHost = (hostname) => {
    const host = hostname.toLowerCase();
    return host === "fcm.googleapis.com" ||
        host === "updates.push.services.mozilla.com" ||
        host === "web.push.apple.com" ||
        host.endsWith(".notify.windows.com") ||
        host.endsWith(".push.services.mozilla.com");
};

export const getVapidPublicKey = (_req, res) => {
    res.status(200).json({
        available: vapidIsConfigured,
        publicKey: vapidIsConfigured ? process.env.VAPID_PUBLIC_KEY : null,
    });
};

export const updateNotificationSettings = async (req, res) => {
    const preferences = req.body?.preferences;
    if (!preferences || typeof preferences !== "object" || Array.isArray(preferences)) {
        return res.status(400).json({ message: "Notification preferences are required" });
    }

    const updates = {};
    for (const [field, value] of Object.entries(preferences)) {
        if (!preferenceFields.includes(field) || typeof value !== "boolean") {
            return res.status(400).json({ message: "Invalid notification preference" });
        }
        updates[`notificationSettings.${field}`] = value;
    }
    if (!Object.keys(updates).length) {
        return res.status(400).json({ message: "At least one notification preference is required" });
    }

    try {
        const user = await User.findByIdAndUpdate(
            req.user._id,
            { $set: updates },
            { new: true, runValidators: true }
        ).select("notificationSettings");
        if (!user) return res.status(404).json({ message: "User not found" });
        res.status(200).json({ notificationSettings: user.notificationSettings });
    } catch (error) {
        console.error("Could not update notification preferences:", error);
        res.status(500).json({ message: "Could not update notification preferences" });
    }
};

export const savePushSubscription = async (req, res) => {
    const { endpoint, keys } = req.body?.subscription || {};
    let parsedEndpoint;
    try {
        parsedEndpoint = new URL(endpoint);
    } catch {
        return res.status(400).json({ message: "Invalid push subscription endpoint" });
    }
    if (
        parsedEndpoint.protocol !== "https:" ||
        parsedEndpoint.username ||
        parsedEndpoint.password ||
        !isAllowedPushHost(parsedEndpoint.hostname) ||
        endpoint.length > 2048 ||
        typeof keys?.p256dh !== "string" ||
        typeof keys?.auth !== "string" ||
        keys.p256dh.length < 16 ||
        keys.p256dh.length > 256 ||
        keys.auth.length < 8 ||
        keys.auth.length > 256 ||
        !/^[A-Za-z0-9_-]+$/.test(keys.p256dh) ||
        !/^[A-Za-z0-9_-]+$/.test(keys.auth)
    ) {
        return res.status(400).json({ message: "Invalid push subscription" });
    }

    try {
        const existing = await PushSubscription.findOne({ userId: req.user._id, endpoint })
            .select("_id")
            .lean();
        if (!existing && await PushSubscription.countDocuments({ userId: req.user._id }) >= 10) {
            return res.status(429).json({ message: "Too many registered notification devices" });
        }
        await PushSubscription.findOneAndUpdate(
            { userId: req.user._id, endpoint },
            { $set: { keys }, $setOnInsert: { userId: req.user._id, endpoint } },
            { upsert: true, runValidators: true }
        );
        res.status(201).json({ success: true });
    } catch (error) {
        console.error("Could not save push subscription:", error);
        res.status(500).json({ message: "Could not save push subscription" });
    }
};

export const removePushSubscription = async (req, res) => {
    const { endpoint } = req.body || {};
    if (typeof endpoint !== "string" || endpoint.length > 2048) {
        return res.status(400).json({ message: "Invalid push subscription endpoint" });
    }

    try {
        await PushSubscription.deleteOne({ userId: req.user._id, endpoint });
        res.status(200).json({ success: true });
    } catch (error) {
        console.error("Could not remove push subscription:", error);
        res.status(500).json({ message: "Could not remove push subscription" });
    }
};
