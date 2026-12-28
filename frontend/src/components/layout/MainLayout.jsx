import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import ChatbotWidget from '../chatbot/ChatbotWidget';
import Sidebar from './Sidebar';
import Topbar from './Topbar';

const ROUTE_TITLES = {
  '/dashboard': 'Dashboard',
  '/items': 'Inventory',
  '/transactions': 'Transaksi Stock',
  '/stock-opname': 'Stock Opname',
};

const DESKTOP_BREAKPOINT_PX = 1024;

export default function MainLayout() {
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarOpen, setIsDesktopSidebarOpen] = useState(true);
  const location = useLocation();
  const pageTitle = ROUTE_TITLES[location.pathname] ?? 'Workspace';

  useEffect(() => {
    document.title = `${pageTitle} - Firaza`;
  }, [pageTitle]);

  const handleToggleSidebar = () => {
    if (window.innerWidth >= DESKTOP_BREAKPOINT_PX) {
      setIsDesktopSidebarOpen((prev) => !prev);
    } else {
      setIsMobileSidebarOpen((prev) => !prev);
    }
  };

  return (
    <div className="flex min-h-screen bg-[#F6F8F9] text-[#182A2A]">
      <Sidebar
        isOpen={isMobileSidebarOpen}
        isDesktopOpen={isDesktopSidebarOpen}
        onClose={() => setIsMobileSidebarOpen(false)}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar pageTitle={pageTitle} />
        <main className="w-full flex-1 p-4 sm:p-8 lg:pb-16">
          <Outlet
            context={{
              isMobileSidebarOpen,
              isDesktopSidebarOpen,
              toggleSidebar: handleToggleSidebar,
            }}
          />
        </main>
      </div>
      <ChatbotWidget />
    </div>
  );
}
