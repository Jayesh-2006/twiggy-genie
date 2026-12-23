import { API_BASE_URL } from './config'
import type {
  AddCartItem,
  ApiErrorPayload,
  AuthResponse,
  CartBudgetRequest,
  CartResponse,
  ChatRequest,
  ChatResponse,
  ConfirmationRequest,
  ConversationResponse,
  LoginRequest,
  MenuResponse,
  OrderHistoryResponse,
  OrderResponse,
  PreferenceSettingsPatch,
  PreferencesResponse,
  PreviewRequest,
  PreviewResponse,
  ProfilePatch,
  ProfileResponse,
  ProfileUpdateResponse,
  ReplaceCart,
  SearchFilters,
  SearchResponse,
  SetCartItem,
  SignupRequest,
  SwapCartItem,
  ValidationField,
} from '../types/api'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: ValidationField[] | Record<string, unknown> | null

  constructor(
    status: number,
    code: string,
    message: string,
    details?: ValidationField[] | Record<string, unknown> | null,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }

  get validationFields(): ValidationField[] {
    return Array.isArray(this.details) ? this.details : []
  }

  get detailObject(): Record<string, unknown> | null {
    return this.details && !Array.isArray(this.details) ? this.details : null
  }
}

type UnauthorizedHandler = () => void
let tokenGetter: () => string | null = () => null
let unauthorizedHandler: UnauthorizedHandler | null = null

export function configureApiAuth(
  getToken: () => string | null,
  onUnauthorized: UnauthorizedHandler,
): void {
  tokenGetter = getToken
  unauthorizedHandler = onUnauthorized
}

function buildUrl(path: string, query?: URLSearchParams): string {
  const qs = query?.toString()
  return `${API_BASE_URL}${path}${qs ? `?${qs}` : ''}`
}

export async function parseErrorResponse(response: Response): Promise<ApiError> {
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    try {
      const body = (await response.json()) as Partial<ApiErrorPayload>
      if (body && typeof body.message === 'string') {
        return new ApiError(
          response.status,
          typeof body.code === 'string' ? body.code : `HTTP_${response.status}`,
          body.message,
          body.details ?? null,
        )
      }
    } catch {
      // Fallback below
    }
  }
  return new ApiError(
    response.status,
    `HTTP_${response.status}`,
    response.status >= 500
      ? 'The service is temporarily unavailable. Please try again shortly.'
      : `Request failed with status ${response.status}.`,
  )
}

interface RequestOptions extends RequestInit {
  auth?: boolean
  skipUnauthorizedRedirect?: boolean
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { auth = true, skipUnauthorizedRedirect = false, headers: rawHeaders, ...init } = options
  const headers = new Headers(rawHeaders)
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json')
  }
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  if (auth) {
    const token = tokenGetter()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers })
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Could not reach Twiggy server. Please check your connection and try again.',
    )
  }

  if (!response.ok) {
    const error = await parseErrorResponse(response)
    if (response.status === 401 && auth && !skipUnauthorizedRedirect) {
      unauthorizedHandler?.()
    }
    throw error
  }

  return (await response.json()) as T
}

export async function openAuthenticatedStream(
  path: string,
  options: { method: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal },
): Promise<Response> {
  const headers = new Headers({
    Accept: 'text/event-stream',
  })
  const token = tokenGetter()
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  let body: string | undefined
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.body)
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method,
      headers,
      body,
      signal: options.signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err
    }
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Could not connect to live stream. Check your connection and try again.',
    )
  }

  if (!response.ok) {
    const error = await parseErrorResponse(response)
    if (response.status === 401) {
      unauthorizedHandler?.()
    }
    throw error
  }

  return response
}

function toCatalogueParams(filters: SearchFilters): URLSearchParams {
  const params = new URLSearchParams()
  const setIfPresent = (key: string, val: string | number | undefined) => {
    if (val === undefined || val === '') return
    params.set(key, String(val))
  }
  setIfPresent('city', filters.city?.trim())
  setIfPresent('cuisine', filters.cuisine?.trim())
  setIfPresent('query', filters.query?.trim())
  setIfPresent('diet', filters.diet)
  if (filters.allergens && filters.allergens.length > 0) {
    for (const allergen of filters.allergens) {
      params.append('allergens', allergen)
    }
  }
  setIfPresent('max_price', filters.max_price)
  setIfPresent('budget', filters.budget)
  setIfPresent('budget_override', filters.budget_override)
  setIfPresent('min_rating', filters.min_rating)
  setIfPresent('max_eta', filters.max_eta)
  setIfPresent('spice_min', filters.spice_min)
  setIfPresent('offset', filters.offset)
  setIfPresent('limit', filters.limit)
  return params
}

export function formatApiError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.validationFields.length > 0) {
      const names = err.validationFields
        .map((f) => f.field.filter((p) => p !== 'body' && p !== 'query').join('.'))
        .filter(Boolean)
      if (names.length > 0) {
        return `${err.message}: ${Array.from(new Set(names)).join(', ')}`
      }
    }
    return err.message
  }
  if (err instanceof Error) return err.message
  return 'Something went wrong. Please try again.'
}

export const api = {
  // Auth
  signup: (body: SignupRequest) =>
    request<AuthResponse>('/api/auth/signup', {
      method: 'POST',
      auth: false,
      skipUnauthorizedRedirect: true,
      body: JSON.stringify(body),
    }),
  login: (body: LoginRequest) =>
    request<AuthResponse>('/api/auth/login', {
      method: 'POST',
      auth: false,
      skipUnauthorizedRedirect: true,
      body: JSON.stringify(body),
    }),

  // Profile & preferences
  getProfile: () => request<ProfileResponse>('/api/profile'),
  updateProfile: (body: ProfilePatch) =>
    request<ProfileUpdateResponse>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  getPreferences: () => request<PreferencesResponse>('/api/preferences'),
  updatePreferences: (body: PreferenceSettingsPatch) =>
    request<PreferencesResponse>('/api/preferences', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  resetPreferences: () =>
    request<PreferencesResponse>('/api/preferences/reset', {
      method: 'POST',
    }),

  // Catalogue
  searchRestaurants: (filters: SearchFilters) =>
    request<SearchResponse>(buildUrl('/api/restaurants', toCatalogueParams(filters))),
  getMenu: (restaurantId: string, filters: SearchFilters = {}) =>
    request<MenuResponse>(
      buildUrl(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`, toCatalogueParams(filters)),
    ),

  // Cart
  getCart: () => request<CartResponse>('/api/cart'),
  setCartBudget: (body: CartBudgetRequest) =>
    request<CartResponse>('/api/cart/budget', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  addCartItem: (body: AddCartItem) =>
    request<CartResponse>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  setCartItem: (dishId: string, body: SetCartItem) =>
    request<CartResponse>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  removeCartItem: (dishId: string, expectedVersion?: number) => {
    const params = new URLSearchParams()
    if (expectedVersion !== undefined) params.set('expected_version', String(expectedVersion))
    return request<CartResponse>(
      buildUrl(`/api/cart/items/${encodeURIComponent(dishId)}`, params),
      { method: 'DELETE' },
    )
  },
  swapCartItem: (body: SwapCartItem) =>
    request<CartResponse>('/api/cart/swap', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  replaceCart: (body: ReplaceCart) =>
    request<CartResponse>('/api/cart/replace', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  clearCart: (expectedVersion?: number) => {
    const params = new URLSearchParams()
    if (expectedVersion !== undefined) params.set('expected_version', String(expectedVersion))
    return request<CartResponse>(buildUrl('/api/cart', params), { method: 'DELETE' })
  },

  // Checkout & orders
  previewOrder: (body?: PreviewRequest) =>
    request<PreviewResponse>('/api/orders/preview', {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
    }),
  approveHighValuePreview: (body: ConfirmationRequest) =>
    request<PreviewResponse>('/api/orders/preview/approve', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  placeOrder: (body: ConfirmationRequest) =>
    request<OrderResponse>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getOrders: (offset = 0, limit = 20) => {
    const params = new URLSearchParams({ offset: String(offset), limit: String(limit) })
    return request<OrderHistoryResponse>(buildUrl('/api/orders', params))
  },
  getOrder: (orderId: string) =>
    request<OrderResponse>(`/api/orders/${encodeURIComponent(orderId)}`),
  cancelOrder: (orderId: string) =>
    request<OrderResponse>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
    }),

  // Genie & conversations
  getConversation: (conversationId: string) =>
    request<ConversationResponse>(`/api/conversations/${encodeURIComponent(conversationId)}`),
  sendChatJson: (body: ChatRequest) =>
    request<ChatResponse>('/api/chat', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
}
