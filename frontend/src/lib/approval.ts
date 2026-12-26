import type { ChatResponse, ConversationMessage, ToolCallSummary, CheckoutPreview } from '../types/api'

/**
 * Exact standalone approval/decline replies accepted by ChatRequest.validate_approval_reference.
 * Used solely to decide whether to attach `approval_turn_id` on typed replies (avoiding HTTP 422
 * on ordinary chat messages) — the backend remains authoritative for all approval decisions.
 */
const APPROVAL_REPLIES: ReadonlySet<string> = new Set([
  'yes',
  'yes please',
  'confirm',
  'confirmed',
  'confirm order',
  'confirm the order',
  'yes confirm',
  'yes place order',
  'yes place the order',
  'yes go ahead',
  'go ahead',
  'proceed',
  'haan',
  'ha',
  'han',
  'haan ji',
  'haan kar do',
  'हाँ',
  'हां',
  'हाँ कर दो',
  'yes i confirm',
  'yes i approve',
  'approve',
  'confirm final order',
  'yes confirm final order',
])

const DECLINE_REPLIES: ReadonlySet<string> = new Set([
  'nahi',
  'nahin',
  'नहीं',
  'नही',
  'no',
  'no thanks',
  'no thank you',
  'cancel',
  'cancel checkout',
  "don't order",
  'do not order',
])

/**
 * Exact server-emitted prefix when an intervening turn leaves a sensitive cart proposal pending
 * without re-emitting an `APPROVAL_REQUIRED` tool trace.
 */
const PENDING_CART_ACTION_REMINDER =
  'Your proposed cart change is still pending. Reply yes or no before continuing.'

export function normalizeApprovalReply(message: string): string {
  return message
    .toLowerCase()
    .replace(/[,.!?]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .join(' ')
}

export function isStandaloneApprovalOrDecline(message: string): boolean {
  const normalized = normalizeApprovalReply(message)
  if (!normalized) return false
  if (!message.includes('?') && APPROVAL_REPLIES.has(normalized)) return true
  return DECLINE_REPLIES.has(normalized)
}

export function isProposalMessage(message: {
  role?: 'user' | 'assistant'
  error_code?: string | null
  preview?: CheckoutPreview | null
  tool_calls?: ToolCallSummary[]
  text?: string
}): boolean {
  if (message.role && message.role !== 'assistant') return false
  if (message.error_code) return false
  if (message.preview != null) return true
  if (message.tool_calls?.some((call) => call.code === 'APPROVAL_REQUIRED')) return true
  if (message.text?.startsWith(PENDING_CART_ACTION_REMINDER)) return true
  return false
}

export function getActiveProposalTurnId(
  messages: ReadonlyArray<
    Pick<ConversationMessage, 'role' | 'turn_id' | 'error_code' | 'preview' | 'tool_calls' | 'text'>
  >,
): string | null {
  const latest = messages[messages.length - 1]
  if (!latest || latest.role !== 'assistant' || !isProposalMessage(latest)) {
    return null
  }
  return latest.turn_id
}

export function getResponseProposalTurnId(response: ChatResponse): string | null {
  return isProposalMessage({
    role: 'assistant',
    preview: response.preview,
    tool_calls: response.tool_calls,
    text: response.message,
  })
    ? response.turn_id
    : null
}

export function resolveApprovalTurnId(params: {
  conversationId: string | null
  message: string
  activeProposalTurnId: string | null
  explicitApprovalTurnId?: string | null
}): string | undefined {
  if (!params.conversationId) return undefined
  if (params.explicitApprovalTurnId) return params.explicitApprovalTurnId
  if (params.activeProposalTurnId && isStandaloneApprovalOrDecline(params.message)) {
    return params.activeProposalTurnId
  }
  return undefined
}
