import type { AllergenLabel, Diet, EtaBasis, OrderPeriod, OrderStatus } from '../types/api'

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

const inrExactFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function formatPaise(paise: number, options?: { exact?: boolean }): string {
  const rupees = paise / 100
  return (options?.exact ? inrExactFormatter : inrFormatter).format(rupees)
}

export function formatPriceBand(band: number): string {
  const clamped = Math.max(1, Math.min(4, Math.round(band)))
  return '₹'.repeat(clamped)
}

export function formatAllergen(label: string): string {
  const map: Record<AllergenLabel, string> = {
    dairy: 'Dairy',
    egg: 'Egg',
    gluten: 'Gluten',
    peanut: 'Peanut',
    shellfish: 'Shellfish',
    soy: 'Soy',
    tree_nut: 'Tree nut',
  }
  return map[label as AllergenLabel] ?? label.replace(/_/g, ' ')
}

export function formatDiet(diet: Diet | string): string {
  switch (diet) {
    case 'jain':
      return 'Jain'
    case 'veg':
      return 'Veg'
    case 'eggetarian':
      return 'Eggetarian'
    case 'egg':
      return 'Egg'
    case 'nonveg':
      return 'Non-veg'
    default:
      return diet
  }
}

export function formatEtaBasis(basis: EtaBasis | null | undefined): string {
  if (basis === 'profile_coordinates') return 'From saved coordinates'
  if (basis === 'city_centroid') return 'Approx. city center'
  return ''
}

export function formatPeriod(period: OrderPeriod | string): string {
  const map: Record<OrderPeriod, string> = {
    late_night: 'Late night (12–6 AM IST)',
    morning: 'Morning (6–11 AM IST)',
    lunch: 'Lunch (11 AM–4 PM IST)',
    evening: 'Evening (4–7 PM IST)',
    dinner: 'Dinner (7 PM–12 AM IST)',
  }
  return map[period as OrderPeriod] ?? period
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

export function formatTimeOnly(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date)
}

export function formatChatTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000)
  if (diffSec < 45) return 'Just now'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
  const now = new Date()
  const isToday = date.toDateString() === now.toDateString()
  if (isToday) return formatChatTime(iso)
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${formatChatTime(iso)}`
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
  }).format(date)
}

export function formatCountdown(expiresAt: string, nowMs: number): { label: string; expired: boolean; remainingSec: number } {
  const target = new Date(expiresAt).getTime()
  const remainingSec = Math.max(0, Math.floor((target - nowMs) / 1000))
  if (remainingSec <= 0) {
    return { label: 'Expired', expired: true, remainingSec: 0 }
  }
  const mins = Math.floor(remainingSec / 60)
  const secs = remainingSec % 60
  return {
    label: `${mins}:${secs.toString().padStart(2, '0')}`,
    expired: false,
    remainingSec,
  }
}

export const ORDER_LIFECYCLE_STEPS: Array<{ status: Exclude<OrderStatus, 'CANCELLED'>; label: string; description: string; offsetSec: number }> = [
  { status: 'PLACED', label: 'Order placed', description: 'Confirmed and sent to restaurant', offsetSec: 0 },
  { status: 'ACCEPTED', label: 'Accepted', description: 'Restaurant accepted your order', offsetSec: 10 },
  { status: 'PREPARING', label: 'Preparing', description: 'Freshly cooking your dishes', offsetSec: 20 },
  { status: 'OUT_FOR_DELIVERY', label: 'Out for delivery', description: 'On the way to your address', offsetSec: 60 },
  { status: 'DELIVERED', label: 'Delivered', description: 'Order arrived at your doorstep', offsetSec: 120 },
]

export const ORDER_STATUS_META: Record<OrderStatus, { label: string; tone: 'neutral' | 'warm' | 'info' | 'success' | 'danger' }> = {
  PLACED: { label: 'Placed', tone: 'warm' },
  ACCEPTED: { label: 'Accepted', tone: 'warm' },
  PREPARING: { label: 'Preparing', tone: 'info' },
  OUT_FOR_DELIVERY: { label: 'Out for delivery', tone: 'info' },
  DELIVERED: { label: 'Delivered', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
}

export const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'PLACED',
  'ACCEPTED',
  'PREPARING',
])

export const TERMINAL_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'DELIVERED',
  'CANCELLED',
])

export function isValidInrInput(value: string): boolean {
  if (value.trim() === '') return true
  return /^\d+(\.\d{1,2})?$/.test(value.trim())
}

export function getJwtExpiryMs(token: string): number | null {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')
    const payload = JSON.parse(atob(padded)) as { exp?: unknown }
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

export function createTurnId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0
    const v = ch === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

export function humanizeToolName(name: string): string {
  const labels: Record<string, string> = {
    get_profile: 'Checking your profile & diet rules',
    view_cart: 'Checking your cart',
    get_preferences: 'Checking your food preferences',
    search_restaurants: 'Searching matching restaurants',
    get_menu: 'Reading restaurant menu',
    add_to_cart: 'Adding item to cart',
    set_cart_budget: 'Updating your meal budget',
    update_cart_item: 'Updating item quantity',
    swap_cart_item: 'Swapping item in cart',
    clear_cart: 'Clearing your cart',
    replace_cart: 'Replacing cart items',
    preview_order: 'Preparing order summary',
    place_order: 'Placing your order',
    track_order: 'Checking order status',
    get_order_history: 'Loading past orders',
    cancel_order: 'Cancelling your order',
    update_profile: 'Updating your profile',
    unavailable_tool: 'Action not available',
  }
  return labels[name] ?? name.replace(/_/g, ' ')
}

export interface FriendlyToolError {
  status: 'blocked' | 'failed'
  message: string
}

export function describeToolError(code?: string | null): FriendlyToolError {
  if (!code) {
    return { status: 'failed', message: 'This step could not be completed.' }
  }
  const blockedMap: Record<string, string> = {
    CART_VERSION_REQUIRED: 'Refreshed cart check required before making this change.',
    CHECKOUT_REQUEST_REQUIRED: 'Checkout only starts when you ask to check out.',
    UNKNOWN_TOOL_ID: 'This item needs to be looked up from the menu first.',
    AMBIGUOUS_CART_ITEM: 'More than one cart item matched — clarification needed.',
    AMBIGUOUS_DISH_SELECTION: 'Multiple dish options matched — clarification needed.',
    EXPLICIT_CART_ACTION_REQUIRED: 'Waiting for a clear request to change your cart.',
    DUPLICATE_CART_ACTION: 'Skipped a duplicate change in the same message.',
    USE_EXACT_CART_EDIT: 'Used an exact quantity or swap edit instead of adding more.',
    USE_ADDITIVE_CART_EDIT: 'Added to the existing quantity instead of overwriting it.',
    EXPLICIT_CART_CLEAR_REQUIRED: 'Clearing the cart requires an explicit request.',
    EXPLICIT_CART_REPLACE_REQUIRED: 'Replacing the cart requires your explicit approval.',
    APPROVAL_REQUIRED: 'Review and confirm the proposed change in chat.',
    INVALID_OR_UNAUTHORIZED_CONSTRAINTS: 'Could not relax your saved diet, allergy, or budget rules.',
    TOOL_NOT_AVAILABLE: 'That action is not available in chat.',
    DIET_VIOLATION: 'This dish does not match your dietary preference.',
    ALLERGEN_VIOLATION: 'This dish contains an excluded allergen or has incomplete allergen info.',
    BUDGET_EXCEEDED: 'This item or cart total exceeds your budget limit.',
    DELIVERY_CITY_MISMATCH: 'This restaurant is outside your saved delivery city.',
    CART_RESTAURANT_CONFLICT: 'Your cart already has dishes from another restaurant.',
    ETA_EXCEEDED: 'Estimated delivery time is longer than your limit.',
    SPICE_VIOLATION: 'This dish is milder than your requested spice level.',
    ADDITIONAL_APPROVAL_REQUIRED: 'Orders above ₹2,000 require a second confirmation.',
    CANCELLATION_NOT_ALLOWED: 'This order is already out for delivery and cannot be cancelled.',
    PROFILE_RELAXATION_REQUIRES_PASSWORD: 'Relaxing saved safety settings requires your password on the Profile page.',
  }
  if (code in blockedMap) {
    return { status: 'blocked', message: blockedMap[code] }
  }
  const failedMap: Record<string, string> = {
    CART_VERSION_CONFLICT: 'Your cart changed while Genie was working. Review your cart and try again.',
    CART_EMPTY: 'Your cart is empty.',
    CART_ITEM_NOT_FOUND: 'That item is no longer in your cart.',
    DISH_NOT_FOUND: 'That dish could not be found.',
    RESTAURANT_NOT_FOUND: 'That restaurant could not be found.',
    RESTAURANT_CLOSED: 'This restaurant is currently closed.',
    INVALID_QUANTITY: 'The requested quantity is not valid.',
    CONFIRMATION_EXPIRED: 'This checkout preview expired. Request a new preview to continue.',
    CONFIRMATION_STALE: 'Your cart or profile changed. Request a new preview to continue.',
    CONFIRMATION_NOT_FOUND: 'That checkout preview is no longer available.',
    ORDER_NOT_FOUND: 'That order could not be found.',
    VALIDATION_ERROR: 'Some details for this step were not valid.',
    MCP_UNAVAILABLE: 'Could not confirm this step with the ordering service.',
    SERVICE_UNAVAILABLE: 'The ordering service is temporarily unavailable.',
    REQUEST_FAILED: 'This request could not be completed.',
  }
  if (code in failedMap) {
    return { status: 'failed', message: failedMap[code] }
  }
  return { status: 'failed', message: 'This step could not be completed.' }
}

export function shortOrderId(id: string): string {
  return id.slice(0, 8).toUpperCase()
}
