import mongoose from "mongoose";
import Message from "../models/Message.js"
import User from '../models/User.js'
import Status from "../models/Status.js";

import { getReceiverSocketIds, io } from "../lib/socket.js";
import { uploadMessageMedia } from "../lib/mediaUpload.js";
import { canViewStatus } from "../lib/statusVisibility.js";
import { canUnsendMessage, MESSAGE_UNSEND_WINDOW_MS } from "../lib/messageActionPolicy.js";
import { sendPushToUser } from "../lib/webPush.js";

const isValidObjectId = (id) => /^[a-f\d]{24}$/i.test(String(id || ""));

const isProfileFieldVisible = (visibility, isContact) =>
    visibility === "everyone" || (visibility === "contacts" && isContact);

const serializeContactProfile = (user, isContact) => {
    const privacy = user.profilePrivacy || {};
    const canViewProfilePhoto = isProfileFieldVisible(privacy.profilePhoto || "everyone", isContact);
    const canViewAbout = isProfileFieldVisible(privacy.about || "everyone", isContact);
    const canViewEmail = isProfileFieldVisible(privacy.email || "nobody", isContact);
    const canViewPhoneNumber = isProfileFieldVisible(privacy.phoneNumber || "contacts", isContact);
    const canViewLastSeen = isProfileFieldVisible(privacy.lastSeen || "contacts", isContact);

    return {
        _id: user._id,
        fullName: user.fullName,
        username: user.username,
        profilepic: canViewProfilePhoto ? user.profilepic : "",
        bio: canViewAbout ? user.bio : undefined,
        profession: canViewAbout ? user.profession : undefined,
        email: canViewEmail ? user.email : undefined,
        phoneNumber: canViewPhoneNumber ? user.phoneNumber : undefined,
        createdAt: user.createdAt,
        lastSeenAt: canViewLastSeen ? user.lastSeenAt : undefined,
        canViewProfilePhoto,
        canViewAbout,
        canViewEmail,
        canViewPhoneNumber,
        canViewLastSeen,
    };
};

const sendUnreadCount = async (userId, conversationId) => {
    const count = await Message.countDocuments({
        Reciever: userId,
        Sender: conversationId,
        seen: false,
        isDeleted: { $ne: true },
        deletedFor: { $ne: userId },
    });

    getReceiverSocketIds(userId).forEach((socketId) => {
        io.to(socketId).emit("unreadCountUpdated", {
            conversationId: String(conversationId),
            count,
        });
    });
    return count;
};

export const getAllContact = async (req, res) => {
    try {
        const loggedUser = req.user._id;

        const [filterUsers, sentTo, receivedFrom] = await Promise.all([
            User.find({ _id: { $ne: loggedUser } })
                .select("fullName username profilepic bio profession email phoneNumber createdAt lastSeenAt profilePrivacy")
                .lean(),
            Message.distinct("Reciever", { Sender: loggedUser }),
            Message.distinct("Sender", { Reciever: loggedUser }),
        ]);
        const contactIds = new Set([...sentTo, ...receivedFrom].map(String));
        const FilterUser = filterUsers.map((user) =>
            serializeContactProfile(user, contactIds.has(String(user._id)))
        );

        res.status(200).json(FilterUser)
    } catch (error) {
        console.error("Error in getAllContact ", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
}

export const getMessagesByUserId = async (req, res) => {
    try {
        const myId = req.user._id;
        const { id: usertochat } = req.params;
        if (!isValidObjectId(usertochat)) {
            return res.status(400).json({ message: "Invalid conversation user" });
        }

        const allmessages = await Message.find({
            $or: [
                { Sender: myId, Reciever: usertochat },
                { Sender: usertochat, Reciever: myId }
            ],
            deletedFor: { $ne: myId },
        })
            .populate({
                path: "replyTo",
                match: { deletedFor: { $ne: myId } },
                select: "Sender text image mediaUrl mediaType mediaName isDeleted",
                populate: { path: "Sender", select: "fullName" },
            })
            .populate("forwardedFrom.senderId", "fullName")
            .sort({ createdAt: 1 })

        res.status(200).json(allmessages)
    } catch (error) {
        console.error("Error in getMessagesByUserId", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
}

export const sendMessage = async (req, res) => {
    let clientRequestId;
    let senderId;
    let recipientId;
    try {
        const {
            text,
            image,
            mediaData,
            mediaType,
            mediaName,
            mediaMimeType,
            mediaDuration,
            replyTo,
            statusReply,
        } = req.body;
        const { id: Reciever } = req.params;
        const Sender = req.user._id;
        senderId = Sender;
        recipientId = Reciever;
        clientRequestId = req.body.clientRequestId;
        if (statusReply && (
            typeof clientRequestId !== "string" ||
            !/^[\w-]{12,64}$/.test(clientRequestId)
        )) {
            return res.status(400).json({ message: "Invalid status reply request ID" });
        }
        if (!statusReply && clientRequestId != null) {
            return res.status(400).json({ message: "Request IDs are only supported for status replies" });
        }
        if (!isValidObjectId(Reciever) || String(Reciever) === String(Sender)) {
            return res.status(400).json({ message: "Invalid message recipient" });
        }
        if (
            (typeof text === "string" && text.length > 2000) ||
            (text != null && typeof text !== "string") ||
            (image && mediaData) ||
            (!String(text || "").trim() && !image && !mediaData)
        ) {
            return res.status(400).json({ message: "Invalid message content" });
        }
        if (statusReply && (
            !statusReply || typeof statusReply !== "object" || Array.isArray(statusReply) ||
            !isValidObjectId(statusReply.statusId) ||
            image || mediaData || replyTo || mediaType || mediaDuration
        )) {
            return res.status(400).json({ message: "Invalid status reply" });
        }

        if (statusReply) {
            const existingMessage = await Message.findOne({ Sender, clientRequestId }).lean();
            if (existingMessage) {
                if (
                    String(existingMessage.Reciever) !== String(Reciever) ||
                    String(existingMessage.statusReply?.statusId) !== String(statusReply.statusId) ||
                    String(existingMessage.text || "") !== String(text || "").trim()
                ) {
                    return res.status(409).json({ message: "This request ID was already used" });
                }
                return res.status(200).json(existingMessage);
            }
        }

        const receiver = await User.findById(Reciever).select("blockedUsers");
        if (!receiver) return res.status(404).json({ message: "Recipient not found" });
        if (receiver?.blockedUsers?.some((blockedUserId) => String(blockedUserId) === String(Sender))) {
            return res.status(403).json({ message: "You cannot send message to this user" });
        }

        let statusReplySnapshot;
        if (statusReply) {
            const referencedStatus = await Status.findOne({
                _id: statusReply.statusId,
                expiresAt: { $gt: new Date() },
            }).populate("userId", "fullName blockedUsers");
            if (
                !referencedStatus ||
                String(referencedStatus.userId?._id) !== String(Reciever) ||
                !canViewStatus(referencedStatus, req.user)
            ) {
                return res.status(404).json({ message: "This status is no longer available" });
            }
            statusReplySnapshot = {
                statusId: referencedStatus._id,
                ownerId: referencedStatus.userId._id,
                ownerName: referencedStatus.userId.fullName,
                type: referencedStatus.type,
                text: referencedStatus.text || "",
                background: referencedStatus.background,
                mediaUrl: referencedStatus.mediaUrl,
                mediaType: referencedStatus.mediaType,
                music: referencedStatus.music ? {
                    title: referencedStatus.music.title,
                    artist: referencedStatus.music.artist,
                    album: referencedStatus.music.album,
                    artworkUrl: referencedStatus.music.artworkUrl,
                    displayStyle: referencedStatus.music.displayStyle,
                } : undefined,
                textOverlay: referencedStatus.textOverlay ? {
                    text: referencedStatus.textOverlay.text,
                    color: referencedStatus.textOverlay.color,
                    font: referencedStatus.textOverlay.font,
                    x: referencedStatus.textOverlay.x,
                    y: referencedStatus.textOverlay.y,
                    scale: referencedStatus.textOverlay.scale,
                } : undefined,
                emojiSticker: referencedStatus.emojiSticker
                    ? {
                        emoji: referencedStatus.emojiSticker.emoji,
                        x: referencedStatus.emojiSticker.x,
                        y: referencedStatus.emojiSticker.y,
                        scale: referencedStatus.emojiSticker.scale,
                    }
                    : undefined,
                expiresAt: referencedStatus.expiresAt,
            };
        }

        let replyTarget = null;
        if (replyTo) {
            if (!isValidObjectId(replyTo)) {
                return res.status(400).json({ message: "Invalid replied-to message" });
            }
            replyTarget = await Message.findOne({
                _id: replyTo,
                isDeleted: { $ne: true },
                deletedFor: { $ne: Sender },
                $or: [
                    { Sender, Reciever },
                    { Sender: Reciever, Reciever: Sender },
                ],
            });
            if (!replyTarget) {
                return res.status(404).json({ message: "The message you replied to is unavailable" });
            }
        }

        let imageUrl;
        let mediaFields = {};
        if (image) {
            const uploaded = await uploadMessageMedia(image, {
                mediaType: "image",
                mediaName: mediaName || "Photo",
                mediaMimeType,
            });
            imageUrl = uploaded.mediaUrl;
        } else if (mediaData) {
            if (
                mediaType === "voice" &&
                (!Number.isFinite(mediaDuration) || mediaDuration < 0 || mediaDuration > 60)
            ) {
                return res.status(400).json({ message: "Voice messages must be no longer than 60 seconds" });
            }

            mediaFields = await uploadMessageMedia(mediaData, {
                mediaType,
                mediaName,
                mediaMimeType,
            });
            if (mediaType === "voice") mediaFields.mediaDuration = mediaDuration;
        }

        const newMessage = new Message({
            Sender,
            Reciever,
            text: typeof text === "string" ? text.trim() : undefined,
            image: imageUrl,
            replyTo: replyTarget?._id || null,
            statusReply: statusReplySnapshot,
            messageType: statusReply ? "status_reply" : "normal",
            clientRequestId: statusReply ? clientRequestId : undefined,
            ...mediaFields,
        })

        await newMessage.save();
        const populatedMessage = await Message.findById(newMessage._id)
            .populate({
                path: "replyTo",
                select: "Sender text image mediaUrl mediaType mediaName isDeleted",
                populate: { path: "Sender", select: "fullName" },
            })
            .lean();
        const senderProfilePrivacy = req.user.profilePrivacy || {};
        const notificationSenderProfilepic = senderProfilePrivacy.profilePhoto === "nobody"
            ? ""
            : req.user.profilepic;
        new Set([
            ...getReceiverSocketIds(Reciever),
            ...getReceiverSocketIds(Sender),
        ]).forEach((socketId) => {
            io.to(socketId).emit("newMessage", {
                ...populatedMessage,
                senderName: req.user.fullName,
                senderProfilepic: notificationSenderProfilepic,
            });
        });
        if (!getReceiverSocketIds(Reciever).length) {
            void sendPushToUser(Reciever, {
                type: "message",
                title: req.user.fullName,
                body: String(populatedMessage.text || populatedMessage.mediaName || "Sent you a message").slice(0, 180),
                icon: notificationSenderProfilepic || "/favicon.svg",
                tag: `message-${populatedMessage._id}`,
                timestamp: populatedMessage.createdAt || new Date(),
                data: {
                    conversationId: String(Sender),
                    url: `/?conversation=${encodeURIComponent(String(Sender))}`,
                },
            }).catch((error) => console.error("Could not send message push notification:", error));
        }
        await sendUnreadCount(Reciever, Sender);

        res.status(201).json(populatedMessage)
    } catch (error) {
        if (error.code === 11000 && clientRequestId && senderId && recipientId) {
            const existingMessage = await Message.findOne({
                Sender: senderId,
                Reciever: recipientId,
                clientRequestId,
            }).lean();
            if (existingMessage) {
                if (
                    String(existingMessage.text || "") !== String(req.body.text || "").trim() ||
                    String(existingMessage.statusReply?.statusId) !== String(req.body.statusReply?.statusId)
                ) {
                    return res.status(409).json({ message: "This request ID was already used" });
                }
                return res.status(200).json(existingMessage);
            }
        }
        console.error("Error in sendMessage", error);
        res.status(error.status || 500).json({
            message: error.status ? error.message : "Internal Server Error",
        });
    }
}

export const forwardMessage = async (req, res) => {
    try {
        const { messageId, recipientIds } = req.body;
        const userId = req.user._id;
        if (!isValidObjectId(messageId) || !Array.isArray(recipientIds) || !recipientIds.length || recipientIds.length > 20) {
            return res.status(400).json({ message: "Choose one or more valid recipients" });
        }
        const uniqueRecipientIds = [...new Set(recipientIds.map(String))];
        if (
            uniqueRecipientIds.length !== recipientIds.length ||
            uniqueRecipientIds.some((id) => !isValidObjectId(id) || id === String(userId))
        ) {
            return res.status(400).json({ message: "Invalid forward recipients" });
        }

        const originalMessage = await Message.findOne({
            _id: messageId,
            isDeleted: { $ne: true },
            deletedFor: { $ne: userId },
        }).populate("Sender", "fullName");
        if (!originalMessage) {
            return res.status(404).json({ message: "Message is not available to forward" });
        }
        if (![originalMessage.Sender?._id, originalMessage.Reciever]
            .some((participantId) => String(participantId) === String(userId))) {
            return res.status(403).json({ message: "You are not a participant in this conversation" });
        }
        if (String(originalMessage.Sender?._id || originalMessage.Sender) !== String(userId)) {
            return res.status(403).json({ message: "You can only forward your own messages" });
        }

        const recipients = await User.find({ _id: { $in: uniqueRecipientIds } })
            .select("blockedUsers")
            .lean();
        if (recipients.length !== uniqueRecipientIds.length) {
            return res.status(404).json({ message: "A selected recipient was not found" });
        }
        if (recipients.some((recipient) =>
            (recipient.blockedUsers || []).some((id) => String(id) === String(userId)) ||
            (req.user.blockedUsers || []).some((id) => String(id) === String(recipient._id))
        )) {
            return res.status(403).json({ message: "You cannot forward to a selected recipient" });
        }

        const forwardedFrom = {
            messageId: originalMessage._id,
            senderId: originalMessage.Sender._id,
            senderName: originalMessage.Sender.fullName,
        };
        const forwardedMessages = await Message.insertMany(uniqueRecipientIds.map((recipientId) => ({
            Sender: userId,
            Reciever: recipientId,
            text: originalMessage.text,
            image: originalMessage.image,
            mediaUrl: originalMessage.mediaUrl,
            mediaPublicId: originalMessage.mediaPublicId,
            mediaType: originalMessage.mediaType,
            mediaName: originalMessage.mediaName,
            mediaMimeType: originalMessage.mediaMimeType,
            mediaSize: originalMessage.mediaSize,
            mediaDuration: originalMessage.mediaDuration,
            forwardedFrom,
        })));

        for (const message of forwardedMessages) {
            const recipientId = String(message.Reciever);
            new Set([
                ...getReceiverSocketIds(userId),
                ...getReceiverSocketIds(recipientId),
            ]).forEach((socketId) => io.to(socketId).emit("newMessage", message));
            await sendUnreadCount(recipientId, userId);
        }

        return res.status(201).json({ forwardedCount: forwardedMessages.length, messages: forwardedMessages });
    } catch (error) {
        console.error("Error in forwardMessage:", error);
        return res.status(500).json({ message: "Could not forward message" });
    }
};

export const deleteMessageForMe = async (req, res) => {
    try {
        const { id: messageId } = req.params;
        const userId = req.user._id;
        if (!isValidObjectId(messageId)) {
            return res.status(400).json({ message: "Invalid message" });
        }

        const message = await Message.findById(messageId);
        if (!message) return res.status(404).json({ message: "Message not found" });
        if (String(message.Sender) !== String(userId)) {
            return res.status(403).json({ message: "You can only delete your own messages" });
        }
        if (message.isDeleted) {
            return res.status(400).json({ message: "This message has already been unsent" });
        }

        if (message.deletedFor.some((id) => String(id) === String(userId))) {
            return res.status(200).json({ deleted: true, messageId: String(message._id) });
        }
        const result = await Message.updateOne(
            { _id: message._id, Sender: userId, isDeleted: { $ne: true } },
            { $addToSet: { deletedFor: userId } }
        );
        if (!result.modifiedCount) {
            return res.status(409).json({ message: "Message is no longer available" });
        }
        const payload = {
            messageId: String(message._id),
            userId: String(userId),
        };
        getReceiverSocketIds(userId).forEach((socketId) => {
            io.to(socketId).emit("messageDeletedForMe", payload);
        });

        let unreadCount;
        if (String(message.Reciever) === String(userId) && !message.seen && !message.isDeleted) {
            unreadCount = await sendUnreadCount(userId, message.Sender);
        }
        return res.status(200).json({ deleted: true, messageId: String(message._id), unreadCount });
    } catch (error) {
        console.error("Error in deleteMessageForMe:", error);
        return res.status(500).json({ message: "Could not delete message for you" });
    }
};

export const unsendMessage = async (req, res) => {
    try {
        const { id: messageId } = req.params;
        const userId = req.user._id;
        const { reason } = req.body || {};
        if (!isValidObjectId(messageId)) {
            return res.status(400).json({ message: "Invalid message" });
        }
        const validReasons = ["Sent by mistake", "Wrong person", "Private"];
        if (reason && !validReasons.includes(reason)) {
            return res.status(400).json({ message: "Invalid unsend reason" });
        }

        const message = await Message.findById(messageId);
        if (!message) return res.status(404).json({ message: "Message not found" });
        if (String(message.Sender) !== String(userId)) {
            return res.status(403).json({ message: "You can only unsend your own messages" });
        }
        if (message.isDeleted) {
            return res.status(200).json({ unsent: true, messageId: String(message._id) });
        }
        if (!canUnsendMessage(message)) {
            return res.status(403).json({
                message: `Messages can only be unsent within ${MESSAGE_UNSEND_WINDOW_MS / 60000} minutes`,
            });
        }

        const unsentMessage = await Message.findOneAndUpdate(
            {
                _id: message._id,
                Sender: userId,
                isDeleted: { $ne: true },
                createdAt: { $gte: new Date(Date.now() - MESSAGE_UNSEND_WINDOW_MS) },
            },
            {
                $set: {
                    isDeleted: true,
                    deletedAt: new Date(),
                    deleteReason: reason || null,
                    text: null,
                    image: null,
                    mediaUrl: null,
                    mediaPublicId: null,
                    mediaType: null,
                    mediaName: null,
                    mediaMimeType: null,
                    mediaSize: null,
                    mediaDuration: null,
                    isPinned: false,
                    pinnedAt: null,
                    pinnedBy: null,
                },
            },
            { new: true }
        );
        if (!unsentMessage) {
            const latestMessage = await Message.findById(message._id).select("isDeleted createdAt");
            if (latestMessage?.isDeleted) {
                return res.status(200).json({ unsent: true, messageId: String(message._id) });
            }
            return res.status(403).json({
                message: `Messages can only be unsent within ${MESSAGE_UNSEND_WINDOW_MS / 60000} minutes`,
            });
        }

        const payload = {
            messageId: String(unsentMessage._id),
            reason: unsentMessage.deleteReason,
        };
        new Set([
            ...getReceiverSocketIds(unsentMessage.Sender),
            ...getReceiverSocketIds(unsentMessage.Reciever),
        ]).forEach((socketId) => io.to(socketId).emit("messageDeleted", payload));
        if (!unsentMessage.seen) await sendUnreadCount(unsentMessage.Reciever, unsentMessage.Sender);
        return res.status(200).json({ unsent: true, messageId: String(unsentMessage._id) });
    } catch (error) {
        console.error("Error in unsendMessage:", error);
        return res.status(500).json({ message: "Could not unsend message" });
    }
};

export const pinMessage = async (req, res) => {
    try {
        const { id: messageId } = req.params;
        const { pinned } = req.body;
        const userId = req.user._id;
        if (!isValidObjectId(messageId) || typeof pinned !== "boolean") {
            return res.status(400).json({ message: "Invalid pin request" });
        }

        const message = await Message.findOne({
            _id: messageId,
            deletedFor: { $ne: userId },
        });
        if (!message) return res.status(404).json({ message: "Message not found" });
        if (![message.Sender, message.Reciever].some((id) => String(id) === String(userId))) {
            return res.status(403).json({ message: "You are not a participant in this conversation" });
        }
        if (String(message.Sender) !== String(userId)) {
            return res.status(403).json({ message: "You can only pin your own messages" });
        }
        if (message.isDeleted) {
            return res.status(400).json({ message: "Deleted messages cannot be pinned" });
        }

        const conversationFilter = {
            $or: [
                { Sender: message.Sender, Reciever: message.Reciever },
                { Sender: message.Reciever, Reciever: message.Sender },
            ],
        };
        if (pinned) {
            await Message.updateMany(
                { ...conversationFilter, isPinned: true },
                { $set: { isPinned: false, pinnedAt: null, pinnedBy: null } }
            );
        }

        const updatedMessage = await Message.findOneAndUpdate(
            { _id: messageId, isDeleted: { $ne: true } },
            {
                $set: {
                    isPinned: pinned,
                    pinnedAt: pinned ? new Date() : null,
                    pinnedBy: pinned ? userId : null,
                },
            },
            { new: true }
        );
        if (!updatedMessage) return res.status(404).json({ message: "Message is no longer available" });

        const payload = {
            conversationId: String(message.Sender) === String(userId)
                ? String(message.Reciever)
                : String(message.Sender),
            message: updatedMessage,
        };
        new Set([
            ...getReceiverSocketIds(message.Sender),
            ...getReceiverSocketIds(message.Reciever),
        ]).forEach((socketId) => io.to(socketId).emit("messagePinned", payload));
        return res.status(200).json({ message: updatedMessage });
    } catch (error) {
        console.error("Error in pinMessage:", error);
        return res.status(500).json({ message: "Could not update pinned message" });
    }
};

export const getChatsPartners = async (req, res) => {
    try {
        const loggedUserId = req.user._id;
        const activity = await Message.aggregate([
            {
                $match: {
                    deletedFor: { $ne: loggedUserId },
                    $or: [{ Sender: loggedUserId }, { Reciever: loggedUserId }],
                },
            },
            { $sort: { createdAt: -1 } },
            {
                $group: {
                    _id: {
                        $cond: [
                            { $eq: ["$Sender", loggedUserId] },
                            "$Reciever",
                            "$Sender",
                        ],
                    },
                    lastMessage: { $first: "$$ROOT" },
                    unreadCount: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $eq: ["$Reciever", loggedUserId] },
                                        { $eq: ["$seen", false] },
                                        { $ne: ["$isDeleted", true] },
                                        {
                                            $eq: [
                                                { $in: [loggedUserId, { $ifNull: ["$deletedFor", []] }] },
                                                false,
                                            ],
                                        },
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                },
            },
            { $sort: { "lastMessage.createdAt": -1 } },
        ]);
        const chatPartnerIds = activity.map(({ _id }) => _id);
        const chatPartners = await User.find({ _id: { $in: chatPartnerIds } })
            .select("fullName username profilepic bio profession email phoneNumber createdAt lastSeenAt profilePrivacy")
            .lean();
        const activityById = new Map(activity.map((item) => [String(item._id), item]));
        const partnersById = new Map(chatPartners.map((user) => [String(user._id), user]));
        const orderedPartners = chatPartnerIds
            .map((id) => {
                const user = partnersById.get(String(id));
                const item = activityById.get(String(id));
                return user && item
                    ? {
                        ...serializeContactProfile(user, true),
                        unreadCount: item.unreadCount,
                        lastMessage: {
                            _id: item.lastMessage._id,
                            text: item.lastMessage.text,
                            image: item.lastMessage.image,
                            mediaType: item.lastMessage.mediaType,
                            seen: item.lastMessage.seen,
                            Sender: item.lastMessage.Sender,
                            createdAt: item.lastMessage.createdAt,
                            isDeleted: item.lastMessage.isDeleted,
                            isPinned: item.lastMessage.isPinned,
                        },
                    }
                    : null;
            })
            .filter(Boolean);

        res.status(200).json(orderedPartners)
    } catch (error) {
        console.error("Error in getChatsPartners", error);
        res.status(500).json({ message: "Internal Server Error", error: error.message });
    }
}

export const getUserProfile = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: "Invalid profile user" });
        }
        const user = await User.findById(req.params.id)
            .select("fullName username profilepic bio profession email phoneNumber createdAt lastSeenAt profilePrivacy")
            .lean();
        if (!user) return res.status(404).json({ message: "User not found" });
        const isContact = String(req.user._id) === String(user._id) || Boolean(await Message.exists({
            $or: [
                { Sender: req.user._id, Reciever: user._id },
                { Sender: user._id, Reciever: req.user._id },
            ],
        }));
        res.status(200).json(serializeContactProfile(user, isContact));
    } catch (error) {
        res.status(500).json({ message: "Internal server error" });
    }
};

export const getConversationMedia = async (req, res) => {
    try {
        const userId = req.user._id;
        const { type = "all", q = "", contactId, sort = "newest" } = req.query;
        const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
        const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 30));
        if (!["all", "photos", "videos", "documents", "audio", "voice", "other"].includes(type)) {
            return res.status(400).json({ message: "Invalid media category" });
        }
        if (!["newest", "oldest"].includes(sort)) {
            return res.status(400).json({ message: "Invalid media sort order" });
        }
        if (contactId && !isValidObjectId(contactId)) {
            return res.status(400).json({ message: "Invalid conversation contact" });
        }

        const match = {
            isDeleted: { $ne: true },
            deletedFor: { $ne: userId },
            $or: [{ Sender: userId }, { Reciever: userId }],
            $and: [
                {
                    $or: [
                        { mediaUrl: { $type: "string", $ne: "" } },
                        { image: { $type: "string", $ne: "" } },
                    ],
                },
            ],
        };
        if (type !== "all") {
            const typeMatch = {
                photos: [{ mediaType: "image" }, { image: { $type: "string", $ne: "" } }],
                videos: [{ mediaType: "video" }],
                documents: [{ mediaType: "document" }],
                audio: [{ mediaType: { $in: ["audio", "voice"] } }],
                voice: [{ mediaType: "voice" }],
                other: [{ mediaType: "other" }],
            }[type];
            match.$and.push({ $or: typeMatch });
        }

        const pipeline = [
            { $match: match },
            {
                $lookup: {
                    from: User.collection.name,
                    let: { sender: "$Sender", receiver: "$Reciever" },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $in: ["$_id", ["$$sender", "$$receiver"]],
                                },
                            },
                        },
                        { $project: { fullName: 1, profilepic: 1 } },
                    ],
                    as: "participants",
                },
            },
            {
                $addFields: {
                    conversation: {
                        $arrayElemAt: [
                            {
                                $filter: {
                                    input: "$participants",
                                    as: "participant",
                                    cond: { $ne: ["$$participant._id", userId] },
                                },
                            },
                            0,
                        ],
                    },
                    conversationId: {
                        $cond: [
                            { $eq: ["$Sender", userId] },
                            "$Reciever",
                            "$Sender",
                        ],
                    },
                },
            },
        ];
        if (contactId) {
            pipeline.push({
                $match: {
                    conversationId: new mongoose.Types.ObjectId(contactId),
                },
            });
        }
        const query = String(q).trim().slice(0, 100);
        if (query) {
            const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            pipeline.push({
                $match: {
                    $or: [
                        { mediaName: { $regex: escapedQuery, $options: "i" } },
                        { "conversation.fullName": { $regex: escapedQuery, $options: "i" } },
                    ],
                },
            });
        }
        pipeline.push(
            { $sort: { createdAt: sort === "oldest" ? 1 : -1, _id: 1 } },
            {
                $facet: {
                    items: [
                        { $skip: (page - 1) * limit },
                        { $limit: limit },
                        {
                            $project: {
                                _id: 1,
                                mediaUrl: { $ifNull: ["$mediaUrl", "$image"] },
                                mediaType: { $ifNull: ["$mediaType", "image"] },
                                mediaName: {
                                    $ifNull: [
                                        "$mediaName",
                                        { $cond: [{ $ne: ["$image", null] }, "Photo", "Shared media"] },
                                    ],
                                },
                                mediaMimeType: 1,
                                mediaSize: 1,
                                mediaDuration: 1,
                                Sender: 1,
                                createdAt: 1,
                                conversation: 1,
                            },
                        },
                    ],
                    count: [{ $count: "total" }],
                },
            }
        );

        const [result] = await Message.aggregate(pipeline);
        const total = result?.count?.[0]?.total || 0;
        res.status(200).json({
            items: result?.items || [],
            page,
            limit,
            total,
            hasMore: page * limit < total,
        });
    } catch (error) {
        console.error("Error in getConversationMedia:", error);
        res.status(500).json({ message: "Could not load shared media" });
    }
};

// ✅ FEATURE 1: Mark all messages as seen
// Called when receiver opens the chat with sender
export const markMessagesAsSeen = async (req, res) => {
    try {
        const myId = req.user._id;           // receiver (jo chat khol raha hai)
        const { id: senderId } = req.params; // sender (jiska chat khola hai)
        if (!isValidObjectId(senderId) || String(senderId) === String(myId)) {
            return res.status(400).json({ message: "Invalid conversation user" });
        }

        // Un saare messages ko seen:true karo jo:
        // - Sender ne bheja ho (senderId)
        // - Receiver main hoon (myId)
        // - Abhi tak seen:false ho
        const seenAt = new Date();
        const result = await Message.updateMany(
            {
                Sender: senderId,
                Reciever: myId,
                seen: false,
                isDeleted: { $ne: true },
                deletedFor: { $ne: myId },
            },
            {
                $set: {
                    seen: true,
                    seenAt,
                }
            }
        );

        if (result.modifiedCount > 0) {
            getReceiverSocketIds(senderId).forEach((socketId) => {
                io.to(socketId).emit("messagesSeen", {
                    by: myId,
                    seenAt,
                });
            });
        }

        const unreadCount = await sendUnreadCount(myId, senderId);

        res.status(200).json({
            message: "Messages marked as seen",
            updatedCount: result.modifiedCount,
            unreadCount,
        });
    } catch (error) {
        console.error("Error in markMessagesAsSeen", error);
        res.status(500).json({ message: "Internal Server Error", error: error.message });
    }
};

export const editMessage = async (req, res) => {
    try {
        const { text } = req.body;
        const { id: messageId } = req.params;
        const userId = req.user._id;

        const message = await Message.findById(messageId);
        if (!message) return res.status(404).json({ message: "Message not found" });

        // Sirf sender hi edit kar sakta hai
        if (message.Sender.toString() !== userId.toString()) {
            return res.status(403).json({ message: "You can only edit your own messages" });
        }
        if (message.isDeleted || typeof text !== "string" || !text.trim() || text.length > 2000) {
            return res.status(400).json({ message: "Invalid message text" });
        }

        // 10 min ka check
        const tenMinutes = 10 * 60 * 1000;
        const timePassed = Date.now() - new Date(message.createdAt).getTime();
        if (timePassed > tenMinutes) {
            return res.status(403).json({ message: "You can only edit messages within 10 minutes" });
        }

        message.text = text.trim();
        message.isEdited = true;
        message.editedAt = new Date();
        await message.save();

        new Set([
            ...getReceiverSocketIds(message.Sender),
            ...getReceiverSocketIds(message.Reciever),
        ]).forEach((socketId) => io.to(socketId).emit("messageEdited", message));

        res.status(200).json(message);
    } catch (error) {
        console.error("Error in editMessage", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
};

export const deleteMessage = async (req, res) => {
    try {
        const { id: messageId } = req.params;
        const { reason } = req.body;
        const userId = req.user._id;

        if (!isValidObjectId(messageId)) {
            return res.status(400).json({ message: "Invalid message" });
        }
        const message = await Message.findById(messageId);
        if (!message) return res.status(404).json({ message: "Message not found" });

        if (message.Sender.toString() !== userId.toString()) {
            return res.status(403).json({ message: "You can only delete your own messages" });
        }
        const validReasons = ["Sent by mistake", "Wrong person", "Private"];
        if (reason && !validReasons.includes(reason)) {
            return res.status(400).json({ message: "Invalid delete reason" });
        }
        if (message.isDeleted) {
            return res.status(200).json({ message: "Message already deleted", data: message });
        }
        if (!canUnsendMessage(message)) {
            return res.status(403).json({
                message: `Messages can only be unsent within ${MESSAGE_UNSEND_WINDOW_MS / 60000} minutes`,
            });
        }

        message.isDeleted = true;
        message.deletedAt = new Date();
        message.deleteReason = reason || null;
        message.text = null;
        message.image = null;
        message.mediaUrl = null;
        message.mediaPublicId = null;
        message.mediaType = null;
        message.mediaName = null;
        message.mediaMimeType = null;
        message.mediaSize = null;
        message.mediaDuration = null;
        await message.save();

        const payload = {
            messageId: message._id,
            reason: message.deleteReason,
        };
        new Set([
            ...getReceiverSocketIds(message.Sender),
            ...getReceiverSocketIds(message.Reciever),
        ]).forEach((socketId) => io.to(socketId).emit("messageDeleted", payload));
        if (!message.seen) await sendUnreadCount(message.Reciever, message.Sender);

        res.status(200).json({ message: "Message deleted", data: message });
    } catch (error) {
        console.error("Error in deleteMessage", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
};
