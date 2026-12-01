import { sendNotification, setVapidDetails } from "web-push";
import User from "../models/User.js";
import PushSubscription from "../models/PushSubscription.js";
import { ENV } from "./env.js";

let vapidIsConfigured = false;

if (ENV.VAPID_PUBLIC_KEY && ENV.VAPID_PRIVATE_KEY) {
    try {
        setVapidDetails(
            ENV.VAPID_SUBJECT || "mailto:admin@isanochat.com",
            ENV.VAPID_PUBLIC_KEY,
            ENV.VAPID_PRIVATE_KEY
        );
        vapidIsConfigured = true;
    } catch (error) {
        console.error("Web Push is disabled because its VAPID configuration is invalid:", error);
    }
}

export { vapidIsConfigured };

export const sendPushToUser = async (userId, payload) => {
    if (!vapidIsConfigured) return;

    const [user, subscriptions] = await Promise.all([
        User.findById(userId).select("notificationSettings").lean(),
        PushSubscription.find({ userId }).lean(),
    ]);
    const settings = user?.notificationSettings;
    if (
        !settings?.desktopNotifications ||
        settings.muteAllNotifications ||
        !subscriptions.length
    ) return;

    await Promise.all(subscriptions.map(async (subscription) => {
        try {
            await sendNotification(
                { endpoint: subscription.endpoint, keys: subscription.keys },
                JSON.stringify(payload),
                { TTL: 60 * 60 }
            );
        } catch (error) {
            if (error.statusCode === 404 || error.statusCode === 410) {
                await PushSubscription.deleteOne({ _id: subscription._id });
                return;
            }
            console.error("Could not deliver a Web Push notification:", error);
        }
    }));
};
