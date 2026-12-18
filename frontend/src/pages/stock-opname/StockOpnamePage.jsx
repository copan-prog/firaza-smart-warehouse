import { useOutletContext } from 'react-router-dom';
import SidebarToggleButton from '../../components/ui/SidebarToggleButton';

export default function StockOpnamePage() {
  const { isMobileSidebarOpen, toggleSidebar } = useOutletContext();

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        <SidebarToggleButton isOpen={isMobileSidebarOpen} onToggle={toggleSidebar} />
        <div>
          <h1 className="text-[28px] leading-tight font-bold text-[#182A2A]">Stock Opname</h1>
          <p className="mt-0.5 text-sm text-[#6C7B7B]">
            Siap untuk slicing halaman Stock Opname M2.
          </p>
        </div>
      </div>
    </div>
  );
}
