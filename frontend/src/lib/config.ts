import type { AllergenLabel, Diet } from '../types/api'

const rawApiBase = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '')

/**
 * Base URL for REST and SSE requests.
 * Empty string means same-origin (Vite dev proxy in local dev, nginx reverse proxy in Docker).
 */
export const API_BASE_URL = rawApiBase

/**
 * Configured remote MCP endpoint displayed on the Connect AI page.
 */
export const MCP_ENDPOINT_URL: string = (() => {
  const explicit = (import.meta.env.VITE_MCP_URL ?? '').trim().replace(/\/+$/, '')
  if (explicit) return explicit
  if (rawApiBase) return `${rawApiBase}/mcp`
  if (import.meta.env.DEV) return 'http://127.0.0.1:8000/mcp'
  if (typeof window !== 'undefined') return `${window.location.origin}/mcp`
  return 'http://127.0.0.1:8000/mcp'
})()

export const HIGH_VALUE_THRESHOLD_PAISE = 200_000

export const CITIES = [
  'Bengaluru',
  'Chennai',
  'Delhi',
  'Hyderabad',
  'Mumbai',
  'Pune',
] as const

export const CUISINES = [
  'Biryani',
  'Chinese',
  'Desserts',
  'Healthy',
  'North Indian',
  'Seafood',
  'South Indian',
  'Street Food',
] as const

export const DIET_OPTIONS: Array<{ value: Diet; label: string; shortLabel: string; description: string }> = [
  { value: 'jain', label: 'Jain', shortLabel: 'Jain', description: 'Vegetarian & Jain-friendly only' },
  { value: 'veg', label: 'Vegetarian', shortLabel: 'Veg', description: 'Strictly vegetarian dishes' },
  { value: 'eggetarian', label: 'Eggetarian', shortLabel: 'Egg', description: 'Vegetarian & egg dishes' },
  { value: 'nonveg', label: 'Non-vegetarian', shortLabel: 'Non-veg', description: 'All dishes allowed' },
]

export const DIET_RANK: Record<Diet, number> = {
  jain: 0,
  veg: 1,
  eggetarian: 2,
  nonveg: 3,
}

export const ALLERGEN_OPTIONS: Array<{ value: AllergenLabel; label: string }> = [
  { value: 'dairy', label: 'Dairy' },
  { value: 'egg', label: 'Egg' },
  { value: 'gluten', label: 'Gluten' },
  { value: 'peanut', label: 'Peanut' },
  { value: 'shellfish', label: 'Shellfish' },
  { value: 'soy', label: 'Soy' },
  { value: 'tree_nut', label: 'Tree nut' },
]

export interface McpToolDoc {
  name: string
  category: 'read' | 'mutation' | 'destructive'
  description: string
}

export const MCP_TOOLS: McpToolDoc[] = [
  { name: 'search_restaurants', category: 'read', description: 'Search eligible restaurants and dish previews using profile and active constraints.' },
  { name: 'get_menu', category: 'read', description: 'Retrieve the paginated eligible menu for a restaurant ID.' },
  { name: 'add_to_cart', category: 'mutation', description: 'Increment an eligible dish quantity in the shared cart with version checks.' },
  { name: 'view_cart', category: 'read', description: 'Read the authoritative shared cart, versions, effective constraints, and violations.' },
  { name: 'set_cart_budget', category: 'mutation', description: 'Set or revise the temporary whole-cart cap in INR, or pass null to remove it. Does not change the saved profile budget or items. Use only on explicit request.' },
  { name: 'preview_order', category: 'mutation', description: 'Create a 5-minute checkout preview snapshot without placing an order.' },
  { name: 'place_order', category: 'destructive', description: 'Consume an active confirmation ID; totals above ₹2,000 advance to stage-2 approval first.' },
  { name: 'track_order', category: 'read', description: 'Retrieve current status and lifecycle timeline for an owned order.' },
  { name: 'cancel_order', category: 'destructive', description: 'Cancel an owned order before OUT_FOR_DELIVERY (terminal).' },
  { name: 'update_cart_item', category: 'destructive', description: 'Set the exact quantity of a cart dish (zero removes it).' },
  { name: 'swap_cart_item', category: 'destructive', description: 'Atomically swap a cart item with an eligible dish from the same restaurant.' },
  { name: 'clear_cart', category: 'destructive', description: 'Empty the cart on explicit request and clear temporary constraints.' },
  { name: 'replace_cart', category: 'destructive', description: 'Atomically replace the entire cart with a validated single-restaurant selection.' },
  { name: 'get_profile', category: 'read', description: 'Read delivery settings, diet, allergies, budget, and ordinary preferences.' },
  { name: 'update_profile', category: 'mutation', description: 'Update ordinary settings or tighten constraints (never accepts passwords or relaxes safety).' },
  { name: 'get_preferences', category: 'read', description: 'Read delivered-order learned preferences and learning settings.' },
  { name: 'get_order_history', category: 'read', description: 'Read a paginated list of past orders, newest first.' },
]
