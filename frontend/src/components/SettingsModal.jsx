import React, { useRef, useState } from 'react';
import {
    AtSign,
    Briefcase,
    CalendarDays,
    Camera,
    Bell,
    Eye,
    EyeOff,
    Globe2,
    KeyRound,
    Lock,
    LogOut,
    Mail,
    MessageSquare,
    Phone,
    Save,
    ShieldCheck,
    UserRound,
    Volume2,
    X,
} from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import toast from 'react-hot-toast';
import { disableWebPush, enableWebPush } from '../lib/desktopNotifications';
import { playMessageNotificationSound } from '../lib/notificationSounds';

const initialDetails = (user) => ({
    fullName: user?.fullName || '',
    username: user?.username || '',
    email: user?.email || '',
    phoneNumber: user?.phoneNumber || '',
    bio: user?.bio || '',
    profession: user?.profession || '',
});

const defaultProfilePrivacy = {
    profilePhoto: 'everyone',
    about: 'everyone',
    phoneNumber: 'contacts',
    email: 'nobody',
    lastSeen: 'contacts',
};

const defaultNotificationSettings = {
    desktopNotifications: false,
    messageSounds: true,
    callSounds: true,
    voiceCallNotifications: true,
    videoCallNotifications: true,
    muteAllNotifications: false,
};

const profilePrivacyFrom = (user) => ({
    ...defaultProfilePrivacy,
    ...(user?.profilePrivacy || {}),
});

const formatMemberSince = (createdAt) => {
    if (!createdAt) return null;
    const date = new Date(createdAt);
    return Number.isNaN(date.getTime())
        ? null
        : date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
};

const SettingsModal = ({ isOpen, onClose, initialSection = 'profile' }) => {
    const {
        authUser,
        onlineUsers,
        updateProfilePicture,
        updateUserDetails,
        changePassword,
        isUpdatingProfile,
        updateNotificationSettings,
        logout,
    } = useAuthStore();
    const [section, setSection] = useState(initialSection);
    const [userDetails, setUserDetails] = useState(() => initialDetails(authUser));
    const [password, setPassword] = useState({ oldPassword: '', newPassword: '', confirmPassword: '' });
    const [showPass, setShowPass] = useState({ old: false, new: false, confirm: false });
    const [profilePrivacy, setProfilePrivacy] = useState(() => profilePrivacyFrom(authUser));
    const [selectedImg, setSelectedImg] = useState(null);
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const fileInputRef = useRef(null);
    const isOnline = onlineUsers.some((id) => String(id) === String(authUser?._id));
    const memberSince = formatMemberSince(authUser?.createdAt);
    const notificationSettings = {
        ...defaultNotificationSettings,
        ...(authUser?.notificationSettings || {}),
    };

    if (!isOpen) return null;

    const beginEdit = () => {
        setUserDetails(initialDetails(authUser));
        setSection('edit');
    };

    const handleImageUpload = (event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        if (!file.type.startsWith('image/')) {
            toast.error('Please select an image file');
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            toast.error('Image size must be less than 5MB');
            return;
        }

        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === 'string') setSelectedImg(reader.result);
            else toast.error('Could not read the selected image');
        };
        reader.onerror = () => toast.error('Failed to read the selected image');
        reader.readAsDataURL(file);
    };

    const saveProfilePicture = async () => {
        if (!selectedImg) return;
        const success = await updateProfilePicture({ profilepic: selectedImg });
        if (success) setSelectedImg(null);
    };

    const handleUpdateDetails = async (event) => {
        event.preventDefault();
        const success = await updateUserDetails(userDetails);
        if (success) setSection('profile');
    };

    const handlePasswordChange = async (event) => {
        event.preventDefault();
        if (password.newPassword !== password.confirmPassword) {
            toast.error('New passwords do not match');
            return;
        }
        const success = await changePassword(password);
        if (success) setPassword({ oldPassword: '', newPassword: '', confirmPassword: '' });
    };

    const beginPrivacySettings = () => {
        setProfilePrivacy(profilePrivacyFrom(authUser));
        setSection('privacy');
    };

    const handlePrivacySave = async (event) => {
        event.preventDefault();
        const success = await updateUserDetails({
            ...initialDetails(authUser),
            profilePrivacy,
        });
        if (success) setSection('profile');
    };

    const handleNotificationToggle = async (field, value) => {
        if (field === 'desktopNotifications' && value) {
            if (!('Notification' in window)) {
                toast.error('Desktop notifications are not supported by this browser');
                return;
            }
            let permission;
            try {
                permission = Notification.permission === 'default'
                    ? await Notification.requestPermission()
                    : Notification.permission;
            } catch (error) {
                console.error('Could not request desktop notification permission:', error);
                toast.error('Could not request notification permission from this browser');
                return;
            }
            if (permission !== 'granted') {
                toast.error('Allow notifications in your browser settings to enable desktop alerts');
                return;
            }
        }

        const saved = await updateNotificationSettings({ [field]: value });
        if (!saved) return;

        if (field === 'desktopNotifications' && value) {
            try {
                const pushEnabled = await enableWebPush();
                if (!pushEnabled) {
                    toast('Background push is unavailable. Check HTTPS, browser support, and server VAPID configuration.', {
                        icon: 'ℹ️',
                        duration: 5000,
                    });
                }
            } catch (error) {
                console.error('Could not enable background notifications:', error);
                toast('Desktop alerts are enabled for open sessions; background push could not be configured.', {
                    icon: 'ℹ️',
                    duration: 5000,
                });
            }
        } else if (field === 'desktopNotifications') {
            try {
                await disableWebPush();
            } catch (error) {
                console.error('Could not disable background notifications:', error);
                toast.error('Saved the preference, but this device could not be unsubscribed from push');
            }
        }
    };

    const currentImage = selectedImg || authUser?.profilepic || '/avatar.jpg';

    return (
        <div
            className="hama-account-backdrop"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <section className="hama-account-drawer" role="dialog" aria-modal="true" aria-labelledby="account-title">
                <header className="hama-account-header">
                    <div>
                        <span className="hama-account-eyebrow">ISANO CHAT ACCOUNT</span>
                        <h2 id="account-title">
                        {section === 'profile'
                            ? 'Your profile'
                            : section === 'edit'
                                ? 'Edit profile'
                                : section === 'privacy'
                                    ? 'Privacy settings'
                                    : section === 'notifications'
                                        ? 'Notification settings'
                                    : 'Account settings'}
                        </h2>
                    </div>
                    <button type="button" className="hama-account-close" onClick={onClose} aria-label="Close account panel">
                        <X size={20} />
                    </button>
                </header>

                <div className="hama-account-content custom-scroll">
                    {section === 'profile' && (
                        <>
                            <div className="hama-account-hero">
                                <div className="hama-account-avatar-wrap">
                                    <button
                                        type="button"
                                        className="hama-account-avatar"
                                        onClick={() => setIsPreviewOpen(true)}
                                        aria-label="Preview your profile picture"
                                    >
                                        <img src={currentImage} alt={`${authUser?.fullName || 'Your'} profile`} />
                                    </button>
                                    <button
                                        type="button"
                                        className="hama-account-camera"
                                        onClick={() => fileInputRef.current?.click()}
                                        aria-label="Change profile picture"
                                    >
                                        <Camera size={16} />
                                    </button>
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={handleImageUpload}
                                    />
                                </div>
                                <h3>{authUser?.fullName || 'Your account'}</h3>
                                <p className="hama-account-handle">
                                    {authUser?.username ? `@${authUser.username}` : 'Username not set'}
                                </p>
                                <span className={`hama-account-presence ${isOnline ? 'is-online' : ''}`}>
                                    <i />
                                    {isOnline ? 'Online' : 'Offline'}
                                </span>
                            </div>

                            {selectedImg && (
                                <div className="hama-account-photo-confirm">
                                    <span>New profile picture selected</span>
                                    <div>
                                        <button type="button" onClick={() => setSelectedImg(null)} disabled={isUpdatingProfile}>
                                            Cancel
                                        </button>
                                        <button type="button" onClick={saveProfilePicture} disabled={isUpdatingProfile}>
                                            {isUpdatingProfile ? 'Saving…' : 'Save photo'}
                                        </button>
                                    </div>
                                </div>
                            )}

                            <div className="hama-account-actions">
                                <button type="button" className="hama-account-primary" onClick={beginEdit}>
                                    <UserRound size={17} />
                                    Edit profile
                                </button>
                                <button type="button" className="hama-account-secondary" onClick={() => setSection('security')}>
                                    <ShieldCheck size={17} />
                                    Account &amp; security
                                </button>
                                <button type="button" className="hama-account-secondary hama-account-privacy-action" onClick={beginPrivacySettings}>
                                    <Eye size={17} />
                                    Privacy settings
                                </button>
                                <button type="button" className="hama-account-secondary hama-account-privacy-action" onClick={() => setSection('notifications')}>
                                    <Bell size={17} />
                                    Notifications
                                </button>
                            </div>

                            <div className="hama-account-details">
                                <h3>Account information</h3>
                                <AccountDetail icon={AtSign} label="Username" value={authUser?.username ? `@${authUser.username}` : 'Not set'} />
                                <AccountDetail icon={Mail} label="Email address" value={authUser?.email || 'Not provided'} />
                                <AccountDetail icon={Phone} label="Phone number" value={authUser?.phoneNumber || 'Not provided'} />
                                <AccountDetail icon={MessageSquare} label="About" value={authUser?.bio || 'Not provided'} />
                                <AccountDetail icon={Briefcase} label="Profession" value={authUser?.profession || 'Not provided'} />
                                {memberSince && <AccountDetail icon={CalendarDays} label="Member since" value={memberSince} />}
                            </div>

                            <button type="button" className="hama-account-logout" onClick={logout}>
                                <LogOut size={17} />
                                Log out
                            </button>
                        </>
                    )}

                    {section === 'edit' && (
                        <form className="hama-account-edit-form" onSubmit={handleUpdateDetails}>
                            <p className="hama-account-form-hint">Update the details shown on your ISANO CHAT account.</p>
                            <AccountField
                                icon={UserRound}
                                label="Full name"
                                value={userDetails.fullName}
                                onChange={(value) => setUserDetails({ ...userDetails, fullName: value })}
                                maxLength={60}
                                required
                            />
                            <AccountField
                                icon={AtSign}
                                label="Username"
                                value={userDetails.username}
                                onChange={(value) => setUserDetails({ ...userDetails, username: value })}
                                placeholder="Choose a unique username"
                                maxLength={24}
                                pattern="[A-Za-z0-9][A-Za-z0-9._]{1,22}[A-Za-z0-9]"
                                title="Use 3-24 letters, numbers, dots, or underscores."
                            />
                            <AccountField
                                icon={Mail}
                                label="Email address"
                                type="email"
                                value={userDetails.email}
                                onChange={(value) => setUserDetails({ ...userDetails, email: value })}
                                required
                            />
                            <AccountField
                                icon={Phone}
                                label="Phone number"
                                type="tel"
                                value={userDetails.phoneNumber}
                                onChange={(value) => setUserDetails({ ...userDetails, phoneNumber: value })}
                                placeholder="Add a phone number"
                                maxLength={24}
                                pattern="[+0-9() .-]{6,24}"
                                title="Enter a valid phone number."
                            />
                            <AccountField
                                icon={MessageSquare}
                                label="About"
                                value={userDetails.bio}
                                onChange={(value) => setUserDetails({ ...userDetails, bio: value })}
                                maxLength={160}
                            />
                            <AccountField
                                icon={Briefcase}
                                label="Profession"
                                value={userDetails.profession}
                                onChange={(value) => setUserDetails({ ...userDetails, profession: value })}
                                maxLength={50}
                            />
                            <div className="hama-account-form-actions">
                                <button type="button" className="hama-account-secondary" onClick={() => setSection('profile')}>
                                    Cancel
                                </button>
                                <button type="submit" className="hama-account-primary" disabled={isUpdatingProfile}>
                                    <Save size={16} />
                                    {isUpdatingProfile ? 'Saving…' : 'Save changes'}
                                </button>
                            </div>
                        </form>
                    )}

                    {section === 'privacy' && (
                        <form className="hama-account-privacy-form" onSubmit={handlePrivacySave}>
                            <div className="hama-account-security-intro">
                                <span><Globe2 size={22} /></span>
                                <div>
                                    <h3>Choose who can see your information</h3>
                                    <p>Changes are applied by the server whenever someone opens your profile.</p>
                                </div>
                            </div>
                            <PrivacyField
                                label="Profile photo"
                                value={profilePrivacy.profilePhoto}
                                onChange={(value) => setProfilePrivacy({ ...profilePrivacy, profilePhoto: value })}
                            />
                            <PrivacyField
                                label="About"
                                value={profilePrivacy.about}
                                onChange={(value) => setProfilePrivacy({ ...profilePrivacy, about: value })}
                            />
                            <PrivacyField
                                label="Phone number"
                                value={profilePrivacy.phoneNumber}
                                onChange={(value) => setProfilePrivacy({ ...profilePrivacy, phoneNumber: value })}
                            />
                            <PrivacyField
                                label="Email address"
                                value={profilePrivacy.email}
                                onChange={(value) => setProfilePrivacy({ ...profilePrivacy, email: value })}
                            />
                            <PrivacyField
                                label="Last seen"
                                value={profilePrivacy.lastSeen}
                                onChange={(value) => setProfilePrivacy({ ...profilePrivacy, lastSeen: value })}
                            />
                            <div className="hama-account-privacy-note">
                                <EyeOff size={16} />
                                <span>“My contacts” means people you've exchanged messages with. Your email stays hidden by default.</span>
                            </div>
                            <div className="hama-account-form-actions">
                                <button type="button" className="hama-account-secondary" onClick={() => setSection('profile')}>
                                    Cancel
                                </button>
                                <button type="submit" className="hama-account-primary" disabled={isUpdatingProfile}>
                                    <ShieldCheck size={16} />
                                    {isUpdatingProfile ? 'Saving…' : 'Save privacy'}
                                </button>
                            </div>
                        </form>
                    )}

                    {section === 'notifications' && (
                        <div className="hama-account-notifications">
                            <div className="hama-account-security-intro">
                                <span><Bell size={22} /></span>
                                <div>
                                    <h3>Stay in the conversation</h3>
                                    <p>Choose which alerts IsanoChat can send to this account.</p>
                                </div>
                            </div>
                            <NotificationToggle
                                label="Desktop notifications"
                                description="Show message and call alerts outside the active conversation."
                                checked={notificationSettings.desktopNotifications}
                                onChange={(value) => handleNotificationToggle('desktopNotifications', value)}
                            />
                            <NotificationToggle
                                label="Message sounds"
                                description="Play a short sound for messages outside the open conversation."
                                checked={notificationSettings.messageSounds}
                                onChange={(value) => handleNotificationToggle('messageSounds', value)}
                            />
                            <NotificationToggle
                                label="Incoming call sounds"
                                description="Ring until the call is answered, declined, or ends."
                                checked={notificationSettings.callSounds}
                                onChange={(value) => handleNotificationToggle('callSounds', value)}
                            />
                            <NotificationToggle
                                label="Voice call alerts"
                                description="Show desktop alerts for incoming voice calls."
                                checked={notificationSettings.voiceCallNotifications}
                                onChange={(value) => handleNotificationToggle('voiceCallNotifications', value)}
                            />
                            <NotificationToggle
                                label="Video call alerts"
                                description="Show desktop alerts for incoming video calls."
                                checked={notificationSettings.videoCallNotifications}
                                onChange={(value) => handleNotificationToggle('videoCallNotifications', value)}
                            />
                            <NotificationToggle
                                label="Mute all notifications"
                                description="Temporarily silence desktop alerts and notification sounds."
                                checked={notificationSettings.muteAllNotifications}
                                onChange={(value) => handleNotificationToggle('muteAllNotifications', value)}
                            />
                            <div className="hama-account-notification-actions">
                                <button type="button" className="hama-account-secondary" onClick={playMessageNotificationSound}>
                                    <Volume2 size={16} />
                                    Preview sound
                                </button>
                                <button type="button" className="hama-account-secondary" onClick={() => setSection('profile')}>
                                    Back to profile
                                </button>
                            </div>
                            {notificationSettings.desktopNotifications &&
                                typeof Notification !== 'undefined' &&
                                Notification.permission !== 'granted' && (
                                <p className="hama-account-notification-note">
                                    Browser permission is currently {Notification.permission}. Change it in your browser's site settings.
                                </p>
                            )}
                        </div>
                    )}

                    {section === 'security' && (
                        <div className="hama-account-security">
                            <button type="button" className="hama-account-back" onClick={() => setSection('profile')}>
                                <X size={15} />
                                Back to profile
                            </button>
                            <div className="hama-account-security-intro">
                                <span><KeyRound size={22} /></span>
                                <div>
                                    <h3>Security settings</h3>
                                    <p>Update your password to keep your account secure.</p>
                                </div>
                            </div>
                            <form onSubmit={handlePasswordChange}>
                                <PasswordField
                                    label="Current password"
                                    value={password.oldPassword}
                                    visible={showPass.old}
                                    onChange={(value) => setPassword({ ...password, oldPassword: value })}
                                    onToggle={() => setShowPass({ ...showPass, old: !showPass.old })}
                                />
                                <PasswordField
                                    label="New password"
                                    value={password.newPassword}
                                    visible={showPass.new}
                                    onChange={(value) => setPassword({ ...password, newPassword: value })}
                                    onToggle={() => setShowPass({ ...showPass, new: !showPass.new })}
                                    minLength={6}
                                />
                                <PasswordField
                                    label="Confirm new password"
                                    value={password.confirmPassword}
                                    visible={showPass.confirm}
                                    onChange={(value) => setPassword({ ...password, confirmPassword: value })}
                                    onToggle={() => setShowPass({ ...showPass, confirm: !showPass.confirm })}
                                    minLength={6}
                                />
                                <button type="submit" className="hama-account-primary hama-account-password-save" disabled={isUpdatingProfile}>
                                    <Lock size={16} />
                                    {isUpdatingProfile ? 'Updating…' : 'Update password'}
                                </button>
                            </form>
                        </div>
                    )}
                </div>
            </section>

            {isPreviewOpen && (
                <div className="hama-account-preview" onClick={() => setIsPreviewOpen(false)}>
                    <button type="button" onClick={() => setIsPreviewOpen(false)} aria-label="Close profile picture preview">
                        <X size={21} />
                    </button>
                    <img src={currentImage} alt={`${authUser?.fullName || 'Your'} profile picture preview`} onClick={(event) => event.stopPropagation()} />
                </div>
            )}
        </div>
    );
};

const AccountDetail = ({ icon, label, value }) => (
    <div className="hama-account-detail">
        <span className="hama-account-detail-icon">{React.createElement(icon, { size: 17 })}</span>
        <div>
            <span>{label}</span>
            <strong>{value}</strong>
        </div>
    </div>
);

const AccountField = ({ icon, label, value, onChange, ...inputProps }) => (
    <label className="hama-account-field">
        <span>{label}</span>
        <div>
            {React.createElement(icon, { size: 17, 'aria-hidden': true })}
            <input
                {...inputProps}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                aria-label={label}
            />
        </div>
    </label>
);

const PrivacyField = ({ label, value, onChange }) => (
    <label className="hama-account-privacy-field">
        <span>{label}</span>
        <select value={value} onChange={(event) => onChange(event.target.value)} aria-label={`${label} visibility`}>
            <option value="everyone">Everyone</option>
            <option value="contacts">My contacts</option>
            <option value="nobody">Nobody</option>
        </select>
    </label>
);

const PasswordField = ({ label, value, visible, onChange, onToggle, minLength }) => (
    <label className="hama-account-field">
        <span>{label}</span>
        <div>
            <Lock size={17} aria-hidden="true" />
            <input
                type={visible ? 'text' : 'password'}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                minLength={minLength}
                required
                autoComplete="new-password"
                aria-label={label}
            />
            <button type="button" onClick={onToggle} aria-label={visible ? 'Hide password' : 'Show password'}>
                {visible ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
        </div>
    </label>
);

const NotificationToggle = ({ label, description, checked, onChange }) => (
    <label className="hama-account-notification-toggle">
        <span>
            <strong>{label}</strong>
            <small>{description}</small>
        </span>
        <input
            type="checkbox"
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
            aria-label={label}
        />
    </label>
);

export default SettingsModal;
