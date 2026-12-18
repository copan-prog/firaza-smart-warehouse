import { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useOutletContext } from 'react-router-dom';
import ConfirmDeleteModal from '../../components/ui/ConfirmDeleteModal';
import ConfirmSuccessModal from '../../components/ui/ConfirmSuccessModal';
import EmptyState from '../../components/ui/EmptyState';
import FilterDropdown from '../../components/ui/FilterDropdown';
import Pagination from '../../components/ui/Pagination';
import SidebarToggleButton from '../../components/ui/SidebarToggleButton';
import StatusBadge from '../../components/ui/StatusBadge';
import TableSkeleton from '../../components/ui/TableSkeleton';
import { useToast } from '../../hooks/useToast';
import {
  ITEM_CATEGORIES,
  createItem,
  deleteItem,
  getItems,
  updateItem,
} from '../../services/itemService';
import { formatNumber } from '../../utils/formatters';
import InventoryItemModal from './InventoryItemModal';
import PackagingMapModal from './PackagingMapModal';
import PriorityReasonModal from './PriorityReasonModal';

const ITEMS_PER_PAGE = 10;
const ALL_CATEGORIES = 'ALL';

const CATEGORY_FILTER_OPTIONS = [
  { value: ALL_CATEGORIES, label: 'Semua' },
  { value: ITEM_CATEGORIES.FINISHED_GOODS, label: 'Barang Jadi' },
  { value: ITEM_CATEGORIES.PACKAGING_MATERIAL, label: 'Bahan Kemasan' },
];

export default function InventoryPage() {
  const { isMobileSidebarOpen, toggleSidebar } = useOutletContext();
  const { showToast } = useToast();
  const [items, setItems] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState(ALL_CATEGORIES);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [packagingTarget, setPackagingTarget] = useState(null);
  const [deletingItem, setDeletingItem] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [createdSuccessItem, setCreatedSuccessItem] = useState(null);
  const [priorityTarget, setPriorityTarget] = useState(null);

  const loadItems = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await getItems();
      setItems(data);
    } catch (error) {
      showToast(error.message || 'Gagal memuat data inventory.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    let active = true;
    getItems()
      .then((data) => {
        if (active) setItems(data);
      })
      .catch((error) => {
        if (active) showToast(error.message || 'Gagal memuat data inventory.', 'error');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [showToast]);

  const summary = useMemo(() => {
    const finishedCount = items.filter(
      (item) => item.category === ITEM_CATEGORIES.FINISHED_GOODS,
    ).length;
    const packagingCount = items.filter(
      (item) => item.category === ITEM_CATEGORIES.PACKAGING_MATERIAL,
    ).length;
    return {
      total: items.length,
      finishedGoods: finishedCount,
      packagingMaterials: packagingCount,
    };
  }, [items]);

  const packagingItems = useMemo(
    () => items.filter((item) => item.category === ITEM_CATEGORIES.PACKAGING_MATERIAL),
    [items],
  );

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return items
      .filter((item) => {
        const matchesCategory =
          categoryFilter === ALL_CATEGORIES || item.category === categoryFilter;
        const matchesQuery =
          !query ||
          item.name.toLowerCase().includes(query) ||
          item.sku.toLowerCase().includes(query);
        return matchesCategory && matchesQuery;
      })
      .sort((a, b) =>
        String(a.sku ?? '').localeCompare(String(b.sku ?? ''), 'id', {
          numeric: true,
          sensitivity: 'base',
        }),
      );
  }, [items, categoryFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredItems.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredItems, safePage]);

  const handleOpenCreate = () => {
    setEditingItem(null);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (item) => {
    setEditingItem(item);
    setIsFormOpen(true);
  };

  const handleSaveItem = async (payload) => {
    if (editingItem) {
      await updateItem(editingItem.id, payload);
      showToast(`Item "${payload.name}" berhasil diperbarui.`, 'success');
      await loadItems();
    } else {
      const createdItem = await createItem(payload);
      await loadItems();
      setCreatedSuccessItem({
        name: createdItem?.name ?? payload.name,
        sku: createdItem?.sku ?? payload.sku,
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    setIsDeleting(true);
    try {
      await deleteItem(deletingItem.id);
      showToast(`Item "${deletingItem.name}" berhasil dihapus.`, 'success');
      setDeletingItem(null);
      await loadItems();
    } catch (error) {
      showToast(error.message || 'Gagal menghapus item.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <SidebarToggleButton isOpen={isMobileSidebarOpen} onToggle={toggleSidebar} />
        <div>
          <h1 className="text-[24px] sm:text-[28px] leading-tight font-bold text-[#182A2A]">Inventory</h1>
        </div>
      </div>

      <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl bg-[#E2E9E6] p-[1.5px] transition-all duration-300 hover:bg-gradient-to-br hover:from-[#072E1E] hover:via-[#157A62] hover:to-[#2ECC71] hover:shadow-[0_6px_20px_-6px_rgba(7,46,30,0.35)]">
          <div className="h-full rounded-[10.5px] bg-white px-6 py-5">
            <p className="text-xs font-medium text-[#182A2A]">Total Item</p>
            {isLoading ? (
              <div className="mt-2 h-8 w-14 animate-pulse rounded bg-gray-200/80" />
            ) : (
              <p className="mt-2 text-xl lg:text-2xl font-bold text-[#157A62]">
                {formatNumber(summary.total)}
              </p>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-[#E2E9E6] p-[1.5px] transition-all duration-300 hover:bg-gradient-to-br hover:from-[#072E1E] hover:via-[#157A62] hover:to-[#2ECC71] hover:shadow-[0_6px_20px_-6px_rgba(7,46,30,0.35)]">
          <div className="h-full rounded-[10.5px] bg-white px-6 py-5">
            <p className="text-xs font-medium text-[#182A2A]">Barang Jadi</p>
            {isLoading ? (
              <div className="mt-2 h-8 w-20 animate-pulse rounded bg-gray-200/80" />
            ) : (
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="text-xl sm:text-2xl font-bold text-[#182A2A]">
                  {formatNumber(summary.finishedGoods)}
                </span>
                <span className="text-xs text-[#6C7B7B]">item</span>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-[#E2E9E6] p-[1.5px] transition-all duration-300 hover:bg-gradient-to-br hover:from-[#072E1E] hover:via-[#157A62] hover:to-[#2ECC71] hover:shadow-[0_6px_20px_-6px_rgba(7,46,30,0.35)]">
          <div className="h-full rounded-[10.5px] bg-white px-6 py-5">
            <p className="text-xs font-medium text-[#182A2A]">Barang Kemasan</p>
            {isLoading ? (
              <div className="mt-2 h-8 w-20 animate-pulse rounded bg-gray-200/80" />
            ) : (
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="text-xl sm:text-2xl font-bold text-[#182A2A]">
                  {formatNumber(summary.packagingMaterials)}
                </span>
                <span className="text-xs text-[#6C7B7B]">item</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-[#E2E9E6] bg-white p-3.5 sm:flex-row sm:items-center">
        <FilterDropdown
          value={categoryFilter}
          options={CATEGORY_FILTER_OPTIONS}
          ariaLabel="Filter kategori item"
          onChange={(selectedCategory) => {
            setCategoryFilter(selectedCategory);
            setCurrentPage(1);
          }}
        />

        <div className="relative flex-1">
          <Search
            strokeWidth={2.5}
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#6C7B7B]"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setCurrentPage(1);
            }}
            placeholder="Cari nama item atau stock keeping unit..."
            className="h-10 w-full rounded-lg bg-white pr-4 pl-10 text-[13px] text-[#182A2A] ring-1 ring-[#E2E9E6] ring-inset transition-all duration-150 placeholder:text-[#6C7B7B] hover:ring-2 hover:ring-[#83B6A7] focus:bg-white focus:ring-2 focus:ring-[#157A62] focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="group inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#157A62] px-4 text-[13px] font-medium text-white ring-inset transition-all duration-150 hover:bg-[#10634F] hover:ring-2 hover:ring-[#83B6A7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B4638]"
        >
          <Plus
            strokeWidth={2.5}
            className="[16px] w-[16px] transition-transform duration-300 ease-out group-hover:rotate-90"
          />
          <span>Tambah Item</span>
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E2E9E6] bg-white">
        {isLoading ? (
          <TableSkeleton columns={8} />
        ) : items.length === 0 ? (
          <EmptyState
            singleLine
            title="Belum ada data item"
            description="Tambahkan item pertama untuk mulai memantau stok gudang."
          />
        ) : paginatedItems.length === 0 ? (
          <EmptyState
            title="Item tidak ditemukan"
            description="Coba ubah kata kunci pencarian, kategori, atau tambahkan item baru."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-[13px]">
              <colgroup>
                <col className="w-[10%]" />
                <col className="w-[20%]" />
                <col className="w-[15%]" />
                <col className="w-[10%]" />
                <col className="w-[11%]" />
                <col className="w-[10%]" />
                <col className="w-[14%]" />
                <col className="w-[10%]" />
              </colgroup>
              <thead className="border-b border-[#E2E9E6] bg-[#F3F6F5] text-xs font-medium text-[#6C7B7B]">
                <tr>
                  <th className="py-3.5 pr-4 pl-6 whitespace-nowrap">SKU</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Nama Item</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Kategori</th>
                  <th className="px-4 py-3.5 text-center whitespace-nowrap">Satuan</th>
                  <th className="px-4 py-3.5 text-center whitespace-nowrap">Stok Terkini</th>
                  <th className="px-4 py-3.5 text-center whitespace-nowrap">Min. Stok</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Status</th>
                  <th className="py-3.5 pr-6 pl-4 text-center whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9E6]">
                {paginatedItems.map((item) => {
                  const isCritical = item.current_stock <= item.min_stock;
                  const isFinishedGoods = item.category === ITEM_CATEGORIES.FINISHED_GOODS;
                  return (
                    <tr key={item.id} className="transition-colors hover:bg-gray-100/60">
                      <td className="py-3.5 pr-4 pl-6 font-mono text-[13px] font-medium whitespace-nowrap text-[#526461]">
                        {item.sku}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-[#182A2A]">
                        <span
                          title={item.name}
                          className="block max-w-[240px] truncate lg:line-clamp-2 lg:max-w-none lg:break-words lg:whitespace-normal"
                        >
                          {item.name}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-[#344C47]">
                        {item.category}
                      </td>
                      <td className="px-4 py-3.5 text-center whitespace-nowrap text-[#344C47]">
                        {item.unit}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-center font-medium whitespace-nowrap ${
                          isCritical ? 'text-red-600' : 'text-[#182A2A]'
                        }`}
                      >
                        {formatNumber(item.current_stock)}
                      </td>
                      <td className="px-4 py-3.5 text-center whitespace-nowrap text-[#344C47]">
                        {formatNumber(item.min_stock)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setPriorityTarget(item)}
                          title="Lihat status"
                          aria-label={`Lihat status ${item.name}`}
                          className="inline-flex cursor-pointer rounded-[6px] transition-opacity hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#157A62]"
                        >
                          <StatusBadge status={item.ai_status} />
                        </button>
                      </td>
                      <td className="py-3.5 pr-6 pl-4 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(item)}
                            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[#E2E9E6] bg-white text-[#C45A0A] transition-colors hover:border-[#C45A0A]/40 hover:bg-[#FFF4EC] hover:text-[#9E4505]"
                            title="Edit item"
                            aria-label={`Edit ${item.name}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>

                          {isFinishedGoods ? (
                            <button
                              type="button"
                              onClick={() => setPackagingTarget(item)}
                              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[#E2E9E6] bg-white text-[#157A62] transition-colors hover:border-[#157A62]/40 hover:bg-[#E8F5EF] hover:text-[#10634F]"
                              title="Atur kemasan"
                              aria-label={`Atur kemasan ${item.name}`}
                            >
                              <Box className="h-3.5 w-3.5" />
                            </button>
                          ) : null}

                          <button
                            type="button"
                            onClick={() => setDeletingItem(item)}
                            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[#E2E9E6] bg-white text-[#E11D48] transition-colors hover:border-[#E11D48]/40 hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                            title="Hapus item"
                            aria-label={`Hapus ${item.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && filteredItems.length > 0 ? (
          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            totalItems={filteredItems.length}
            pageSize={ITEMS_PER_PAGE}
            itemLabel="item"
            onPageChange={setCurrentPage}
          />
        ) : null}
      </div>

      {isFormOpen ? (
        <InventoryItemModal
          key={editingItem?.id ?? 'new'}
          isOpen={isFormOpen}
          onClose={() => setIsFormOpen(false)}
          initialItem={editingItem}
          existingItems={items}
          onSubmit={handleSaveItem}
        />
      ) : null}

      {packagingTarget ? (
        <PackagingMapModal
          key={packagingTarget.id}
          isOpen={Boolean(packagingTarget)}
          onClose={() => setPackagingTarget(null)}
          finishedItem={packagingTarget}
          packagingItems={packagingItems}
          onSaved={() => {
            showToast('Relasi kemasan berhasil disimpan.', 'success');
            loadItems();
          }}
        />
      ) : null}

      <ConfirmDeleteModal
        isOpen={Boolean(deletingItem)}
        onClose={() => setDeletingItem(null)}
        onConfirm={handleConfirmDelete}
        itemName={deletingItem?.name ?? ''}
        warningNote={
          deletingItem?.has_packaging_relation
            ? deletingItem.category === ITEM_CATEGORIES.PACKAGING_MATERIAL
              ? 'Item ini dipakai di kemasan produk lain dan tidak dapat dibatalkan.'
              : 'Relasi kemasannya akan ikut terhapus dan tidak dapat dibatalkan.'
            : ''
        }
        confirmLabel="Ya, Hapus"
        isSubmitting={isDeleting}
      />

      <ConfirmSuccessModal
        isOpen={Boolean(createdSuccessItem)}
        onClose={() => setCreatedSuccessItem(null)}
        itemName={createdSuccessItem?.name ?? ''}
        itemSku={createdSuccessItem?.sku ?? ''}
      />

      {priorityTarget ? (
        <PriorityReasonModal
          // Remount per item agar state loading ter-reset bersih tanpa setState sinkron di useEffect
          key={priorityTarget.id}
          isOpen={Boolean(priorityTarget)}
          item={priorityTarget}
          onClose={() => setPriorityTarget(null)}
        />
      ) : null}
    </div>
  );
}
