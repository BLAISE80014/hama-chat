import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ChevronLeft,
    ChevronRight,
    Eye,
    MessageCircle,
    MoreVertical,
    Pause,
    Play,
    Send,
    ShieldCheck,
    Trash2,
    X,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuthStore } from "../store/useAuthStore";
import { useChatStore } from "../store/useChatStore";
import { useStatusStore } from "../store/useStatusStore";

const IMAGE_DURATION_MS = 6_000;
const reactions = [
    { emoji: "❤️", label: "Love" },
    { emoji: "👍", label: "Like" },
    { emoji: "🔥", label: "Fire" },
    { emoji: "😂", label: "Laugh" },
    { emoji: "😮", label: "Surprised" },
    { emoji: "👏", label: "Clap" },
];

const formatStatusTime = (createdAt) => {
    const date = new Date(createdAt);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString([], {
        hour: "numeric",
        minute: "2-digit",
        month: "short",
        day: "numeric",
    });
};

const StatusViewer = () => {
    const authUser = useAuthStore((state) => state.authUser);
    const statusGroups = useStatusStore((state) => state.statusGroups);
    const userId = useStatusStore((state) => state.activeViewerUserId);
    const statusIndex = useStatusStore((state) => state.activeViewerStatusIndex);
    const setStatusIndex = useStatusStore((state) => state.setActiveViewerStatusIndex);
    const closeViewer = useStatusStore((state) => state.closeViewer);
    const recordView = useStatusStore((state) => state.recordView);
    const deleteStatus = useStatusStore((state) => state.deleteStatus);
    const getViewers = useStatusStore((state) => state.getViewers);
    const reactToStatus = useStatusStore((state) => state.reactToStatus);
    const sendMessageToUser = useChatStore((state) => state.sendMessageToUser);
    const [elapsedState, setElapsedState] = useState({ statusId: null, elapsed: 0 });
    const [pauseState, setPauseState] = useState(null);
    const [videoProgressState, setVideoProgressState] = useState({ statusId: null, progress: 0 });
    const [videoErrorStatusId, setVideoErrorStatusId] = useState(null);
    const [viewerListState, setViewerListState] = useState(null);
    const [isLoadingViewers, setIsLoadingViewers] = useState(false);
    const [menuState, setMenuState] = useState({ statusId: null, open: false });
    const [isClosing, setIsClosing] = useState(false);
    const groupIndex = statusGroups.findIndex((group) => String(group.user?._id) === String(userId));
    const group = groupIndex >= 0 ? statusGroups[groupIndex] : null;
    const status = group?.statuses[statusIndex];
    const statusId = status?._id;
    const paused = Boolean(statusId && pauseState?.statusId === statusId && pauseState?.paused);
    const isMenuOpen = Boolean(
        statusId !== undefined &&
        statusId !== null &&
        menuState.statusId === statusId &&
        menuState.open
    );
    const isOwner = Boolean(
        authUser?._id &&
        group?.user?._id &&
        String(authUser._id) === String(group.user._id)
    );
    const duration = IMAGE_DURATION_MS;
    const elapsed = elapsedState.statusId === statusId ? elapsedState.elapsed : 0;
    const videoProgress = videoProgressState.statusId === statusId ? videoProgressState.progress : 0;
    const progress = useMemo(() => status?.type === "video"
        ? videoProgress
        : Math.min(1, elapsed / duration), [duration, elapsed, status?.type, videoProgress]);
    const viewerList = statusId && viewerListState?.statusId === statusId
        ? viewerListState.viewers
        : null;
    const videoRef = useRef(null);
    const reportedVideoErrorRef = useRef(null);
    const advanceTimerRef = useRef(null);
    const closeTimerRef = useRef(null);
    const touchStartXRef = useRef(null);
    const updatePaused = (nextValue) => {
        setPauseState((current) => {
            const currentPaused = current?.statusId === statusId && current?.paused;
            return {
                statusId,
                paused: typeof nextValue === "function" ? nextValue(currentPaused) : nextValue,
            };
        });
    };
    const pauseCurrentVideo = useCallback(() => {
        const video = videoRef.current;
        if (video && !video.paused) video.pause();
    }, []);

    const handleClose = useCallback(() => {
        if (isClosing) return;
        pauseCurrentVideo();
        setIsClosing(true);
        closeTimerRef.current = setTimeout(() => {
            closeTimerRef.current = null;
            closeViewer();
        }, 180);
    }, [closeViewer, isClosing, pauseCurrentVideo]);

    const nextStatus = useCallback(() => {
        if (!group) return handleClose();
        if (statusIndex < group.statuses.length - 1) {
            pauseCurrentVideo();
            setStatusIndex(statusIndex + 1);
            return;
        }
        const nextGroup = statusGroups[groupIndex + 1];
        if (nextGroup) {
            pauseCurrentVideo();
            useStatusStore.getState().openViewer(nextGroup.user._id, 0);
        } else {
            handleClose();
        }
    }, [group, groupIndex, handleClose, pauseCurrentVideo, setStatusIndex, statusGroups, statusIndex]);

    const previousStatus = useCallback(() => {
        if (!group) return;
        if (statusIndex > 0) {
            pauseCurrentVideo();
            setStatusIndex(statusIndex - 1);
            return;
        }
        const previousGroup = statusGroups[groupIndex - 1];
        if (previousGroup) {
            pauseCurrentVideo();
            useStatusStore.getState().openViewer(
                previousGroup.user._id,
                previousGroup.statuses.length - 1
            );
        }
    }, [group, groupIndex, pauseCurrentVideo, setStatusIndex, statusGroups, statusIndex]);

    useEffect(() => {
        if (!statusId) {
            if (userId) closeViewer();
            return;
        }
        void recordView(statusId);
    }, [statusId, closeViewer, recordView, userId]);

    useEffect(() => {
        if (!userId || !statusId || status?.type === "video" || paused) return undefined;
        const timer = setInterval(() => {
            setElapsedState((current) => {
                const elapsedForStatus = current.statusId === statusId ? current.elapsed : 0;
                const next = elapsedForStatus + 100;
                if (next >= duration) {
                    clearInterval(timer);
                    advanceTimerRef.current = setTimeout(() => {
                        advanceTimerRef.current = null;
                        nextStatus();
                    }, 0);
                    return { statusId, elapsed: duration };
                }
                return { statusId, elapsed: next };
            });
        }, 100);
        return () => {
            clearInterval(timer);
            if (advanceTimerRef.current) {
                clearTimeout(advanceTimerRef.current);
                advanceTimerRef.current = null;
            }
        };
    }, [duration, nextStatus, paused, status?.type, statusId, userId]);

    useEffect(() => {
        if (!userId) return undefined;
        const originalOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.body.style.overflow = originalOverflow;
        };
    }, [userId]);

    useEffect(() => {
        if (!userId) return undefined;
        const onKeyDown = (event) => {
            if (event.key === "Escape") handleClose();
            if (["INPUT", "TEXTAREA"].includes(event.target?.tagName)) return;
            if (event.key === "ArrowRight") {
                event.preventDefault();
                nextStatus();
            }
            if (event.key === "ArrowLeft") {
                event.preventDefault();
                previousStatus();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [handleClose, nextStatus, previousStatus, userId]);

    useEffect(() => () => {
        if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    }, []);

    if (!userId || !status || !group) return null;

    const togglePlayback = () => {
        if (status.type === "video") {
            const video = videoRef.current;
            if (!video) return;
            if (video.paused) {
                try {
                    const playRequest = video.play();
                    if (playRequest && typeof playRequest.catch === "function") {
                        void playRequest.catch(() => {
                            toast.error("Video playback could not start");
                        });
                    }
                } catch {
                    toast.error("Video playback could not start");
                }
            } else {
                video.pause();
            }
            return;
        }
        updatePaused((current) => !current);
    };

    const loadViewers = async () => {
        setIsLoadingViewers(true);
        const viewers = await getViewers(status._id);
        setIsLoadingViewers(false);
        if (viewers) setViewerListState({ statusId: status._id, viewers });
    };

    const removeCurrentStatus = async () => {
        setMenuState({ statusId, open: false });
        pauseCurrentVideo();
        if (!await deleteStatus(status._id)) return;
        if (group.statuses.length > 1) {
            setStatusIndex(Math.max(0, statusIndex - 1));
        } else {
            closeViewer();
        }
    };

    const handleReaction = async (emoji) => {
        const nextReaction = status.myReaction === emoji ? null : emoji;
        await reactToStatus(status._id, nextReaction);
    };

    const handleTouchStart = (event) => {
        touchStartXRef.current = event.changedTouches[0]?.clientX ?? null;
    };

    const handleTouchEnd = (event) => {
        const endX = event.changedTouches[0]?.clientX;
        if (touchStartXRef.current == null || endX == null) return;
        const distance = endX - touchStartXRef.current;
        if (Math.abs(distance) > 65) {
            if (distance < 0) nextStatus();
            else previousStatus();
        }
        touchStartXRef.current = null;
    };

    const privacyLabel = isOwner
        ? status.visibility === "only"
            ? "Selected contacts"
            : status.visibility === "except"
                ? "Contacts except"
                : "My contacts"
        : "Shared with you";

    return (
        <div
            className={isClosing ? "hama-status-viewer-backdrop is-closing" : "hama-status-viewer-backdrop"}
            role="dialog"
            aria-modal="true"
            aria-label={`${group.user.fullName}'s status`}
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) handleClose();
            }}
        >
            {status.type === "image" && (
                <img
                    className="hama-status-backdrop-media"
                    src={status.mediaUrl}
                    alt=""
                    aria-hidden="true"
                />
            )}
            <div className="hama-status-backdrop-scrim" />
            <section
                className={`hama-status-viewer ${isClosing ? "is-closing" : ""}`}
            >
                <div className="hama-status-progress" aria-label="Status progress">
                    {group.statuses.map((item, index) => (
                        <span key={item._id}>
                            <i style={{
                                width: index < statusIndex ? "100%" : index === statusIndex ? `${progress * 100}%` : "0%",
                            }} />
                        </span>
                    ))}
                </div>

                <header className="hama-status-viewer-header">
                    <img src={group.user.profilepic || "/avatar.jpg"} alt="" />
                    <div className="hama-status-author">
                        <strong>{group.user.fullName}</strong>
                        <span>
                            <time dateTime={status.createdAt}>{formatStatusTime(status.createdAt)}</time>
                            <span className="hama-status-privacy" title={privacyLabel}>
                                <ShieldCheck size={13} />
                                {privacyLabel}
                            </span>
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={togglePlayback}
                        aria-label={paused ? "Resume status" : "Pause status"}
                        title={paused ? "Resume" : "Pause"}
                    >
                        {paused ? <Play size={18} /> : <Pause size={18} />}
                    </button>
                    <div className="hama-status-menu-wrap">
                        <button
                            type="button"
                            onClick={() => setMenuState({ statusId, open: !isMenuOpen })}
                            aria-label="More status options"
                            aria-expanded={isMenuOpen}
                        >
                            <MoreVertical size={20} />
                        </button>
                        {isMenuOpen && (
                            <div className="hama-status-menu">
                                <strong>{status.type === "text" ? "Text status" : `${status.type} status`}</strong>
                                <span>Posted {formatStatusTime(status.createdAt)}</span>
                                {isOwner && (
                                    <button type="button" onClick={removeCurrentStatus}>
                                        <Trash2 size={15} /> Delete status
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                    <button type="button" onClick={handleClose} aria-label="Close status viewer">
                        <X size={21} />
                    </button>
                </header>

                <main
                    className="hama-status-stage"
                    onTouchStart={handleTouchStart}
                    onTouchEnd={handleTouchEnd}
                >
                    <button
                        className="hama-status-nav hama-status-nav--previous"
                        type="button"
                        onClick={previousStatus}
                        aria-label="Previous status"
                    >
                        <ChevronLeft size={29} />
                    </button>
                    <div
                        key={status._id}
                        className={`hama-status-content ${status.type === "text" ? `hama-status-card--${status.background}` : ""}`}
                    >
                        {status.type === "text" ? (
                            <p>{status.text}</p>
                        ) : status.type === "image" ? (
                            <img src={status.mediaUrl} alt={status.text || "Photo status"} />
                        ) : (
                            <video
                                ref={videoRef}
                                src={status.mediaUrl}
                                controls
                                autoPlay
                                playsInline
                                onLoadedMetadata={(event) => {
                                    setVideoErrorStatusId(null);
                                    reportedVideoErrorRef.current = null;
                                    const video = event.currentTarget;
                                    setVideoProgressState({
                                        statusId: status._id,
                                        progress: Number.isFinite(video.duration) && video.duration > 0
                                            ? Math.min(1, video.currentTime / video.duration)
                                            : 0,
                                    });
                                }}
                                onError={() => {
                                    setVideoErrorStatusId(status._id);
                                    updatePaused(true);
                                    if (reportedVideoErrorRef.current !== status._id) {
                                        reportedVideoErrorRef.current = status._id;
                                        toast.error("This status video could not be loaded");
                                    }
                                }}
                                onPlay={() => updatePaused(false)}
                                onPause={() => updatePaused(true)}
                                onTimeUpdate={(event) => {
                                    const video = event.currentTarget;
                                    setVideoProgressState({
                                        statusId: status._id,
                                        progress: Number.isFinite(video.duration) && video.duration > 0
                                            ? Math.min(1, video.currentTime / video.duration)
                                            : 0,
                                    });
                                }}
                                onEnded={() => {
                                    setVideoProgressState({ statusId: status._id, progress: 1 });
                                    nextStatus();
                                }}
                            />
                        )}
                        {status.type === "video" && videoErrorStatusId === status._id && (
                            <p className="hama-status-video-error" role="status">
                                This video is unavailable. You can continue to the next status.
                            </p>
                        )}
                        {status.type !== "text" && status.text && (
                            <p className="hama-status-caption">{status.text}</p>
                        )}
                    </div>
                    <button
                        className="hama-status-nav hama-status-nav--next"
                        type="button"
                        onClick={nextStatus}
                        aria-label="Next status"
                    >
                        <ChevronRight size={29} />
                    </button>
                </main>

                <footer className="hama-status-viewer-footer">
                    <div className="hama-status-footer-top">
                        {!isOwner && (
                            <div className="hama-status-reactions" aria-label="React to status">
                                {reactions.map(({ emoji, label }) => {
                                    const count = status.reactionCounts?.[emoji] || 0;
                                    const selected = status.myReaction === emoji;
                                    return (
                                        <button
                                            key={emoji}
                                            type="button"
                                            className={selected ? "is-selected" : ""}
                                            onClick={() => handleReaction(emoji)}
                                            aria-label={`${label}${count ? `, ${count} reactions` : ""}`}
                                            aria-pressed={selected}
                                            title={label}
                                        >
                                            <span>{emoji}</span>
                                            {count > 0 && <small>{count}</small>}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                    <div className="hama-status-footer-bottom">
                        <div className="hama-status-view-count">
                            <Eye size={18} />
                            <span>{status.viewerCount || 0} views</span>
                            {isOwner && (
                                <button type="button" onClick={loadViewers} aria-label="Show status viewers">
                                    {isLoadingViewers ? "Loading" : "Details"}
                                </button>
                            )}
                        </div>
                        {viewerList && isOwner && (
                            <div className="hama-status-viewer-list">
                                {viewerList.length
                                    ? viewerList.map((viewer) => (
                                        <span key={viewer._id}>
                                            <img src={viewer.profilepic || "/avatar.jpg"} alt="" />
                                            <strong>{viewer.fullName}</strong>
                                            <time>{formatStatusTime(viewer.viewedAt)}</time>
                                        </span>
                                    ))
                                    : "No views yet"}
                            </div>
                        )}
                        {!isOwner && (
                            <StatusReplyForm
                                key={status._id}
                                recipient={group.user}
                                sendMessageToUser={sendMessageToUser}
                            />
                        )}
                    </div>
                </footer>
            </section>
        </div>
    );
};

const StatusReplyForm = ({ recipient, sendMessageToUser }) => {
    const [replyText, setReplyText] = useState("");
    const [isSending, setIsSending] = useState(false);

    const sendReply = async (event) => {
        event.preventDefault();
        const text = replyText.trim();
        if (!text || isSending) return;
        setIsSending(true);
        const sent = await sendMessageToUser(recipient, { text });
        setIsSending(false);
        if (sent) {
            setReplyText("");
            toast.success("Reply sent");
        }
    };

    return (
        <form className="hama-status-reply" onSubmit={sendReply}>
            <MessageCircle size={21} aria-hidden="true" />
            <input
                value={replyText}
                onChange={(event) => setReplyText(event.target.value)}
                placeholder={`Reply to ${recipient.fullName || "this person"}...`}
                maxLength={2000}
                aria-label={`Reply to ${recipient.fullName || "this person"}`}
            />
            <button type="submit" disabled={!replyText.trim() || isSending} aria-label="Send status reply">
                <Send size={18} />
            </button>
        </form>
    );
};

export default StatusViewer;
