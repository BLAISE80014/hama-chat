export const VOICE_WAVEFORM_BARS = [
    7, 11, 16, 10, 20, 13, 8, 17, 23, 12, 18, 9, 14, 21, 11, 7,
    16, 24, 13, 18, 10, 15, 22, 8, 17, 12, 20, 9, 14, 19, 11, 7,
    18, 10, 22, 14, 8, 19, 12, 23, 15, 9, 17, 11,
];

let activeVoiceAudio = null;

export const registerVoiceAudioPlayback = (audio) => {
    if (!audio) return;
    if (activeVoiceAudio && activeVoiceAudio !== audio) activeVoiceAudio.pause();
    activeVoiceAudio = audio;
};

export const releaseVoiceAudioPlayback = (audio) => {
    if (activeVoiceAudio === audio) activeVoiceAudio = null;
};
