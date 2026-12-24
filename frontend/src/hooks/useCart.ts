import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, api, formatApiError } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import type {
  AddCartItem,
  CartBudgetRequest,
  CartResponse,
  ReplaceCart,
  SetCartItem,
  SwapCartItem,
} from '../types/api'

export const CART_QUERY_KEY = ['cart'] as const

export function newerCart(previous: CartResponse | undefined, next: CartResponse): CartResponse {
  return previous && previous.id === next.id && previous.version > next.version ? previous : next
}

export function useCart(options?: { poll?: boolean }) {
  const { isAuthenticated } = useAuth()
  const poll = options?.poll ?? true

  return useQuery<CartResponse>({
    queryKey: CART_QUERY_KEY,
    queryFn: api.getCart,
    structuralSharing: (oldData, newData) => newerCart(oldData as CartResponse | undefined, newData as CartResponse),
    enabled: isAuthenticated,
    staleTime: 2_000,
    refetchOnWindowFocus: true,
    refetchInterval: poll && isAuthenticated ? 4_000 : false,
  })
}

export function useCartMutations() {
  const queryClient = useQueryClient()
  const { showToast } = useToast()

  const applyCart = (cart: CartResponse) => {
    queryClient.setQueryData<CartResponse>(CART_QUERY_KEY, previous => newerCart(previous, cart))
  }

  const handleMutationError = (err: unknown) => {
    if (err instanceof ApiError && err.code === 'CART_VERSION_CONFLICT') {
      void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY })
      showToast('Your cart was updated elsewhere. Refreshed to the latest version.', 'info')
      return
    }
    if (err instanceof ApiError && err.code === 'CART_RESTAURANT_CONFLICT') {
      // Handled explicitly in UI with ReplaceCartModal
      return
    }
    showToast(formatApiError(err), 'error')
  }

  const addItem = useMutation({
    mutationFn: (payload: AddCartItem) => api.addCartItem(payload),
    onSuccess: (cart) => {
      applyCart(cart)
      void queryClient.invalidateQueries({ queryKey: ['restaurants'] })
      void queryClient.invalidateQueries({ queryKey: ['menu'] })
    },
    onError: handleMutationError,
  })

  const setItemQuantity = useMutation({
    mutationFn: ({ dishId, payload }: { dishId: string; payload: SetCartItem }) =>
      api.setCartItem(dishId, payload),
    onSuccess: (cart) => {
      applyCart(cart)
    },
    onError: handleMutationError,
  })

  const removeItem = useMutation({
    mutationFn: ({ dishId, expectedVersion }: { dishId: string; expectedVersion?: number }) =>
      api.removeCartItem(dishId, expectedVersion),
    onSuccess: (cart) => {
      applyCart(cart)
      showToast('Item removed from cart', 'info')
    },
    onError: handleMutationError,
  })

  const swapItem = useMutation({
    mutationFn: (payload: SwapCartItem) => api.swapCartItem(payload),
    onSuccess: (cart) => {
      applyCart(cart)
      showToast('Dish swapped in your cart', 'success')
    },
    onError: handleMutationError,
  })

  const replaceCart = useMutation({
    mutationFn: (payload: ReplaceCart) => api.replaceCart(payload),
    onSuccess: (cart) => {
      applyCart(cart)
      showToast('Cart updated with new restaurant items', 'success')
    },
    onError: handleMutationError,
  })

  const clearCart = useMutation({
    mutationFn: (expectedVersion?: number) => api.clearCart(expectedVersion),
    onSuccess: (cart) => {
      applyCart(cart)
      showToast('Cart cleared', 'info')
    },
    onError: handleMutationError,
  })

  const setCartBudget = useMutation({
    mutationFn: (payload: CartBudgetRequest) => api.setCartBudget(payload),
    onSuccess: (cart, variables) => {
      applyCart(cart)
      void queryClient.invalidateQueries({ queryKey: ['restaurants'] })
      void queryClient.invalidateQueries({ queryKey: ['menu'] })
      if (variables.budget === null) {
        showToast('Temporary cart budget removed', 'info')
      } else if (!cart.is_valid && cart.violations.some((v) => v.code === 'BUDGET_EXCEEDED')) {
        showToast('Budget updated — review cart items that exceed it', 'info')
      } else {
        showToast('Temporary cart budget updated', 'success')
      }
    },
    onError: handleMutationError,
  })

  return {
    addItem,
    setItemQuantity,
    removeItem,
    swapItem,
    replaceCart,
    clearCart,
    setCartBudget,
    isBusy:
      addItem.isPending ||
      setItemQuantity.isPending ||
      removeItem.isPending ||
      swapItem.isPending ||
      replaceCart.isPending ||
      clearCart.isPending ||
      setCartBudget.isPending,
  }
}
