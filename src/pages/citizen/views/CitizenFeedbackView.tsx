import { Star } from '@phosphor-icons/react';
import { ProcedureName, EmptyState, Pagination } from '@/components/ui';
import type { CitizenDossier } from '../types';
import { useClientPagination } from '@/hooks/useClientPagination';
import { Button } from '@/components/ui/Button';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { PROCEDURE_NAME_MAX } from '@/lib/procedureName';

const PAGE_SIZE = 10;

export function CitizenFeedbackView({ dossiers, onOpenFeedback, loading, error, onRetry, loadingMore = false }: { dossiers: CitizenDossier[]; onOpenFeedback: (procedure: string, code?: string) => void; loading: boolean; error: boolean; onRetry: () => void; loadingMore?: boolean }) {
  // Chỉ hồ sơ đã được duyệt tiền kiểm mới được đánh giá
  const eligible = dossiers.filter(item => item.id && ['Giấy tờ sẵn sàng', 'Đã tiếp nhận tại quầy'].includes(item.status));
  const pager = useClientPagination(eligible, PAGE_SIZE);
  return <section className="admin-card overflow-hidden">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
      <div>
        <h2 className="text-base font-bold text-slate-900">Hồ sơ có thể đánh giá</h2>
        <p className="mt-0.5 text-sm text-slate-500">Mỗi hồ sơ được đánh giá một lần.</p>
      </div>
      {!loading && !error && eligible.length > 0 && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">{eligible.length} hồ sơ</span>}
    </header>

    {loading ? <div className="p-5"><ListSkeleton rows={3} /></div>
      : error ? <div role="alert" className="flex flex-col items-center gap-3 px-5 py-10 text-center text-sm text-slate-600"><p>Chưa tải được danh sách hồ sơ.</p><Button variant="outline" size="small" onClick={onRetry}>Thử lại</Button></div>
      : eligible.length === 0 ? <EmptyState icon={Star} title="Chưa có hồ sơ nào đủ điều kiện đánh giá." />
      : <ul className="divide-y divide-slate-100">
          {pager.pageItems.map(item => <li key={item.id} className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-slate-50/70">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-gold-50 text-gold-700"><Star size={20} weight="duotone" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <ProcedureName as="p" name={item.procedureName} max={PROCEDURE_NAME_MAX.compact} lines={1} className="text-sm font-semibold text-slate-900" />
              <p className="mt-0.5 font-mono text-xs text-slate-500">{item.code}</p>
            </div>
            <Button variant="outline" size="small" className="shrink-0" onClick={() => onOpenFeedback(item.procedureName, item.code)}>Xem / gửi đánh giá</Button>
          </li>)}
        </ul>}

    {loadingMore && <p role="status" className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Đang tải thêm hồ sơ…</p>}
    {pager.paged && <div className="border-t border-slate-100 px-5 py-3"><Pagination page={pager.page} total={pager.total} pageSize={PAGE_SIZE} onPageChange={pager.setPage} unit="hồ sơ" label="Phân trang hồ sơ có thể đánh giá" /></div>}
  </section>;
}
