import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, api, configureApiAuth } from '../lib/api'
import { getJwtExpiryMs } from '../lib/format'
import { clearGenieSessionData, readSessionToken, writeSessionToken } from '../lib/storage'
import type { LoginRequest, ProfileResponse, SignupRequest } from '../types/api'

interface AuthContextValue {
  token: string | null
  profile: ProfileResponse | null
  isAuthenticated: boolean
  isInitializing: boolean
  sessionNotice: string | null
  clearSessionNotice: () => void
  login: (credentials: LoginRequest) => Promise<void>
  signup: (payload: SignupRequest) => Promise<void>
  logout: (notice?: string) => void
  refreshProfile: () => Promise<ProfileResponse | null>
  setProfile: (profile: ProfileResponse) => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [token, setToken] = useState<string | null>(() => {
    const saved = readSessionToken()
    if (!saved) return null
    const exp = getJwtExpiryMs(saved)
    if (exp !== null && exp <= Date.now()) {
      writeSessionToken(null)
      return null
    }
    return saved
  })
  const [profile, setProfile] = useState<ProfileResponse | null>(null)
  const [isInitializing, setIsInitializing] = useState<boolean>(() => token !== null)
  const [sessionNotice, setSessionNotice] = useState<string | null>(null)
  const tokenRef = useRef<string | null>(token)
  tokenRef.current = token

  const clearSession = useCallback(
    (notice?: string) => {
      tokenRef.current = null
      writeSessionToken(null)
      clearGenieSessionData()
      setToken(null)
      setProfile(null)
      setIsInitializing(false)
      queryClient.clear()
      if (notice) setSessionNotice(notice)
    },
    [queryClient],
  )

  const handleUnauthorized = useCallback(() => {
    if (tokenRef.current !== null) {
      clearSession('Your session has expired. Please sign in again.')
    }
  }, [clearSession])

  useEffect(() => {
    configureApiAuth(() => tokenRef.current, handleUnauthorized)
  }, [handleUnauthorized])

  // Restore profile on reload if a session token is present
  useEffect(() => {
    if (!token) {
      setIsInitializing(false)
      return
    }
    if (profile) {
      setIsInitializing(false)
      return
    }
    let active = true
    setIsInitializing(true)
    api
      .getProfile()
      .then((loaded) => {
        if (!active) return
        setProfile(loaded)
        setIsInitializing(false)
      })
      .catch((err) => {
        if (!active) return
        if (err instanceof ApiError && err.status === 401) {
          clearSession('Your session has expired. Please sign in again.')
        } else {
          // Keep token on transient network outage, let user retry
          setIsInitializing(false)
        }
      })
    return () => {
      active = false
    }
  }, [token, profile, clearSession])

  // Schedule automatic expiry warning/logout based on JWT exp claim (UX only; server enforces auth)
  useEffect(() => {
    if (!token) return
    const exp = getJwtExpiryMs(token)
    if (exp === null) return
    const delay = exp - Date.now()
    if (delay <= 0) {
      clearSession('Your session has expired. Please sign in again.')
      return
    }
    const maxTimeout = Math.min(delay, 2_147_483_647)
    const timer = window.setTimeout(() => {
      if (Date.now() >= exp) {
        clearSession('Your session has expired. Please sign in again.')
      }
    }, maxTimeout)
    return () => window.clearTimeout(timer)
  }, [token, clearSession])

  const login = useCallback(
    async (credentials: LoginRequest) => {
      const response = await api.login(credentials)
      queryClient.clear()
      tokenRef.current = response.token
      writeSessionToken(response.token)
      setSessionNotice(null)
      setToken(response.token)
      setProfile(response.profile)
      setIsInitializing(false)
    },
    [queryClient],
  )

  const signup = useCallback(
    async (payload: SignupRequest) => {
      const response = await api.signup(payload)
      queryClient.clear()
      tokenRef.current = response.token
      writeSessionToken(response.token)
      setSessionNotice(null)
      setToken(response.token)
      setProfile(response.profile)
      setIsInitializing(false)
    },
    [queryClient],
  )

  const logout = useCallback(
    (notice?: string) => {
      clearSession(notice)
    },
    [clearSession],
  )

  const refreshProfile = useCallback(async () => {
    if (!tokenRef.current) return null
    const updated = await api.getProfile()
    setProfile(updated)
    return updated
  }, [])

  const clearSessionNotice = useCallback(() => setSessionNotice(null), [])

  const value = useMemo<AuthContextValue>(
    () => ({
      token,
      profile,
      isAuthenticated: Boolean(token && profile),
      isInitializing,
      sessionNotice,
      clearSessionNotice,
      login,
      signup,
      logout,
      refreshProfile,
      setProfile,
    }),
    [token, profile, isInitializing, sessionNotice, clearSessionNotice, login, signup, logout, refreshProfile],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
