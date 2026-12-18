import { useEffect, useState } from 'react';
import Modal from '../../components/ui/Modal';
import StatusBadge from '../../components/ui/StatusBadge';
import { getItemPriorityReason } from '../../services/itemService';
import { STOCK_STATUS } from '../../utils/statusMapper';

const STATUS_THEME = {
  [STOCK_STATUS.SAFE]: {
    headerTone: 'safe',
    recommendationBg: 'bg-[#E7F5EC]',
    recommendationTitle: 'text-[#237546]',
  },
  [STOCK_STATUS.NEED_ATTENTION]: {
    headerTone: 'attention',
    recommendationBg: 'bg-[#FFF3D7]',
    recommendationTitle: 'text-[#936011]',
  },
  [STOCK_STATUS.RESTOCK_PRIORITY]: {
    headerTone: 'priority',
    recommendationBg: 'bg-[#FCEAE8]',
    recommendationTitle: 'text-[#B34438]',
  },
};

export default function PriorityReasonModal({ isOpen, item, onClose }) {
  const [reasonData, setReasonData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!isOpen || !item?.id) return undefined;
    let active = true;

    getItemPriorityReason(item.id)
      .then((priorityReason) => {
        if (active) setReasonData(priorityReason);
      })
      .catch((error) => {
        if (active) {
          setErrorMessage(error.message || 'Gagal memuat alasan prioritas.');
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, item?.id]);

  if (!isOpen || !item) return null;

  const activeStatus = reasonData?.status ?? item.ai_status;
  const theme = STATUS_THEME[activeStatus] ?? STATUS_THEME[STOCK_STATUS.SAFE];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Alasan Prioritas"
      subtitle="Penjelasan pergerakan dan relasi stok."
      headerTone={theme.headerTone}
      closeOnBackdrop
      maxWidthClass="max-w-[440px]"
      bodyClassName="scrollbar-thin max-h-[76vh] space-y-5 overflow-y-auto px-7 py-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[11px] leading-[1.45] text-[#6C7B7B]">
            {reasonData?.sku ?? item.sku}
          </p>
          <h3 className="mt-0.5 text-[24px] leading-[1.3] font-semibold break-words text-[#182A2A]">
            {reasonData?.name ?? item.name}
          </h3>
        </div>
        <div className="shrink-0 pt-0.5">
          <StatusBadge status={activeStatus} />
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-3 py-2">
          <div className="h-3 w-48 animate-pulse rounded bg-gray-200" />
          <div className="grid grid-cols-2 gap-3">
            <div className="h-16 animate-pulse rounded-[6px] bg-gray-100" />
            <div className="h-16 animate-pulse rounded-[6px] bg-gray-100" />
          </div>
          <div className="h-14 animate-pulse rounded bg-gray-100" />
          <div className="h-20 animate-pulse rounded-[12px] bg-gray-100" />
        </div>
      ) : errorMessage ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {errorMessage}
        </div>
      ) : reasonData ? (
        <>
          <div>
            <p className="text-[10px] font-semibold tracking-wide text-[#6C7B7B] uppercase mt-6">
              FAKTOR PENILAIAN · RATA-RATA 30 HARI
            </p>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <p className="text-[11px] leading-[1.45] text-[#6C7B7B]">Laju keluar harian</p>
                <div className="mt-1.5 rounded-[6px] border border-[#E2E9E6] bg-white px-3 py-2.5">
                  <p className="text-[12px] font-semibold text-[#344C47]">
                    {reasonData.dailyOutLabel}
                  </p>
                </div>
              </div>
              <div>
                <p className="text-[11px] leading-[1.45] text-[#6C7B7B]">Estimasi hari habis</p>
                <div className="mt-1.5 rounded-[6px] border border-[#E2E9E6] bg-white px-3 py-2.5">
                  <p className="text-[12px] font-semibold text-[#344C47]">
                    {reasonData.daysOfSupplyLabel}
                  </p>
                </div>
              </div>
            </div>

            <p className="mt-2 text-[11px] font-medium text-[#344C47]">
              {reasonData.pctOfMinStock}% dari batas minimum
            </p>

            <p className="mt-2.5 text-xs leading-[1.5] text-[#4F655D] mt-6">
              {reasonData.reasonText}
            </p>
          </div>

          <div>
            <h4 className="text-[13px] font-semibold text-[#182A2A]">
              Keterkaitan paket produk
            </h4>
            <p className="mt-1 text-xs leading-[1.5] text-[#6C7B7B]">
              {reasonData.packagingRelationText}
            </p>
          </div>

          <div className={`rounded-[12px] px-3.5 py-3 ${theme.recommendationBg}`}>
            <p className={`text-xs font-semibold ${theme.recommendationTitle}`}>
              Langkah berikutnya
            </p>
            <p className="mt-1.5 text-xs leading-[1.5] text-[#4F655D]">
              {reasonData.recommendationText}
            </p>
          </div>
        </>
      ) : null}
    </Modal>
  );
}