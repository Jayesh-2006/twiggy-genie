export type Diet = 'jain' | 'veg' | 'eggetarian' | 'nonveg'

export type AllergenLabel =
  | 'dairy'
  | 'egg'
  | 'gluten'
  | 'peanut'
  | 'shellfish'
  | 'soy'
  | 'tree_nut'

export type EtaBasis = 'profile_coordinates' | 'city_centroid'

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'

export type OrderPeriod =
  | 'late_night'
  | 'morning'
  | 'lunch'
  | 'evening'
  | 'dinner'

export interface ValidationField {
  field: Array<string | number>
  type: string
}

export interface ApiErrorPayload {
  code: string
  message: string
  details?: ValidationField[] | Record<string, unknown> | null
}

export interface HealthResponse {
  status: string
}

export interface ReadinessResponse {
  status: string
}

export interface EvalTokenRequest {
  diet: Diet
  allergens: AllergenLabel[]
  city: string
  budget?: number | string | null
}

export interface SignupRequest extends EvalTokenRequest {
  name: string
  email: string
  password: string
  address: string
  lat?: number | null
  lng?: number | null
  favorite_cuisines?: string[]
  preferred_spice?: number | null
}

export interface LoginRequest {
  email: string
  password: string
}

export interface TokenResponse {
  token: string
}

export interface ProfileResponse {
  user_id: string
  name: string
  email: string | null
  city: string
  address: string | null
  lat: number | null
  lng: number | null
  diet: Diet
  allergens: string[]
  budget: number | null
  default_budget_paise: number | null
  favorite_cuisines: string[]
  preferred_spice: number | null
  version: number
  updated_at: string
}

export interface AuthResponse extends TokenResponse {
  profile: ProfileResponse
}

export interface ProfilePatch {
  city?: string
  address?: string | null
  lat?: number | null
  lng?: number | null
  diet?: Diet
  allergens?: AllergenLabel[]
  budget?: number | string | null
  favorite_cuisines?: string[]
  preferred_spice?: number | null
  expected_version?: number | null
  current_password?: string | null
}

export interface ActiveConstraints {
  diet?: Diet | null
  allergens: AllergenLabel[]
  budget_paise?: number | null
  budget_override_paise?: number | null
  budget_override_profile_version?: number | null
  max_price_paise?: number | null
  max_eta?: number | null
  spice_min?: number | null
}

export interface SafetyConstraints {
  diet: Diet
  allergens: string[]
  max_price_paise: number | null
}

export interface CartConstraintRequest {
  diet?: Diet | null
  allergens?: AllergenLabel[]
  budget?: number | string | null
  budget_override?: number | string | null
  max_price?: number | string | null
  max_eta?: number | null
  spice_min?: number | null
}

export interface CartItemResponse {
  dish_id: string
  name: string
  quantity: number
  unit_price_paise: number
  line_total_paise: number
}

export interface CartRestaurant {
  id: string
  name: string
  city: string
  is_open: boolean
}

export interface CartViolation {
  code: string
  message: string
  dish_id?: string | null
}

export interface CartResponse {
  id: string
  version: number
  profile_version: number
  restaurant_id: string | null
  restaurant: CartRestaurant | null
  items: CartItemResponse[]
  total_paise: number
  total: number
  eta_minutes: number | null
  eta_basis: EtaBasis | null
  distance_km: number | null
  constraints: ActiveConstraints
  active_constraints: ActiveConstraints
  is_valid: boolean
  violations: CartViolation[]
}

export interface ProfileUpdateResponse extends ProfileResponse {
  cart: CartResponse
}

export interface LearnedCuisine {
  cuisine: string
  score: number
}

export interface LearnedRestaurant {
  restaurant_id: string
  name: string
  score: number
}

export interface LearnedDish {
  dish_id: string
  name: string
  score: number
}

export interface LearnedPeriod {
  period: OrderPeriod
  score: number
}

export interface LearnedPreferencesSummary {
  favorite_cuisines?: LearnedCuisine[]
  favorite_restaurants?: LearnedRestaurant[]
  favorite_dishes?: LearnedDish[]
  preferred_spice?: number | null
  average_order_total_paise?: number
  usual_order_periods?: LearnedPeriod[]
}

export interface PreferencesResponse {
  learning_enabled: boolean
  learned_preferences: LearnedPreferencesSummary
  orders_analyzed: number
  reset_at: string | null
  updated_at: string
}

export interface PreferenceSettingsPatch {
  learning_enabled: boolean
}

export interface SearchFilters {
  city?: string
  cuisine?: string
  query?: string
  diet?: Diet
  allergens?: AllergenLabel[]
  max_price?: string | number
  budget?: string | number
  budget_override?: string | number
  min_rating?: string | number
  max_eta?: string | number
  spice_min?: string | number
  offset?: number
  limit?: number
}

export interface DishSummary {
  id: string
  restaurant_id: string
  name: string
  veg_type: 'veg' | 'egg' | 'nonveg' | string
  jain_friendly: boolean
  spice_level: number
  allergens: string[]
  price_paise: number
  price: number
  prep_minutes: number
  rating: number
  eta_minutes: number
}

export interface RestaurantSummary {
  id: string
  name: string
  city: string
  cuisine: string
  rating: number
  is_open: boolean
  open_hours: string
  price_band: number
  distance_km: number
  eta_basis: EtaBasis
}

export interface RestaurantMatch extends RestaurantSummary {
  dishes: DishSummary[]
  eligible_dish_count: number
}

export interface SearchResponse {
  city: string
  constraints: SafetyConstraints
  restaurants: RestaurantMatch[]
  total: intLike
  limit: number
  offset: number
}

type intLike = number

export interface MenuResponse {
  restaurant: RestaurantSummary
  constraints: SafetyConstraints
  dishes: DishSummary[]
  total: number
  limit: number
  offset: number
}

export interface AddCartItem {
  dish_id: string
  quantity?: number
  expected_version?: number | null
  constraints?: CartConstraintRequest | null
}

export interface SetCartItem {
  quantity: number
  expected_version?: number | null
  constraints?: CartConstraintRequest | null
}

export interface SwapCartItem {
  old_dish_id: string
  new_dish_id: string
  quantity?: number | null
  expected_version?: number | null
  constraints?: CartConstraintRequest | null
}

export interface ReplacementItem {
  dish_id: string
  quantity?: number
}

export interface ReplaceCart {
  items: ReplacementItem[]
  expected_version: number
  constraints?: CartConstraintRequest | null
}

export interface CartBudgetRequest {
  budget: number | string | null
  expected_version: number
}

export interface PreviewRequest {
  expected_version?: number | null
}

export interface ConfirmationRequest {
  confirmation_id: string
}

export interface DeliverySnapshot {
  city: string
  address: string | null
  lat: number | null
  lng: number | null
}

export interface PreviewItem extends CartItemResponse {
  veg_type: string
  jain_friendly: boolean
  allergens: string[]
  spice_level: number
}

export interface PreviewSummary extends Omit<CartResponse, 'items'> {
  items: PreviewItem[]
  delivery: DeliverySnapshot
}

export interface PreviewResponse {
  confirmation_id: string
  expires_at: string
  cart_version: number
  profile_version: number
  summary: PreviewSummary
  requires_additional_approval: boolean
  approval_stage: 1 | 2
}

export interface CheckoutPreview {
  summary: PreviewSummary
  expires_at: string
  approval_stage: 1 | 2
  requires_additional_approval: boolean
}

export interface OrderEvent {
  status: OrderStatus
  occurred_at: string
}

export interface OrderResponse {
  order_id: string
  restaurant_id: string
  status: OrderStatus
  items: PreviewItem[]
  total_paise: number
  placed_at: string
  eta_minutes: number
  timeline: OrderEvent[]
}

export interface OrderHistoryResponse {
  orders: OrderResponse[]
  total: number
  offset: number
  limit: number
}

export interface ChatRequest {
  conversation_id?: string | null
  turn_id: string
  message: string
  approval_turn_id?: string | null
}

export interface ToolCallSummary {
  name: string
  ok: boolean
  code?: string | null
}

export interface ChatResponse {
  conversation_id: string
  turn_id: string
  message: string
  tool_calls: ToolCallSummary[]
  preview: CheckoutPreview | null
  order: OrderResponse | null
}

export interface ConversationMessage {
  id: string
  role: 'user' | 'assistant'
  created_at: string
  text: string
  turn_id: string
  tool_calls: ToolCallSummary[]
  error_code?: string | null
  preview?: CheckoutPreview | null
  order?: OrderResponse | null
}

export interface ConversationResponse {
  conversation_id: string
  version: number
  messages: ConversationMessage[]
  pending_preview: CheckoutPreview | null
}

// SSE payloads from POST /api/chat (Accept: text/event-stream)
export interface ChatTurnStartedEvent {
  conversation_id: string
  turn_id: string
}

export interface ChatToolStartEvent {
  call_id: string
  name: string
  label: string
}

export interface ChatToolResultEvent {
  call_id: string
  name: string
  ok: boolean
  code?: string | null
  summary: string
}

export interface ChatCartUpdatedEvent {
  cart?: CartResponse
  refresh_required?: boolean
}

export interface ChatOrderUpdatedEvent {
  order: OrderResponse
}

export interface ChatTextDeltaEvent {
  delta: string
}

export interface ChatDoneEvent {
  conversation_id: string
  turn_id: string
}

export interface ChatErrorEvent {
  code: string
  message: string
  conversation_id: string
  turn_id: string
  check_cart?: boolean
  retryable?: boolean
}

// SSE payloads from GET /api/orders/{order_id}/events
export interface OrderStreamDoneEvent {
  order_id: string
  status: OrderStatus
}

export interface OrderStreamErrorEvent {
  code: string
  message: string
  retryable: boolean
}
