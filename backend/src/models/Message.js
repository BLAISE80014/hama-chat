import mongoose from "mongoose";

const StatusReplySchema = new mongoose.Schema({
    statusId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Status",
        required: true,
    },
    ownerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    ownerName: {
        type: String,
        maxlength: 60,
        required: true,
    },
    type: {
        type: String,
        enum: ["text", "image", "video"],
        required: true,
    },
    text: {
        type: String,
        maxlength: 700,
        default: "",
    },
    background: {
        type: String,
        enum: ["violet", "plum", "rose", "indigo", "midnight"],
    },
    mediaUrl: {
        type: String,
        maxlength: 2048,
    },
    mediaType: {
        type: String,
        enum: ["image", "video"],
    },
    music: {
        title: { type: String, maxlength: 180 },
        artist: { type: String, maxlength: 180 },
        album: { type: String, maxlength: 180 },
        artworkUrl: { type: String, maxlength: 2048 },
        displayStyle: {
            type: String,
            enum: ["album", "compact", "waveform", "minimal", "sticker"],
        },
    },
    textOverlay: {
        text: { type: String, maxlength: 200 },
        color: { type: String, enum: ["white", "yellow", "pink", "lavender", "black"] },
        font: { type: String, enum: ["sans", "serif", "rounded"] },
        x: { type: Number, min: 0, max: 100 },
        y: { type: Number, min: 0, max: 100 },
        scale: { type: Number, min: 0.7, max: 1.6 },
    },
    emojiSticker: {
        emoji: { type: String, maxlength: 12 },
        x: { type: Number, min: 0, max: 100 },
        y: { type: Number, min: 0, max: 100 },
        scale: { type: Number, min: 0.7, max: 2 },
    },
    expiresAt: {
        type: Date,
        required: true,
    },
}, { _id: false });

const MessageSchema = new mongoose.Schema({
    Sender: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    Reciever: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    replyTo: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Message",
        default: null,
    },
    statusReply: {
        type: StatusReplySchema,
        default: undefined,
    },
    messageType: {
        type: String,
        enum: ["normal", "status_reply"],
        default: "normal",
        index: true,
    },
    clientRequestId: {
        type: String,
        maxlength: 64,
        default: undefined,
    },
    forwardedFrom: {
        messageId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Message",
            default: null,
        },
        senderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        senderName: {
            type: String,
            maxlength: 60,
            default: "",
        },
    },
    text: {
        type: String,
        trim: true,
        maxlength: 2000,
    },
    image: {
        type: String,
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
        enum: ["image", "video", "audio", "voice", "document", "other"],
    },
    mediaName: {
        type: String,
        maxlength: 180,
    },
    mediaMimeType: {
        type: String,
        maxlength: 120,
    },
    mediaSize: {
        type: Number,
        min: 0,
    },
    mediaDuration: {
        type: Number,
        min: 0,
    },
    seen: {
        type: Boolean,
        default: false,
    },
    seenAt: {
        type: Date,
        default: null,
    },
    isEdited: {
        type: Boolean,
        default: false,
    },
    editedAt: {
        type: Date,
        default: null,
    },
    isDeleted: {
        type: Boolean,
        default: false,
    },
    deletedFor: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
    }],
    isPinned: {
        type: Boolean,
        default: false,
    },
    pinnedAt: {
        type: Date,
        default: null,
    },
    pinnedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
    },
    deletedAt: {
        type: Date,
        default: null,
    },
    deleteReason: {
        type: String,
        enum: ["Sent by mistake", "Wrong person", "Private", null],
        default: null,
    }

}, { timestamps: true })

MessageSchema.index({ Reciever: 1, seen: 1, Sender: 1 });
MessageSchema.index({ Sender: 1, Reciever: 1, createdAt: -1 });
MessageSchema.index({ Reciever: 1, createdAt: -1, mediaType: 1 });
MessageSchema.index(
    { Sender: 1, clientRequestId: 1 },
    {
        unique: true,
        partialFilterExpression: { clientRequestId: { $type: "string" } },
    }
);

const Message = mongoose.model("Message", MessageSchema)

export default Message