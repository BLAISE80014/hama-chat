
import React, { useCallback, useEffect, useRef, useState } from "react";
import ChatHeader from "./ChatHeader";
import { useChatStore } from "../store/useChatStore";
import { useAuthStore } from "../store/useAuthStore";
import NoChatHistoryPlaceHolder from "./NoChatHistoryPlaceHolder";
import MessagesLoadingSkeleton from "./MessagesLoadingSkeleton";
import MessageInput from "./MessageInput";
import CallEventCard from "./CallEventCard";
import {
  CheckCheck,
  Check,
  X,
  Download,
  Pause,
  Play,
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

const waveformBars = [7, 11, 16, 10, 20, 13, 8, 17, 23, 12, 18, 9, 14, 21, 11, 7, 16, 24, 13, 18, 10, 15, 22, 8, 17, 12, 20, 9, 14, 19, 11, 7];

const formatAudioTime = (seconds) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);
  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
};

const VoiceMessagePlayer = ({ src, name, duration: initialDuration, avatar, senderName, isOutgoing }) => {
  const audioRef = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(Number(initialDuration) || 0);
  const [playbackError, setPlaybackError] = useState("");
  const progress = duration > 0 ? Math.min(currentTime / duration, 1) : 0;

  const togglePlayback = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    setPlaybackError("");
    if (audio.paused) {
      try {
        await audio.play();
      } catch {
        setPlaybackError("Unable to play this voice message.");
      }
    } else {
      audio.pause();
    }
  };

  const seek = (event) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration)) return;
    const nextTime = Number(event.target.value);
    audio.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  return (
    <div className={`hama-voice-message ${isOutgoing ? "is-outgoing" : ""}`}>
      <img className="hama-voice-avatar" src={avatar || "/avatar.jpg"} alt={senderName || "Sender"} />
      <div className="hama-voice-player">
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
          onLoadedMetadata={(event) => {
            if (Number.isFinite(event.currentTarget.duration)) {
              setDuration(event.currentTarget.duration);
            }
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
          aria-label={name || "Voice message"}
        />
        <div className="hama-voice-player-main">
          <button type="button" onClick={togglePlayback} aria-label={isPlaying ? "Pause voice message" : "Play voice message"}>
            {isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
          </button>
          <div className="hama-voice-waveform" aria-hidden="true">
            {waveformBars.map((height, index) => (
              <i
                key={`${height}-${index}`}
                style={{
                  height: `${height}px`,
                  opacity: index / waveformBars.length <= progress ? 1 : 0.42,
                }}
              />
            ))}
          </div>
          <span className="hama-voice-duration">{formatAudioTime(duration || currentTime)}</span>
        </div>
        <input
          className="hama-voice-progress"
          type="range"
          min="0"
          max={duration || 1}
          step="0.1"
          value={Math.min(currentTime, duration || 1)}
          onChange={seek}
          disabled={!duration}
          aria-label="Voice message progress"
        />
        {playbackError && <span className="hama-voice-error" role="status">{playbackError}</span>}
      </div>
    </div>
  );
};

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

const ChatContainer = () => {
  const {
    selectedMessage,
    setSelectedMessage,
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

  const { authUser, socket } = useAuthStore();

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
    if (!deletingMessage) return;
    const mode = requestedMode === "unsend" ? "everyone" : requestedMode;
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

  const openMessageMenu = (message, x, y) => {
    const menuWidth = 210;
    const menuHeight = 310;
    setActiveMessageMenu({
      message,
      x: Math.max(8, Math.min(x, window.innerWidth - menuWidth - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - menuHeight - 8)),
    });
  };

  const closeMessageMenu = () => setActiveMessageMenu(null);

  const startReply = (message) => {
    setReplyTarget(message);
    closeMessageMenu();
    setSelectedMessage(null);
  };

  const startForward = (message) => {
    setForwardingMessage(message);
    setForwardRecipients([]);
    setForwardSearch("");
    closeMessageMenu();
    setSelectedMessage(null);
  };

  const handlePin = async (message) => {
    closeMessageMenu();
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
      if (event.target.closest(".hama-message-action-menu")) return;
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
  }, []);

  const pinnedMessage = messages.find((message) => message.isPinned && !message.isDeleted);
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
      <ChatHeader />

      {pinnedMessage && (
        <button
          type="button"
          className="hama-pinned-banner"
          onClick={() => scrollToMessage(pinnedMessage._id)}
        >
          <span className="hama-pinned-banner-icon"><Pin size={16} /></span>
          <span className="hama-pinned-banner-copy">
            <strong>
              Pinned · {String(pinnedMessage.Sender) === String(authUser?._id)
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
              const isMyMessage =
                String(message.Sender) === String(authUser?._id);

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
                      event.preventDefault();
                      openMessageMenu(message, event.clientX, event.clientY);
                    }}
                    onClick={() => {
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
                  <div className="hama-message-bubble-wrap">
                    <div
                      className={`hama-bubble cursor-pointer transition-all ${
                        isMyMessage ? "hama-bubble--sent" : "hama-bubble--received"
                      } ${message.mediaType === "voice" ? "hama-bubble--voice" : ""} ${
                        selectedMessageId === message._id ? "ring-2 ring-violet-400" : ""
                      }`}
                    >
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
                        />
                      )}
                      {!message.isDeleted && message.mediaType === "audio" && (message.mediaUrl || message.mediaData) && (
                        <div className="hama-audio-message">
                          <audio
                            src={message.mediaUrl || message.mediaData}
                            controls
                            preload="metadata"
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
                  {!message.isOptimistic && (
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
              <button role="menuitem" onClick={() => startForward(activeMessageMenu.message)}>
                <Forward size={16} /> Forward
              </button>
              <button role="menuitem" onClick={() => void handlePin(activeMessageMenu.message)}>
                <Pin size={16} /> {activeMessageMenu.message.isPinned ? "Unpin message" : "Pin message"}
              </button>
              <button role="menuitem" onClick={() => void handleCopy(activeMessageMenu.message)}>
                <Copy size={16} /> Copy
              </button>
            </>
          )}
          <button role="menuitem" onClick={() => startDelete(activeMessageMenu.message, "delete")}>
            <Trash2 size={16} /> Delete
          </button>
          {String(activeMessageMenu.message.Sender) === String(authUser?._id) &&
            !activeMessageMenu.message.isDeleted && (
              <button
                role="menuitem"
                className="is-destructive"
                onClick={() => startDelete(activeMessageMenu.message, "unsend")}
              >
                <RotateCcw size={16} /> Unsend for everyone
              </button>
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
                : "Choose whether to remove this message just for you or for everyone."}
            </p>

            {(deleteMode === "unsend" || deleteMode === "everyone" ||
              (deleteMode === "delete" && String(deletingMessage.Sender) === String(authUser?._id))) && (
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
                >
                  Unsend for everyone
                </button>
              ) : (
                <>
                  <button type="button" onClick={() => void handleDeleteMessage("me")}>
                    Delete for me
                  </button>
                  {String(deletingMessage.Sender) === String(authUser?._id) && (
                    <button
                      type="button"
                      className="is-destructive"
                      onClick={() => void handleDeleteMessage("everyone")}
                    >
                      Delete for everyone
                    </button>
                  )}
                </>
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
