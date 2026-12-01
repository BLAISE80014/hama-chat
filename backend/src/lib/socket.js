
import { Server } from "socket.io";
import http from "http";
import express from "express";
import { randomUUID } from "node:crypto";
import { socketAuthMiddleware } from "../middleware/socket.middleware.js";
import Message from "../models/Message.js";
import User from "../models/User.js";
import CallEvent from "../models/CallEvent.js";
import { canUnsendMessage, MESSAGE_UNSEND_WINDOW_MS } from "./messageActionPolicy.js";

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: [
            "https://hama-chat-rw.vercel.app",
            "http://localhost:5173",
            "http://localhost:5174",
            "http://127.0.0.1:5174",
        ],
        credentials: true,
        methods: ["GET", "POST"],
    },
});

io.use(socketAuthMiddleware);

// Store multiple active connections for each user.
const userSocketMap = new Map();
const callSessions = new Map();
const userActiveCallMap = new Map();
const callTimers = new Map();
const callDisconnectTimers = new Map();
const CALL_RING_TIMEOUT_MS = 45_000;
const CALL_RECONNECT_GRACE_MS = 15_000;

export function getReceiverSocketId(userId) {
    const sockets = userSocketMap.get(String(userId));
    return sockets?.values().next().value;
}

export function getReceiverSocketIds(userId) {
    return [...(userSocketMap.get(String(userId)) || [])];
}

export function syncSocketUserBlockedUsers(userId, blockedUsers) {
    getReceiverSocketIds(userId).forEach((socketId) => {
        const userSocket = io.sockets.sockets.get(socketId);
        if (userSocket?.user) userSocket.user.blockedUsers = blockedUsers;
    });
}

export function getOnlineUserIds() {
    return [...userSocketMap.keys()];
}

function emitOnlineUsers() {
    io.emit("getOnlineUsers", getOnlineUserIds());
}

function callEventPayload(event) {
    return {
        _id: String(event._id),
        callId: event.callId,
        callerId: String(event.callerId),
        receiverId: String(event.receiverId),
        callType: event.callType,
        status: event.status,
        startedAt: event.startedAt,
        answeredAt: event.answeredAt,
        endedAt: event.endedAt,
        durationSeconds: event.durationSeconds,
        endReason: event.endReason,
        createdAt: event.createdAt,
        updatedAt: event.updatedAt,
    };
}

function emitCallEvent(event) {
    if (!event) return;
    const socketIds = new Set([
        ...getReceiverSocketIds(event.callerId),
        ...getReceiverSocketIds(event.receiverId),
    ]);
    const payload = callEventPayload(event);
    socketIds.forEach((socketId) => io.to(socketId).emit("callEventUpdated", payload));
}

function queueCallEventUpdate(call, fields) {
    call.eventWriteChain = (call.eventWriteChain || Promise.resolve())
        .then(() => CallEvent.findOneAndUpdate(
            { callId: call.callId },
            {
                $setOnInsert: {
                    callerId: call.callerId,
                    receiverId: call.receiverId,
                    callType: call.callType,
                    startedAt: call.startedAt,
                },
                $set: fields,
            },
            { new: true, upsert: true, setDefaultsOnInsert: true }
        ).maxTimeMS(5000))
        .then(emitCallEvent)
        .catch((error) => {
            console.error("Could not save call event:", error);
        });
}

const isValidUserId = (id) => typeof id === "string" && /^[a-f\d]{24}$/i.test(id);

function clearCallDisconnectTimers(callId) {
    for (const [timerKey, timer] of callDisconnectTimers) {
        if (timerKey.startsWith(`${callId}:`)) {
            clearTimeout(timer);
            callDisconnectTimers.delete(timerKey);
        }
    }
}

function finishCall(callId, reason, { rejected = false } = {}) {
    const call = callSessions.get(callId);
    if (!call) return false;

    clearTimeout(callTimers.get(callId));
    callTimers.delete(callId);
    clearCallDisconnectTimers(callId);
    callSessions.delete(callId);

    if (userActiveCallMap.get(call.callerId) === callId) {
        userActiveCallMap.delete(call.callerId);
    }
    if (userActiveCallMap.get(call.receiverId) === callId) {
        userActiveCallMap.delete(call.receiverId);
    }

    const endedAt = new Date();
    const status = call.status === "active"
        ? "completed"
        : reason === "timeout"
            ? "missed"
            : rejected
                ? "declined"
                : reason === "ended"
                    ? "cancelled"
                    : "failed";
    const durationSeconds = call.answeredAt
        ? Math.max(0, Math.floor((endedAt.getTime() - call.answeredAt.getTime()) / 1000))
        : 0;
    queueCallEventUpdate(call, { status, endedAt, durationSeconds, endReason: reason });

    if (rejected) {
        if (call.callerSocketId) io.to(call.callerSocketId).emit("callRejected", { callId, reason });
    } else {
        if (call.callerSocketId) io.to(call.callerSocketId).emit("callEnded", { callId, reason });
        if (call.receiverSocketId) io.to(call.receiverSocketId).emit("callEnded", { callId, reason });
    }

    return true;
}

function failCallRequest(callback, message) {
    callback?.({ success: false, message });
}

io.on("connection", (socket) => {
    const userId = String(socket.userId);

    console.log("SOCKET CONNECTED:", {
        name: socket.user?.fullName,
        userId,
        socketId: socket.id,
    });

    // Register this user's socket.
    if (!userSocketMap.has(userId)) {
        userSocketMap.set(userId, new Set());
    }

    userSocketMap.get(userId).add(socket.id);

    emitOnlineUsers();

    socket.on("resumeCall", ({ callId } = {}, callback) => {
        const call = callSessions.get(callId);
        const isCaller = call?.callerId === userId;
        const isReceiver = call?.receiverId === userId;
        const socketField = isCaller ? "callerSocketId" : "receiverSocketId";
        const peerSocketId = isCaller ? call?.receiverSocketId : call?.callerSocketId;
        if (!call || (!isCaller && !isReceiver) || call.status === "ended") {
            failCallRequest(callback, "This call is no longer active");
            return;
        }

        const previousSocketId = call[socketField];
        if (
            previousSocketId &&
            previousSocketId !== socket.id &&
            io.sockets.sockets.get(previousSocketId)?.connected
        ) {
            failCallRequest(callback, "This call is active in another session");
            return;
        }

        clearTimeout(callDisconnectTimers.get(`${callId}:${userId}`));
        callDisconnectTimers.delete(`${callId}:${userId}`);
        call[socketField] = socket.id;
        if (peerSocketId) io.to(peerSocketId).emit("callPeerReconnected", { callId });

        if (isReceiver && call.status === "ringing") {
            socket.emit("incomingCall", {
                callId,
                caller: call.caller,
                callType: call.callType,
                offer: call.offer,
            });
        }
        callback?.({ success: true, status: call.status });
    });

    // CALL SIGNALING: the authenticated socket identity is always authoritative.
    socket.on("callUser", ({ receiverId, callType, offer } = {}, callback) => {
        const targetId = typeof receiverId === "string" ? receiverId : "";
        if (
            !isValidUserId(targetId) ||
            targetId === userId ||
            !["audio", "video"].includes(callType) ||
            offer?.type !== "offer" ||
            typeof offer.sdp !== "string" ||
            offer.sdp.length > 128_000
        ) {
            failCallRequest(callback, "Invalid call request");
            return;
        }

        if (userActiveCallMap.has(userId) || userActiveCallMap.has(targetId)) {
            failCallRequest(callback, "One of the users is already on a call");
            return;
        }

        const receiverSocketId = getReceiverSocketIds(targetId).find((id) => {
            const candidateSocket = io.sockets.sockets.get(id);
            return candidateSocket?.connected && candidateSocket.user;
        });
        const receiverSocket = receiverSocketId
            ? io.sockets.sockets.get(receiverSocketId)
            : null;
        if (!receiverSocket) {
            failCallRequest(callback, "This user is unavailable");
            return;
        }

        const callerBlockedReceiver = (socket.user.blockedUsers || []).some(
            (blockedId) => String(blockedId) === targetId
        );
        const receiverBlockedCaller = (receiverSocket.user.blockedUsers || []).some(
            (blockedId) => String(blockedId) === userId
        );
        if (callerBlockedReceiver || receiverBlockedCaller) {
            failCallRequest(callback, "Unable to call this user");
            return;
        }

        const callId = randomUUID();
        userActiveCallMap.set(userId, callId);
        userActiveCallMap.set(targetId, callId);
        const startedAt = new Date();
        const call = {
            callId,
            callerId: userId,
            receiverId: targetId,
            callerSocketId: socket.id,
            receiverSocketId,
            callType,
            status: "ringing",
            startedAt,
            offer,
            caller: {
                _id: userId,
                fullName: socket.user.fullName,
                profilepic: socket.user.profilepic,
            },
        };
        callSessions.set(callId, call);
        queueCallEventUpdate(call, { status: "ringing" });
        callTimers.set(callId, setTimeout(() => {
            finishCall(callId, "timeout");
        }, CALL_RING_TIMEOUT_MS));

        io.to(receiverSocketId).emit("incomingCall", {
            callId,
            caller: call.caller,
            callType,
            offer,
        });
        callback?.({ success: true, callId });
    });

    socket.on("acceptCall", ({ callId, answer } = {}, callback) => {
        const call = callSessions.get(callId);
        if (
            !call ||
            call.receiverId !== userId ||
            call.receiverSocketId !== socket.id ||
            call.status !== "ringing" ||
            answer?.type !== "answer" ||
            typeof answer.sdp !== "string" ||
            answer.sdp.length > 128_000
        ) {
            failCallRequest(callback, "This call can no longer be accepted");
            return;
        }

        const answeredAt = new Date();
        clearTimeout(callTimers.get(callId));
        callTimers.delete(callId);
        call.status = "active";
        call.answeredAt = answeredAt;
        queueCallEventUpdate(call, { status: "active", answeredAt });
        if (call.callerSocketId) {
            io.to(call.callerSocketId).emit("callAccepted", { callId, answer });
        }
        callback?.({ success: true });
    });

    socket.on("renegotiateCall", ({ callId, description } = {}, callback) => {
        const call = callSessions.get(callId);
        const isCallerOffer = call?.callerId === userId &&
            call.callerSocketId === socket.id &&
            description?.type === "offer";
        const isReceiverAnswer = call?.receiverId === userId &&
            call.receiverSocketId === socket.id &&
            description?.type === "answer";
        if (
            !call ||
            call.status !== "active" ||
            (!isCallerOffer && !isReceiverAnswer) ||
            typeof description.sdp !== "string" ||
            description.sdp.length > 128_000
        ) {
            failCallRequest(callback, "This call can no longer be renegotiated");
            return;
        }

        const recipientSocketId = isCallerOffer ? call.receiverSocketId : call.callerSocketId;
        if (!recipientSocketId) {
            failCallRequest(callback, "The other user is reconnecting");
            return;
        }
        io.to(recipientSocketId).emit("renegotiateCall", { callId, description });
        callback?.({ success: true });
    });

    socket.on("requestIceRestart", ({ callId } = {}, callback) => {
        const call = callSessions.get(callId);
        if (
            !call ||
            call.status !== "active" ||
            call.receiverId !== userId ||
            call.receiverSocketId !== socket.id ||
            !call.callerSocketId
        ) {
            failCallRequest(callback, "The caller cannot restart this connection right now");
            return;
        }
        io.to(call.callerSocketId).emit("iceRestartRequested", { callId });
        callback?.({ success: true });
    });

    socket.on("rejectCall", ({ callId } = {}, callback) => {
        const call = callSessions.get(callId);
        if (
            !call ||
            call.receiverId !== userId ||
            call.receiverSocketId !== socket.id ||
            call.status !== "ringing"
        ) {
            failCallRequest(callback, "This call can no longer be rejected");
            return;
        }

        finishCall(callId, "rejected", { rejected: true });
        callback?.({ success: true });
    });

    socket.on("iceCandidate", ({ callId, candidate } = {}) => {
        const call = callSessions.get(callId);
        if (
            !call ||
            !candidate ||
            typeof candidate.candidate !== "string" ||
            candidate.candidate.length > 4096
        ) {
            return;
        }

        const senderIsCaller = call.callerId === userId && call.callerSocketId === socket.id;
        const senderIsReceiver = call.receiverId === userId && call.receiverSocketId === socket.id;
        if (!senderIsCaller && !senderIsReceiver) return;

        const recipientSocketId = senderIsCaller ? call.receiverSocketId : call.callerSocketId;
        if (recipientSocketId) io.to(recipientSocketId).emit("iceCandidate", { callId, candidate });
    });

    socket.on("endCall", ({ callId } = {}, callback) => {
        const call = callSessions.get(callId);
        if (
            !call ||
            !(
                (call.callerId === userId && call.callerSocketId === socket.id) ||
                (call.receiverId === userId && call.receiverSocketId === socket.id)
            )
        ) {
            failCallRequest(callback, "This call is no longer active");
            return;
        }

        finishCall(callId, "ended");
        callback?.({ success: true });
    });

    // TYPING INDICATOR
    socket.on("typing", ({ receiverId } = {}, callback) => {
        try {
            if (!receiverId || String(receiverId) === userId) {
                callback?.({
                    success: false,
                    message: "Receiver ID is required",
                });
                return;
            }

            const receiverSocketIds = getReceiverSocketIds(receiverId);

            console.log("TYPING EVENT RECEIVED:", {
                senderId: userId,
                receiverId: String(receiverId),
                receiverSockets: receiverSocketIds.length,
            });

            receiverSocketIds.forEach((socketId) => {
                io.to(socketId).emit("userTyping", {
                    senderId: userId,
                });
            });
            console.log("TYPING EVENT SENT TO RECEIVER:", {
                receiverId: String(receiverId),
                deliveredTo: receiverSocketIds.length,
            });

            callback?.({
                success: true,
                deliveredTo: receiverSocketIds.length,
            });
        } catch (error) {
            console.error("Typing event error:", error);

            callback?.({
                success: false,
                message: "Could not send typing event",
            });
        }
    });

    // STOP TYPING
    socket.on("stopTyping", ({ receiverId } = {}) => {
        if (!receiverId || String(receiverId) === userId) return;

        const receiverSocketIds = getReceiverSocketIds(receiverId);

        console.log("STOP TYPING EVENT RECEIVED:", {
            senderId: userId,
            receiverId: String(receiverId),
        });

        receiverSocketIds.forEach((socketId) => {
            io.to(socketId).emit("userStoppedTyping", {
                senderId: userId,
            });
        });
        console.log("STOP TYPING EVENT SENT TO RECEIVER:", {
            receiverId: String(receiverId),
            deliveredTo: receiverSocketIds.length,
        });
    });

    // MARK MESSAGES AS SEEN
    socket.on("markAsSeen", async ({ senderId } = {}, callback) => {
        try {
            if (!isValidUserId(senderId) || String(senderId) === userId) {
                callback?.({ success: false, message: "Invalid conversation user" });
                return;
            }

            const receiverId = userId;
            const seenAt = new Date();

            const result = await Message.updateMany(
                {
                    Sender: senderId,
                    Reciever: receiverId,
                    seen: false,
                    isDeleted: { $ne: true },
                    deletedFor: { $ne: receiverId },
                },
                {
                    $set: {
                        seen: true,
                        seenAt,
                    },
                }
            );

            if (result.modifiedCount > 0) {
                getReceiverSocketIds(senderId).forEach((id) => {
                    io.to(id).emit("messagesSeen", {
                        by: receiverId,
                        seenAt,
                    });
                });
            }

            const unreadCount = await Message.countDocuments({
                Sender: senderId,
                Reciever: receiverId,
                seen: false,
                isDeleted: { $ne: true },
                deletedFor: { $ne: receiverId },
            });
            getReceiverSocketIds(receiverId).forEach((id) => {
                io.to(id).emit("unreadCountUpdated", {
                    conversationId: senderId,
                    count: unreadCount,
                });
            });
            callback?.({ success: true, updatedCount: result.modifiedCount, unreadCount, seenAt });
        } catch (error) {
            console.error("Error in markAsSeen:", error);
            callback?.({ success: false, message: "Could not mark messages as read" });
        }
    });

    // BLOCK USER
    socket.on("blockUser", ({ targetId } = {}) => {
        if (!targetId) return;

        const targetSocketIds = getReceiverSocketIds(targetId);

        targetSocketIds.forEach((id) => {
            io.to(id).emit("blockedByUser", {
                blockerId: userId,
            });
        });
    });

    // DELETE MESSAGE
    socket.on("deleteMessage", async ({ messageId, reason } = {}, callback) => {
        try {
            const message = await Message.findById(messageId);

            if (!message) {
                callback?.({ success: false, message: "Message not found" });
                return;
            }
            if (String(message.Sender) !== userId) {
                callback?.({ success: false, message: "You can only delete your own messages" });
                return;
            }
            if (message.isDeleted) {
                callback?.({ success: true });
                return;
            }
            if (!canUnsendMessage(message)) {
                callback?.({
                    success: false,
                    message: `Messages can only be unsent within ${MESSAGE_UNSEND_WINDOW_MS / 60000} minutes`,
                });
                return;
            }

            const validReasons = ["Sent by mistake", "Wrong person", "Private"];
            if (reason && !validReasons.includes(reason)) {
                callback?.({ success: false, message: "Invalid delete reason" });
                return;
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
                callback?.({ success: false, message: "Message is no longer available to unsend" });
                return;
            }

            const payload = {
                messageId: unsentMessage._id,
                reason: unsentMessage.deleteReason,
            };

            const participantSocketIds = new Set([
                ...getReceiverSocketIds(unsentMessage.Sender),
                ...getReceiverSocketIds(unsentMessage.Reciever),
            ]);
            participantSocketIds.forEach((id) => {
                io.to(id).emit("messageDeleted", payload);
            });
            if (!unsentMessage.seen) {
                const unreadCount = await Message.countDocuments({
                    Sender: userId,
                    Reciever: unsentMessage.Reciever,
                    seen: false,
                    isDeleted: { $ne: true },
                    deletedFor: { $ne: message.Reciever },
                });
                getReceiverSocketIds(unsentMessage.Reciever).forEach((id) => {
                    io.to(id).emit("unreadCountUpdated", {
                        conversationId: userId,
                        count: unreadCount,
                    });
                });
            }
            callback?.({ success: true });
        } catch (error) {
            console.error("Error in deleteMessage:", error);
            callback?.({ success: false, message: "Could not delete message" });
        }
    });

    // EDIT MESSAGE
    socket.on("editMessage", async ({ messageId, text } = {}, callback) => {
        try {
            const message = await Message.findById(messageId);

            if (!message) {
                callback?.({ success: false, message: "Message not found" });
                return;
            }
            if (String(message.Sender) !== userId) {
                callback?.({ success: false, message: "You can only edit your own messages" });
                return;
            }
            if (message.isDeleted || typeof text !== "string" || !text.trim() || text.length > 2000) {
                callback?.({ success: false, message: "Invalid message text" });
                return;
            }

            const tenMinutes = 10 * 60 * 1000;

            if (
                Date.now() - new Date(message.createdAt).getTime() >
                tenMinutes
            ) {
                callback?.({ success: false, message: "You can only edit messages within 10 minutes" });
                return;
            }

            message.text = text.trim();
            message.isEdited = true;
            message.editedAt = new Date();

            await message.save();

            const participantSocketIds = new Set([
                ...getReceiverSocketIds(message.Sender),
                ...getReceiverSocketIds(message.Reciever),
            ]);
            participantSocketIds.forEach((id) => {
                io.to(id).emit("messageEdited", message);
            });
            callback?.({ success: true });
        } catch (error) {
            console.error("Error in editMessage:", error);
            callback?.({ success: false, message: "Could not edit message" });
        }
    });

    // DISCONNECT
    socket.on("disconnect", (reason) => {
        console.log("SOCKET DISCONNECTED:", {
            userId,
            socketId: socket.id,
            reason,
        });

        const activeCallId = userActiveCallMap.get(userId);
        const activeCall = callSessions.get(activeCallId);
        if (activeCall && activeCall.callerSocketId === socket.id) {
            activeCall.callerSocketId = null;
            const timerKey = `${activeCallId}:${userId}`;
            clearTimeout(callDisconnectTimers.get(timerKey));
            const peerSocketId = activeCall.receiverSocketId;
            if (peerSocketId) io.to(peerSocketId).emit("callPeerDisconnected", { callId: activeCallId });
            callDisconnectTimers.set(timerKey, setTimeout(() => {
                if (
                    callSessions.get(activeCallId) === activeCall &&
                    activeCall.callerSocketId === null
                ) finishCall(activeCallId, "disconnected");
                callDisconnectTimers.delete(timerKey);
            }, CALL_RECONNECT_GRACE_MS));
        } else if (activeCall && activeCall.receiverSocketId === socket.id) {
            activeCall.receiverSocketId = null;
            const timerKey = `${activeCallId}:${userId}`;
            clearTimeout(callDisconnectTimers.get(timerKey));
            const peerSocketId = activeCall.callerSocketId;
            if (peerSocketId) io.to(peerSocketId).emit("callPeerDisconnected", { callId: activeCallId });
            callDisconnectTimers.set(timerKey, setTimeout(() => {
                if (
                    callSessions.get(activeCallId) === activeCall &&
                    activeCall.receiverSocketId === null
                ) finishCall(activeCallId, "disconnected");
                callDisconnectTimers.delete(timerKey);
            }, CALL_RECONNECT_GRACE_MS));
        }

        const userSockets = userSocketMap.get(userId);

        if (userSockets) {
            userSockets.delete(socket.id);

            if (userSockets.size === 0) {
                userSocketMap.delete(userId);
                void User.updateOne(
                    { _id: userId },
                    { $set: { lastSeenAt: new Date() } },
                    { timestamps: false }
                ).catch((error) => {
                    console.error("Could not save user's last seen time:", error);
                });
            }
        }

        emitOnlineUsers();
    });
});

export { io, app, server };
