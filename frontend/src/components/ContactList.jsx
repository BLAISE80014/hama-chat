import React, { useEffect } from 'react'
import { Search } from 'lucide-react'
import UserLoadingSkeleton from './UserLoadingSkeleton'
import { useChatStore } from '../store/useChatStore'
import { useAuthStore } from '../store/useAuthStore'
import StatusAvatar from './StatusAvatar'

const ContactList = ({ searchQuery = '' }) => {
  const { allcontacts, selectedUser, setSelectedUser, setShowReceiverProfile, getAllContacts, isUsersLoading } = useChatStore()
  const { onlineUsers } = useAuthStore()
  const onlineIds = new Set(onlineUsers.map(String))
  const query = searchQuery.trim().toLocaleLowerCase()
  const visibleContacts = allcontacts.filter((contact) =>
    contact.fullName?.toLocaleLowerCase().includes(query) ||
    contact.username?.toLocaleLowerCase().includes(query)
  )

  useEffect(() => {
    getAllContacts()
  }, [getAllContacts])

  if (isUsersLoading) return <UserLoadingSkeleton />
  if (!visibleContacts.length) {
    return (
      <div className="hama-empty-list">
        <span className="hama-empty-conversation-icon"><Search size={25} /></span>
        <strong>No contacts found</strong>
        <span>Try another name.</span>
      </div>
    )
  }

  return (
    <div className="hama-chat-list">
      {visibleContacts.map((contact) => {
        const contactId = String(contact._id)
        const isSelected = contactId === String(selectedUser?._id)
        return (
          <div
            key={contact._id}
            className={`hama-chat-row ${isSelected ? 'is-selected' : ''}`}
          >
            <StatusAvatar
              user={contact}
              online={onlineIds.has(contactId)}
              className="hama-list-avatar"
              onAvatarClick={() => {
                setSelectedUser(contact)
                setShowReceiverProfile(true)
              }}
            />
            <button
              type="button"
              onClick={(event) => {
                setSelectedUser(contact)
                if (event.target.closest('.hama-contact-row-name')) setShowReceiverProfile(true)
              }}
              className="hama-chat-row-content"
              aria-current={isSelected ? 'true' : undefined}
            >
              <span className="hama-chat-row-body">
                <span className="hama-chat-row-top">
                  <strong className="hama-contact-row-name">{contact.fullName}</strong>
                </span>
                <span className="hama-chat-row-bottom">
                  <span className="hama-chat-preview">
                    {onlineIds.has(contactId) ? 'Online now' : 'Start a conversation'}
                  </span>
                </span>
              </span>
            </button>
          </div>
        )
      })}
    </div>
  )
}

export default ContactList
