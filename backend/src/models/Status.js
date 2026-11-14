import mongoose from "mongoose";

const StatusMusicSchema = new mongoose.Schema({
    source: {
        type: String,
        enum: ["device", "apple"],
        required: true,
    },
    trackId: {
        type: String,
        maxlength: 40,
    },
    title: {
        type: String,
        required: true,
        maxlength: 180,
    },
    artist: {
        type: String,
        maxlength: 180,
        default: "",
    },
    album: {
        type: String,
        maxlength: 180,
        default: "",
    },
    artworkUrl: {
        type: String,
        maxlength: 2048,
        default: "",
    },
    url: {
        type: String,
        required: true,
        maxlength: 2048,
    },
    publicId: {
        type: String,
        maxlength: 255,
    },
    mimeType: {
        type: String,
        maxlength: 120,
    },
    duration: {
        type: Number,
        required: true,
        min: 0,
    },
    clipStart: {
        type: Number,
        required: true,
        min: 0,
    },
    clipEnd: {
        type: Number,
        required: true,
        min: 0,
    },
    volume: {
        type: Number,
        min: 0,
        max: 1,
        default: 1,
    },
    originalVolume: {
        type: Number,
        min: 0,
        max: 1,
        default: 1,
    },
    displayStyle: {
        type: String,
        enum: ["album", "compact", "waveform", "minimal", "sticker"],
        default: "compact",
    },
    x: {
        type: Number,
        min: 0,
        max: 100,
        default: 50,
    },
    y: {
        type: Number,
        min: 0,
        max: 100,
        default: 76,
    },
    scale: {
        type: Number,
        min: 0.6,
        max: 1.6,
        default: 1,
    },
}, { _id: false });

const StatusTextOverlaySchema = new mongoose.Schema({
    text: { type: String, maxlength: 200, default: "" },
    color: {
        type: String,
        enum: ["white", "yellow", "pink", "lavender", "black"],
        default: "white",
    },
    font: {
        type: String,
        enum: ["sans", "serif", "rounded"],
        default: "sans",
    },
    x: { type: Number, min: 0, max: 100, default: 50 },
    y: { type: Number, min: 0, max: 100, default: 24 },
    scale: { type: Number, min: 0.7, max: 1.6, default: 1 },
}, { _id: false });

const StatusEmojiStickerSchema = new mongoose.Schema({
    emoji: { type: String, maxlength: 12, required: true },
    x: { type: Number, min: 0, max: 100, default: 50 },
    y: { type: Number, min: 0, max: 100, default: 50 },
    scale: { type: Number, min: 0.7, max: 2, default: 1 },
}, { _id: false });

const StatusSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        index: true,
    },
    type: {
        type: String,
        enum: ["text", "image", "video"],
        required: true,
    },
    text: {
        type: String,
        maxlength: 700,
        trim: true,
    },
    background: {
        type: String,
        enum: ["violet", "plum", "rose", "indigo", "midnight"],
        default: "violet",
    },
    mediaUrl: {
        type: String,
        maxlength: 2048,
    },
    mediaPublicId: {
        type: String,
        maxlength: 255,
    },
    mediaType: {
        type: String,
        enum: ["image", "video"],
    },
    mediaMimeType: {
        type: String,
        maxlength: 120,
    },
    mediaName: {
        type: String,
        maxlength: 180,
    },
    mediaSize: {
        type: Number,
        min: 0,
    },
    music: {
        type: StatusMusicSchema,
        default: undefined,
    },
    textOverlay: {
        type: StatusTextOverlaySchema,
        default: undefined,
    },
    emojiSticker: {
        type: StatusEmojiStickerSchema,
        default: undefined,
    },
    visibility: {
        type: String,
        enum: ["contacts", "except", "only"],
        default: "contacts",
    },
    excludedUsers: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
    }],
    allowedUsers: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
    }],
    viewers: [{
        _id: false,
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        viewedAt: {
            type: Date,
            required: true,
        },
    }],
    reactions: [{
        _id: false,
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        emoji: {
            type: String,
            enum: ["❤️", "👍", "🔥", "😂", "😮", "👏"],
            required: true,
        },
        reactedAt: {
            type: Date,
            required: true,
        },
    }],
    expiresAt: {
        type: Date,
        required: true,
        index: true,
    },
}, { timestamps: true });

StatusSchema.index({ expiresAt: 1, userId: 1 });
StatusSchema.index({ userId: 1, createdAt: -1 });

const Status = mongoose.model("Status", StatusSchema);

export default Status;
