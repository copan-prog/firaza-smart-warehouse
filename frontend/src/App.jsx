import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute from './components/auth/ProtectedRoute';
import AuthLayout from './components/layout/AuthLayout';
import MainLayout from './components/layout/MainLayout';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import LoginPage from './pages/auth/LoginPage';
import ChatbotPage from './pages/chatbot/ChatbotPage';
import DashboardPage from './pages/dashboard/DashboardPage';
import InventoryPage from './pages/inventory/InventoryPage';
import StockOpnamePage from './pages/stock-opname/StockOpnamePage';
import StockTransactionPage from './pages/transactions/StockTransactionPage';

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<AuthLayout />}>
              <Route path="/login" element={<LoginPage />} />
            </Route>

            <Route element={<ProtectedRoute />}>
              <Route path="/chatbot" element={<ChatbotPage />} />
              <Route element={<MainLayout />}>
                <Route path="/" element={<Navigate to="/items" replace />} />
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/items" element={<InventoryPage />} />
                <Route path="/transactions" element={<StockTransactionPage />} />
                <Route path="/stock-opname" element={<StockOpnamePage />} />
                <Route path="*" element={<Navigate to="/items" replace />} />
              </Route>
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
