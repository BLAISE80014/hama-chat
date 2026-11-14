import React, { useEffect, useRef, useState } from "react";
import { CirclePlus, Image, MessageCircle, Music2, Plus, Sparkles, Type, Video } from "lucide-react";
import toast from "react-hot-toast";
import StatusAvatar from "./StatusAvatar";
import { useAuthStore } from "../store/useAuthStore";
import { useChatStore } from "../store/useChatStore";
import { useStatusStore } from "../store/useStatusStore";
import StatusMusicStudio from "./StatusMusicStudio";

const MAX_STATUS_MEDIA_BYTES = 3 * 1024 * 1024;
const statusBackgrounds = ["violet", "plum", "rose", "indigo", "midnight"];
const allowedStatusMimeTypes = new Set([
    "image/jpeg", "image/png", "image/gif", "image/webp",
    "video/mp4", "video/webm", "video/quicktime",
]);
const overlayColors = ["white", "yellow", "pink", "lavender", "black"];
const overlayFonts = ["sans", "serif", "rounded"];
const statusEmojis = ["😀", "❤️", "🔥", "🎉", "✨", "🥹", "👏", "🌸"];

const StatusComposer = ({ onClose }) => {
    const contacts = useChatStore((state) => state.allcontacts);
    const getAllContacts = useChatStore((state) => state.getAllContacts);
    const createStatus = useStatusStore((state) => state.createStatus);
    const [type, setType] = useState("text");
    const [text, setText] = useState("");
    const [background, setBackground] = useState("violet");
    const [file, setFile] = useState(null);
    const [fileData, setFileData] = useState("");
    const [visibility, setVisibility] = useState("contacts");
    const [excludedUsers, setExcludedUsers] = useState([]);
    const [allowedUsers, setAllowedUsers] = useState([]);
    const [isPosting, setIsPosting] = useState(false);
    const [music, setMusic] = useState(null);
    const [isMusicStudioOpen, setIsMusicStudioOpen] = useState(false);
    const [isPreviewing, setIsPreviewing] = useState(false);
    const [overlayText, setOverlayText] = useState("");
    const [overlayColor, setOverlayColor] = useState("white");
    const [overlayFont, setOverlayFont] = useState("sans");
    const [overlayX, setOverlayX] = useState(50);
    const [overlayY, setOverlayY] = useState(24);
    const [overlayScale, setOverlayScale] = useState(1);
    const [emojiSticker, setEmojiSticker] = useState("");
    const [emojiX, setEmojiX] = useState(50);
    const [emojiY, setEmojiY] = useState(50);
    const [emojiScale, setEmojiScale] = useState(1);
    const fileRef = useRef(null);

    useEffect(() => {
        if (!contacts.length) void getAllContacts();
    }, [contacts.length, getAllContacts]);

    const selectType = (nextType) => {
        setType(nextType);
        setFile(null);
        setFileData("");
        setMusic(null);
        if (fileRef.current) fileRef.current.value = "";
    };

    const handleFile = (event) => {
        const selected = event.target.files?.[0];
        if (!selected) return;
        const isImage = selected.type.startsWith("image/");
        const isVideo = selected.type.startsWith("video/");
        if (!allowedStatusMimeTypes.has(selected.type) || (type === "image" && !isImage) || (type === "video" && !isVideo)) {
            toast.error(type === "image" ? "Choose a supported photo" : "Choose a supported video");
            event.target.value = "";
            return;
        }
        if (selected.size > MAX_STATUS_MEDIA_BYTES) {
            toast.error("Status media must be 3 MB or smaller");
            event.target.value = "";
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result !== "string") {
                toast.error("Could not read the selected file");
                return;
            }
            setFile(selected);
            setFileData(reader.result);
        };
        reader.onerror = () => toast.error("Could not read the selected file");
        reader.readAsDataURL(selected);
    };

    const togglePrivacyUser = (userId) => {
        const setter = visibility === "except" ? setExcludedUsers : setAllowedUsers;
        setter((current) => current.includes(userId)
            ? current.filter((id) => id !== userId)
            : [...current, userId]);
    };

    const submit = async (event) => {
        event?.preventDefault();
        if (type === "text" && !text.trim()) {
            toast.error("Write something for your status");
            return;
        }
        if (type !== "text" && !fileData) {
            toast.error("Choose a photo or video first");
            return;
        }

        setIsPosting(true);
        const status = await createStatus({
            type,
            text: text.trim(),
            background,
            mediaData: fileData || undefined,
            mediaType: type === "text" ? undefined : type,
            mediaMimeType: file?.type,
            mediaName: file?.name,
            music: music ? {
                source: music.source,
                trackId: music.trackId,
                clipStart: music.clipStart,
                clipEnd: music.clipEnd,
                volume: music.volume,
                originalVolume: music.originalVolume,
                displayStyle: music.displayStyle,
                x: music.x,
                y: music.y,
                scale: music.scale,
            } : undefined,
            musicData: music?.source === "device" ? music.data : undefined,
            musicMimeType: music?.source === "device" ? music.mimeType : undefined,
            musicName: music?.source === "device" ? music.name : undefined,
            textOverlay: overlayText.trim() ? {
                text: overlayText.trim(),
                color: overlayColor,
                font: overlayFont,
                x: overlayX,
                y: overlayY,
                scale: overlayScale,
            } : undefined,
            emojiSticker: emojiSticker ? {
                emoji: emojiSticker,
                x: emojiX,
                y: emojiY,
                scale: emojiScale,
            } : undefined,
            visibility,
            excludedUsers: visibility === "except" ? excludedUsers : [],
            allowedUsers: visibility === "only" ? allowedUsers : [],
        });
        setIsPosting(false);
        if (status) onClose();
    };

    const privacyList = visibility === "except" ? excludedUsers : allowedUsers;

    return (
        <div className="hama-feature-modal-backdrop" onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
        }}>
            <form className="hama-status-composer" onSubmit={submit} role="dialog" aria-modal="true" aria-label="Create status">
                <header>
                    <div>
                        <span className="hama-feature-eyebrow">SHARE A MOMENT</span>
                        <h2>{isPreviewing ? "Preview status" : "Create status"}</h2>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close status creator">×</button>
                </header>

                {isPreviewing ? (
                    <StatusFinalPreview
                        type={type}
                        text={text}
                        background={background}
                        mediaSrc={fileData}
                        music={music}
                        overlay={{
                            text: overlayText,
                            color: overlayColor,
                            font: overlayFont,
                            x: overlayX,
                            y: overlayY,
                            scale: overlayScale,
                        }}
                        emoji={{ emoji: emojiSticker, x: emojiX, y: emojiY, scale: emojiScale }}
                        isPosting={isPosting}
                        onBack={() => setIsPreviewing(false)}
                        onPublish={submit}
                    />
                ) : (
                    <>
                <div className="hama-status-type-tabs" role="tablist" aria-label="Status type">
                    <button type="button" className={type === "text" ? "is-active" : ""} onClick={() => selectType("text")}>
                        <Type size={17} /> Text
                    </button>
                    <button type="button" className={type === "image" ? "is-active" : ""} onClick={() => selectType("image")}>
                        <Image size={17} /> Photo
                    </button>
                    <button type="button" className={type === "video" ? "is-active" : ""} onClick={() => selectType("video")}>
                        <Video size={17} /> Video
                    </button>
                </div>

                {type === "text" ? (
                    <>
                        <div className={`hama-status-text-preview hama-status-card--${background}`}>
                            <textarea
                                value={text}
                                onChange={(event) => setText(event.target.value.slice(0, 700))}
                                placeholder="What's on your mind?"
                                maxLength={700}
                                aria-label="Status text"
                            />
                            <span>{text.length}/700</span>
                        </div>
                        <div className="hama-status-backgrounds" aria-label="Text background">
                            {statusBackgrounds.map((color) => (
                                <button
                                    key={color}
                                    type="button"
                                    aria-label={`${color} background`}
                                    aria-pressed={background === color}
                                    className={`hama-status-color hama-status-card--${color} ${background === color ? "is-selected" : ""}`}
                                    onClick={() => setBackground(color)}
                                />
                            ))}
                        </div>
                    </>
                ) : (
                    <div className="hama-status-file-picker">
                        {fileData ? (
                            type === "image"
                                ? <img src={fileData} alt="Status preview" />
                                : <video src={fileData} controls playsInline aria-label="Video status preview" />
                        ) : (
                            <div>
                                {type === "image" ? <Image size={30} /> : <Video size={30} />}
                                <span>Select a {type === "image" ? "photo" : "video"} up to 3 MB</span>
                            </div>
                        )}
                        <input
                            ref={fileRef}
                            type="file"
                            accept={type === "image" ? "image/jpeg,image/png,image/gif,image/webp" : "video/mp4,video/webm,video/quicktime"}
                            onChange={handleFile}
                            style={fileData ? { pointerEvents: "none" } : undefined}
                        />
                        {fileData && (
                            <button
                                type="button"
                                className="hama-status-change-media"
                                onClick={() => fileRef.current?.click()}
                            >
                                Change media
                            </button>
                        )}
                    </div>
                )}

                {type !== "text" && (
                    <>
                        <input
                            className="hama-status-caption"
                            value={text}
                            onChange={(event) => setText(event.target.value.slice(0, 700))}
                            placeholder="Add a caption (optional)"
                            maxLength={700}
                            aria-label="Status caption"
                        />
                        <div className="hama-status-editor-tools">
                            <div className="hama-status-editor-tool-row">
                                <label>
                                    <span>Text sticker</span>
                                    <input
                                        value={overlayText}
                                        onChange={(event) => setOverlayText(event.target.value.slice(0, 200))}
                                        placeholder="Add text to your photo or video"
                                        maxLength={200}
                                    />
                                </label>
                                <label>
                                    <span>Color</span>
                                    <select value={overlayColor} onChange={(event) => setOverlayColor(event.target.value)}>
                                        {overlayColors.map((color) => (
                                            <option key={color} value={color}>{color}</option>
                                        ))}
                                    </select>
                                </label>
                                <label>
                                    <span>Font</span>
                                    <select value={overlayFont} onChange={(event) => setOverlayFont(event.target.value)}>
                                        {overlayFonts.map((font) => (
                                            <option key={font} value={font}>{font}</option>
                                        ))}
                                    </select>
                                </label>
                            </div>
                            {overlayText.trim() && (
                                <div className="hama-status-position-tools">
                                    <label>Text horizontal position <input type="range" min="5" max="95" value={overlayX} onChange={(event) => setOverlayX(Number(event.target.value))} /></label>
                                    <label>Text vertical position <input type="range" min="5" max="95" value={overlayY} onChange={(event) => setOverlayY(Number(event.target.value))} /></label>
                                    <label>Text size <input type="range" min="0.7" max="1.6" step="0.05" value={overlayScale} onChange={(event) => setOverlayScale(Number(event.target.value))} /></label>
                                </div>
                            )}
                            <div className="hama-status-editor-tool-row">
                                <label>
                                    <span><Sparkles size={14} /> Emoji sticker</span>
                                    <select value={emojiSticker} onChange={(event) => setEmojiSticker(event.target.value)}>
                                        <option value="">None</option>
                                        {statusEmojis.map((emoji) => (
                                            <option key={emoji} value={emoji}>{emoji}</option>
                                        ))}
                                    </select>
                                </label>
                                {emojiSticker && (
                                    <>
                                        <label>
                                            <span>Sticker horizontal position</span>
                                            <input type="range" min="5" max="95" value={emojiX} onChange={(event) => setEmojiX(Number(event.target.value))} />
                                        </label>
                                        <label>
                                            <span>Sticker vertical position</span>
                                            <input type="range" min="5" max="95" value={emojiY} onChange={(event) => setEmojiY(Number(event.target.value))} />
                                        </label>
                                        <label>
                                            <span>Sticker size</span>
                                            <input type="range" min="0.7" max="2" step="0.05" value={emojiScale} onChange={(event) => setEmojiScale(Number(event.target.value))} />
                                        </label>
                                    </>
                                )}
                            </div>
                        </div>
                        {fileData && (
                            <button
                                type="button"
                                className="hama-status-add-music"
                                onClick={() => setIsMusicStudioOpen(true)}
                            >
                                <Music2 size={17} />
                                {music ? `Edit music · ${music.title}` : "Add music"}
                            </button>
                        )}
                    </>
                )}

                <label className="hama-status-privacy-select">
                    Status visibility
                    <select value={visibility} onChange={(event) => setVisibility(event.target.value)}>
                        <option value="contacts">My Contacts</option>
                        <option value="except">My Contacts Except...</option>
                        <option value="only">Only Share With...</option>
                    </select>
                </label>
                {visibility !== "contacts" && (
                    <div className="hama-status-privacy-list custom-scroll">
                        {contacts.map((contact) => {
                            const id = String(contact._id);
                            return (
                                <label key={id}>
                                    <input
                                        type="checkbox"
                                        checked={privacyList.includes(id)}
                                        onChange={() => togglePrivacyUser(id)}
                                    />
                                    <span>{contact.fullName}</span>
                                </label>
                            );
                        })}
                        {!contacts.length && <span>No contacts available.</span>}
                    </div>
                )}

                <footer>
                    <small>Statuses disappear after 24 hours.</small>
                    <button
                        type="button"
                        className="hama-status-preview-button"
                        onClick={() => setIsPreviewing(true)}
                        disabled={type === "text" ? !text.trim() : !fileData}
                    >
                        Preview
                    </button>
                    <button type="submit" disabled={isPosting}>
                        <CirclePlus size={17} /> {isPosting ? "Posting..." : "Post status"}
                    </button>
                </footer>
                    </>
                )}
            </form>
            {isMusicStudioOpen && fileData && (
                <StatusMusicStudio
                    mediaType={type}
                    mediaSrc={fileData}
                    initialTrack={music}
                    onClose={() => setIsMusicStudioOpen(false)}
                    onSave={setMusic}
                />
            )}
        </div>
    );
};

const StatusFinalPreview = ({
    type,
    text,
    background,
    mediaSrc,
    music,
    overlay,
    emoji,
    isPosting,
    onBack,
    onPublish,
}) => {
    const audioRef = useRef(null);
    const videoRef = useRef(null);
    const [isPlaying, setIsPlaying] = useState(false);

    useEffect(() => () => {
        audioRef.current?.pause();
        videoRef.current?.pause();
    }, []);

    const togglePlayback = async () => {
        const audio = audioRef.current;
        const video = videoRef.current;
        if (!music && !video) return;
        if (isPlaying) {
            audio?.pause();
            video?.pause();
            setIsPlaying(false);
            return;
        }
        try {
            if (music && audio) {
                audio.src = music.url;
                audio.currentTime = music.clipStart || 0;
                audio.volume = music.volume ?? 1;
                await audio.play();
            }
            if (video) {
                video.volume = music?.originalVolume ?? 1;
                await video.play().catch(() => {});
            }
            setIsPlaying(true);
        } catch {
            toast.error("Status preview could not start");
            setIsPlaying(false);
        }
    };

    const stopAtClipEnd = () => {
        const audio = audioRef.current;
        if (!audio || !music || audio.currentTime < music.clipEnd) return;
        audio.pause();
        audio.currentTime = music.clipStart || 0;
        videoRef.current?.pause();
        setIsPlaying(false);
    };

    return (
        <div className="hama-status-final-preview">
            <div className="hama-status-final-stage">
                {type === "text"
                    ? <div className={`hama-status-final-text hama-status-card--${background}`}>{text}</div>
                    : type === "image"
                        ? <img src={mediaSrc} alt="Status preview" />
                        : (
                            <video
                                ref={videoRef}
                                src={mediaSrc}
                                controls
                                playsInline
                                onLoadedMetadata={(event) => {
                                    if (music) event.currentTarget.volume = music.originalVolume ?? 0.6;
                                }}
                            />
                        )}
                {type !== "text" && overlay?.text && (
                    <span
                        className={`hama-status-preview-overlay hama-status-preview-overlay--${overlay.color} hama-status-preview-font--${overlay.font}`}
                        style={{
                            left: `${overlay.x}%`,
                            top: `${overlay.y}%`,
                            transform: `translate(-50%, -50%) scale(${overlay.scale})`,
                        }}
                    >
                        {overlay.text}
                    </span>
                )}
                {type !== "text" && emoji?.emoji && (
                    <span
                        className="hama-status-preview-emoji"
                        style={{
                            left: `${emoji.x}%`,
                            top: `${emoji.y}%`,
                            transform: `translate(-50%, -50%) scale(${emoji.scale})`,
                        }}
                    >
                        {emoji.emoji}
                    </span>
                )}
                {music && (
                    <div
                        className={`hama-status-preview-music hama-status-preview-music--${music.displayStyle}`}
                        style={{
                            left: `${music.x}%`,
                            top: `${music.y}%`,
                            transform: `translate(-50%, -50%) scale(${music.scale})`,
                        }}
                    >
                        {["album", "sticker"].includes(music.displayStyle) && music.artworkUrl && (
                            <img src={music.artworkUrl} alt="" />
                        )}
                        <span>
                            <strong>{music.title}</strong>
                            {music.displayStyle !== "minimal" && <small>{music.artist}</small>}
                        </span>
                    </div>
                )}
                {music && <audio ref={audioRef} onTimeUpdate={stopAtClipEnd} onEnded={() => setIsPlaying(false)} />}
            </div>
            <div className="hama-status-final-controls">
                <p>
                    {music
                        ? `${music.title}${music.artist ? ` · ${music.artist}` : ""}`
                        : "Review your status before publishing"}
                </p>
                {music && (
                    <button type="button" className="hama-status-final-play" onClick={() => void togglePlayback()}>
                        {isPlaying ? <Pause size={16} /> : <Play size={16} />}
                        {isPlaying ? "Pause preview" : "Play preview"}
                    </button>
                )}
                <div>
                    <button type="button" className="hama-status-preview-button" onClick={onBack}>
                        Back to edit
                    </button>
                    <button type="button" onClick={() => void onPublish()} disabled={isPosting}>
                        <CirclePlus size={16} /> {isPosting ? "Publishing..." : "Publish status"}
                    </button>
                </div>
            </div>
        </div>
    );
};

const StatusPage = () => {
    const authUser = useAuthStore((state) => state.authUser);
    const statusGroups = useStatusStore((state) => state.statusGroups);
    const isLoadingStatuses = useStatusStore((state) => state.isLoadingStatuses);
    const loadStatuses = useStatusStore((state) => state.loadStatuses);
    const openViewer = useStatusStore((state) => state.openViewer);
    const [isComposerOpen, setIsComposerOpen] = useState(false);

    useEffect(() => {
        void loadStatuses();
    }, [loadStatuses]);

    const groupsByUser = [...statusGroups].sort((a, b) => {
        const aIsOwn = String(a.user?._id) === String(authUser?._id);
        const bIsOwn = String(b.user?._id) === String(authUser?._id);
        return Number(bIsOwn) - Number(aIsOwn);
    });
    const ownStatusGroup = groupsByUser.find(
        (group) => String(group.user?._id) === String(authUser?._id)
    );

    return (
        <section className="hama-feature-page hama-status-page">
            <header className="hama-feature-header">
                <div>
                    <span className="hama-feature-eyebrow">SHARE MOMENTS</span>
                    <h1>Status</h1>
                    <p>Photos, videos, and thoughts that disappear after 24 hours.</p>
                </div>
                <button type="button" className="hama-feature-primary" onClick={() => setIsComposerOpen(true)}>
                    <Plus size={19} /> Add status
                </button>
            </header>

            <div className="hama-status-list custom-scroll">
                <button
                    type="button"
                    className="hama-status-own-row"
                    onClick={() => ownStatusGroup ? openViewer(authUser._id) : setIsComposerOpen(true)}
                >
                    <span className="hama-status-add-avatar">
                        <img src={authUser?.profilepic || "/avatar.jpg"} alt="" />
                        <i><Plus size={14} /></i>
                    </span>
                    <span>
                        <strong>My status</strong>
                        <small>{ownStatusGroup
                            ? "Tap to view your active updates"
                            : "Share a photo, video, or text update"}</small>
                    </span>
                </button>

                {groupsByUser
                    .filter((group) => String(group.user?._id) !== String(authUser?._id))
                    .map((group) => {
                        const latest = group.statuses.at(-1);
                        return (
                            <div className="hama-status-contact-row" key={group.user._id}>
                                <StatusAvatar user={group.user} className="hama-status-list-avatar" />
                                <button type="button" onClick={() => openViewer(group.user._id)}>
                                    <strong>{group.user.fullName}</strong>
                                    <small>
                                        {group.statuses.length > 1 ? `${group.statuses.length} updates · ` : ""}
                                        {new Date(latest.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                                    </small>
                                </button>
                            </div>
                        );
                    })}

                {isLoadingStatuses && <div className="hama-feature-loading">Loading statuses...</div>}
                {!isLoadingStatuses && !groupsByUser.length && (
                    <div className="hama-status-empty">
                        <MessageCircle size={29} />
                        <strong>No active statuses</strong>
                        <span>Post an update or check back when your contacts share a moment.</span>
                    </div>
                )}
            </div>

            {isComposerOpen && <StatusComposer onClose={() => setIsComposerOpen(false)} />}
        </section>
    );
};

export default StatusPage;
