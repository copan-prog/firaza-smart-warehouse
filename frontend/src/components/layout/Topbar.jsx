import { useState } from 'react';
import { formatDateLong } from '../../utils/formatters';

export default function Topbar({ pageTitle }) {
  const [formattedToday] = useState(() => formatDateLong(new Date()));

  return (
    <header className="flex h-[76px] shrink-0 items-center justify-between border-b border-[#E2E9E6] bg-white px-4 sm:px-8">
      <div className="flex items-center gap-2 text-xs">
        <span className="text-[#6C7B7B]">Workspace</span>
        <span className="text-[#B7C0BE]">/</span>
        <span className="font-semibold text-[#182A2A]">{pageTitle}</span>
      </div>

      <div className="inline-flex h-9 items-center justify-center rounded-[6px] border border-[#E2E9E6] bg-white px-3 text-xs font-semibold text-[#344C47] sm:min-w-[186px] sm:px-4">
        <span>{formattedToday}</span>
      </div>
    </header>
  );
}