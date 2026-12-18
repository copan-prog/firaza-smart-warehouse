import { Inbox } from 'lucide-react';

export default function EmptyState({
  title = 'Belum ada data',
  description = 'Data yang Anda cari tidak ditemukan atau belum tersedia.',
  singleLine = false,
  action = null,
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#E8F5EF] text-[#157A62]">
        <Inbox className="h-6 w-6" />
      </div>
      <h3 className="text-sm font-semibold text-[#182A2A]">{title}</h3>
      <p
        className={`mt-1 text-xs leading-relaxed text-[#6C7B7B] ${
          singleLine
            ? 'line-clamp-2 max-w-[270px] sm:line-clamp-none sm:max-w-none sm:whitespace-nowrap'
            : 'line-clamp-2 max-w-[270px]'
        }`}
      >
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

