import { create } from "zustand";
import { axiosInstance } from "../lib/axios";
import toast from "react-hot-toast";
import { useAuthStore } from "./useAuthStore";
import { canUnsendMessage, isMessageOwnedBy } from "../lib/messageOwnership";
import { claimMessageNotification, notifyIncomingMessage } from "../lib/desktopNotifications";
import { playMessageNotificationSound } from "../lib/notificationSounds";
import { isConversationFocusedInAnotherTab } from "../lib/activeConversation";

let messagesRequestId = 0;
let callEventsRequestId = 0;
let subscribedMessageSocket = null;
let messageSocketHandlers = null;

const sortCallEvents = (callEvents) =>
    [...callEvents].sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));

const upsertCallEvent = (callEvents, callEvent) => {
    const updated = callEvents.filter((item) => item.callId !== callEvent.callId);
    updated.push(callEvent);
    return sortCallEvents(updated);
};

export const useChatStore = create((set, get) => ({
    allcontacts: [],
    messages: [],
    callEvents: [],
    callEventsConversationId: null,
    chats: [],
    ActiveTab: "chats",
    selectedUser: null,
    isUsersLoading: false,
    isMessagesLoading: false,
    isCallEventsLoading: false,

    unreadMessages: {},
    showReceiverProfile: false,

    selectedMessage: null,
    setShowReceiverProfile: async (val) => set({ showReceiverProfile: val }),
    setSelectedMessage: (msg) => set({ selectedMessage: msg }),
    setActiveTab: (tab) => { set({ ActiveTab: tab }) },
    setSelectedUser: (user) => { set({ selectedUser: user }) },

    getAllContacts: async (data) => {
        set({ isUsersLoading: true });
        try {
            const res = await axiosInstance.get('/messages/contacts', data);
            set({ allcontacts: res.data })
        } catch (error) {
            toast.error(error.response?.data?.message)
        } finally {
            set({ isUsersLoading: false })
        }
    },

    getMyChatPartners: async (data) => {
        set({ isUsersLoading: true })
        try {
            const res = await axiosInstance.get('/messages/chats', data);
            set({
                chats: res.data,
                unreadMessages: Object.fromEntries(
                    res.data
                        .filter((chat) => chat.unreadCount > 0)
                        .map((chat) => [String(chat._id), chat.unreadCount])
                ),
            })
        } catch (error) {
            toast.error(error.response?.data?.message)
        } finally {
            set({ isUsersLoading: false })
        }
    },

    getMessagesByUserId: async (userId) => {
        const requestId = ++messagesRequestId;
        if (!userId) {
            set({ messages: [], isMessagesLoading: false });
            return;
        }
        set({ isMessagesLoading: true, messages: [] })
        try {
            const res = await axiosInstance.get(`/messages/${userId}`);
            if (requestId === messagesRequestId) {
                set((state) => {
                    const conversationMessages = state.messages.filter((message) =>
                        [message.Sender, message.Reciever].some(
                            (participantId) => String(participantId) === String(userId)
                        )
                    );
                    const messagesById = new Map(
                        [...res.data, ...conversationMessages].map((message) => [
                            String(message._id),
                            message,
                        ])
                    );
                    return {
                        messages: [...messagesById.values()].sort(
                            (a, b) => new Date(a.createdAt) - new Date(b.createdAt)
                        ),
                    };
                });
            }
        } catch (error) {
            if (requestId === messagesRequestId) {
                set({ messages: [] });
                toast.error(error.response?.data?.message ?? "Failed to load messages");
            }
        } finally {
            if (requestId === messagesRequestId) {
                set({ isMessagesLoading: false });
            }
        }
    },

    getCallEventsByUserId: async (userId) => {
        const requestId = ++callEventsRequestId;
        if (!userId) {
            set({
                callEvents: [],
                callEventsConversationId: null,
                isCallEventsLoading: false,
            });
            return;
        }

        const conversationId = String(userId);
        set({
            callEvents: [],
            callEventsConversationId: conversationId,
            isCallEventsLoading: true,
        });
        try {
            const response = await axiosInstance.get(`/messages/call-events/${conversationId}`);
            if (!Array.isArray(response.data?.callEvents)) {
                throw new Error("Invalid call history response");
            }
            if (requestId === callEventsRequestId) {
                set((state) => {
                    const recentEvents = state.callEventsConversationId === conversationId
                        ? state.callEvents
                        : [];
                    const eventsByCallId = new Map(
                        [...response.data.callEvents, ...recentEvents].map((event) => [
                            event.callId,
                            event,
                        ])
                    );
                    return {
                        callEventsConversationId: conversationId,
                        callEvents: sortCallEvents([...eventsByCallId.values()]),
                    };
                });
            }
        } catch (error) {
            if (requestId === callEventsRequestId) {
                set((state) => ({
                    callEventsConversationId: conversationId,
                    callEvents: state.callEventsConversationId === conversationId
                        ? state.callEvents
                        : [],
                }));
                toast.error(error.response?.data?.message || "Could not load call history");
            }
        } finally {
            if (requestId === callEventsRequestId) {
                set({ isCallEventsLoading: false });
            }
        }
    },

    sendMessage: async (messageData) => {
        const { selectedUser } = get();
        const { authUser } = useAuthStore.getState();

        if (!selectedUser?._id || !authUser?._id) return false;

        const receiverId = String(selectedUser._id);
        const tempId = `temp-${Date.now()}-${Math.random()}`;
        const replyTarget = messageData.replyTo
            ? get().messages.find((message) => String(message._id) === String(messageData.replyTo))
            : null;

        const optimisticMessage = {
            _id: tempId,
            Sender: String(authUser._id),
            Reciever: receiverId,
            text: messageData.text,
            image: messageData.image,
            mediaData: messageData.mediaData,
            mediaType: messageData.mediaType,
            mediaName: messageData.mediaName,
            mediaMimeType: messageData.mediaMimeType,
            mediaSize: messageData.mediaSize,
            mediaDuration: messageData.mediaDuration,
            replyTo: replyTarget || null,
            createdAt: new Date().toISOString(),
            isOptimistic: true,
        };

        set((state) => ({ messages: [...state.messages, optimisticMessage] }));

        try {
            const res = await axiosInstance.post(`/messages/send/${receiverId}`, messageData);
            // Use functional update to get fresh state, replace optimistic msg
            if (String(get().selectedUser?._id) === receiverId) {
                set((state) => ({
                    messages: [
                        ...state.messages.filter((m) => m._id !== tempId && m._id !== res.data._id),
                        res.data,
                    ],
                }));
            }
            return true;
        } catch (error) {
            // Remove only the failed optimistic message, keep rest intact
            set((state) => ({
                messages: state.messages.filter((m) => m._id !== tempId)
            }));
            toast.error(error.response?.data?.message || "Failed to send message");
            return false;
        }
    },

    sendMessageToUser: async (receiver, messageData) => {
        const receiverId = String(receiver?._id || receiver || "");
        const { authUser } = useAuthStore.getState();
        if (!receiverId || !authUser?._id || receiverId === String(authUser._id)) return false;

        try {
            const response = await axiosInstance.post(`/messages/send/${receiverId}`, messageData);
            const recipient = typeof receiver === "object" && receiver?._id
                ? receiver
                : get().allcontacts.find((contact) => String(contact._id) === receiverId);
            if (recipient) set({ selectedUser: recipient, ActiveTab: "chats" });
            await Promise.all([
                get().getMyChatPartners(),
                get().getMessagesByUserId(receiverId),
            ]);
            if (!response.data?._id) throw new Error("The message was not saved");
            return true;
        } catch (error) {
            toast.error(error.response?.data?.message || "Failed to send message");
            return false;
        }
    },

    markAsSeen: (senderId) => {
        const socket = useAuthStore.getState().socket;
        if (!socket?.connected || !senderId) return;
        const { authUser } = useAuthStore.getState();
        const messageIdsToMark = new Set(
            get().messages
                .filter((message) =>
                    String(message.Sender) === String(senderId) &&
                    String(message.Reciever) === String(authUser?._id) &&
                    !message.seen &&
                    !message.isDeleted
                )
                .map((message) => String(message._id))
        );

        socket.emit("markAsSeen", { senderId: String(senderId) }, (response) => {
            if (!response?.success) {
                toast.error(response?.message || "Could not mark messages as read");
                return;
            }
            set((state) => {
                const unreadMessages = { ...state.unreadMessages };
                if (response.unreadCount > 0) {
                    unreadMessages[String(senderId)] = response.unreadCount;
                } else {
                    delete unreadMessages[String(senderId)];
                }
                const seenAt = response.seenAt || new Date().toISOString();
                return {
                    unreadMessages,
                    messages: state.messages.map((message) =>
                        messageIdsToMark.has(String(message._id)) && !message.seen
                            ? { ...message, seen: true, seenAt }
                            : message
                    ),
                };
            });
        });
    },

    forwardMessage: async (messageId, recipientIds) => {
        try {
            const response = await axiosInstance.post("/messages/forward", { messageId, recipientIds });
            const selectedUserId = String(get().selectedUser?._id);
            const forwardedToSelectedUser = response.data.messages?.find(
                (message) => String(message.Reciever) === selectedUserId
            );
            if (forwardedToSelectedUser) {
                set((state) => ({
                    messages: state.messages.some((message) => String(message._id) === String(forwardedToSelectedUser._id))
                        ? state.messages
                        : [...state.messages, forwardedToSelectedUser],
                }));
            }
            void get().getMyChatPartners();
            toast.success(`Forwarded to ${response.data.forwardedCount} ${response.data.forwardedCount === 1 ? "chat" : "chats"}`);
            return true;
        } catch (error) {
            toast.error(error.response?.data?.message || "Could not forward message");
            return false;
        }
    },

    deleteMessage: async (messageId, mode = "me", reason) => {
        const { authUser } = useAuthStore.getState();
        if (!["me", "unsend"].includes(mode)) {
            toast.error("Choose a valid delete action");
            return false;
        }
        const message = get().messages.find((item) => String(item._id) === String(messageId)) ??
            (String(get().selectedMessage?._id) === String(messageId) ? get().selectedMessage : null);
        if (!isMessageOwnedBy(message, authUser?._id)) {
            toast.error("You can only delete your own messages");
            return false;
        }
        if (mode === "unsend" && !canUnsendMessage(message)) {
            toast.error("Messages can only be unsent within 10 minutes");
            return false;
        }

        if (mode === "me") {
            const conversationId = String(get().selectedUser?._id);
            try {
                const response = await axiosInstance.delete(`/messages/delete-for-me/${messageId}`);
                set((state) => {
                    const unreadMessages = { ...state.unreadMessages };
                    if (Number.isInteger(response.data.unreadCount)) {
                        if (response.data.unreadCount > 0) unreadMessages[conversationId] = response.data.unreadCount;
                        else delete unreadMessages[conversationId];
                    }
                    const visibleMessages = state.messages.filter((item) =>
                        String(item._id) !== String(messageId)
                    );
                    const lastMessage = [...visibleMessages].reverse().find((item) =>
                        [item.Sender, item.Reciever].some(
                            (participantId) => String(participantId) === conversationId
                        )
                    );
                    return {
                        messages: visibleMessages,
                        unreadMessages,
                        chats: state.chats.map((chat) =>
                            String(chat._id) === conversationId &&
                            String(chat.lastMessage?._id) === String(messageId)
                                ? { ...chat, lastMessage: lastMessage || null }
                                : chat
                        ),
                    };
                });
                toast.success("Message deleted for you");
                void get().getMyChatPartners();
                return true;
            } catch (error) {
                toast.error(error.response?.data?.message || "Could not delete message for you");
                return false;
            }
        }

        try {
            const response = await axiosInstance.delete(`/messages/unsend/${messageId}`, {
                data: { reason },
            });
            const removedContent = {
                isDeleted: true,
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
                deleteReason: reason || null,
            };
            set((state) => ({
                messages: state.messages.map((item) =>
                    String(item._id) === String(messageId)
                        ? { ...item, ...removedContent }
                        : item.replyTo && String(item.replyTo._id) === String(messageId)
                            ? { ...item, replyTo: { ...item.replyTo, isDeleted: true } }
                            : item
                ),
                chats: state.chats.map((chat) =>
                    String(chat.lastMessage?._id) === String(messageId)
                        ? { ...chat, lastMessage: { ...chat.lastMessage, ...removedContent } }
                        : chat
                ),
            }));
            toast.success("Message unsent for everyone");
            return Boolean(response.data?.unsent);
        } catch (error) {
            toast.error(error.response?.data?.message || "Could not unsend message");
            return false;
        }
    },

    pinMessage: async (messageId, pinned) => {
        const { authUser } = useAuthStore.getState();
        const message = get().messages.find((item) => String(item._id) === String(messageId));
        if (!isMessageOwnedBy(message, authUser?._id)) {
            toast.error("You can only pin your own messages");
            return false;
        }

        const conversationId = String(get().selectedUser?._id);
        try {
            const response = await axiosInstance.put(`/messages/pin/${messageId}`, { pinned });
            const updatedMessage = response.data.message;
            set((state) => ({
                messages: state.messages.map((message) => {
                    const belongsToConversation = [message.Sender, message.Reciever].some(
                        (participantId) => String(participantId) === conversationId
                    ) && [message.Sender, message.Reciever].some(
                        (participantId) => String(participantId) === String(authUser?._id)
                    );
                    if (!belongsToConversation) return message;
                    return {
                        ...message,
                        isPinned: String(message._id) === String(updatedMessage._id) && updatedMessage.isPinned,
                        pinnedAt: String(message._id) === String(updatedMessage._id) ? updatedMessage.pinnedAt : null,
                        pinnedBy: String(message._id) === String(updatedMessage._id) ? updatedMessage.pinnedBy : null,
                    };
                }),
            }));
            toast.success(pinned ? "Message pinned" : "Message unpinned");
            return true;
        } catch (error) {
            toast.error(error.response?.data?.message || "Could not update pinned message");
            return false;
        }
    },

    editMessage: (messageId, newText) => {
        const socket = useAuthStore.getState().socket;
        if (!socket?.connected) {
            toast.error("Connection lost. Please reconnect and try again.");
            return;
        }
        socket.emit("editMessage", { messageId, text: newText }, (response) => {
            if (!response?.success) {
                toast.error(response?.message || "Could not edit message");
            }
        });
    },

    subscribeToMessages: () => {
        const socket = useAuthStore.getState().socket;
        if (!socket) return;
        get().unsubscribeFromMessages();

        const handleNewMessage = (newMessage) => {
            const { authUser } = useAuthStore.getState();
            if (!newMessage?._id || !authUser?._id) return;
            const currentUserId = String(authUser._id);
            const isIncoming = String(newMessage.Reciever) === currentUserId;
            const isOutgoing = String(newMessage.Sender) === currentUserId;
            if (!isIncoming && !isOutgoing) return;

            const peerId = String(isIncoming ? newMessage.Sender : newMessage.Reciever);
            const selectedUserId = String(get().selectedUser?._id);
            const isSelectedConversation = peerId === selectedUserId;
            const hasChat = get().chats.some((chat) => String(chat._id) === peerId);
            const notificationSettings = authUser.notificationSettings || {};
            const isViewingConversation = (
                isSelectedConversation &&
                document.visibilityState === "visible" &&
                document.hasFocus()
            ) || isConversationFocusedInAnotherTab(peerId);

            if (
                isIncoming &&
                !isViewingConversation &&
                !notificationSettings.muteAllNotifications &&
                claimMessageNotification(newMessage._id)
            ) {
                if (notificationSettings.desktopNotifications) {
                    void notifyIncomingMessage(newMessage).catch((error) => {
                        console.error("Could not display a desktop message notification:", error);
                    });
                }
                if (notificationSettings.messageSounds) playMessageNotificationSound();
            }

            set((state) => {
                const chats = state.chats.filter((chat) => String(chat._id) !== peerId);
                const existingChat = state.chats.find((chat) => String(chat._id) === peerId);
                const updatedChat = existingChat
                    ? { ...existingChat, lastMessage: newMessage }
                    : null;
                const messages = isSelectedConversation &&
                    !state.messages.some((message) => String(message._id) === String(newMessage._id))
                    ? [...state.messages, newMessage]
                    : state.messages;
                return {
                    chats: updatedChat ? [updatedChat, ...chats] : state.chats,
                    messages,
                };
            });

            if (!hasChat) get().getMyChatPartners();
        };

        const handleUnreadCount = ({ conversationId, count } = {}) => {
            if (!conversationId || !Number.isInteger(count) || count < 0) return;
            set((state) => {
                const unreadMessages = { ...state.unreadMessages };
                if (count > 0) unreadMessages[String(conversationId)] = count;
                else delete unreadMessages[String(conversationId)];
                return {
                    unreadMessages,
                    chats: state.chats.map((chat) =>
                        String(chat._id) === String(conversationId)
                            ? { ...chat, unreadCount: count }
                            : chat
                    ),
                };
            });
        };

        const handleMessagesSeen = ({ by, seenAt } = {}) => {
            const { authUser } = useAuthStore.getState();
            if (String(get().selectedUser?._id) !== String(by)) return;
            set((state) => ({
                messages: state.messages.map((message) =>
                    String(message.Sender) === String(authUser?._id) &&
                    String(message.Reciever) === String(by) &&
                    !message.seen &&
                    new Date(message.createdAt).getTime() <= new Date(seenAt).getTime()
                        ? { ...message, seen: true, seenAt }
                        : message
                ),
            }));
        };

        const handleMessageEdited = (updatedMessage) => {
            set((state) => ({
                messages: state.messages.map((message) =>
                    String(message._id) === String(updatedMessage._id) ? updatedMessage : message
                ),
            }));
        };

        const handleMessageDeleted = ({ messageId, reason } = {}) => {
            set((state) => ({
                messages: state.messages.map((message) =>
                    String(message._id) === String(messageId)
                        ? {
                            ...message,
                            isDeleted: true,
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
                            deleteReason: reason,
                        }
                        : message.replyTo && String(message.replyTo._id) === String(messageId)
                            ? {
                                ...message,
                                replyTo: {
                                    ...message.replyTo,
                                    isDeleted: true,
                                    text: null,
                                    image: null,
                                    mediaUrl: null,
                                    mediaType: null,
                                },
                            }
                            : message
                ),
                chats: state.chats.map((chat) =>
                    String(chat.lastMessage?._id) === String(messageId)
                        ? {
                            ...chat,
                            lastMessage: {
                                ...chat.lastMessage,
                                isDeleted: true,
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
                            },
                        }
                        : chat
                ),
            }));
        };

        const handleMessageDeletedForMe = ({ messageId, userId } = {}) => {
            const { authUser } = useAuthStore.getState();
            if (!messageId || String(userId) !== String(authUser?._id)) return;
            set((state) => {
                const removedMessage = state.messages.find((message) => String(message._id) === String(messageId));
                const messages = state.messages.filter((message) => String(message._id) !== String(messageId));
                const peerId = [removedMessage?.Sender, removedMessage?.Reciever]
                    .find((participantId) => String(participantId) !== String(authUser?._id));
                const lastMessage = messages
                    .filter((message) =>
                        [message.Sender, message.Reciever].some((participantId) => String(participantId) === String(peerId))
                    )
                    .at(-1);
                return {
                    messages,
                    chats: state.chats.map((chat) =>
                        String(chat._id) === String(peerId) && String(chat.lastMessage?._id) === String(messageId)
                            ? { ...chat, lastMessage: lastMessage || null }
                            : chat
                    ),
                };
            });
        };

        const handleMessagePinned = ({ conversationId, message } = {}) => {
            if (!conversationId || !message || String(get().selectedUser?._id) !== String(conversationId)) return;
            const { authUser } = useAuthStore.getState();
            set((state) => ({
                messages: state.messages.map((item) => {
                    const belongsToConversation = [item.Sender, item.Reciever].some(
                        (participantId) => String(participantId) === String(conversationId)
                    ) && [item.Sender, item.Reciever].some(
                        (participantId) => String(participantId) === String(authUser?._id)
                    );
                    if (!belongsToConversation) return item;
                    return {
                        ...item,
                        isPinned: String(item._id) === String(message._id) && message.isPinned,
                        pinnedAt: String(item._id) === String(message._id) ? message.pinnedAt : null,
                        pinnedBy: String(item._id) === String(message._id) ? message.pinnedBy : null,
                    };
                }),
            }));
        };

        const handleBlockedByUser = ({ blockerId } = {}) => {
            if (String(get().selectedUser?._id) === String(blockerId)) {
                toast.error("You have been blocked by this user");
            }
        };

        const handleCallEventUpdated = (callEvent) => {
            const { authUser } = useAuthStore.getState();
            if (
                !callEvent?.callId ||
                !callEvent.callerId ||
                !callEvent.receiverId ||
                !authUser?._id
            ) {
                return;
            }

            const currentUserId = String(authUser._id);
            const callerId = String(callEvent.callerId);
            const receiverId = String(callEvent.receiverId);
            if (callerId !== currentUserId && receiverId !== currentUserId) return;

            const conversationId = callerId === currentUserId ? receiverId : callerId;
            if (String(get().selectedUser?._id) !== conversationId) return;

            set((state) => ({
                callEventsConversationId: conversationId,
                callEvents: upsertCallEvent(
                    state.callEventsConversationId === conversationId ? state.callEvents : [],
                    callEvent
                ),
            }));
        };

        messageSocketHandlers = {
            newMessage: handleNewMessage,
            unreadCountUpdated: handleUnreadCount,
            messagesSeen: handleMessagesSeen,
            messageEdited: handleMessageEdited,
            messageDeleted: handleMessageDeleted,
            messageDeletedForMe: handleMessageDeletedForMe,
            messagePinned: handleMessagePinned,
            blockedByUser: handleBlockedByUser,
            callEventUpdated: handleCallEventUpdated,
        };
        subscribedMessageSocket = socket;
        Object.entries(messageSocketHandlers).forEach(([eventName, handler]) => {
            socket.on(eventName, handler);
        });

    },

    unsubscribeFromMessages: () => {
        if (!subscribedMessageSocket || !messageSocketHandlers) return;
        Object.entries(messageSocketHandlers).forEach(([eventName, handler]) => {
            subscribedMessageSocket.off(eventName, handler);
        });
        subscribedMessageSocket = null;
        messageSocketHandlers = null;
    },

}))