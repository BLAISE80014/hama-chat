import User from "../models/User.js";
import { syncSocketUserBlockedUsers } from "../lib/socket.js";
import { generateToken } from "../lib/utils.js";
import cloudinary from "../lib/cloudinary.js";

import bcrypt from "bcryptjs"

export const signup = async (req, res) => {
    const { email, fullName, password, securityQuestion, securityAnswer } = req.body;

    try {
        if (!email || !fullName || !password || !securityQuestion || !securityAnswer) {
            return res.status(400).json({ message: "All fields including security question are required" });
        }

        if (password.length < 6) {
            return res.status(400).json({ message: "Password is too small" });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({ message: "Invalid email format" });
        }

        const existing = await User.findOne({ email });
        if (existing) return res.status(400).json({ message: "Email already exists" });

        const salt = await bcrypt.genSalt(10);
        const hashPassword = await bcrypt.hash(password, salt);
        const hashAnswer = await bcrypt.hash(securityAnswer.trim().toLowerCase(), salt);

        const newUser = new User({
            fullName,
            email,
            password: hashPassword,
            securityQuestion,
            securityAnswerHash: hashAnswer,
        });

        await newUser.save();
        await generateToken(newUser._id, res);

        return res.status(201).json({
            _id: newUser._id,
            email: newUser.email,
            fullName: newUser.fullName,
            profilepic: newUser.profilepic,
            username: newUser.username,
            phoneNumber: newUser.phoneNumber,
            bio: newUser.bio,
            profession: newUser.profession,
            profilePrivacy: newUser.profilePrivacy,
            lastSeenAt: newUser.lastSeenAt,
            createdAt: newUser.createdAt,
            notificationSettings: newUser.notificationSettings,
        });

    } catch (error) {
        console.error("Error in Signup Controller", error);
        return res.status(500).json({ message: "Internal server error" });
    }
};

export const login = async (req, res) => {
    const { email, password } = req.body;
    try {

        const user = await User.findOne({ email });
        if (!user) return res.status(400).json({ message: "Invalid credentials" });

        const isPasswordCorrect = await bcrypt.compare(password, user.password)
        if (!isPasswordCorrect) return res.status(400).json({ message: "Invalid credentials" })

        await generateToken(user._id, res)
        res.status(200).json({
            _id: user._id,
            email: user.email,
            fullName: user.fullName,
            profilepic: user.profilepic,
            username: user.username,
            phoneNumber: user.phoneNumber,
            bio: user.bio,
            profession: user.profession,
            profilePrivacy: user.profilePrivacy,
            lastSeenAt: user.lastSeenAt,
            createdAt: user.createdAt,
            notificationSettings: user.notificationSettings,
        })

    } catch (error) {
        console.error("Something Gonna Wrong", error);
        return res.status(500).json({ message: "Internal Server Error" })
    }
}
export const logout = async (_, res) => {
    res.cookie("jwt", "", { maxAge: 0 })
    res.status(200).json({ message: "Logout Successfully" })
}
export const updateProfile = async (req, res, next) => {
    try {
        const { profilepic } = req.body;

        if (!profilepic) return res.status(400).json({ message: "Profile pic is required" })

        const userId = req.user._id;
        const uploadResponce = await cloudinary.uploader.upload(profilepic);

        const updateUser = await User.findByIdAndUpdate(
            userId,
            { profilepic: uploadResponce.secure_url },
            { new: true, runValidators: true }
        ).select("-password -securityAnswerHash -securityQuestion")

        res.status(200).json({ updateUser })
    } catch (error) {
        console.log("Error In update Profile", error);
        res.status(500).json({ message: "Internal server error" })
    }
}

export const verifySecurityAnswer = async (req, res) => {
    const { email, securityAnswer } = req.body;
    try {
        if (!email || !securityAnswer) {
            return res.status(400).json({ message: "Email and answer are required" });
        }

        const user = await User.findOne({ email });
        if (!user) return res.status(404).json({ message: "User not found" });

        if (!user.securityAnswerHash) {
            return res.status(400).json({ message: "No security question set for this account" });
        }

        const isCorrect = await bcrypt.compare(
            securityAnswer.trim().toLowerCase(),
            user.securityAnswerHash
        );

        if (!isCorrect) {
            return res.status(400).json({ message: "Incorrect answer" });
        }

        // Return a temporary token to authorize the password reset
        return res.status(200).json({ message: "Answer verified", userId: user._id });

    } catch (error) {
        console.error("Error in verifySecurityAnswer", error);
        return res.status(500).json({ message: "Internal server error" });
    }
};

export const resetPassword = async (req, res) => {
    const { userId, newPassword, confirmPassword } = req.body;
    try {
        if (!userId || !newPassword || !confirmPassword) {
            return res.status(400).json({ message: "All fields are required" });
        }

        if (newPassword !== confirmPassword) {
            return res.status(400).json({ message: "Passwords do not match" });
        }

        if (newPassword.length < 6) {
            return res.status(400).json({ message: "Password must be at least 6 characters" });
        }

        const user = await User.findById(userId);
        if (!user) return res.status(404).json({ message: "User not found" });

        const salt = await bcrypt.genSalt(10);
        user.password = await bcrypt.hash(newPassword, salt);
        await user.save();

        return res.status(200).json({ message: "Password reset successfully" });

    } catch (error) {
        console.error("Error in resetPassword", error);
        return res.status(500).json({ message: "Internal server error" });
    }
};

// ─── NEW: Change password (logged in user) ───────────────────────────────────
export const changePassword = async (req, res) => {
    const { oldPassword, newPassword, confirmPassword } = req.body;
    try {
        if (!oldPassword || !newPassword || !confirmPassword) {
            return res.status(400).json({ message: "All fields are required" });
        }

        if (newPassword !== confirmPassword) {
            return res.status(400).json({ message: "Passwords do not match" });
        }

        if (newPassword.length < 6) {
            return res.status(400).json({ message: "Password must be at least 6 characters" });
        }

        const user = await User.findById(req.user._id);
        const isMatch = await bcrypt.compare(oldPassword, user.password);
        if (!isMatch) return res.status(400).json({ message: "Old password is incorrect" });

        const salt = await bcrypt.genSalt(10);
        user.password = await bcrypt.hash(newPassword, salt);
        await user.save();

        return res.status(200).json({ message: "Password changed successfully" });

    } catch (error) {
        console.error("Error in changePassword", error);
        return res.status(500).json({ message: "Internal server error" });
    }
};

// ─── NEW: Get security question for a given email ────────────────────────────
export const getSecurityQuestion = async (req, res) => {
    const { email } = req.body;
    try {
        if (!email) return res.status(400).json({ message: "Email is required" });

        const user = await User.findOne({ email });
        if (!user) return res.status(404).json({ message: "User not found" });

        return res.status(200).json({ securityQuestion: user.securityQuestion });
    } catch (error) {
        console.error("Error in getSecurityQuestion", error);
        return res.status(500).json({ message: "Internal server error" });
    }
}

// ─── NEW: Update User Details (Name & Email) ──────────────────────────────────
export const updateDetails = async (req, res) => {
    try {
        const { fullName, email, bio, profession, username, phoneNumber, profilePrivacy } = req.body;
        const userId = req.user._id;
        const normalizedName = typeof fullName === "string" ? fullName.trim() : "";
        const normalizedEmail = typeof email === "string" ? email.trim() : "";

        if (!normalizedName || !normalizedEmail) {
            return res.status(400).json({ message: "Full name and email are required" });
        }
        if (normalizedName.length > 60) {
            return res.status(400).json({ message: "Full name must be 60 characters or fewer" });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
            return res.status(400).json({ message: "Invalid email format" });
        }
        if (typeof bio === "string" && bio.length > 160) {
            return res.status(400).json({ message: "About must be 160 characters or fewer" });
        }
        if (typeof profession === "string" && profession.length > 50) {
            return res.status(400).json({ message: "Profession must be 50 characters or fewer" });
        }

        // Check if the new email is already taken by another user
        const existingUser = await User.findOne({ email: normalizedEmail });
        if (existingUser && existingUser._id.toString() !== userId.toString()) {
            return res.status(400).json({ message: "Email is already in use by another account" });
        }

        const update = {
            fullName: normalizedName,
            email: normalizedEmail,
        };
        if (typeof bio === "string") update.bio = bio.trim();
        if (typeof profession === "string") update.profession = profession.trim();

        const unset = {};
        if (typeof username === "string") {
            const normalizedUsername = username.trim().toLowerCase();
            if (normalizedUsername && !/^[a-z0-9](?:[a-z0-9._]{1,22}[a-z0-9])$/.test(normalizedUsername)) {
                return res.status(400).json({
                    message: "Username must be 3-24 characters and use letters, numbers, dots, or underscores",
                });
            }
            if (normalizedUsername) {
                const existingUsername = await User.findOne({
                    username: normalizedUsername,
                    _id: { $ne: userId },
                });
                if (existingUsername) {
                    return res.status(409).json({ message: "Username is already in use" });
                }
                update.username = normalizedUsername;
            } else {
                unset.username = 1;
            }
        }

        if (typeof phoneNumber === "string") {
            const normalizedPhone = phoneNumber.trim();
            if (normalizedPhone && !/^[+0-9()\s.-]{6,24}$/.test(normalizedPhone)) {
                return res.status(400).json({ message: "Enter a valid phone number" });
            }
            if (normalizedPhone) update.phoneNumber = normalizedPhone;
            else unset.phoneNumber = 1;
        }

        if (profilePrivacy !== undefined) {
            const allowedValues = new Set(["everyone", "contacts", "nobody"]);
            const privacyFields = ["profilePhoto", "about", "phoneNumber", "email", "lastSeen"];
            if (!profilePrivacy || typeof profilePrivacy !== "object" || Array.isArray(profilePrivacy)) {
                return res.status(400).json({ message: "Invalid profile privacy settings" });
            }
            for (const field of privacyFields) {
                if (profilePrivacy[field] === undefined) continue;
                if (!allowedValues.has(profilePrivacy[field])) {
                    return res.status(400).json({ message: `Invalid ${field} visibility setting` });
                }
                update[`profilePrivacy.${field}`] = profilePrivacy[field];
            }
        }

        const updateOperation = { $set: update };
        if (Object.keys(unset).length) updateOperation.$unset = unset;

        const updatedUser = await User.findByIdAndUpdate(
            userId,
            updateOperation,
            { new: true, runValidators: true }
        ).select("-password -securityAnswerHash -securityQuestion");

        res.status(200).json({ 
            message: "Profile updated successfully", 
            user: updatedUser 
        });

    } catch (error) {
        if (error.code === 11000 && error.keyPattern?.username) {
            return res.status(409).json({ message: "Username is already in use" });
        }
        console.error("Error in updateDetails controller:", error.message);
        res.status(500).json({ message: "Internal server error" });
    }
};

export const blockUser = async (req, res) => {
    try {
        const myId = req.user._id;
        const { id: targetId } = req.params;

        if (myId.toString() === targetId) {
            return res.status(400).json({ message: "You cannot block yourself" });
        }

        const me = await User.findById(myId);

        const alreadyBlocked = me.blockedUsers.includes(targetId);

        if (alreadyBlocked) {
            // Unblock
            me.blockedUsers = me.blockedUsers.filter(
                (id) => id.toString() !== targetId
            );
            await me.save();
            syncSocketUserBlockedUsers(myId, me.blockedUsers);
            return res.status(200).json({ message: "User unblocked", blocked: false });
        } else {
            // Block
            me.blockedUsers.push(targetId);
            await me.save();
            syncSocketUserBlockedUsers(myId, me.blockedUsers);
            return res.status(200).json({ message: "User blocked", blocked: true });
        }
    } catch (error) {
        console.error("Error in blockUser", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
};

export const getBlockedUsers = async (req, res) => {
    try {
        const me = await User.findById(req.user._id).select("blockedUsers");
        res.status(200).json({ blockedUsers: me.blockedUsers });
    } catch (error) {
        console.error("Error in getBlockedUsers", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
};

