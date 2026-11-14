import React, { useEffect, useRef, useState } from "react";
import { Pause, Play, Send, Trash2 } from "lucide-react";
import {
    VOICE_WAVEFORM_BARS,
    registerVoiceAudioPlayback,
    releaseVoiceAudioPlayback,
} from "../lib/voicePlayback";

const formatAudioTime = (seconds) => {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const minutes = Math.floor(seconds / 60);
    return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
};

const VoiceMessagePlayer = ({
    src,
    name,
    duration: initialDuration,
    avatar,
    senderName,
    onAvatarClick,
    isOutgoing,
    isPreview = false,
    isSending = false,
    onDiscard,
    onSend,
}) => {
    const audioRef = useRef(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(Number(initialDuration) || 0);
    const [playbackRate, setPlaybackRate] = useState(1);
    const [playbackError, setPlaybackError] = useState("");
    const totalDuration = duration || Number(initialDuration) || 0;
    const progress = totalDuration > 0 ? Math.min(currentTime / totalDuration, 1) : 0;

    useEffect(() => {
        const audio = audioRef.current;
        return () => {
            if (!audio) return;
            releaseVoiceAudioPlayback(audio);
            audio.pause();
        };
    }, []);

    const togglePlayback = async () => {
        const audio = audioRef.current;
        if (!audio || !src) return;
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

    const seekTo = (seconds) => {
        const audio = audioRef.current;
        const seekDuration = Number.isFinite(audio?.duration) && audio.duration > 0
            ? audio.duration
            : totalDuration;
        if (!audio || !Number.isFinite(seekDuration) || seekDuration <= 0) return;
        const nextTime = Math.max(0, Math.min(seekDuration, seconds));
        audio.currentTime = nextTime;
        setCurrentTime(nextTime);
    };

    const seekFromWaveform = (event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        if (!bounds.width) return;
        const ratio = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
        seekTo(ratio * totalDuration);
    };

    const changePlaybackRate = () => {
        const rates = [1, 1.5, 2];
        const nextRate = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
        setPlaybackRate(nextRate);
        if (audioRef.current) audioRef.current.playbackRate = nextRate;
    };

    const handleWaveformKeyDown = (event) => {
        if (event.key === "ArrowRight") {
            event.preventDefault();
            seekTo(currentTime + 2);
        } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            seekTo(currentTime - 2);
        } else if (event.key === "Home") {
            event.preventDefault();
            seekTo(0);
        } else if (event.key === "End") {
            event.preventDefault();
            seekTo(totalDuration);
        }
    };

    return (
        <div className={`hama-voice-message ${isOutgoing ? "is-outgoing" : ""} ${isPreview ? "is-preview" : ""}`}>
            {onAvatarClick ? (
                <button
                    type="button"
                    className="hama-voice-avatar-trigger"
                    onClick={onAvatarClick}
                    aria-label={`View ${senderName || "sender"}'s profile`}
                    title={`View ${senderName || "sender"}'s profile`}
                >
                    <img className="hama-voice-avatar" src={avatar || "/avatar.jpg"} alt="" />
                </button>
            ) : (
                <img className="hama-voice-avatar" src={avatar || "/avatar.jpg"} alt={senderName || "Sender"} />
            )}
            <div className="hama-voice-player">
                <audio
                    ref={audioRef}
                    src={src || undefined}
                    preload="metadata"
                    onTimeUpdate={(event) => {
                        const time = event.currentTarget.currentTime;
                        if (Number.isFinite(time)) setCurrentTime(time);
                    }}
                    onLoadedMetadata={(event) => {
                        const mediaDuration = event.currentTarget.duration;
                        if (Number.isFinite(mediaDuration) && mediaDuration > 0) {
                            setDuration(mediaDuration);
                        }
                    }}
                    onPlay={(event) => {
                        registerVoiceAudioPlayback(event.currentTarget);
                        setIsPlaying(true);
                    }}
                    onPause={(event) => {
                        releaseVoiceAudioPlayback(event.currentTarget);
                        setIsPlaying(false);
                    }}
                    onEnded={(event) => {
                        releaseVoiceAudioPlayback(event.currentTarget);
                        setIsPlaying(false);
                        setCurrentTime(totalDuration);
                    }}
                    onError={(event) => {
                        releaseVoiceAudioPlayback(event.currentTarget);
                        setIsPlaying(false);
                        setPlaybackError("This voice message is unavailable.");
                    }}
                    aria-label={name || "Voice message"}
                />
                <div className="hama-voice-player-main">
                    <button
                        type="button"
                        onClick={() => void togglePlayback()}
                        disabled={!src}
                        aria-label={isPlaying ? "Pause voice message" : "Play voice message"}
                    >
                        {isPlaying ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
                    </button>
                    <div
                        className="hama-voice-waveform"
                        role="slider"
                        tabIndex={totalDuration > 0 ? 0 : -1}
                        aria-label="Voice message position"
                        aria-valuemin={0}
                        aria-valuemax={totalDuration}
                        aria-valuenow={Math.min(currentTime, totalDuration)}
                        aria-valuetext={`${formatAudioTime(currentTime)} of ${formatAudioTime(totalDuration)}`}
                        onClick={seekFromWaveform}
                        onKeyDown={handleWaveformKeyDown}
                    >
                        {VOICE_WAVEFORM_BARS.map((height, index) => (
                            <i
                                key={`${height}-${index}`}
                                className={index / VOICE_WAVEFORM_BARS.length <= progress ? "is-played" : ""}
                                style={{ height: `${height}px` }}
                            />
                        ))}
                    </div>
                </div>
                <div className="hama-voice-time-row">
                    <span>{formatAudioTime(currentTime)} / {formatAudioTime(totalDuration)}</span>
                    <button
                        type="button"
                        onClick={changePlaybackRate}
                        aria-label={`Playback speed ${playbackRate} times. Change speed`}
                        title="Change playback speed"
                    >
                        {playbackRate}x
                    </button>
                </div>
                {playbackError && <span className="hama-voice-error" role="status">{playbackError}</span>}
                {isPreview && (
                    <div className="hama-voice-preview-actions">
                        <button type="button" onClick={onDiscard} disabled={isSending}>
                            <Trash2 size={16} /> Discard
                        </button>
                        <button type="button" onClick={onSend} disabled={isSending || !src}>
                            <Send size={16} /> {isSending ? "Sending..." : "Send"}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};

export default VoiceMessagePlayer;
