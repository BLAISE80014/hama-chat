const focusedConversationKey = 'isano:focused-conversation'
const tabId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`

export const updateFocusedConversation = (conversationId) => {
    try {
        const existing = JSON.parse(localStorage.getItem(focusedConversationKey) || 'null')
        if (
            conversationId &&
            document.visibilityState === 'visible' &&
            document.hasFocus()
        ) {
            localStorage.setItem(focusedConversationKey, JSON.stringify({
                conversationId: String(conversationId),
                tabId,
                updatedAt: Date.now(),
            }))
        } else if (existing?.tabId === tabId) {
            localStorage.removeItem(focusedConversationKey)
        }
    } catch (error) {
        console.warn('Could not synchronize the active conversation between tabs:', error)
    }
}

export const clearFocusedConversation = () => {
    try {
        const existing = JSON.parse(localStorage.getItem(focusedConversationKey) || 'null')
        if (existing?.tabId === tabId) localStorage.removeItem(focusedConversationKey)
    } catch (error) {
        console.warn('Could not clear the active conversation for this tab:', error)
    }
}

export const isConversationFocusedInAnotherTab = (conversationId) => {
    try {
        const activeConversation = JSON.parse(localStorage.getItem(focusedConversationKey) || 'null')
        return activeConversation?.conversationId === String(conversationId) &&
            Date.now() - activeConversation.updatedAt < 5000
    } catch (error) {
        console.warn('Could not check the active conversation in other tabs:', error)
        return false
    }
}
