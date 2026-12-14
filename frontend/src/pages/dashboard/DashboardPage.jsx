import { Sparkles } from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import SidebarToggleButton from '../../components/ui/SidebarToggleButton';

export default function DashboardPage() {
  const { isMobileSidebarOpen, toggleSidebar } = useOutletContext();

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        <SidebarToggleButton isOpen={isMobileSidebarOpen} onToggle={toggleSidebar} />
        <div>
          <h1 className="text-[28px] leading-tight font-bold text-[#182A2A]">Dashboard</h1>
          <p className="mt-0.5 text-sm text-[#6C7B7B]">
            Pantau stok hari ini. Ambil keputusan sebelum kehabisan.
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-[#E2E9E6] bg-white p-8 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#E8F5EF] text-[#157A62]">
          <Sparkles className="h-6 w-6" />
        </div>
        <h2 className="text-base font-semibold text-[#182A2A]">
          Dashboard Analitik & Chatbot AI (Tahap M3)
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-[#6C7B7B]">
          Sesuai rencana M2, fokus saat ini adalah operasional inti: Inventory, Transaksi
          Stok, dan Stock Opname.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <Link
            to="/items"
            className="rounded-lg bg-[#157A62] px-4 py-2 text-sm font-semibold text-white hover:bg-[#116450]"
          >
            Buka Inventory
          </Link>
          <Link
            to="/transactions"
            className="rounded-lg border border-[#E2E9E6] bg-white px-4 py-2 text-sm font-medium text-[#182A2A] hover:bg-gray-50"
          >
            Buka Transaksi Stok
          </Link>
        </div>
      </div>
    </div>
  );
}

