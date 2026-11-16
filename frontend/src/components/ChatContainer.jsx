
import React, { useCallback, useEffect, useRef, useState } from "react";
import ChatHeader from "./ChatHeader";
import { useChatStore } from "../store/useChatStore";
import { useAuthStore } from "../store/useAuthStore";
import NoChatHistoryPlaceHolder from "./NoChatHistoryPlaceHolder";
import MessagesLoadingSkeleton from "./MessagesLoadingSkeleton";
import MessageInput from "./MessageInput";
import CallEventCard from "./CallEventCard";
import StatusAvatar from "./StatusAvatar";
import VoiceMessagePlayer from "./VoiceMessagePlayer";
import { axiosInstance } from "../lib/axios";
import { useStatusStore } from "../store/useStatusStore";
import {
  registerVoiceAudioPlayback,
  releaseVoiceAudioPlayback,
} from "../lib/voicePlayback";
import {
  canUnsendMessage,
  isMessageOwnedBy,
  MESSAGE_UNSEND_WINDOW_MS,
} from "../lib/messageOwnership";
import {
  CheckCheck,
  Check,
  Music2,
  Play,
  X,
  Download,
  MoreVertical,
  Reply,
  Forward,
  Pin,
  Copy,
  Trash2,
  RotateCcw,
  ArrowUp,
} from "lucide-react";
import toast from "react-hot-toast";

// Seen ticks component
const SeenTicks = ({ message, isMyMessage }) => {
  if (!isMyMessage) return null;

  if (message.isOptimistic) {
    return (
      <span className="hama-seen-tick inline-flex items-center ml-1">
        <Check size={12} />
      </span>
    );
  }

  if (message.seen) {
    return (
      <span className="hama-seen-tick inline-flex items-center ml-1" title="Seen">
        <CheckCheck size={13} />
      </span>
    );
  }

  return (
    <span className="hama-seen-tick inline-flex items-center ml-1" title="Sent">
      <Check size={12} />
    </span>
  );
};

const StatusReplyCard = ({ reply }) => {
  const openStatusById = useStatusStore((state) => state.openStatusById);
  const statusId = reply?.statusId;
  const [availability, setAvailability] = useState({ statusId: null, value: null });
  const [failedMedia, setFailedMedia] = useState({ statusId: null, value: false });

  useEffect(() => {
    if (!statusId) return undefined;
    let isMounted = true;
    let expiryTimer;
    axiosInstance.get(`/statuses/${statusId}`)
      .then(({ data }) => {
        if (isMounted) setAvailability({ statusId, value: true });
        const expiresAt = new Date(data.status?.expiresAt || 0).getTime();
        if (Number.isFinite(expiresAt)) {
          expiryTimer = setTimeout(() => {
            if (isMounted) setAvailability({ statusId, value: false });
          }, Math.max(0, expiresAt - Date.now()));
        }
      })
      .catch((error) => {
        if (isMounted && error.response?.status === 404) {
          setAvailability({ statusId, value: false });
        }
      });
    return () => {
      isMounted = false;
      if (expiryTimer) clearTimeout(expiryTimer);
    };
  }, [statusId]);

  if (!reply) return null;
  const available = availability.statusId === statusId ? availability.value : null;
  const mediaFailed = failedMedia.statusId === statusId && failedMedia.value;
  const unavailable = available === false;

  return (
    <button
      type="button"
      className={`hama-status-reply-card ${unavailable ? "is-unavailable" : ""}`}
      onClick={(event) => {
        event.stopPropagation();
        if (!unavailable) {
          void openStatusById(statusId).then((opened) => {
            if (opened === null) setAvailability({ statusId, value: false });
          });
        }
      }}
      disabled={unavailable}
      aria-label={unavailable
        ? "This status is no longer available"
        : "Open the status this message replies to"}
    >
      <span className="hama-status-reply-card-label">Replied to your status</span>
      {reply.ownerName && <span className="hama-status-reply-owner">{reply.ownerName}</span>}
      {unavailable && <span className="hama-status-reply-unavailable">This status is no longer available</span>}
      <span className={`hama-status-reply-snapshot ${reply.type === "text" ? `hama-status-card--${reply.background || "violet"}` : ""}`}>
        {reply.type === "text"
          ? <span className="hama-status-reply-snapshot-text">{reply.text}</span>
          : (
            <span className="hama-status-reply-visual">
              {reply.mediaType === "image" && reply.mediaUrl && !mediaFailed
                ? <img src={reply.mediaUrl} alt="Replied-to status" onError={() => setFailedMedia({ statusId, value: true })} />
                : reply.mediaType === "video" && reply.mediaUrl && !mediaFailed
                  ? (
                    <span className="hama-status-reply-video">
                      <video src={reply.mediaUrl} muted preload="metadata" onError={() => setFailedMedia({ statusId, value: true })} />
                      <i><Play size={14} /></i>
                    </span>
                  )
                  : <span className="hama-status-reply-snapshot-text">
                    {mediaFailed ? "Status media preview is unavailable" : "Status update"}
                  </span>}
              {reply.textOverlay?.text && (
                <span
                  className={`hama-status-reply-overlay hama-status-reply-overlay--${reply.textOverlay.color || "white"}`}
                  style={{
                    left: `${reply.textOverlay.x ?? 50}%`,
                    top: `${reply.textOverlay.y ?? 24}%`,
                    transform: `translate(-50%, -50%) scale(${reply.textOverlay.scale ?? 1})`,
                  }}
                >
                  {reply.textOverlay.text}
                </span>
              )}
              {reply.emojiSticker?.emoji && (
                <span
                  className="hama-status-reply-sticker"
                  style={{
                    left: `${reply.emojiSticker.x ?? 50}%`,
                    top: `${reply.emojiSticker.y ?? 50}%`,
                    transform: `translate(-50%, -50%) scale(${reply.emojiSticker.scale ?? 1})`,
                  }}
                >
                  {reply.emojiSticker.emoji}
                </span>
              )}
            </span>
          )}
        {reply.music?.title && (
          <span className="hama-status-reply-music">
            <Music2 size={12} />
            {reply.music.title}{reply.music.artist ? ` · ${reply.music.artist}` : ""}
          </span>
        )}
        {reply.text && reply.type !== "text" && (
          <span className="hama-status-reply-caption">{reply.text}</span>
        )}
      </span>
    </button>
  );
};

const ChatContainer = () => {
  const {
    selectedMessage,
    setSelectedMessage,
    setShowReceiverProfile,
    selectedUser,
    getMessagesByUserId,
    messages,
    isMessagesLoading,
    callEvents,
    callEventsConversationId,
    isCallEventsLoading,
    getCallEventsByUserId,
    markAsSeen,
    editMessage,
    deleteMessage,
    pinMessage,
    forwardMessage,
    allcontacts,
    getAllContacts,
    isUsersLoading,
  } = useChatStore();

  const { authUser, socket, onlineUsers } = useAuthStore();

  const [previewImage, setPreviewImage] = useState(null);
  const [typingState, setTypingState] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletingMessage, setDeletingMessage] = useState(null);
  const [selectedReason, setSelectedReason] = useState("");
  const [editText, setEditText] = useState("");
  const [deleteMode, setDeleteMode] = useState("delete");
  const [replyTarget, setReplyTarget] = useState(null);
  const [activeMessageMenu, setActiveMessageMenu] = useState(null);
  const [forwardingMessage, setForwardingMessage] = useState(null);
  const [forwardRecipients, setForwardRecipients] = useState([]);
  const [forwardSearch, setForwardSearch] = useState("");
  const [isForwarding, setIsForwarding] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState(null);
  const highlightTimerRef = useRef(null);
  const touchHoldTimerRef = useRef(null);
  const touchStartPointRef = useRef(null);
  const ignoreTouchClickRef = useRef(false);

  const typingTimeoutRef = useRef(null);
  const messagesEndRef = useRef(null);

  const selectedUserId = selectedUser?._id;
  const selectedMessageId = selectedMessage?._id;
  const selectedCallEvents = String(callEventsConversationId) === String(selectedUserId)
    ? callEvents
    : [];
  const conversationItems = [
    ...messages.map((message) => ({
      type: "message",
      id: `message-${message._id}`,
      item: message,
      timestamp: new Date(message.createdAt || 0).getTime(),
    })),
    ...selectedCallEvents.map((callEvent) => ({
      type: "call",
      id: `call-${callEvent.callId}`,
      item: callEvent,
      timestamp: new Date(callEvent.startedAt || callEvent.createdAt || 0).getTime(),
    })),
  ].sort((a, b) => a.timestamp - b.timestamp);
  const isTyping =
    typingState !== null &&
    String(typingState.senderId) === String(selectedUserId) &&
    String(typingState.conversationId) === String(selectedUserId) &&
    String(typingState.senderId) !== String(authUser?._id);
  const unreadMessages = messages.filter(
    (message) =>
      String(message.Sender) === String(selectedUserId) &&
      !message.seen &&
      !message.isDeleted
  );
  const firstUnreadMessageId = unreadMessages[0]?._id;

  // Listen for edit and delete actions
  useEffect(() => {
    const handleEdit = (e) => {
      setEditingMessage(e.detail);
      setEditText(e.detail?.text || "");
    };

    const handleDelete = (e) => {
      if (!isMessageOwnedBy(e.detail, useAuthStore.getState().authUser?._id)) {
        toast.error("You can only delete your own messages");
        return;
      }
      setDeletingMessage(e.detail);
      setShowDeleteModal(true);
      setSelectedReason("");
      setDeleteMode("delete");
    };

    window.addEventListener("triggerEditMessage", handleEdit);
    window.addEventListener("triggerDeleteMessage", handleDelete);

    return () => {
      window.removeEventListener("triggerEditMessage", handleEdit);
      window.removeEventListener("triggerDeleteMessage", handleDelete);
    };
  }, []);

  // Load messages and subscribe to new messages
  useEffect(() => {
    if (selectedUserId) getMessagesByUserId(selectedUserId);
    getCallEventsByUserId(selectedUserId);
  }, [
    selectedUserId,
    getMessagesByUserId,
    getCallEventsByUserId,
  ]);

  const markVisibleMessagesAsRead = useCallback(() => {
    if (
      !selectedUserId ||
      isMessagesLoading ||
      document.visibilityState !== "visible" ||
      !document.hasFocus() ||
      !Array.isArray(messages)
    ) {
      return;
    }

    const hasUnseenMessages = messages.some(
      (message) =>
        String(message.Sender) === String(selectedUserId) &&
        !message.seen &&
        !message.isDeleted
    );
    if (hasUnseenMessages) markAsSeen(selectedUserId);
  }, [isMessagesLoading, markAsSeen, messages, selectedUserId]);

  useEffect(() => {
    markVisibleMessagesAsRead();
    document.addEventListener("visibilitychange", markVisibleMessagesAsRead);
    window.addEventListener("focus", markVisibleMessagesAsRead);
    socket?.on("connect", markVisibleMessagesAsRead);
    return () => {
      document.removeEventListener("visibilitychange", markVisibleMessagesAsRead);
      window.removeEventListener("focus", markVisibleMessagesAsRead);
      socket?.off("connect", markVisibleMessagesAsRead);
    };
  }, [markVisibleMessagesAsRead, socket]);

  // Scroll to latest message
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollTop =
        messagesEndRef.current.scrollHeight;
    }
  }, [messages, callEvents]);

  // Typing indicator listener
  useEffect(() => {
    if (!socket || !selectedUserId) {
      return;
    }

    const handleUserTyping = (data = {}) => {
      if (String(data.senderId) !== String(selectedUserId)) return;

      setTypingState({
        senderId: data.senderId,
        conversationId: selectedUserId,
      });

      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }

      typingTimeoutRef.current = setTimeout(() => {
        setTypingState(null);
        typingTimeoutRef.current = null;
      }, 3000);
    };

    const handleUserStoppedTyping = (data = {}) => {
      if (String(data.senderId) !== String(selectedUserId)) return;

      setTypingState(null);

      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
    };

    socket.on("userTyping", handleUserTyping);
    socket.on("userStoppedTyping", handleUserStoppedTyping);

    return () => {
      socket.off("userTyping", handleUserTyping);
      socket.off("userStoppedTyping", handleUserStoppedTyping);

      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }

      setTypingState(null);
    };
  }, [socket, selectedUserId]);

  const handleSaveEdit = () => {
    if (!editingMessage || !editText.trim()) return;

    editMessage(editingMessage._id, editText.trim());
    setEditingMessage(null);
    setEditText("");
  };

  const handleCancelEdit = () => {
    setEditingMessage(null);
    setEditText("");
  };

  const handleDeleteMessage = async (requestedMode = deleteMode) => {
    if (!isMessageOwnedBy(deletingMessage, authUser?._id)) {
      toast.error("You can only delete your own messages");
      return;
    }
    const mode = requestedMode === "unsend" ? "unsend" : "me";
    const success = await deleteMessage(deletingMessage._id, mode, selectedReason);
    if (!success) return;
    setShowDeleteModal(false);
    setDeletingMessage(null);
    setSelectedReason("");
    setDeleteMode("delete");
  };

  const scrollToMessage = useCallback((messageId) => {
    if (!messageId) return;
    const target = [...(messagesEndRef.current?.querySelectorAll("[data-message-id]") || [])]
      .find((element) => element.dataset.messageId === String(messageId));
    if (!target) {
      toast.error("That message is not available in this conversation");
      return;
    }
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedMessageId(String(messageId));
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setHighlightedMessageId(null), 1700);
  }, []);

  const searchMessages = useCallback((query) => {
    const normalizedQuery = query.toLocaleLowerCase();
    const match = [...messages].reverse().find((message) => {
      const searchableText = [
        message.text,
        message.statusReply?.text,
        message.mediaName,
      ].filter(Boolean).join(" ").toLocaleLowerCase();
      return searchableText.includes(normalizedQuery);
    });

    if (!match) {
      toast.error("No matching messages in this conversation");
      return;
    }
    scrollToMessage(match._id);
  }, [messages, scrollToMessage]);

  const openMessageMenu = (message, x, y) => {
    const menuWidth = 210;
    const menuHeight = isMessageOwnedBy(message, authUser?._id) ? 270 : 100;
    const anchorX = Number.isFinite(x) ? x : 8;
    const anchorY = Number.isFinite(y) ? y : 8;
    setActiveMessageMenu({
      message,
      x: Math.max(8, Math.min(anchorX, window.innerWidth - menuWidth - 8)),
      y: Math.max(8, Math.min(anchorY, window.innerHeight - menuHeight - 8)),
    });
  };

  const closeMessageMenu = () => setActiveMessageMenu(null);
  const clearTouchHold = () => {
    if (touchHoldTimerRef.current) {
      clearTimeout(touchHoldTimerRef.current);
      touchHoldTimerRef.current = null;
    }
    touchStartPointRef.current = null;
  };

  const startMessageLongPress = (event, message) => {
    if (message.isDeleted || message.isOptimistic || event.target.closest("button, a, input, audio, video")) return;
    clearTouchHold();
    const touch = event.touches?.[0];
    if (!touch) return;
    const { clientX, clientY } = touch;
    touchStartPointRef.current = { x: clientX, y: clientY };
    touchHoldTimerRef.current = setTimeout(() => {
      touchHoldTimerRef.current = null;
      ignoreTouchClickRef.current = true;
      openMessageMenu(message, clientX, clientY);
      setTimeout(() => { ignoreTouchClickRef.current = false; }, 800);
    }, 500);
  };

  const moveMessageLongPress = (event) => {
    const touch = event.touches?.[0];
    const start = touchStartPointRef.current;
    if (!touch || !start) return;
    if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 12) clearTouchHold();
  };

  const startReply = (message) => {
    setReplyTarget(message);
    closeMessageMenu();
    setSelectedMessage(null);
  };

  const startForward = (message) => {
    if (!isMessageOwnedBy(message, authUser?._id)) {
      toast.error("You can only forward your own messages");
      closeMessageMenu();
      return;
    }
    setForwardingMessage(message);
    setForwardRecipients([]);
    setForwardSearch("");
    closeMessageMenu();
    setSelectedMessage(null);
  };

  const handlePin = async (message) => {
    closeMessageMenu();
    if (!isMessageOwnedBy(message, authUser?._id)) {
      toast.error("You can only pin your own messages");
      return;
    }
    await pinMessage(message._id, !message.isPinned);
  };

  const handleCopy = async (message) => {
    closeMessageMenu();
    const content = message.text ||
      (message.mediaType === "voice" ? "Voice message" :
        message.mediaType === "video" ? "Video" :
          message.mediaType === "image" || message.image ? "Photo" :
            message.mediaType ? "Attachment" : "");
    if (!content) {
      toast.error("There is no text to copy");
      return;
    }
    try {
      await navigator.clipboard.writeText(content);
      toast.success("Message copied");
    } catch {
      toast.error("Could not copy this message");
    }
  };

  const startDelete = (message, intent = "delete") => {
    if (!isMessageOwnedBy(message, authUser?._id)) {
      toast.error("You can only delete your own messages");
      closeMessageMenu();
      return;
    }
    if (intent === "unsend" && !canUnsendMessage(message)) {
      toast.error(`Messages can only be unsent within ${MESSAGE_UNSEND_WINDOW_MS / 60000} minutes`);
      closeMessageMenu();
      return;
    }
    setDeletingMessage(message);
    setDeleteMode(intent);
    setSelectedReason("");
    setShowDeleteModal(true);
    closeMessageMenu();
    setSelectedMessage(null);
  };

  const toggleForwardRecipient = (recipientId) => {
    setForwardRecipients((current) => {
      if (current.includes(recipientId)) return current.filter((id) => id !== recipientId);
      if (current.length >= 20) {
        toast.error("You can forward to up to 20 contacts at once");
        return current;
      }
      return [...current, recipientId];
    });
  };

  const submitForward = async () => {
    if (!forwardingMessage || !forwardRecipients.length || isForwarding) return;
    setIsForwarding(true);
    const success = await forwardMessage(forwardingMessage._id, forwardRecipients);
    setIsForwarding(false);
    if (success) {
      setForwardingMessage(null);
      setForwardRecipients([]);
    }
  };

  useEffect(() => {
    if (forwardingMessage && !allcontacts.length) void getAllContacts();
  }, [allcontacts.length, forwardingMessage, getAllContacts]);

  useEffect(() => {
    if (!activeMessageMenu) return undefined;
    const closeOnOutsideClick = (event) => {
      if (event.target instanceof Element && event.target.closest(".hama-message-action-menu")) return;
      closeMessageMenu();
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") closeMessageMenu();
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [activeMessageMenu]);

  useEffect(() => () => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    if (touchHoldTimerRef.current) clearTimeout(touchHoldTimerRef.current);
  }, []);

  const pinnedMessage = messages.find((message) => message.isPinned && !message.isDeleted);
  const isMenuMessageOwned = activeMessageMenu
    ? isMessageOwnedBy(activeMessageMenu.message, authUser?._id)
    : false;
  const messagePreview = (message) => message?.text ||
    (message?.mediaType === "voice" ? "Voice message" :
      message?.mediaType === "video" ? "Video" :
        message?.mediaType === "image" || message?.image ? "Photo" :
          message?.mediaType === "audio" ? "Audio" :
            message?.mediaType ? "Attachment" : "Message");
  const activeReplyTarget = replyTarget
    ? messages.find((message) => String(message._id) === String(replyTarget._id)) || null
    : null;
  const matchingForwardContacts = allcontacts.filter((contact) =>
    `${contact.fullName || ""} ${contact.username || ""}`
      .toLowerCase()
      .includes(forwardSearch.trim().toLowerCase())
  );

  return (
    <div className="hama-chat-area">
      <ChatHeader onSearchMessages={searchMessages} />

      {pinnedMessage && (
        <button
          type="button"
          className="hama-pinned-banner"
          onClick={() => scrollToMessage(pinnedMessage._id)}
        >
          <span className="hama-pinned-banner-icon"><Pin size={16} /></span>
          <span className="hama-pinned-banner-copy">
            <strong>
            Pinned · {isMessageOwnedBy(pinnedMessage, authUser?._id)
                ? "You"
                : selectedUser?.fullName || "Contact"}
            </strong>
            <span>{messagePreview(pinnedMessage)}</span>
          </span>
          <ArrowUp size={16} className="hama-pinned-banner-arrow" />
        </button>
      )}

      {/* Message Box */}
      <div className="hama-message-scroll">
        {isMessagesLoading || isCallEventsLoading ? (
          <MessagesLoadingSkeleton />
        ) : conversationItems.length > 0 ? (
          <div
            ref={messagesEndRef}
            className="hama-message-list"
          >
            {conversationItems.map((entry) => {
              if (entry.type === "call") {
                return (
                  <div className="hama-call-event-row" key={entry.id}>
                    <CallEventCard
                      callEvent={entry.item}
                      peer={selectedUser}
                      currentUserId={authUser?._id}
                    />
                  </div>
                );
              }

              const message = entry.item;
              const isMyMessage = isMessageOwnedBy(message, authUser?._id);

              return (
                <React.Fragment key={entry.id}>
                  {String(message._id) === String(firstUnreadMessageId) && (
                    <div className="hama-unread-separator" role="separator">
                      <span>
                        {unreadMessages.length} unread {unreadMessages.length === 1 ? 'message' : 'messages'}
                      </span>
                    </div>
                  )}
                  <div
                    data-message-id={message._id}
                    className={`message-item chat hama-message-row ${
                      isMyMessage ? "chat-end" : "chat-start"
                    } ${String(highlightedMessageId) === String(message._id) ? "hama-message-highlight" : ""}`}
                    onContextMenu={(event) => {
                      if (message.isDeleted || message.isOptimistic) return;
                      event.preventDefault();
                      openMessageMenu(message, event.clientX, event.clientY);
                    }}
                    onTouchStart={(event) => startMessageLongPress(event, message)}
                    onTouchMove={moveMessageLongPress}
                    onTouchEnd={clearTouchHold}
                    onTouchCancel={clearTouchHold}
                    onClick={() => {
                      if (ignoreTouchClickRef.current) {
                        ignoreTouchClickRef.current = false;
                        return;
                      }
                      if (
                        !isMyMessage ||
                        message.isOptimistic ||
                        message.isDeleted
                      ) {
                        return;
                      }

                      setSelectedMessage(
                        selectedMessageId === message._id ? null : message
                      );
                    }}
                  >
                  {!isMyMessage && message.mediaType !== "voice" && (
                    <StatusAvatar
                      user={selectedUser}
                      online={onlineUsers.some((id) => String(id) === String(selectedUser?._id))}
                      className="hama-message-sender-avatar"
                      onAvatarClick={() => setShowReceiverProfile(true)}
                    />
                  )}
                  <div className="hama-message-bubble-wrap">
                    <div
                      className={`hama-bubble cursor-pointer transition-all ${
                        isMyMessage ? "hama-bubble--sent" : "hama-bubble--received"
                      } ${message.mediaType === "voice" ? "hama-bubble--voice" : ""} ${
                        selectedMessageId === message._id ? "ring-2 ring-violet-400" : ""
                      }`}
                    >
                      {message.statusReply && !message.isDeleted && (
                        <StatusReplyCard reply={message.statusReply} />
                      )}
                      {(message.forwardedFrom?.messageId ||
                        message.forwardedFrom?.senderId ||
                        message.forwardedFrom?.senderName) && !message.isDeleted && (
                        <div className="hama-forwarded-label">
                          <Forward size={13} />
                          <span>
                            Forwarded{message.forwardedFrom.senderName
                              ? ` from ${message.forwardedFrom.senderName}`
                              : ""}
                          </span>
                        </div>
                      )}
                      {message.replyTo && !message.isDeleted && typeof message.replyTo === "object" && (
                        <button
                          type="button"
                          className="hama-reply-quote"
                          onClick={(event) => {
                            event.stopPropagation();
                            scrollToMessage(message.replyTo?._id);
                          }}
                        >
                          <strong>
                            {String(message.replyTo.Sender?._id || message.replyTo.Sender) === String(authUser?._id)
                              ? "You"
                              : message.replyTo.Sender?.fullName || selectedUser?.fullName || "Contact"}
                          </strong>
                          <span>
                            {message.replyTo.isDeleted
                              ? "This message was deleted"
                              : messagePreview(message.replyTo)}
                          </span>
                        </button>
                      )}
                      {!message.isDeleted && (message.image || (message.mediaType === "image" && (message.mediaUrl || message.mediaData))) && (
                        <div className="relative group w-48">
                          <img
                            src={message.image || message.mediaUrl || message.mediaData}
                            alt="message attachment"
                            className="hama-message-image w-48 h-48 mb-2 cursor-pointer hover:opacity-90 transition-opacity"
                            onClick={(event) => {
                              event.stopPropagation();
                              setPreviewImage(message.image || message.mediaUrl || message.mediaData);
                            }}
                          />
                          <a
                            href={message.image || message.mediaUrl || message.mediaData}
                            download
                            target="_blank"
                            rel="noreferrer"
                            className="absolute top-2 right-2 bg-violet-950/75 hover:bg-violet-900 text-white p-1.5 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <Download size={14} />
                          </a>
                        </div>
                      )}
                      {!message.isDeleted && message.mediaType === "video" && (message.mediaUrl || message.mediaData) && (
                        <video
                          src={message.mediaUrl || message.mediaData}
                          controls
                          playsInline
                          preload="metadata"
                          className="hama-message-video"
                          aria-label="Video attachment"
                        />
                      )}
                      {!message.isDeleted && message.mediaType === "voice" && (message.mediaUrl || message.mediaData) && (
                        <VoiceMessagePlayer
                          src={message.mediaUrl || message.mediaData}
                          name={message.mediaName}
                          duration={message.mediaDuration}
                          avatar={isMyMessage ? authUser?.profilepic : selectedUser?.profilepic}
                          senderName={isMyMessage ? authUser?.fullName : selectedUser?.fullName}
                          isOutgoing={isMyMessage}
                          onAvatarClick={!isMyMessage ? () => setShowReceiverProfile(true) : undefined}
                        />
                      )}
                      {!message.isDeleted && message.mediaType === "audio" && (message.mediaUrl || message.mediaData) && (
                        <div className="hama-audio-message">
                          <audio
                            src={message.mediaUrl || message.mediaData}
                            controls
                            preload="metadata"
                            onPlay={(event) => registerVoiceAudioPlayback(event.currentTarget)}
                            onPause={(event) => releaseVoiceAudioPlayback(event.currentTarget)}
                            onEnded={(event) => releaseVoiceAudioPlayback(event.currentTarget)}
                            aria-label="Audio attachment"
                          />
                        </div>
                      )}
                      {!message.isDeleted && (message.mediaType === "document" || message.mediaType === "other") && (message.mediaUrl || message.mediaData) && (
                        <a
                          href={message.mediaUrl || message.mediaData}
                          download={message.mediaName || "shared-file"}
                          target="_blank"
                          rel="noreferrer"
                          className="hama-message-file"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <span>{message.mediaName || "Shared file"}</span>
                          <Download size={15} aria-hidden="true" />
                        </a>
                      )}
                      {!message.isDeleted && message.text && <p>{message.text}</p>}
                      {message.isDeleted && (
                        <div className="hama-message-deleted italic text-sm px-1">
                          This message was deleted
                        </div>
                      )}
                      {message.isEdited && !message.isDeleted && (
                        <span className="hama-message-edited text-xs italic"> (edited)</span>
                      )}
                      <div className="flex items-center justify-end gap-0.5 mt-0.5">
                        {message.isPinned && !message.isDeleted && (
                          <span className="hama-message-pin-indicator" title="Pinned"><Pin size={13} /></span>
                        )}
                        <p className="hama-message-time">
                          {message.createdAt
                            ? new Date(message.createdAt).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : ""}
                        </p>
                        <SeenTicks message={message} isMyMessage={isMyMessage} />
                      </div>
                    </div>
                  </div>
                  {!message.isOptimistic && !message.isDeleted && (
                    <button
                      type="button"
                      className="hama-message-more"
                      aria-label="Message actions"
                      aria-haspopup="menu"
                      onClick={(event) => {
                        event.stopPropagation();
                        const rect = event.currentTarget.getBoundingClientRect();
                        openMessageMenu(message, rect.right + 4, rect.top);
                      }}
                    >
                      <MoreVertical size={17} />
                    </button>
                  )}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        ) : (
          <NoChatHistoryPlaceHolder name={selectedUser?.fullName} />
        )}
      </div>

      {/* Image Preview Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-purple-950/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="relative flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex justify-end">
              <button
                onClick={() => setPreviewImage(null)}
                className="bg-white/90 hover:bg-white text-violet-800 p-2 rounded-full transition-all"
              >
                <X size={18} />
              </button>
            </div>

            <img
              src={previewImage}
              alt="preview"
              className="max-w-[80vw] max-h-[75vh] rounded-2xl object-contain shadow-2xl"
            />

            <a
              href={previewImage}
              download
              target="_blank"
              rel="noreferrer"
              className="bg-violet-700 hover:bg-violet-600 text-white px-6 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all"
            >
              <Download size={14} />
              Download Image
            </a>
          </div>
        </div>
      )}

      {/* Edit Message */}
      {editingMessage && (
        <div className="hama-edit-bar flex items-center gap-2 px-4 py-2">
          <input
            type="text"
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            className="flex-1 bg-white text-violet-950 border border-violet-200 rounded-lg p-2 outline-none text-sm"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSaveEdit();
              if (e.key === "Escape") handleCancelEdit();
            }}
          />

          <button
            onClick={handleSaveEdit}
            className="bg-violet-700 text-white px-3 py-2 rounded-lg text-sm"
          >
            Save
          </button>

          <button
            onClick={handleCancelEdit}
            className="text-violet-500 hover:text-violet-800 px-2 py-2 text-sm"
          >
            Cancel
          </button>
        </div>
      )}

      {activeMessageMenu && (
        <div
          className="hama-message-action-menu"
          role="menu"
          style={{ left: activeMessageMenu.x, top: activeMessageMenu.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
            {!activeMessageMenu.message.isDeleted && (
              <>
                <button role="menuitem" onClick={() => startReply(activeMessageMenu.message)}>
                  <Reply size={16} /> Reply
                </button>
                <button role="menuitem" onClick={() => void handleCopy(activeMessageMenu.message)}>
                  <Copy size={16} /> Copy
                </button>
                {isMenuMessageOwned && (
                  <>
              <button role="menuitem" onClick={() => startForward(activeMessageMenu.message)}>
                <Forward size={16} /> Forward
              </button>
                <button role="menuitem" onClick={() => startDelete(activeMessageMenu.message, "delete")}>
                  <Trash2 size={16} /> Delete
                </button>
              <button
                role="menuitem"
                className="is-destructive"
                  disabled={!canUnsendMessage(activeMessageMenu.message)}
                  title={!canUnsendMessage(activeMessageMenu.message)
                    ? `Messages can only be unsent within ${MESSAGE_UNSEND_WINDOW_MS / 60000} minutes`
                    : "Remove this message for everyone"}
                  onClick={() => startDelete(activeMessageMenu.message, "unsend")}
              >
                <RotateCcw size={16} /> Unsend for everyone
              </button>
                <button role="menuitem" onClick={() => void handlePin(activeMessageMenu.message)}>
                  <Pin size={16} /> {activeMessageMenu.message.isPinned ? "Unpin message" : "Pin message"}
                </button>
                  </>
                )}
              </>
            )}
        </div>
      )}

      {forwardingMessage && (
        <div
          className="hama-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setForwardingMessage(null);
          }}
        >
          <section className="hama-forward-dialog" role="dialog" aria-modal="true" aria-labelledby="hama-forward-title">
            <header>
              <div>
                <h3 id="hama-forward-title">Forward message</h3>
                <p>Choose one or more contacts</p>
              </div>
              <button type="button" onClick={() => setForwardingMessage(null)} aria-label="Close forward dialog">
                <X size={19} />
              </button>
            </header>
            <div className="hama-forward-preview">
              <Forward size={15} />
              <span>{messagePreview(forwardingMessage)}</span>
            </div>
            <input
              className="hama-forward-search"
              type="search"
              value={forwardSearch}
              onChange={(event) => setForwardSearch(event.target.value)}
              placeholder="Search contacts"
              aria-label="Search contacts to forward to"
            />
            <div className="hama-forward-contact-list">
              {isUsersLoading ? (
                <p className="hama-forward-empty">Loading contacts...</p>
              ) : matchingForwardContacts.map((contact) => {
                const id = String(contact._id);
                const selected = forwardRecipients.includes(id);
                return (
                  <button
                    type="button"
                    key={id}
                    className={`hama-forward-contact ${selected ? "is-selected" : ""}`}
                    onClick={() => toggleForwardRecipient(id)}
                  >
                    <img src={contact.profilepic || "/avatar.jpg"} alt="" />
                    <span><strong>{contact.fullName || contact.username}</strong><small>@{contact.username}</small></span>
                    <i aria-hidden="true">{selected ? "✓" : ""}</i>
                  </button>
                );
              })}
              {!isUsersLoading && !matchingForwardContacts.length && (
                <p className="hama-forward-empty">
                  {allcontacts.length ? "No contacts match your search." : "No contacts are available to forward to."}
                </p>
              )}
            </div>
            <footer>
              <span>{forwardRecipients.length ? `${forwardRecipients.length} selected` : "Select recipients"}</span>
              <button
                type="button"
                className="hama-forward-submit"
                disabled={!forwardRecipients.length || isForwarding}
                onClick={() => void submitForward()}
              >
                <Forward size={16} /> {isForwarding ? "Forwarding..." : "Forward"}
              </button>
            </footer>
          </section>
        </div>
      )}

      {/* Delete Message Modal */}
      {showDeleteModal && deletingMessage && (
        <div className="hama-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="hama-delete-modal rounded-xl p-5 w-80 flex flex-col gap-3 shadow-xl">
            <h3 className="font-semibold text-base">
              {deleteMode === "unsend" ? "Unsend message?" : "Delete message?"}
            </h3>
            <p className="text-sm">
              {deleteMode === "unsend"
                ? "This removes your message for everyone in this conversation."
                : "This removes the message only from your chat view. The other participant will still see it."}
            </p>

            {deleteMode === "unsend" && (
              <>
                <p className="text-sm">Select a reason (optional):</p>
                {["Sent by mistake", "Wrong person", "Private"].map((reason) => (
              <button
                key={reason}
                onClick={() => setSelectedReason(reason)}
                className={`text-left px-4 py-2 rounded-lg text-sm transition-all ${
                  selectedReason === reason
                    ? "bg-violet-100 text-violet-800 border border-violet-300"
                    : "bg-violet-50 text-violet-700 hover:bg-violet-100"
                }`}
              >
                {reason === "Sent by mistake" && "😬 "}
                {reason === "Wrong person" && "✏️ "}
                {reason === "Private" && "🔒 "}
                {reason}
              </button>
                ))}
              </>
            )}

            <div className="hama-delete-actions">
              {deleteMode === "unsend" ? (
                <button
                  type="button"
                  onClick={() => void handleDeleteMessage("unsend")}
                  className="is-destructive"
                  disabled={!canUnsendMessage(deletingMessage)}
                  title={!canUnsendMessage(deletingMessage)
                    ? `Messages can only be unsent within ${MESSAGE_UNSEND_WINDOW_MS / 60000} minutes`
                    : undefined}
                >
                  Unsend for everyone
                </button>
              ) : (
                <button
                  type="button"
                  className="is-destructive"
                  onClick={() => void handleDeleteMessage("me")}
                >
                  Delete for me
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowDeleteModal(false);
                  setDeletingMessage(null);
                  setSelectedReason("");
                  setDeleteMode("delete");
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Typing Indicator */}
      {isTyping && (
        <div className="hama-typing-row">
          <span className="hama-typing-bubble">
            <span className="hama-typing-dots" aria-hidden="true">
              <i /><i /><i />
            </span>
            <span>{selectedUser?.fullName} is typing...</span>
          </span>
        </div>
      )}

      <MessageInput replyTo={activeReplyTarget} onCancelReply={() => setReplyTarget(null)} />
    </div>
  );
};

export default ChatContainer;
