const TOKEN_KEY = 'twiggy_session_token'
const CONVERSATIONS_PREFIX = 'twiggy_conversations_v1_'
const ACTIVE_CONV_PREFIX = 'twiggy_active_conversation_v1_'
const DRAFT_PREFIX = 'twiggy_genie_draft_v1_'

export interface SavedConversationMeta {
  id: string
  title: string
  updatedAt: string
}

export function readSessionToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function writeSessionToken(token: string | null): void {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_KEY, token)
    } else {
      sessionStorage.removeItem(TOKEN_KEY)
    }
  } catch {
    // Ignore storage unavailability; in-memory state still works.
  }
}

export function listSavedConversations(userId: string): SavedConversationMeta[] {
  try {
    const raw = localStorage.getItem(CONVERSATIONS_PREFIX + userId)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is SavedConversationMeta =>
        item && typeof item.id === 'string' && typeof item.title === 'string' && typeof item.updatedAt === 'string',
    )
  } catch {
    return []
  }
}

export function upsertSavedConversation(userId: string, meta: SavedConversationMeta): SavedConversationMeta[] {
  const existing = listSavedConversations(userId).filter((c) => c.id !== meta.id)
  const next = [meta, ...existing].slice(0, 25)
  try {
    localStorage.setItem(CONVERSATIONS_PREFIX + userId, JSON.stringify(next))
  } catch {
    // Ignore quota failures.
  }
  return next
}

export function removeSavedConversation(userId: string, conversationId: string): SavedConversationMeta[] {
  const next = listSavedConversations(userId).filter((c) => c.id !== conversationId)
  try {
    localStorage.setItem(CONVERSATIONS_PREFIX + userId, JSON.stringify(next))
  } catch {
    // Ignore quota failures.
  }
  return next
}

export function readActiveConversationId(userId: string): string | null {
  try {
    return sessionStorage.getItem(ACTIVE_CONV_PREFIX + userId)
  } catch {
    return null
  }
}

export function writeActiveConversationId(userId: string, conversationId: string | null): void {
  try {
    if (conversationId) {
      sessionStorage.setItem(ACTIVE_CONV_PREFIX + userId, conversationId)
    } else {
      sessionStorage.removeItem(ACTIVE_CONV_PREFIX + userId)
    }
  } catch {
    // Ignore storage unavailability.
  }
}

export function readGenieDraft(userId: string): string {
  try {
    return sessionStorage.getItem(DRAFT_PREFIX + userId) ?? ''
  } catch {
    return ''
  }
}

export function writeGenieDraft(userId: string, draft: string): void {
  try {
    if (draft) {
      sessionStorage.setItem(DRAFT_PREFIX + userId, draft)
    } else {
      sessionStorage.removeItem(DRAFT_PREFIX + userId)
    }
  } catch {
    // Ignore storage unavailability.
  }
}

export function clearGenieSessionData(userId?: string): void {
  try {
    if (userId) {
      sessionStorage.removeItem(ACTIVE_CONV_PREFIX + userId)
      sessionStorage.removeItem(DRAFT_PREFIX + userId)
      return
    }
    const keysToRemove: string[] = []
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i)
      if (key && (key.startsWith(ACTIVE_CONV_PREFIX) || key.startsWith(DRAFT_PREFIX))) {
        keysToRemove.push(key)
      }
    }
    for (const key of keysToRemove) {
      sessionStorage.removeItem(key)
    }
  } catch {
    // Ignore storage unavailability.
  }
}
