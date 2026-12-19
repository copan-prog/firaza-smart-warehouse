import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import MainLayout from './components/layout/MainLayout';
import { ToastProvider } from './context/ToastContext';
import DashboardPage from './pages/dashboard/DashboardPage';
import ChatbotPage from './pages/chatbot/ChatbotPage';
import InventoryPage from './pages/inventory/InventoryPage';
import StockOpnamePage from './pages/stock-opname/StockOpnamePage';
import StockTransactionPage from './pages/transactions/StockTransactionPage';

export default function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/chatbot" element={<ChatbotPage />} />
          <Route element={<MainLayout />}>
            <Route path="/" element={<Navigate to="/items" replace />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/items" element={<InventoryPage />} />
            <Route path="/transactions" element={<StockTransactionPage />} />
            <Route path="/stock-opname" element={<StockOpnamePage />} />
            <Route path="*" element={<Navigate to="/items" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  );
}
