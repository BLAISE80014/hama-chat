
import express from 'express';
import dotenv from 'dotenv';
import cookieParser from 'cookie-parser';
import cors from 'cors';

import authRoute from './routes/auth.route.js';
import messageRoute from './routes/message.route.js';
import statusRoute from './routes/status.route.js';
import notificationRoute from './routes/notification.route.js';
import callRoute from './routes/call.route.js';
import { connectDB } from './lib/db.js';
import { app, server } from './lib/socket.js';
import { expireStatuses } from './controllers/status.controller.js';

dotenv.config();

const PORT = process.env.PORT || 5000;

const allowedOrigins = [
    "https://hama-chat-rw.vercel.app",
    "http://localhost:5173",
    "http://localhost:5174",
    "http://127.0.0.1:5174",
];

app.use(cors({
    origin: function (origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            callback(new Error(`Not allowed by CORS: ${origin}`));
        }
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"]
}));

app.use(express.json({ limit: "9MB" }));
app.use(cookieParser());

app.use("/api/auth", authRoute);
app.use("/api/messages", messageRoute);
app.use("/api/statuses", statusRoute);
app.use("/api/notifications", notificationRoute);
app.use("/api/calls", callRoute);

const startServer = async () => {
    try {
        await connectDB();

        const runStatusExpiry = () => {
            expireStatuses().catch((error) => {
                console.error("Status expiration task failed:", error);
            });
        };
        runStatusExpiry();
        const statusExpiryTimer = setInterval(runStatusExpiry, 60_000);
        statusExpiryTimer.unref();

        server.listen(PORT, () => {
            console.log(`Server is Running on Port ${PORT}`);
        });
    } catch (error) {
        console.error("Server startup failed:", error);
        process.exit(1);
    }
};

startServer();
