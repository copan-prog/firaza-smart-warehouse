export default function SidebarToggleButton({ isOpen = false, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={isOpen ? 'Tutup menu sidebar' : 'Buka menu sidebar'}
      className="inline-flex cursor-pointer items-center justify-center rounded-md border border-[#E2E9E6] bg-white p-2 text-[#182A2A]/80 transition duration-150 ease-in-out hover:bg-gray-100 hover:text-[#000000] focus:outline-none"
    >
      <svg className="h-5 w-5" stroke="currentColor" fill="none" viewBox="0 0 24 24">
        <path
          className={isOpen ? 'hidden' : 'inline-flex'}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="3"
          d="M4 6h16M4 12h16M4 18h16"
        />
      </svg>
    </button>
  );
}

