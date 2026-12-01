import { createHmac } from "node:crypto";
import { ENV } from "../lib/env.js";

const fallbackIceServers = [
    { urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] },
];

export const getIceServers = (req, res) => {
    const turnUrls = String(ENV.TURN_URLS || "")
        .split(/[,\s]+/)
        .filter((url) => /^turns?:/i.test(url));
    const secret = ENV.TURN_SHARED_SECRET;
    const requestedTtl = Number.parseInt(ENV.TURN_CREDENTIAL_TTL_SECONDS, 10);
    const ttlSeconds = Number.isInteger(requestedTtl)
        ? Math.min(Math.max(requestedTtl, 300), 86_400)
        : 3_600;

    res.set("Cache-Control", "private, no-store");

    if (!secret || turnUrls.length === 0) {
        return res.status(200).json({
            iceServers: fallbackIceServers,
            expiresAt: Date.now() + 5 * 60_000,
            turnConfigured: false,
        });
    }

    const expiresAtSeconds = Math.floor(Date.now() / 1000) + ttlSeconds;
    const username = `${expiresAtSeconds}:${req.user._id}`;
    const credential = createHmac("sha1", secret).update(username).digest("base64");

    return res.status(200).json({
        iceServers: [
            ...fallbackIceServers,
            { urls: turnUrls, username, credential },
        ],
        expiresAt: expiresAtSeconds * 1000,
        turnConfigured: true,
    });
};
