import mongoose from "mongoose";

const pushSubscriptionSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        index: true,
    },
    endpoint: {
        type: String,
        required: true,
        maxlength: 2048,
        match: /^https:\/\/.+/,
    },
    keys: {
        p256dh: { type: String, required: true, maxlength: 256 },
        auth: { type: String, required: true, maxlength: 256 },
    },
}, { timestamps: true });

pushSubscriptionSchema.index({ userId: 1, endpoint: 1 }, { unique: true });

const PushSubscription = mongoose.model("PushSubscription", pushSubscriptionSchema);
export default PushSubscription;
