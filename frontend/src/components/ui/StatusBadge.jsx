import { STOCK_STATUS } from '../../utils/statusMapper';

const BADGE_STYLES = {
  [STOCK_STATUS.SAFE]: {
    wrapper: 'bg-[#E7F5EC] text-[#237546]',
    dot: 'bg-[#237546]',
  },
  [STOCK_STATUS.NEED_ATTENTION]: {
    wrapper: 'bg-[#FFF3D7] text-[#936011]',
    dot: 'bg-[#936011]',
  },
  [STOCK_STATUS.RESTOCK_PRIORITY]: {
    wrapper: 'bg-[#FCEAE8] text-[#B34438]',
    dot: 'bg-[#B34438]',
  },
};

export default function StatusBadge({ status }) {
  const style = BADGE_STYLES[status] ?? {
    wrapper: 'bg-gray-100 text-gray-700',
    dot: 'bg-gray-500',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 text-[11px] font-medium ${style.wrapper}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      <span>{status}</span>
    </span>
  );
}
