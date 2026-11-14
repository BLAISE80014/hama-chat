import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    ArrowLeft,
    Check,
    Music2,
    Pause,
    Play,
    Search,
    Sparkles,
    Upload,
    Volume2,
    X,
} from "lucide-react";
import toast from "react-hot-toast";
import { axiosInstance } from "../lib/axios";

const MAX_AUDIO_BYTES = 3 * 1024 * 1024;
const MAX_CLIP_SECONDS = 30;
const MUSIC_STYLES = [
    { id: "album", label: "Album cover" },
    { id: "compact", label: "Compact" },
    { id: "waveform", label: "Waveform" },
    { id: "minimal", label: "Minimal" },
    { id: "sticker", label: "Music sticker" },
];
const waveformBars = Array.from({ length: 44 }, (_, index) =>
    7 + Math.round((Math.sin(index * 2.21) + 1) * 13 + (index % 5) * 1.5)
);

const formatDuration = (duration) => {
    if (!Number.isFinite(duration) || duration < 0) return "--:--";
    const seconds = Math.floor(duration);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

const normalizeTrack = (track) => ({
    source: track.source,
    trackId: track.trackId,
    title: track.title || "Untitled track",
    artist: track.artist || "",
    album: track.album || "",
    artworkUrl: track.artworkUrl || "",
    url: track.url || track.previewUrl || "",
    data: track.data,
    mimeType: track.mimeType,
    name: track.name,
    duration: Number(track.duration) || 0,
    clipStart: Number(track.clipStart) || 0,
    clipEnd: Number(track.clipEnd) || Math.min(Number(track.duration) || MAX_CLIP_SECONDS, MAX_CLIP_SECONDS),
    volume: Number.isFinite(track.volume) ? track.volume : 1,
    originalVolume: Number.isFinite(track.originalVolume) ? track.originalVolume : 0.6,
    displayStyle: track.displayStyle || "compact",
    x: Number.isFinite(track.x) ? track.x : 50,
    y: Number.isFinite(track.y) ? track.y : 76,
    scale: Number.isFinite(track.scale) ? track.scale : 1,
});

const StatusMusicStudio = ({ mediaType, mediaSrc, initialTrack, onClose, onSave }) => {
    const [step, setStep] = useState(initialTrack ? "editor" : "picker");
    const [activeTab, setActiveTab] = useState("popular");
    const [search, setSearch] = useState("");
    const [tracks, setTracks] = useState([]);
    const [popularTracks, setPopularTracks] = useState([]);
    const [isLoadingPopular, setIsLoadingPopular] = useState(true);
    const [recentTracks, setRecentTracks] = useState([]);
    const [isLoading, setIsLoading] = useState(false);
    const [previewingUrl, setPreviewingUrl] = useState("");
    const [selectedTrack, setSelectedTrack] = useState(
        initialTrack ? normalizeTrack(initialTrack) : null
    );
    const [deviceTrack, setDeviceTrack] = useState(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [playbackTime, setPlaybackTime] = useState(0);
    const audioRef = useRef(null);
    const videoRef = useRef(null);
    const stageRef = useRef(null);
    const draggingRef = useRef(false);

    useEffect(() => {
        try {
            const recent = JSON.parse(localStorage.getItem("yapyap-recent-status-music") || "[]");
            if (Array.isArray(recent)) setRecentTracks(recent.slice(0, 8));
        } catch {
            setRecentTracks([]);
        }
        let isMounted = true;
        axiosInstance.get("/statuses/music/popular")
            .then(({ data }) => {
                if (isMounted) {
                    setPopularTracks(Array.isArray(data.tracks) ? data.tracks : []);
                    setIsLoadingPopular(false);
                }
            })
            .catch((error) => {
                if (isMounted) {
                    toast.error(error.response?.data?.message || "Could not load music charts");
                    setIsLoadingPopular(false);
                }
            });
        return () => {
            isMounted = false;
        };
    }, []);

    useEffect(() => {
        const query = search.trim();
        if (query.length < 2) {
            setTracks([]);
            return undefined;
        }
        let isMounted = true;
        const timer = setTimeout(async () => {
            setIsLoading(true);
            try {
                const { data } = await axiosInstance.get("/statuses/music/search", {
                    params: { q: query },
                });
                if (isMounted) setTracks(Array.isArray(data.tracks) ? data.tracks : []);
            } catch (error) {
                if (isMounted) {
                    toast.error(error.response?.data?.message || "Music search is unavailable");
                }
            } finally {
                if (isMounted) setIsLoading(false);
            }
        }, 300);
        return () => {
            isMounted = false;
            clearTimeout(timer);
        };
    }, [search]);

    useEffect(() => () => {
        const audio = audioRef.current;
        if (audio) {
            audio.pause();
            audio.removeAttribute("src");
            audio.load();
        }
        const video = videoRef.current;
        if (video) video.pause();
    }, []);

    const closeStudio = () => {
        audioRef.current?.pause();
        videoRef.current?.pause();
        setIsPlaying(false);
        onClose();
    };

    const returnToPicker = () => {
        audioRef.current?.pause();
        videoRef.current?.pause();
        setIsPlaying(false);
        setStep("picker");
    };

    const previewTrack = async (track) => {
        const audio = audioRef.current;
        const url = track.url || track.previewUrl || track.data;
        if (!audio || !url) {
            toast.error("This track preview is unavailable");
            return;
        }
        if (audio.src === url && !audio.paused) {
            audio.pause();
            setIsPlaying(false);
            return;
        }
        audio.pause();
        audio.src = url;
        audio.currentTime = 0;
        try {
            await audio.play();
            setIsPlaying(true);
            setPreviewingUrl(url);
        } catch {
            setIsPlaying(false);
            toast.error("Music preview could not start");
        }
    };

    const selectTrack = (track) => {
        const normalized = normalizeTrack({
            ...track,
            source: track.source || "apple",
            url: track.url || track.previewUrl,
            clipStart: 0,
            clipEnd: Math.min(Number(track.duration) || MAX_CLIP_SECONDS, MAX_CLIP_SECONDS),
            volume: 1,
            originalVolume: 0.6,
            displayStyle: "compact",
            x: 50,
            y: 76,
            scale: 1,
        });
        if (!normalized.url) {
            toast.error("This track does not have a playable preview");
            return;
        }
        setSelectedTrack(normalized);
        audioRef.current?.pause();
        setStep("editor");
        const audio = audioRef.current;
        if (audio) audio.pause();
        setIsPlaying(false);
    };

    const handleAudioFile = (event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        if (!file.type.startsWith("audio/")) {
            toast.error("Choose a supported audio file");
            event.target.value = "";
            return;
        }
        if (file.size > MAX_AUDIO_BYTES) {
            toast.error("Audio files must be 3 MB or smaller");
            event.target.value = "";
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result !== "string") {
                toast.error("Could not read the selected audio file");
                return;
            }
            setDeviceTrack({
                source: "device",
                title: file.name.replace(/\.[^.]+$/, "") || file.name,
                artist: "From your device",
                album: "",
                name: file.name,
                mimeType: file.type,
                data: reader.result,
                url: reader.result,
                duration: 0,
            });
        };
        reader.onerror = () => toast.error("Could not read the selected audio file");
        reader.readAsDataURL(file);
        event.target.value = "";
    };

    const chooseDeviceTrack = () => {
        if (!deviceTrack?.duration || deviceTrack.duration <= 0.1) {
            toast.error("Choose an audio file longer than 0.1 seconds");
            return;
        }
        setSelectedTrack(normalizeTrack({
            ...deviceTrack,
            clipStart: 0,
            clipEnd: Math.min(deviceTrack.duration, MAX_CLIP_SECONDS),
            volume: 1,
            originalVolume: 0.6,
            displayStyle: "compact",
            x: 50,
            y: 76,
            scale: 1,
        }));
        setStep("editor");
    };

    const updateSelected = (changes) => {
        setSelectedTrack((current) => current ? { ...current, ...changes } : current);
    };

    const startPlayback = async () => {
        const audio = audioRef.current;
        if (!audio || !selectedTrack?.url) {
            toast.error("Music preview is unavailable");
            return;
        }
        if (isPlaying) {
            audio.pause();
            if (videoRef.current) videoRef.current.pause();
            setIsPlaying(false);
            return;
        }
        audio.src = selectedTrack.url;
        audio.currentTime = selectedTrack.clipStart;
        setPlaybackTime(selectedTrack.clipStart);
        audio.volume = selectedTrack.volume;
        try {
            await audio.play();
            const video = videoRef.current;
            if (video) {
                video.currentTime = 0;
                video.volume = selectedTrack.originalVolume;
                await video.play().catch(() => {
                    toast.error("Video preview could not start");
                });
            }
            setIsPlaying(true);
        } catch {
            setIsPlaying(false);
            toast.error("Status preview could not start");
        }
    };

    const handleAudioTimeUpdate = () => {
        const audio = audioRef.current;
        if (!audio || !selectedTrack) return;
        setPlaybackTime(audio.currentTime);
        if (audio.currentTime < selectedTrack.clipEnd) return;
        audio.pause();
        audio.currentTime = selectedTrack.clipStart;
        if (videoRef.current) videoRef.current.pause();
        setIsPlaying(false);
    };

    const updatePositionFromPointer = (event) => {
        if (!draggingRef.current || !stageRef.current) return;
        const rect = stageRef.current.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        updateSelected({
            x: Math.max(4, Math.min(96, ((event.clientX - rect.left) / rect.width) * 100)),
            y: Math.max(8, Math.min(92, ((event.clientY - rect.top) / rect.height) * 100)),
        });
    };

    const saveSelection = () => {
        if (!selectedTrack) return;
        audioRef.current?.pause();
        videoRef.current?.pause();
        setIsPlaying(false);
        const normalized = normalizeTrack(selectedTrack);
        if (normalized.source === "apple") {
            const recent = [{
                source: normalized.source,
                trackId: normalized.trackId,
                title: normalized.title,
                artist: normalized.artist,
                album: normalized.album,
                artworkUrl: normalized.artworkUrl,
                previewUrl: normalized.source === "apple" ? normalized.url : "",
                duration: normalized.duration,
            },
            ...recentTracks.filter((item) =>
                String(item.trackId) !== String(normalized.trackId) || item.title !== normalized.title
            )].slice(0, 8);
            try {
                localStorage.setItem("yapyap-recent-status-music", JSON.stringify(recent));
                setRecentTracks(recent);
            } catch {
                toast.error("Could not save recently used music on this device");
            }
        }
        onSave(normalized);
        onClose();
    };

    const displayedTracks = useMemo(() => {
        if (activeTab === "recent") return recentTracks;
        if (search.trim().length >= 2) return tracks;
        return popularTracks;
    }, [activeTab, popularTracks, recentTracks, search, tracks]);

    const maxClipEnd = selectedTrack
        ? Math.min(selectedTrack.duration, selectedTrack.clipStart + MAX_CLIP_SECONDS)
        : MAX_CLIP_SECONDS;

    return (
        <div className="hama-status-music-backdrop" role="dialog" aria-modal="true" aria-label="Add music to status">
            <section className="hama-status-music-studio">
                <header className="hama-status-music-header">
                    <button
                        type="button"
                        onClick={step === "editor" ? returnToPicker : closeStudio}
                        aria-label={step === "editor" ? "Back to music selection" : "Close music selection"}
                    >
                        {step === "editor" ? <ArrowLeft size={19} /> : <X size={19} />}
                    </button>
                    <div>
                        <span className="hama-feature-eyebrow">STATUS SOUNDTRACK</span>
                        <h2>{step === "editor" ? "Edit music" : "Choose music"}</h2>
                    </div>
                    {step === "editor" && (
                        <button
                            type="button"
                            className="hama-status-music-save"
                            onClick={saveSelection}
                            aria-label="Use selected music"
                        >
                            <Check size={17} /> Use music
                        </button>
                    )}
                </header>

                {step === "picker" ? (
                    <div className="hama-status-music-picker">
                        <label className="hama-status-music-search">
                            <Search size={17} />
                            <input
                                value={search}
                                onChange={(event) => {
                                    setSearch(event.target.value);
                                    if (event.target.value.trim()) setActiveTab("popular");
                                }}
                                placeholder="Search songs, artists, or albums"
                                aria-label="Search music"
                            />
                        </label>
                        <div className="hama-status-music-tabs">
                            <button
                                type="button"
                                className={activeTab === "popular" ? "is-active" : ""}
                                onClick={() => { setActiveTab("popular"); setSearch(""); }}
                            >
                                Popular
                            </button>
                            <button
                                type="button"
                                className={activeTab === "recent" ? "is-active" : ""}
                                onClick={() => { setActiveTab("recent"); setSearch(""); }}
                            >
                                Recently used
                            </button>
                            <label className="hama-status-music-upload">
                                <Upload size={15} /> From device
                                <input
                                    type="file"
                                    accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/wave,audio/webm,audio/ogg,audio/mp4,audio/aac"
                                    onChange={handleAudioFile}
                                />
                            </label>
                        </div>
                        {deviceTrack?.data && (
                            <div className="hama-status-device-track">
                                <audio
                                    src={deviceTrack.data}
                                    preload="metadata"
                                    onLoadedMetadata={(event) => {
                                        const duration = event.currentTarget.duration;
                                        if (Number.isFinite(duration) && duration > 0) {
                                            setDeviceTrack((current) => current
                                                ? { ...current, duration }
                                                : current);
                                        }
                                    }}
                                    onError={() => toast.error("This audio file could not be previewed")}
                                />
                                <span className="hama-status-track-cover"><Music2 size={18} /></span>
                                <span className="hama-status-track-info">
                                    <strong>{deviceTrack.name}</strong>
                                    <small>
                                        {deviceTrack.duration
                                            ? `From your device · ${formatDuration(deviceTrack.duration)}`
                                            : "Reading audio duration…"}
                                    </small>
                                </span>
                                <button
                                    type="button"
                                    onClick={() => void previewTrack(deviceTrack)}
                                    aria-label={`${isPlaying && previewingUrl === deviceTrack.data ? "Pause" : "Preview"} device audio`}
                                >
                                    {isPlaying && previewingUrl === deviceTrack.data
                                        ? <Pause size={17} />
                                        : <Play size={17} />}
                                </button>
                                <button
                                    type="button"
                                    className="hama-status-track-select"
                                    onClick={chooseDeviceTrack}
                                    disabled={deviceTrack.duration <= 0.1}
                                >
                                    Select
                                </button>
                            </div>
                        )}
                        <div className="hama-status-track-list custom-scroll">
                            {isLoading && <p className="hama-status-music-empty">Searching Apple Music previews…</p>}
                            {!isLoading && displayedTracks.map((track) => {
                                const id = String(track.trackId || `${track.title}-${track.artist}`);
                                const trackUrl = track.url || track.previewUrl;
                                const isPreviewing = isPlaying && previewingUrl === trackUrl;
                                return (
                                    <div className="hama-status-track-row" key={id}>
                                        {track.artworkUrl
                                            ? <img src={track.artworkUrl} alt="" />
                                            : <span className="hama-status-track-cover"><Music2 size={18} /></span>}
                                        <span className="hama-status-track-info">
                                            <strong>{track.title}</strong>
                                            <small>{[track.artist, track.album].filter(Boolean).join(" · ")}</small>
                                        </span>
                                        <small className="hama-status-track-duration">{formatDuration(track.duration)}</small>
                                        <button
                                            type="button"
                                            onClick={() => void previewTrack({ ...track, url: trackUrl })}
                                            aria-label={`${isPreviewing ? "Pause" : "Preview"} ${track.title}`}
                                        >
                                            {isPreviewing ? <Pause size={16} /> : <Play size={16} />}
                                        </button>
                                        <button
                                            type="button"
                                            className="hama-status-track-select"
                                            onClick={() => selectTrack({ ...track, url: trackUrl })}
                                        >
                                            Select
                                        </button>
                                    </div>
                                );
                            })}
                            {!isLoading && !displayedTracks.length && (
                                <p className="hama-status-music-empty">
                                    {activeTab === "recent"
                                        ? "Songs you use will appear here."
                                        : search.trim().length < 2
                                            ? isLoadingPopular
                                                ? "Loading the current Apple Music chart…"
                                                : "No tracks with a playable preview are available."
                                            : "No tracks with a playable preview were found."}
                                </p>
                            )}
                        </div>
                        <p className="hama-status-music-attribution">
                            Catalog previews provided by Apple. Only licensed preview clips are used.
                        </p>
                    </div>
                ) : (
                    <div className="hama-status-music-editor">
                        <div
                            className="hama-status-music-stage"
                            ref={stageRef}
                            onPointerMove={updatePositionFromPointer}
                            onPointerUp={() => { draggingRef.current = false; }}
                            onPointerCancel={() => { draggingRef.current = false; }}
                        >
                            {mediaType === "video"
                                ? (
                                    <video
                                        ref={videoRef}
                                        src={mediaSrc}
                                        playsInline
                                        onLoadedMetadata={(event) => {
                                            event.currentTarget.volume = selectedTrack?.originalVolume ?? 0.6;
                                        }}
                                        onEnded={() => {
                                            audioRef.current?.pause();
                                            setIsPlaying(false);
                                        }}
                                        onError={() => toast.error("The status video preview could not load")}
                                    />
                                )
                                : <img src={mediaSrc} alt="Status preview" />}
                            <div
                                className={`hama-status-music-sticker hama-status-music-sticker--${selectedTrack?.displayStyle || "compact"}`}
                                style={{
                                    left: `${selectedTrack?.x ?? 50}%`,
                                    top: `${selectedTrack?.y ?? 76}%`,
                                    transform: `translate(-50%, -50%) scale(${selectedTrack?.scale ?? 1})`,
                                }}
                                onPointerDown={(event) => {
                                    draggingRef.current = true;
                                    event.currentTarget.setPointerCapture?.(event.pointerId);
                                }}
                            >
                                {selectedTrack?.displayStyle === "album" || selectedTrack?.displayStyle === "sticker"
                                    ? selectedTrack.artworkUrl
                                        ? <img src={selectedTrack.artworkUrl} alt="" />
                                        : <span className="hama-status-sticker-note"><Music2 size={22} /></span>
                                    : null}
                                <span className="hama-status-sticker-text">
                                    <strong>{selectedTrack?.title}</strong>
                                    {selectedTrack?.displayStyle !== "minimal" && <small>{selectedTrack?.artist}</small>}
                                    {selectedTrack?.displayStyle === "waveform" && (
                                        <span className="hama-status-sticker-wave">
                                            {waveformBars.slice(0, 18).map((height, index) => (
                                                <i key={index} style={{ height }} />
                                            ))}
                                        </span>
                                    )}
                                </span>
                            </div>
                            <button
                                type="button"
                                className="hama-status-music-play"
                                onClick={() => void startPlayback()}
                                aria-label={isPlaying ? "Pause status preview" : "Play status preview"}
                            >
                                {isPlaying ? <Pause size={18} /> : <Play size={18} />}
                            </button>
                            <audio
                                ref={audioRef}
                                preload="metadata"
                                onTimeUpdate={handleAudioTimeUpdate}
                                onEnded={() => {
                                    videoRef.current?.pause();
                                    setIsPlaying(false);
                                }}
                                onPause={() => setIsPlaying(false)}
                            />
                        </div>

                        <div className="hama-status-music-controls custom-scroll">
                            <div className="hama-status-selected-track">
                                <span className="hama-status-track-cover">
                                    {selectedTrack?.artworkUrl
                                        ? <img src={selectedTrack.artworkUrl} alt="" />
                                        : <Music2 size={18} />}
                                </span>
                                <span className="hama-status-track-info">
                                    <strong>{selectedTrack?.title}</strong>
                                    <small>{selectedTrack?.artist || selectedTrack?.name}</small>
                                </span>
                                <button type="button" onClick={returnToPicker} aria-label="Change music">
                                    Change
                                </button>
                            </div>
                            <div className="hama-status-wave-timeline" aria-label="Select music section">
                                {waveformBars.map((height, index) => {
                                    const position = (index / waveformBars.length) * (selectedTrack?.duration || 1);
                                    const active = selectedTrack &&
                                        position >= selectedTrack.clipStart &&
                                        position <= selectedTrack.clipEnd;
                                    const played = active && isPlaying && position <= playbackTime;
                                    return (
                                        <i
                                            key={index}
                                            className={played ? "is-played" : active ? "is-active" : ""}
                                            style={{ height }}
                                        />
                                    );
                                })}
                            </div>
                            <div className="hama-status-trim-controls">
                                <label>
                                    Start <strong>{formatDuration(selectedTrack?.clipStart || 0)}</strong>
                                    <input
                                        type="range"
                                        min="0"
                                        max={Math.max(0, (selectedTrack?.duration || 1) - 1)}
                                        step="0.1"
                                        value={selectedTrack?.clipStart || 0}
                                        onChange={(event) => {
                                            const clipStart = Number(event.target.value);
                                            updateSelected({
                                                clipStart,
                                                clipEnd: Math.max(
                                                    clipStart + 0.1,
                                                    Math.min(selectedTrack.duration, clipStart + MAX_CLIP_SECONDS, selectedTrack.clipEnd)
                                                ),
                                            });
                                        }}
                                    />
                                </label>
                                <label>
                                    End <strong>{formatDuration(selectedTrack?.clipEnd || 0)}</strong>
                                    <input
                                        type="range"
                                        min={(selectedTrack?.clipStart || 0) + 0.1}
                                        max={maxClipEnd}
                                        step="0.1"
                                        value={Math.min(selectedTrack?.clipEnd || 0, maxClipEnd)}
                                        onChange={(event) => updateSelected({ clipEnd: Number(event.target.value) })}
                                    />
                                </label>
                                <small>Choose up to {MAX_CLIP_SECONDS} seconds</small>
                            </div>
                            <label className="hama-status-volume-control">
                                <span><Music2 size={15} /> Music volume</span>
                                <input
                                    type="range"
                                    min="0"
                                    max="1"
                                    step="0.05"
                                    value={selectedTrack?.volume ?? 1}
                                    onChange={(event) => {
                                        const volume = Number(event.target.value);
                                        updateSelected({ volume });
                                        if (audioRef.current) audioRef.current.volume = volume;
                                    }}
                                />
                            </label>
                            {mediaType === "video" && (
                                <label className="hama-status-volume-control">
                                    <span><Volume2 size={15} /> Original video volume</span>
                                    <input
                                        type="range"
                                        min="0"
                                        max="1"
                                        step="0.05"
                                        value={selectedTrack?.originalVolume ?? 0.6}
                                        onChange={(event) => {
                                            const originalVolume = Number(event.target.value);
                                            updateSelected({ originalVolume });
                                            if (videoRef.current) videoRef.current.volume = originalVolume;
                                        }}
                                    />
                                </label>
                            )}
                            <div className="hama-status-music-style-list">
                                <span>Music display</span>
                                <div>
                                    {MUSIC_STYLES.map(({ id, label }) => (
                                        <button
                                            key={id}
                                            type="button"
                                            className={selectedTrack?.displayStyle === id ? "is-active" : ""}
                                            onClick={() => updateSelected({ displayStyle: id })}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <label className="hama-status-volume-control">
                                <span><Sparkles size={15} /> Sticker size</span>
                                <input
                                    type="range"
                                    min="0.6"
                                    max="1.6"
                                    step="0.05"
                                    value={selectedTrack?.scale ?? 1}
                                    onChange={(event) => updateSelected({ scale: Number(event.target.value) })}
                                />
                            </label>
                            <small className="hama-status-drag-hint">Drag the music sticker to position it.</small>
                        </div>
                    </div>
                )}
            </section>
            <audio
                ref={step === "picker" ? audioRef : null}
                hidden
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
            />
        </div>
    );
};

export default StatusMusicStudio;
