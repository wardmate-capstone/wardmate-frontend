import { useId, type ReactNode } from 'react';
import { CaretDown } from '@phosphor-icons/react';
import { formatDateTime } from '@/lib/dateFormat';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Input, Pagination, Select, toast, ErrorAlert, formSelectClass } from '@/components/ui';
import { auditFilterSchema, auditSources, emptyAuditFilters, systemError, type AuditFilters } from '@/lib/api/systemAdministration';
import { getAccount } from '@/lib/api';
import { auditEntities } from './auditLabels';

export function auditTime(value: string | null) {
  return formatDateTime(value, 'Chưa có thông tin');
}
export function SystemRequestStatus({ pending, error, retry, fetching = false }: { pending: boolean; error: unknown; retry: () => void; fetching?: boolean }) {
  if (pending) return <p role="status" className="p-5 text-sm text-slate-600">Đang tải dữ liệu…</p>;
  if (error) return <ErrorAlert onRetry={retry}>{systemError(error)}</ErrorAlert>;
  return fetching ? <p role="status" className="text-sm text-slate-600">Đang làm mới dữ liệu…</p> : null;
}
/** Tên đăng nhập của người thực hiện; tra không được thì hiện mã rút gọn (rê chuột xem đủ). */
export function ActorName({ id }: { id?: string | null }) {
  const account = useQuery({ queryKey: ['account', id], queryFn: () => getAccount(id!), enabled: Boolean(id), staleTime: 300_000, retry: false });
  if (!id) return <span className="text-slate-500">Không rõ</span>;
  return <span title={id}>{account.data?.username ?? (account.isPending ? '…' : `${id.slice(0, 8)}…`)}</span>;
}
/** Mã định danh, IP, dữ liệu gốc: thu gọn, chỉ mở khi cần tra lỗi. */
export function AuditTechnical({ children }: { children: ReactNode }) {
  return <details className="text-sm"><summary className="cursor-pointer font-semibold text-slate-600">Thông tin kỹ thuật</summary><div className="mt-3 space-y-4">{children}</div></details>;
}
export function AuditFilterForm({ business = false, onApply, actions }: { business?: boolean; onApply: (filters: AuditFilters) => void; actions?: ReactNode }) {
  const sourceId = useId();
  const entityId = useId();
  const form = useForm<AuditFilters>({ resolver: zodResolver(auditFilterSchema), defaultValues: emptyAuditFilters });
  const { errors, isDirty } = form.formState;
  const source = form.watch('source');
  return <form noValidate onSubmit={form.handleSubmit(onApply)} className="ops-filter">
    <div className="ops-filter-row">
      {business && <div className="grid content-start gap-2"><label htmlFor={sourceId}>Nguồn</label><select id={sourceId} {...form.register('source', { onChange: () => form.setValue('entity', '') })} className={formSelectClass}><option value="">Tất cả</option>{Object.entries(auditSources).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>}
      <Input label="Từ ngày" type="date" {...form.register('from')} error={errors.from?.message} />
      <Input label="Đến ngày" type="date" {...form.register('to')} error={errors.to?.message} />
      <div className="ops-filter-actions"><Button type="submit">Lọc</Button>{isDirty && <Button variant="outline" onClick={() => { form.reset(emptyAuditFilters); onApply({ ...emptyAuditFilters }); }}>Xóa lọc</Button>}{actions}</div>
    </div>
    {business && <details className="ops-filter-more" open={!!errors.actorId || !!errors.traceId}><summary>Lọc thêm<CaretDown size={12} aria-hidden="true" className="ml-1" /></summary><div className="grid gap-4 sm:grid-cols-3">
      <div className="grid content-start gap-2"><label htmlFor={entityId}>Loại dữ liệu</label><select id={entityId} {...form.register('entity')} className={formSelectClass}><option value="">Tất cả</option>
        {Object.entries(auditEntities).filter(([key]) => !source || key === source).map(([key, entities]) => <optgroup key={key} label={auditSources[key as keyof typeof auditSources]}>{Object.entries(entities).map(([entity, label]) => <option key={entity} value={entity}>{label}</option>)}</optgroup>)}</select></div>
      <Input label="Mã người thực hiện" {...form.register('actorId')} error={errors.actorId?.message} />
      <Input label="Mã tra cứu" {...form.register('traceId')} error={errors.traceId?.message} />
    </div></details>}
  </form>;
}
export function AuditPagination({ page, pageSize, total, busy, onPage, onSize }: { page: number; pageSize: number; total: number; busy: boolean; onPage: (page: number) => void; onSize: (size: number) => void }) {
  const id = useId();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return <Pagination
    className="border-t border-slate-200 pt-4"
    label="Phân trang nhật ký"
    page={page}
    total={total}
    pageSize={pageSize}
    unit="bản ghi"
    hasNext={page < pages && page < 100000}
    disabled={busy}
    onPageChange={onPage}
    extra={<><label htmlFor={id} className="text-xs font-semibold text-slate-600">Số dòng</label><Select id={id} containerClassName="w-24" value={pageSize} disabled={busy} onChange={event => onSize(Number(event.target.value))}>{[20, 50, 100].map(size => <option key={size}>{size}</option>)}</Select></>}
  />;
}
export function AuditMetadata({ children }: { children: ReactNode }) {
  return <dl className="grid gap-3 break-words text-sm [&_dt]:font-semibold [&_dt]:text-slate-600 [&_dd]:mt-1 [&_dd]:break-all">{children}</dl>;
}
export function JsonAuditBlock({ title, value }: { title: string; value: unknown }) {
  return <section className="min-w-0 space-y-2"><h3 className="font-semibold">{title}</h3><pre className="max-h-80 overflow-auto rounded-xl bg-slate-950 p-4 text-sm text-slate-100">{JSON.stringify(value, null, 2)}</pre></section>;
}
export async function copyAudit(value: unknown) {
  try { await navigator.clipboard.writeText(JSON.stringify(value, null, 2)); toast.success('Đã sao chép dữ liệu.'); }
  catch { toast.error('Chưa thể sao chép. Bạn có thể chọn và sao chép văn bản trong phần dữ liệu.'); }
}
