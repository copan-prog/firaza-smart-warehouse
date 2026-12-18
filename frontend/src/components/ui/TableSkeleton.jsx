const SKELETON_ROWS = 5;

export default function TableSkeleton({ columns = 6 }) {
  return (
    <div className="divide-y divide-[#E2E9E6] px-6 py-2">
      {Array.from({ length: SKELETON_ROWS }).map((_, rowIndex) => (
        <div key={rowIndex} className="grid gap-4 py-4" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {Array.from({ length: columns }).map((__, colIndex) => (
            <div key={colIndex} className="h-4 animate-pulse rounded bg-gray-200/80" />
          ))}
        </div>
      ))}
    </div>
  );
}

