import Status from "../models/Status.js";
import User from "../models/User.js";
import cloudinary from "../lib/cloudinary.js";
import { getReceiverSocketIds, io } from "../lib/socket.js";
import { uploadStatusMedia } from "../lib/mediaUpload.js";
import { canViewStatus, getStatusAudience, statusUserPayload } from "../lib/statusVisibility.js";

const backgrounds = new Set(["violet", "plum", "rose", "indigo", "midnight"]);
const reactionEmojis = ["❤️", "👍", "🔥", "😂", "😮", "👏"];
const musicStyles = new Set(["album", "compact", "waveform", "minimal", "sticker"]);
const overlayColors = new Set(["white", "yellow", "pink", "lavender", "black"]);
const overlayFonts = new Set(["sans", "serif", "rounded"]);
const statusMusicClipLimitSeconds = 30;
const isValidObjectId = (id) => /^[a-f\d]{24}$/i.test(String(id || ""));
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isNumberBetween = (value, min, max) =>
    Number.isFinite(value) && value >= min && value <= max;

const requestAppleJson = async (url) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw Object.assign(new Error("Music catalog is unavailable"), { status: 502 });
        return await response.json();
    } catch (error) {
        if (error.status) throw error;
        throw Object.assign(new Error("Music catalog is unavailable"), { status: 502 });
    } finally {
        clearTimeout(timeout);
    }
};

const appleTrackPayload = (track) => ({
    trackId: String(track.trackId),
    title: track.trackName,
    artist: track.artistName || "",
    album: track.collectionName || "",
    artworkUrl: (track.artworkUrl100 || "").replace(/\/\d+x\d+bb\./, "/300x300bb."),
    previewUrl: track.previewUrl,
    duration: Math.min(
        statusMusicClipLimitSeconds,
        Math.max(0, Number(track.trackTimeMillis || 0) / 1000)
    ) || statusMusicClipLimitSeconds,
});

const getAppleTrack = async (trackId) => {
    if (!/^\d{1,20}$/.test(String(trackId || ""))) {
        throw Object.assign(new Error("Invalid music selection"), { status: 400 });
    }
    const url = new URL("https://itunes.apple.com/lookup");
    url.searchParams.set("id", trackId);
    const data = await requestAppleJson(url);
    const track = data.results?.find(
        (result) => String(result.trackId) === String(trackId) && result.previewUrl
    );
    if (!track) throw Object.assign(new Error("This song has no playable preview"), { status: 400 });
    return appleTrackPayload(track);
};

const removeUploadedAsset = async ({ publicId, resourceType }) => {
    if (!publicId) return;
    try {
        await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
    } catch (error) {
        console.error("Could not clean up uploaded status media:", error);
    }
};

const removeStatusAssets = async (status) => {
    const assets = [];
    if (status.mediaPublicId) {
        assets.push({
            publicId: status.mediaPublicId,
            resourceType: status.type === "video" ? "video" : "image",
        });
    }
    if (status.music?.publicId) {
        assets.push({ publicId: status.music.publicId, resourceType: "video" });
    }
    for (const asset of assets) {
        const result = await cloudinary.uploader.destroy(asset.publicId, {
            resource_type: asset.resourceType,
        });
        if (!["ok", "not found"].includes(result.result)) {
            throw Object.assign(new Error("Could not remove status media"), { status: 502 });
        }
    }
};

const getReactionCounts = (reactions = []) => {
    const counts = Object.fromEntries(reactionEmojis.map((emoji) => [emoji, 0]));
    reactions.forEach(({ emoji }) => {
        if (Object.hasOwn(counts, emoji)) counts[emoji] += 1;
    });
    return counts;
};

const serializeStatus = (status, viewerId) => {
    const owner = status.userId;
    const isOwner = String(owner?._id || owner) === String(viewerId);
    const myReaction = (status.reactions || []).find(
        (reaction) => String(reaction.userId?._id || reaction.userId) === String(viewerId)
    )?.emoji || null;
    return {
        _id: status._id,
        userId: statusUserPayload(owner),
        type: status.type,
        text: status.text || "",
        background: status.background,
        mediaUrl: status.mediaUrl || "",
        mediaType: status.mediaType,
        mediaMimeType: status.mediaMimeType,
        mediaName: status.mediaName,
        music: status.music ? {
            source: status.music.source,
            trackId: status.music.trackId,
            title: status.music.title,
            artist: status.music.artist,
            album: status.music.album,
            artworkUrl: status.music.artworkUrl,
            url: status.music.url,
            mimeType: status.music.mimeType,
            duration: status.music.duration,
            clipStart: status.music.clipStart,
            clipEnd: status.music.clipEnd,
            volume: status.music.volume,
            originalVolume: status.music.originalVolume,
            displayStyle: status.music.displayStyle,
            x: status.music.x,
            y: status.music.y,
            scale: status.music.scale,
        } : undefined,
        textOverlay: status.textOverlay,
        emojiSticker: status.emojiSticker,
        createdAt: status.createdAt,
        expiresAt: status.expiresAt,
        viewedByMe: !isOwner && status.viewers?.some(
            (viewer) => String(viewer.userId?._id || viewer.userId) === String(viewerId)
        ),
        viewerCount: status.viewers?.length || 0,
        reactionCounts: getReactionCounts(status.reactions),
        myReaction,
        ...(isOwner ? { visibility: status.visibility } : {}),
    };
};

const notifyAudience = async (status, eventName, payload) => {
    const recipients = await getStatusAudience(status);
    const ownerId = status.userId?._id || status.userId;
    const socketIds = new Set([
        ...getReceiverSocketIds(ownerId),
        ...recipients.flatMap(getReceiverSocketIds),
    ]);
    socketIds.forEach((socketId) => io.to(socketId).emit(eventName, payload));
};

export const getStatuses = async (req, res) => {
    try {
        const statuses = await Status.find({ expiresAt: { $gt: new Date() } })
            .populate("userId", "fullName profilepic blockedUsers")
            .select("-__v")
            .sort({ createdAt: 1 })
            .lean();
        const visibleStatuses = statuses
            .filter((status) => canViewStatus(status, req.user))
            .map((status) => serializeStatus(status, req.user._id));
        res.status(200).json({ statuses: visibleStatuses });
    } catch (error) {
        console.error("Error in getStatuses:", error);
        res.status(500).json({ message: "Could not load statuses" });
    }
};

export const searchMusic = async (req, res) => {
    try {
        const query = String(req.query.q || "").trim();
        if (query.length < 2 || query.length > 100) {
            return res.status(200).json({ tracks: [] });
        }
        const url = new URL("https://itunes.apple.com/search");
        url.searchParams.set("term", query);
        url.searchParams.set("entity", "song");
        url.searchParams.set("limit", "25");
        const data = await requestAppleJson(url);
        const tracks = (data.results || [])
            .filter((track) => track.trackId && track.trackName && track.previewUrl)
            .map(appleTrackPayload);
        res.status(200).json({ tracks });
    } catch (error) {
        console.error("Error in searchMusic:", error);
        res.status(error.status || 502).json({ message: error.message || "Music catalog is unavailable" });
    }
};

export const getPopularMusic = async (_req, res) => {
    try {
        const chart = await requestAppleJson(
            "https://rss.applemarketingtools.com/api/v2/us/music/most-played/25/songs.json"
        );
        const trackIds = (chart.feed?.results || [])
            .map((track) => String(track.id || "").match(/(\d+)$/)?.[1])
            .filter((id) => /^\d{1,20}$/.test(id || ""));
        if (!trackIds.length) return res.status(200).json({ tracks: [] });

        const url = new URL("https://itunes.apple.com/lookup");
        url.searchParams.set("id", trackIds.join(","));
        url.searchParams.set("entity", "song");
        const data = await requestAppleJson(url);
        const trackMap = new Map((data.results || [])
            .filter((track) => track.trackId && track.previewUrl)
            .map((track) => [String(track.trackId), appleTrackPayload(track)]));
        const tracks = trackIds.map((id) => trackMap.get(id)).filter(Boolean);
        res.status(200).json({ tracks });
    } catch (error) {
        console.error("Error in getPopularMusic:", error);
        res.status(error.status || 502).json({ message: error.message || "Music catalog is unavailable" });
    }
};

export const getStatusById = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid status" });
        const status = await Status.findOne({ _id: id, expiresAt: { $gt: new Date() } })
            .populate("userId", "fullName profilepic blockedUsers")
            .lean();
        if (!status || !canViewStatus(status, req.user)) {
            return res.status(404).json({ message: "Status not found" });
        }
        res.status(200).json({ status: serializeStatus(status, req.user._id) });
    } catch (error) {
        console.error("Error in getStatusById:", error);
        res.status(500).json({ message: "Could not load status" });
    }
};

export const createStatus = async (req, res) => {
    const uploadedAssets = [];
    let statusCreated = false;
    try {
        const {
            type,
            text,
            background = "violet",
            mediaData,
            mediaType,
            mediaMimeType,
            mediaName,
            musicData,
            musicMimeType,
            musicName,
            music: requestedMusic,
            textOverlay: requestedTextOverlay,
            emojiSticker: requestedEmojiSticker,
            visibility = "contacts",
            excludedUsers = [],
            allowedUsers = [],
        } = req.body;
        const userId = req.user._id;

        if (!["text", "image", "video"].includes(type)) {
            return res.status(400).json({ message: "Unsupported status type" });
        }
        if (!["contacts", "except", "only"].includes(visibility)) {
            return res.status(400).json({ message: "Invalid status privacy setting" });
        }
        if (!backgrounds.has(background)) {
            return res.status(400).json({ message: "Invalid text status background" });
        }
        if (type === "text" && (typeof text !== "string" || !text.trim() || text.length > 700)) {
            return res.status(400).json({ message: "Text statuses must contain 1 to 700 characters" });
        }
        if (type !== "text" && (!mediaData || mediaType !== type)) {
            return res.status(400).json({ message: "A photo or video file is required" });
        }
        if (type === "text" && (requestedMusic || musicData || requestedTextOverlay || requestedEmojiSticker)) {
            return res.status(400).json({ message: "Music and stickers can only be added to photo or video statuses" });
        }
        if (type !== "text" && requestedMusic) {
            if (
                !isRecord(requestedMusic) ||
                !["device", "apple"].includes(requestedMusic.source) ||
                !isNumberBetween(requestedMusic.clipStart, 0, 60 * 60) ||
                !isNumberBetween(requestedMusic.clipEnd, 0, 60 * 60) ||
                requestedMusic.clipEnd <= requestedMusic.clipStart ||
                requestedMusic.clipEnd - requestedMusic.clipStart > statusMusicClipLimitSeconds ||
                !isNumberBetween(requestedMusic.volume, 0, 1) ||
                !isNumberBetween(requestedMusic.originalVolume, 0, 1) ||
                !musicStyles.has(requestedMusic.displayStyle) ||
                !isNumberBetween(requestedMusic.x, 0, 100) ||
                !isNumberBetween(requestedMusic.y, 0, 100) ||
                !isNumberBetween(requestedMusic.scale, 0.6, 1.6)
            ) {
                return res.status(400).json({ message: "Invalid status music settings" });
            }
            if (
                (requestedMusic.source === "device" && typeof musicData !== "string") ||
                (requestedMusic.source === "apple" && (musicData || !/^\d{1,20}$/.test(String(requestedMusic.trackId || ""))))
            ) {
                return res.status(400).json({ message: "Choose a valid music file or catalog track" });
            }
        } else if (musicData || musicMimeType || musicName) {
            return res.status(400).json({ message: "Music information is incomplete" });
        }
        if (requestedTextOverlay != null) {
            if (
                !isRecord(requestedTextOverlay) ||
                typeof requestedTextOverlay.text !== "string" ||
                requestedTextOverlay.text.length > 200 ||
                !overlayColors.has(requestedTextOverlay.color) ||
                !overlayFonts.has(requestedTextOverlay.font) ||
                !isNumberBetween(requestedTextOverlay.x, 0, 100) ||
                !isNumberBetween(requestedTextOverlay.y, 0, 100) ||
                !isNumberBetween(requestedTextOverlay.scale, 0.7, 1.6)
            ) {
                return res.status(400).json({ message: "Invalid status text sticker" });
            }
        }
        if (requestedEmojiSticker != null) {
            if (
                !isRecord(requestedEmojiSticker) ||
                typeof requestedEmojiSticker.emoji !== "string" ||
                !requestedEmojiSticker.emoji.trim() ||
                requestedEmojiSticker.emoji.length > 12 ||
                !isNumberBetween(requestedEmojiSticker.x, 0, 100) ||
                !isNumberBetween(requestedEmojiSticker.y, 0, 100) ||
                !isNumberBetween(requestedEmojiSticker.scale, 0.7, 2)
            ) {
                return res.status(400).json({ message: "Invalid status emoji sticker" });
            }
        }
        if (
            !Array.isArray(excludedUsers) ||
            !Array.isArray(allowedUsers) ||
            excludedUsers.length > 100 ||
            allowedUsers.length > 100 ||
            [...excludedUsers, ...allowedUsers].some((id) => !isValidObjectId(id))
        ) {
            return res.status(400).json({ message: "Invalid status privacy contacts" });
        }

        const selectedUsers = visibility === "except" ? excludedUsers : visibility === "only" ? allowedUsers : [];
        if (selectedUsers.length) {
            const existingUsers = await User.countDocuments({
                _id: { $in: selectedUsers, $ne: userId },
            });
            if (existingUsers !== new Set(selectedUsers.map(String)).size) {
                return res.status(400).json({ message: "A selected privacy contact does not exist" });
            }
        }

        let uploadedMedia = {};
        let music;
        if (type !== "text") {
            uploadedMedia = await uploadStatusMedia(mediaData, {
                mediaType,
                mediaName,
                mediaMimeType,
            });
            if (uploadedMedia.mediaPublicId) {
                uploadedAssets.push({
                    publicId: uploadedMedia.mediaPublicId,
                    resourceType: type === "video" ? "video" : "image",
                });
            }
        }
        if (requestedMusic?.source === "device") {
            const uploadedMusic = await uploadStatusMedia(musicData, {
                mediaType: "audio",
                mediaName: musicName || "Status music",
                mediaMimeType: musicMimeType,
            });
            uploadedAssets.push({ publicId: uploadedMusic.mediaPublicId, resourceType: "video" });
            const duration = uploadedMusic.mediaDuration;
            if (!Number.isFinite(duration) || duration <= 0) {
                throw Object.assign(new Error("Could not verify the selected audio duration"), { status: 400 });
            }
            if (
                requestedMusic.clipEnd > duration + 0.5 ||
                requestedMusic.clipStart >= duration
            ) {
                throw Object.assign(new Error("The selected music section is outside the audio file"), { status: 400 });
            }
            music = {
                ...requestedMusic,
                source: "device",
                trackId: undefined,
                title: uploadedMusic.mediaName,
                artist: "",
                album: "",
                artworkUrl: "",
                url: uploadedMusic.mediaUrl,
                publicId: uploadedMusic.mediaPublicId,
                mimeType: uploadedMusic.mediaMimeType,
                duration,
                clipStart: requestedMusic.clipStart,
                clipEnd: Math.min(requestedMusic.clipEnd, duration),
            };
        } else if (requestedMusic?.source === "apple") {
            const track = await getAppleTrack(requestedMusic.trackId);
            if (
                requestedMusic.clipEnd > track.duration + 0.5 ||
                requestedMusic.clipStart >= track.duration
            ) {
                throw Object.assign(new Error("The selected music section is outside the preview"), { status: 400 });
            }
            music = {
                source: "apple",
                trackId: track.trackId,
                title: track.title,
                artist: track.artist,
                album: track.album,
                artworkUrl: track.artworkUrl,
                url: track.previewUrl,
                duration: track.duration,
                clipStart: requestedMusic.clipStart,
                clipEnd: Math.min(requestedMusic.clipEnd, track.duration),
                volume: requestedMusic.volume,
                originalVolume: requestedMusic.originalVolume,
                displayStyle: requestedMusic.displayStyle,
                x: requestedMusic.x,
                y: requestedMusic.y,
                scale: requestedMusic.scale,
            };
        }

        const status = await Status.create({
            userId,
            type,
            text: type === "text" ? text.trim() : undefined,
            background: type === "text" ? background : undefined,
            ...uploadedMedia,
            music,
            textOverlay: requestedTextOverlay,
            emojiSticker: requestedEmojiSticker,
            visibility,
            excludedUsers: visibility === "except" ? excludedUsers : [],
            allowedUsers: visibility === "only" ? allowedUsers : [],
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        });
        statusCreated = true;
        const populatedStatus = await Status.findById(status._id)
            .populate("userId", "fullName profilepic")
            .lean();
        await notifyAudience(status.toObject(), "statusCreated", {
            userId: String(userId),
            statusId: String(status._id),
        });
        res.status(201).json({ status: serializeStatus(populatedStatus, userId) });
    } catch (error) {
        if (!statusCreated) {
            await Promise.all(uploadedAssets.map(removeUploadedAsset));
        }
        console.error("Error in createStatus:", error);
        res.status(error.status || 500).json({
            message: error.status ? error.message : "Could not create status",
        });
    }
};

export const recordStatusView = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid status" });

        const status = await Status.findOne({ _id: id, expiresAt: { $gt: new Date() } })
            .populate("userId", "fullName profilepic blockedUsers");
        if (!status || !canViewStatus(status, req.user)) {
            return res.status(404).json({ message: "Status not found" });
        }

        const ownerId = String(status.userId._id);
        if (ownerId === String(req.user._id)) {
            return res.status(200).json({ viewed: false });
        }

        const result = await Status.updateOne(
            { _id: status._id, "viewers.userId": { $ne: req.user._id } },
            { $push: { viewers: { userId: req.user._id, viewedAt: new Date() } } }
        );
        if (result.modifiedCount) {
            const viewer = await User.findById(req.user._id).select("fullName profilepic").lean();
            getReceiverSocketIds(ownerId).forEach((socketId) => {
                io.to(socketId).emit("statusViewed", {
                    statusId: String(status._id),
                    viewer: statusUserPayload(viewer),
                });
            });
        }

        res.status(200).json({
            viewed: Boolean(result.modifiedCount),
            viewerCount: status.viewers.length + Number(result.modifiedCount),
        });
    } catch (error) {
        console.error("Error in recordStatusView:", error);
        res.status(500).json({ message: "Could not record status view" });
    }
};

export const reactToStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const { emoji } = req.body;
        if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid status" });
        if (emoji !== null && !reactionEmojis.includes(emoji)) {
            return res.status(400).json({ message: "Unsupported status reaction" });
        }

        const status = await Status.findOne({ _id: id, expiresAt: { $gt: new Date() } })
            .populate("userId", "fullName profilepic blockedUsers");
        if (!status || !canViewStatus(status, req.user)) {
            return res.status(404).json({ message: "Status not found" });
        }

        const userId = req.user._id;
        const existingReaction = status.reactions.find(
            (reaction) => String(reaction.userId) === String(userId)
        );
        if (emoji === null) {
            await Status.updateOne(
                { _id: status._id },
                { $pull: { reactions: { userId } } }
            );
        } else if (existingReaction) {
            await Status.updateOne(
                { _id: status._id, "reactions.userId": userId },
                { $set: { "reactions.$.emoji": emoji, "reactions.$.reactedAt": new Date() } }
            );
        } else {
            const result = await Status.updateOne(
                { _id: status._id, "reactions.userId": { $ne: userId } },
                { $push: { reactions: { userId, emoji, reactedAt: new Date() } } }
            );
            if (!result.modifiedCount) {
                await Status.updateOne(
                    { _id: status._id, "reactions.userId": userId },
                    { $set: { "reactions.$.emoji": emoji, "reactions.$.reactedAt": new Date() } }
                );
            }
        }

        const updatedStatus = await Status.findById(status._id).select("reactions").lean();
        if (!updatedStatus) return res.status(404).json({ message: "Status not found" });
        const reactionCounts = getReactionCounts(updatedStatus?.reactions);
        const myReaction = updatedStatus?.reactions?.find(
            (reaction) => String(reaction.userId) === String(userId)
        )?.emoji || null;
        const payload = {
            statusId: String(status._id),
            reactionCounts,
        };
        await notifyAudience(status.toObject(), "statusReacted", payload);
        res.status(200).json({ reactionCounts, myReaction });
    } catch (error) {
        console.error("Error in reactToStatus:", error);
        res.status(500).json({ message: "Could not update status reaction" });
    }
};

export const getStatusViewers = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid status" });
        const status = await Status.findOne({
            _id: id,
            userId: req.user._id,
            expiresAt: { $gt: new Date() },
        })
            .populate("viewers.userId", "fullName profilepic")
            .select("viewers");
        if (!status) return res.status(404).json({ message: "Status not found" });

        res.status(200).json({
            viewers: status.viewers
                .filter((viewer) => viewer.userId)
                .map((viewer) => ({
                    ...statusUserPayload(viewer.userId),
                    viewedAt: viewer.viewedAt,
                })),
        });
    } catch (error) {
        console.error("Error in getStatusViewers:", error);
        res.status(500).json({ message: "Could not load status viewers" });
    }
};

export const deleteStatus = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid status" });
        const status = await Status.findOne({ _id: id, userId: req.user._id });
        if (!status) return res.status(404).json({ message: "Status not found" });

        await removeStatusAssets(status);

        await status.deleteOne();
        const recipientIds = await getStatusAudience(status.toObject());
        const socketIds = new Set([
            ...getReceiverSocketIds(req.user._id),
            ...recipientIds.flatMap(getReceiverSocketIds),
        ]);
        socketIds.forEach((socketId) => {
            io.to(socketId).emit("statusDeleted", {
                userId: String(req.user._id),
                statusId: String(status._id),
            });
        });
        res.status(200).json({ deleted: true });
    } catch (error) {
        console.error("Error in deleteStatus:", error);
        res.status(error.status || 500).json({
            message: error.status ? error.message : "Could not delete status",
        });
    }
};

export const expireStatuses = async () => {
    const expiredStatuses = await Status.find({ expiresAt: { $lte: new Date() } }).lean();
    for (const expired of expiredStatuses) {
        const status = await Status.findOneAndDelete({
            _id: expired._id,
            expiresAt: { $lte: new Date() },
        });
        if (!status) continue;

        const recipientIds = await getStatusAudience(status.toObject());
        const socketIds = new Set([
            ...getReceiverSocketIds(status.userId),
            ...recipientIds.flatMap(getReceiverSocketIds),
        ]);
        socketIds.forEach((socketId) => {
            io.to(socketId).emit("statusExpired", {
                userId: String(status.userId),
                statusId: String(status._id),
            });
        });

        try {
            await removeStatusAssets(status);
        } catch (error) {
            console.error("Could not remove expired status media:", error);
        }
    }
};
