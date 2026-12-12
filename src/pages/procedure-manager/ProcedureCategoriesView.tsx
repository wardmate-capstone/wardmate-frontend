import { useMemo, useRef, useState } from 'react';
import { FolderSimple, PencilSimple, Plus, Trash } from '@phosphor-icons/react';
import { Button, Input, Modal, ConfirmDeleteModal, SearchInput, EmptyState, Pagination } from '@/components/ui';
import { ProcedureFeedback } from '@/components/ui/ProcedureFeedback';
import { toast } from '@/components/ui/Toast';
import { procedureApi, procedureError, type Category } from '@/lib/api/procedures';
import { useAuthStore } from '@/stores/authStore';
import { useClientPagination } from '@/hooks/useClientPagination';

interface ProcedureCategoriesViewProps {
  categories: Category[];
  onChange: () => void;
}

export function ProcedureCategoriesView({ categories, onChange }: ProcedureCategoriesViewProps) {
  const canManage = useAuthStore((state) => state.user?.permissions.includes('procedure.categories.manage') ?? false);
  const [editing, setEditing] = useState<Category | null | undefined>();
  const [deleting, setDeleting] = useState<Category>();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [error, setError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [search, setSearch] = useState('');
  const lock = useRef(false);
  const visibleCategories = useMemo(() => {
    const keyword = search.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    // S\u1eafp x\u1ebfp theo m\u00e3 t\u0103ng d\u1ea7n \u0111\u1ec3 danh s\u00e1ch \u1ed5n \u0111\u1ecbnh, d\u1ec5 d\u00f2
    const sorted = [...categories].sort((a, b) => a.id - b.id);
    if (!keyword) return sorted;
    return sorted.filter((category) =>
      `${category.categoryName} ${category.description ?? ''}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .includes(keyword)
    );
  }, [categories, search]);
  const pager = useClientPagination(visibleCategories, 10, search.trim());

  const open = (category: Category | null) => {
    setEditing(category);
    setName(category?.categoryName ?? '');
    setDescription(category?.description ?? '');
    setError('');
  };

  const run = async (action: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(procedureError(e));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };

  const handleDelete = async () => {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await procedureApi.deleteCategory(deleting.id);
      setDeleting(undefined);
      onChange();
      toast.success('Đã xóa danh mục thành công.');
    } catch (e) {
      const msg = procedureError(e);
      setDeleteError(msg);
      // Không bắn toast khi modal vẫn mở để tránh thông báo trùng lặp kép
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchInput
          containerClassName="w-full sm:max-w-md"
          aria-label="Tìm danh mục"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onClear={() => setSearch('')}
          placeholder="Tìm theo tên hoặc mô tả..."
        />
        <p className="text-[13px] text-slate-500" aria-live="polite">
          {search.trim()
            ? <><span className="font-semibold text-slate-900">{visibleCategories.length}</span> / {categories.length} danh mục</>
            : <><span className="font-semibold text-slate-900">{categories.length}</span> danh mục</>}
        </p>
        {canManage && <Button size="toolbar" className="sm:ml-auto" onClick={() => open(null)}>
          <Plus size={16} weight="bold" aria-hidden /> Thêm danh mục
        </Button>}
      </div>

      {/* Bảng danh mục */}
      <section className="admin-card overflow-hidden p-0">
        <div className="admin-table-wrap">
          <table className="min-w-[640px]">
            <caption className="sr-only">Danh sách danh mục thủ tục</caption>
            <thead>
              <tr>
                <th scope="col" className="w-20">Mã</th>
                <th scope="col">Tên danh mục</th>
                <th scope="col">Mô tả</th>
                {canManage && <th scope="col" className="w-28 text-right"><span className="sr-only">Thao tác</span></th>}
              </tr>
            </thead>
            <tbody>
              {pager.pageItems.map((cat) => (
                <tr key={cat.id} className="border-b border-slate-100 transition-colors last:border-0 hover:bg-slate-50/70">
                  <td>
                    <span className="font-mono text-xs text-slate-500">{cat.id}</span>
                  </td>
                  <td>
                    <span className="font-semibold text-slate-900">{cat.categoryName}</span>
                  </td>
                  <td className="max-w-md">
                    {cat.description
                      ? <p className="line-clamp-2 text-slate-600">{cat.description}</p>
                      : <p className="text-slate-400">—<span className="sr-only">Chưa có mô tả</span></p>}
                  </td>
                  {canManage && <td>
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        aria-label={`Chỉnh sửa danh mục ${cat.categoryName}`}
                        title="Chỉnh sửa"
                        className="grid size-9 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800 focus-visible:ring-offset-2"
                        onClick={() => open(cat)}
                      >
                        <PencilSimple size={18} aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label={`Xóa danh mục ${cat.categoryName}`}
                        title="Xóa"
                        className="grid size-9 place-items-center rounded-lg text-slate-500 transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800 focus-visible:ring-offset-2"
                        onClick={() => {
                          setDeleting(cat);
                          setDeleteError('');
                        }}
                      >
                        <Trash size={18} aria-hidden />
                      </button>
                    </div>
                  </td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {pager.paged && (
          <div className="border-t border-slate-100 px-4 py-3">
            <Pagination page={pager.page} total={pager.total} pageSize={pager.pageSize} onPageChange={pager.setPage} unit="danh mục" label="Phân trang danh mục" />
          </div>
        )}
        {!categories.length && (
          <EmptyState icon={FolderSimple} title="Chưa có danh mục thủ tục." />
        )}
        {!!categories.length && !visibleCategories.length && (
          <EmptyState icon={FolderSimple} title="Không tìm thấy danh mục phù hợp." description="Thử từ khóa khác." />
        )}
      </section>

      {/* Modal Thêm / Chỉnh sửa */}
      <Modal
        open={editing !== undefined}
        onOpenChange={(value) => {
          if (!value && !busy) setEditing(undefined);
        }}
        title={editing ? 'Chỉnh sửa danh mục' : 'Thêm danh mục'}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setEditing(undefined)}
            >
              Hủy
            </Button>
            <Button
              loading={busy}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const input = {
                    categoryName: name.trim(),
                    description: description.trim() || null,
                  };
                  if (!input.categoryName) throw new Error('Tên danh mục không được để trống.');
                  if (editing) await procedureApi.updateCategory(editing.id, input);
                  else await procedureApi.createCategory(input);
                  setEditing(undefined);
                  onChange();
                  toast.success(editing ? 'Đã cập nhật danh mục.' : 'Đã thêm danh mục.');
                })
              }
            >
              Lưu danh mục
            </Button>
          </>
        }
      >
        <ProcedureFeedback error={error} />
        <div className="space-y-4">
          <Input
            label="Tên danh mục"
            value={name}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label="Mô tả"
            value={description}
            disabled={busy}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
      </Modal>

      {/* Modal Xác nhận Xóa */}
      <ConfirmDeleteModal
        open={!!deleting}
        onOpenChange={(value) => {
          if (!value && !deleteBusy) {
            setDeleting(undefined);
            setDeleteError('');
          }
        }}
        title="Xóa danh mục"
        itemName={deleting?.categoryName}
        description={deleteError ? undefined : "Thao tác này sẽ xóa danh mục nếu không còn thủ tục nào liên kết."}
        loading={deleteBusy}
        confirmDisabled={Boolean(deleteError)}
        footer={
          deleteError ? (
            <Button
              type="button"
              onClick={() => {
                setDeleting(undefined);
                setDeleteError('');
              }}
            >
              Đã hiểu
            </Button>
          ) : undefined
        }
        onConfirm={() => void handleDelete()}
      >
        {deleteError ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900 space-y-1.5">
            <p className="font-semibold text-red-800">{deleteError}</p>
            <p className="text-xs text-red-700 leading-relaxed">
              Danh mục này hiện đang được liên kết với các thủ tục hành chính. Vui lòng chuyển các thủ tục sang danh mục khác hoặc xóa các thủ tục đó trước khi xóa danh mục này.
            </p>
          </div>
        ) : null}
      </ConfirmDeleteModal>
    </div>
  );
}
