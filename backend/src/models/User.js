import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
    email: {
        type: String,
        required: true,
        unique: true
    },
    fullName: {
        type: String,
        required: true,
        trim: true,
        maxlength: 60,
    },
    username: {
        type: String,
        trim: true,
        lowercase: true,
        minlength: 3,
        maxlength: 24,
        unique: true,
        sparse: true,
    },
    phoneNumber: {
        type: String,
        trim: true,
        maxlength: 24,
    },
    password: {
        type: String,
        required: true,
        minlength: 6,
    },
    profilepic: {
        type: String,
        default: "",
    },
    securityQuestion: {
        type: String,
        required: false,
        default: "",
    },
    securityAnswerHash: {
        type: String,
        required: false,
        default: "",
    },
    bio: {
        type: String,
        default: "Hey there! I am using this app."
    },
    profession: {
        type: String,
        default: "Not specified"
    },
    profilePrivacy: {
        profilePhoto: {
            type: String,
            enum: ["everyone", "contacts", "nobody"],
            default: "everyone",
        },
        about: {
            type: String,
            enum: ["everyone", "contacts", "nobody"],
            default: "everyone",
        },
        phoneNumber: {
            type: String,
            enum: ["everyone", "contacts", "nobody"],
            default: "contacts",
        },
        email: {
            type: String,
            enum: ["everyone", "contacts", "nobody"],
            default: "nobody",
        },
        lastSeen: {
            type: String,
            enum: ["everyone", "contacts", "nobody"],
            default: "contacts",
        },
    },
    lastSeenAt: {
        type: Date,
        default: null,
    },
    blockedUsers: {
        type: [mongoose.Schema.Types.ObjectId],
        ref: "User",
        default: [],
    },
    notificationSettings: {
        desktopNotifications: { type: Boolean, default: false },
        messageSounds: { type: Boolean, default: true },
        callSounds: { type: Boolean, default: true },
        voiceCallNotifications: { type: Boolean, default: true },
        videoCallNotifications: { type: Boolean, default: true },
        muteAllNotifications: { type: Boolean, default: false },
    }
}, { timestamps: true });

const User = mongoose.model("User", userSchema);
export default User;