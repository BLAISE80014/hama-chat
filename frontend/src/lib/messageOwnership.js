export const MESSAGE_UNSEND_WINDOW_MS = 10 * 60 * 1000;

export const getMessageSenderId = (message) => {
    const sender = message?.Sender ?? message?.senderId;
    return sender && typeof sender === "object" ? sender._id ?? sender : sender;
};

export const isMessageOwnedBy = (message, userId) => {
    const senderId = getMessageSenderId(message);
    return Boolean(userId && senderId && String(senderId) === String(userId));
};

export const canUnsendMessage = (message, now = Date.now()) => {
    const createdAt = new Date(message?.createdAt || 0).getTime();
    return Number.isFinite(createdAt) &&
        now >= createdAt &&
        now - createdAt <= MESSAGE_UNSEND_WINDOW_MS;
};
