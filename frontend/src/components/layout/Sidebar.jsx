import { NavLink, useNavigate } from 'react-router-dom';
import logoBoxIcon from '../../assets/icons/logo-box.svg';
import navDashboardActiveIcon from '../../assets/icons/nav-dashboard-active.svg';
import navDashboardIcon from '../../assets/icons/nav-dashboard.svg';
import navInventoryActiveIcon from '../../assets/icons/nav-inventory-active.svg';
import navInventoryIcon from '../../assets/icons/nav-inventory.svg';
import navLogoutIcon from '../../assets/icons/nav-logout.svg';
import navOpnameActiveIcon from '../../assets/icons/nav-opname-active.svg';
import navOpnameIcon from '../../assets/icons/nav-opname.svg';
import navTransactionsActiveIcon from '../../assets/icons/nav-transactions-active.svg';
import navTransactionsIcon from '../../assets/icons/nav-transactions.svg';
import { useAuth } from '../../hooks/useAuth';

const NAV_ITEMS = [
  {
    to: '/dashboard',
    label: 'Dashboard',
    icon: navDashboardIcon,
    activeIcon: navDashboardActiveIcon,
    inactiveWeight: 'font-semibold',
    iconWidth: 18,
    iconHeight: 18,
  },
  {
    to: '/items',
    label: 'Inventory',
    icon: navInventoryIcon,
    activeIcon: navInventoryActiveIcon,
    inactiveWeight: 'font-semibold',
    iconWidth: 18,
    iconHeight: 20,
  },
  {
    to: '/transactions',
    label: 'Transaksi Stock',
    icon: navTransactionsIcon,
    activeIcon: navTransactionsActiveIcon,
    inactiveWeight: 'font-semibold',
    iconWidth: 18,
    iconHeight: 18,
  },
  {
    to: '/stock-opname',
    label: 'Stock Opname',
    icon: navOpnameIcon,
    activeIcon: navOpnameActiveIcon,
    inactiveWeight: 'font-semibold',
    iconWidth: 20,
    iconHeight: 18,
  },
];

export default function Sidebar({ isOpen, isDesktopOpen = true, onClose }) {
  const { logout } = useAuth();
  const navigate = useNavigate();

  const handleLogoutClick = async () => {
    await logout();
    onClose?.();
    navigate('/login', { replace: true });
  };

  return (
    <>
      <div
        className={`fixed inset-0 z-30 bg-black/40 transition-opacity duration-300 ease-in-out lg:hidden ${
          isOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[224px] shrink-0 flex-col overflow-hidden border-r border-black/10 bg-white transition-[width,transform,opacity,border-color] duration-300 ease-in-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        } lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          isDesktopOpen
            ? 'lg:w-[224px] lg:opacity-100'
            : 'lg:pointer-events-none lg:w-0 lg:border-r-0 lg:opacity-0'
        }`}
      >
        {/* Lebar inner dijaga tetap agar isi sidebar tidak tertekan saat aside menyusut ke w-0 */}
        <div className="flex h-full w-[224px] shrink-0 flex-col">
        <div className="relative pt-[33px]">
          <div className="flex items-center gap-[4px] pl-[37px]">
            <img
              src={logoBoxIcon}
              alt=""
              width={41}
              height={41}
              className="block shrink-0"
            />
            <p className="text-[27px] leading-[1.45] font-bold whitespace-nowrap text-[#182A2A]">
              Firaza
            </p>
          </div>
          <p className="mt-[2px] pl-[40px] text-[9px] leading-[1.45] font-semibold whitespace-nowrap text-[#6C7B7B]">
            INVENTORY MANAGEMENTS
          </p>
        </div>

        <nav className="mt-[52px] flex flex-col gap-[8px] px-[12px]">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={onClose}
              className={({ isActive }) =>
                `flex h-[42px] w-[200px] items-center gap-[12px] rounded-[7px] px-[13px] text-[12px] leading-[1.45] whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-[#E8F5EF] font-semibold text-[#157A62]'
                    : `bg-white ${item.inactiveWeight} text-[#6C7B7B] hover:bg-[#6C7B7B]/10`
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span className="flex h-[20px] w-[20px] shrink-0 items-center justify-center">
                    <img
                      src={isActive ? item.activeIcon : item.icon}
                      alt=""
                      width={item.iconWidth}
                      height={item.iconHeight}
                      style={{ width: item.iconWidth, height: item.iconHeight }}
                      className="block shrink-0"
                    />
                  </span>
                  <span className="pt-[1px] leading-[1.45]">{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto flex justify-center pb-[28px]">
          <button
            type="button"
            onClick={handleLogoutClick}
            className="relative flex h-[42px] w-[170px] cursor-pointer items-center rounded-[7px] bg-white pl-[13px] ring ring-inset ring-[#CC0000] transition-colors hover:bg-[#FCEAE8]/60"
          >
            <img
              src={navLogoutIcon}
              alt=""
              width={16}
              height={16}
              className="block shrink-0"
            />
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] leading-[1.45] font-semibold whitespace-nowrap text-[#C00000]">
              Keluar
            </span>
          </button>
        </div>
        </div>
      </aside>
    </>
  );
}
