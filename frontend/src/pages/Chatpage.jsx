import React, { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronRight, Crown, LogOut, Search, Settings, SquarePen } from 'lucide-react'
import { useChatStore } from '../store/useChatStore'
import { useAuthStore } from '../store/useAuthStore'
import ProfileHeader from '../components/ProfileHeader'
import ActiveTabSwitch from '../components/ActiveTabSwitch'
import ChatList from '../components/ChatList'
import ContactList from '../components/ContactList'
import ChatContainer from '../components/ChatContainer'
import NoChatConversation from '../components/NoChatConversation'
import useWindowSize from '../hooks/useWindowSize'
import ReceiverProfileDrawer from '../components/ReceiverProfileDrawer'
import SettingsModal from '../components/SettingsModal'
import CallOverlay from '../components/CallOverlay'
import MediaLibrary from '../components/MediaLibrary'
import StatusPage from '../components/StatusPage'
import StatusViewer from '../components/StatusViewer'
import { useStatusStore } from '../store/useStatusStore'
import { clearFocusedConversation, updateFocusedConversation } from '../lib/activeConversation'

const Chatpage = () => {
  const {
    ActiveTab,
    selectedUser,
    chats,
    setActiveTab,
    setSelectedUser,
    showReceiverProfile,
    setShowReceiverProfile,
  } = useChatStore()
  const { logout, socket } = useAuthStore()
  const [searchParams, setSearchParams] = useSearchParams()
  const conversationId = searchParams.get('conversation')
  const selectedConversationId = selectedUser?._id ? String(selectedUser._id) : null
  const { isMobile, isTablet } = useWindowSize()
  const [searchQuery, setSearchQuery] = useState('')
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [settingsInitialSection, setSettingsInitialSection] = useState('profile')
  const loadStatuses = useStatusStore((state) => state.loadStatuses)
  const subscribeToStatusEvents = useStatusStore((state) => state.subscribeToStatusEvents)
  const activeViewerUserId = useStatusStore((state) => state.activeViewerUserId)
  const isFeaturePage = ActiveTab === 'media' || ActiveTab === 'status'
  const featurePage = ActiveTab === 'media' ? <MediaLibrary /> : <StatusPage />
  const showDockedProfile = Boolean(
    selectedUser &&
    showReceiverProfile &&
    !isFeaturePage &&
    !isTablet
  )
  const openAccountProfile = () => {
    setSettingsInitialSection('profile')
    setIsSettingsOpen(true)
  }
  const openAccountSettings = () => {
    setSettingsInitialSection('security')
    setIsSettingsOpen(true)
  }

  useEffect(() => {
    if (!socket) return undefined
    void loadStatuses()
    return subscribeToStatusEvents()
  }, [socket, loadStatuses, subscribeToStatusEvents])

  useEffect(() => {
    if (!conversationId) return
    const conversation = chats.find((chat) => String(chat._id) === conversationId)
    if (!conversation) return

    setActiveTab('chats')
    setSelectedUser(conversation)
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      next.delete('conversation')
      return next
    }, { replace: true })
  }, [chats, conversationId, setActiveTab, setSearchParams, setSelectedUser])

  useEffect(() => {
    const updateActiveConversation = () => updateFocusedConversation(selectedConversationId)
    const clearActiveConversation = () => clearFocusedConversation()
    updateActiveConversation()
    const heartbeat = selectedConversationId
      ? window.setInterval(updateActiveConversation, 2000)
      : null
    window.addEventListener('focus', updateActiveConversation)
    window.addEventListener('blur', updateActiveConversation)
    window.addEventListener('pagehide', clearActiveConversation)
    document.addEventListener('visibilitychange', updateActiveConversation)

    return () => {
      if (heartbeat) window.clearInterval(heartbeat)
      clearActiveConversation()
      window.removeEventListener('focus', updateActiveConversation)
      window.removeEventListener('blur', updateActiveConversation)
      window.removeEventListener('pagehide', clearActiveConversation)
      document.removeEventListener('visibilitychange', updateActiveConversation)
    }
  }, [selectedConversationId])

  useEffect(() => {
    if (isMobile || isTablet) return
    setShowReceiverProfile(Boolean(selectedUser))
  }, [isMobile, isTablet, selectedUser, setShowReceiverProfile])

  const conversationList = ActiveTab === 'contacts'
    ? <ContactList searchQuery={searchQuery} />
    : <ChatList searchQuery={searchQuery} />

  const listPanel = (
    <section className="hama-conversations">
      <header className="hama-list-heading">
        <h1>{ActiveTab === 'chats' ? 'Chats' : 'Contacts'}</h1>
        <button
          type="button"
          className="hama-new-chat"
          onClick={() => setActiveTab('contacts')}
          aria-label="Start a new chat"
          title="New chat"
        >
          <SquarePen size={19} />
        </button>
      </header>
      <label className="hama-search">
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder={ActiveTab === 'contacts' ? 'Search contacts...' : 'Search conversations...'}
          aria-label="Search conversations and contacts"
        />
      </label>
      <div className="hama-conversation-list custom-scroll">
        {conversationList}
      </div>
    </section>
  )

  const desktopSidebar = (
    <aside className="hama-left-panel">
      <header className="hama-left-brand-row">
        <div className="hama-brand">
          <span className="hama-brand-mark">
            <img className="isano-brand-image" src="/isano-chat-community.png" alt="" />
          </span>
          <span className="hama-brand-copy">
            <strong>ISANO CHAT</strong>
            <small>Chat · Connect · Share</small>
          </span>
        </div>
        <button
          type="button"
          className="hama-new-chat"
          onClick={() => setActiveTab('contacts')}
          aria-label="Start a new chat"
          title="Start a new chat"
        >
          <SquarePen size={17} />
        </button>
      </header>

      <label className="hama-search">
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder={ActiveTab === 'contacts' ? 'Search contacts...' : 'Search conversations...'}
          aria-label="Search conversations and contacts"
        />
      </label>

      <div className="hama-conversation-list custom-scroll">
        {conversationList}
      </div>

      <div className="hama-left-footer">
        <div className="hama-premium-banner" aria-label="ISANO CHAT Premium">
          <span className="hama-premium-crown"><Crown size={24} fill="currentColor" /></span>
          <span>
            <strong>ISANO CHAT Premium</strong>
            <small>Chat better, together!</small>
          </span>
          <ChevronRight size={20} aria-hidden="true" />
        </div>

        <div className="hama-left-account-actions">
          <ProfileHeader onOpenSettings={openAccountProfile} />
          <button type="button" onClick={logout} aria-label="Log out" title="Log out">
            <LogOut size={18} />
          </button>
        </div>

        <div className="hama-bottom-navigation">
          <ActiveTabSwitch />
          <button
            type="button"
            className="hama-bottom-nav-settings"
            onClick={openAccountSettings}
            aria-label="Settings"
            title="Settings"
          >
            <Settings size={19} />
            <span>Settings</span>
          </button>
        </div>
      </div>
    </aside>
  )

  if (isMobile) {
    return (
      <div className="hama-page hama-mobile-page">
        <ReceiverProfileDrawer />
        {selectedUser && !isFeaturePage ? (
          <div className="hama-mobile-chat">
            <ChatContainer />
          </div>
        ) : (
          <div className="hama-mobile-shell">
            <header className="hama-mobile-top">
              <div className="hama-brand">
                <span className="hama-brand-mark">
                  <img className="isano-brand-image" src="/isano-chat-community.png" alt="" />
                </span>
                <span className="hama-brand-copy">
                  <strong>ISANO CHAT</strong>
                  <small>Connect · Chat · Share</small>
                </span>
              </div>
              <div className="hama-mobile-account-actions">
                <button type="button" onClick={openAccountSettings} aria-label="Settings">
                  <Settings size={19} />
                </button>
                <button type="button" onClick={logout} aria-label="Log out">
                  <LogOut size={19} />
                </button>
              </div>
            </header>
            <ProfileHeader onOpenSettings={openAccountProfile} />
            <div className="hama-premium-banner hama-mobile-premium" aria-label="ISANO CHAT Premium">
              <span className="hama-premium-crown"><Crown size={22} fill="currentColor" /></span>
              <span>
                <strong>ISANO CHAT Premium</strong>
                <small>Chat better, together!</small>
              </span>
              <ChevronRight size={19} aria-hidden="true" />
            </div>
            <ActiveTabSwitch />
            {isFeaturePage
              ? <div className="hama-mobile-feature">{featurePage}</div>
              : listPanel}
          </div>
        )}
        <CallOverlay />
        <StatusViewer key={activeViewerUserId || 'closed'} />
        {isSettingsOpen && (
          <SettingsModal
            isOpen
            initialSection={settingsInitialSection}
            onClose={() => setIsSettingsOpen(false)}
          />
        )}
      </div>
    )
  }

  return (
    <div className={`hama-page ${isTablet ? 'hama-page--tablet' : ''}`}>
      <div className={`hama-app-shell ${isTablet ? 'hama-app-shell--tablet' : ''} ${showDockedProfile ? 'has-contact-profile' : ''}`}>
        {desktopSidebar}
        {isFeaturePage ? (
          <main className="hama-feature-workspace">{featurePage}</main>
        ) : (
          <main className="hama-conversation-view">
            {selectedUser ? <ChatContainer /> : <NoChatConversation />}
          </main>
        )}
        {showDockedProfile && (
          <ReceiverProfileDrawer
            docked
            onDismiss={() => setShowReceiverProfile(false)}
          />
        )}
      </div>
      {isTablet && <ReceiverProfileDrawer />}
      <CallOverlay />
      <StatusViewer key={activeViewerUserId || 'closed'} />
      {isSettingsOpen && (
        <SettingsModal
          isOpen
          initialSection={settingsInitialSection}
          onClose={() => setIsSettingsOpen(false)}
        />
      )}
    </div>
  )
}

export default Chatpage
