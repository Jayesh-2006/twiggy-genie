import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthContext'
import { GenieProvider } from './contexts/GenieContext'
import { ToastProvider } from './contexts/ToastContext'
import { AppShell } from './components/layout/AppShell'
import { ProtectedRoute } from './components/layout/ProtectedRoute'
import { CartPage } from './pages/CartPage'
import { CheckoutPage } from './pages/CheckoutPage'
import { ConnectAiPage } from './pages/ConnectAiPage'
import { ExplorePage } from './pages/ExplorePage'
import { GeniePage } from './pages/GeniePage'
import { LoginPage } from './pages/LoginPage'
import { MenuPage } from './pages/MenuPage'
import { OrderDetailPage } from './pages/OrderDetailPage'
import { OrdersPage } from './pages/OrdersPage'
import { ProfilePage } from './pages/ProfilePage'
import { SignupPage } from './pages/SignupPage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 10_000,
    },
  },
})

function ProtectedShell({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedRoute>
      <AppShell>{children}</AppShell>
    </ProtectedRoute>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <GenieProvider>
            <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />

              <Route
                path="/explore"
                element={
                  <ProtectedShell>
                    <ExplorePage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/restaurants/:restaurantId"
                element={
                  <ProtectedShell>
                    <MenuPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/cart"
                element={
                  <ProtectedShell>
                    <CartPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/checkout"
                element={
                  <ProtectedShell>
                    <CheckoutPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/genie"
                element={
                  <ProtectedShell>
                    <GeniePage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/orders"
                element={
                  <ProtectedShell>
                    <OrdersPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/orders/:orderId"
                element={
                  <ProtectedShell>
                    <OrderDetailPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/profile"
                element={
                  <ProtectedShell>
                    <ProfilePage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/connect-ai"
                element={
                  <ProtectedShell>
                    <ConnectAiPage />
                  </ProtectedShell>
                }
              />

              <Route path="/" element={<Navigate to="/explore" replace />} />
              <Route path="*" element={<Navigate to="/explore" replace />} />
            </Routes>
          </BrowserRouter>
          </GenieProvider>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  )
}
