export const MESSAGE_UNSEND_WINDOW_MS = 10 * 60 * 1000;

export const canUnsendMessage = (message, now = Date.now()) =>
    Boolean(
        message?.createdAt &&
        Number.isFinite(new Date(message.createdAt).getTime()) &&
        now >= new Date(message.createdAt).getTime() &&
        now - new Date(message.createdAt).getTime() <= MESSAGE_UNSEND_WINDOW_MS
    );
