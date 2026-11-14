export const getMessageSenderId = (message) => {
    const sender = message?.Sender ?? message?.senderId;
    return sender && typeof sender === "object" ? sender._id ?? sender : sender;
};

export const isMessageOwnedBy = (message, userId) => {
    const senderId = getMessageSenderId(message);
    return Boolean(userId && senderId && String(senderId) === String(userId));
};
