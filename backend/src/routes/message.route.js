import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import {
    getAllContact,
    getMessagesByUserId,
    sendMessage,
    getChatsPartners,
    getUserProfile,
    markMessagesAsSeen,
    editMessage,
    getConversationMedia,
    forwardMessage,
    deleteMessageForMe,
    pinMessage,
    unsendMessage,
} from '../controllers/message.controller.js'
import { getConversationCallEvents } from "../controllers/callEvent.controller.js";

const router = express.Router();

router.put("/seen/:id", protectRoute, markMessagesAsSeen);
router.put("/edit/:id", protectRoute, editMessage);
router.put("/pin/:id", protectRoute, pinMessage);
router.delete("/delete-for-me/:id", protectRoute, deleteMessageForMe);
router.delete("/unsend/:id", protectRoute, unsendMessage);
router.post("/forward", protectRoute, forwardMessage);
router.get("/media", protectRoute, getConversationMedia);
router.get("/call-events/:id", protectRoute, getConversationCallEvents);

router.get('/contacts', protectRoute, getAllContact)
router.get('/chats',protectRoute,getChatsPartners)
router.get("/profile/:id", protectRoute, getUserProfile);
router.get('/:id',protectRoute , getMessagesByUserId)
router.post('/send/:id' ,protectRoute,sendMessage)


export default router;