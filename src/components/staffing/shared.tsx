import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { formatDateTime } from '@/lib/dateFormat';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import axios from 'axios';
import { Badge, Button, LIST_SEARCH_THRESHOLD, ListSelect, Modal, Pagination, toast, type ListSelectOption, EmptyState, ErrorAlert } from '@/components/ui';
import { CalendarBlank, Clock, ArrowsClockwise } from '@phosphor-icons/react';
import './staffing.css';
import { useAuthStore } from '@/stores/authStore';
import { isHoursOnlyConflict, staffingError, type OfficerNameLookup } from '@/lib/api/staffingError';
import { getManagerOfficers } from '@/lib/api';
import { staffingFormSchema } from '@/lib/staffingValidation';
export { validatePeriod, vietnamIso } from '@/lib/staffingValidation';

// Cùng khung với <Input> chuẩn: cao 48px, bo rounded-xl, viền slate-300, focus đỏ
export const fieldClass = 'w-full min-w-0 min-h-12 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-base text-slate-950 placeholder:text-slate-400 focus:border-red-600 focus:outline-none focus:ring-4 focus:ring-red-100 disabled:cursor-not-allowed disabled:bg-slate-100 aria-[invalid=true]:border-red-700';
export const dateText = (value: string) => formatDateTime(value);
export const statusText = (value: string) => ({ PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Từ chối', CANCELLED: 'Đã hủy', OPEN: 'Chờ trả lời', PENDING_DISPATCH: 'Chờ điều phối', ANSWERED: 'Đã trả lời', CLOSED: 'Đã đóng', SUBMITTED: 'Chờ tiền kiểm', UNDER_REVIEW: 'Đang kiểm tra', NEED_REVISION: 'Cần bổ sung', DOCUMENTS_READY: 'Giấy tờ sẵn sàng' }[value] || value);
/** STAFFING-TEST-01: BE đang bật chế độ thử nghiệm, bỏ qua kiểm tra ca làm hiện tại (vẫn chặn nghỉ phép đã duyệt). */
export function ShiftCheckTestNotice() {
  return (
    <p role="note" className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
      <span className="font-semibold">Chế độ thử nghiệm:</span> không kiểm tra ca làm, cán bộ ngoài giờ trực vẫn chọn được. Nghỉ phép đã duyệt vẫn bị chặn.
    </p>
  );
}

export function StaffStatus({ value, label }: { value: string; label?: string }) {
  const variant = ['APPROVED', 'ANSWERED', 'ACTIVE'].includes(value) ? 'success' : ['PENDING', 'OPEN', 'PENDING_DISPATCH'].includes(value) ? 'warning' : value === 'REJECTED' ? 'danger' : 'neutral';
  return <Badge variant={variant}>{label || statusText(value)}</Badge>;
}
// title bỏ trống khi trang đã có tiêu đề chính trùng nội dung (tránh lặp tiêu đề)
/**
 * Mô tả đầu màn điều hành. Mọi khu vực dùng các màn này (Manager, Frontdesk, Admin) đều có tiêu đề trang <h1>,
 * nên `title` chỉ dùng làm nhãn vùng cho trình đọc màn hình, không vẽ thành tiêu đề phụ lặp lại.
 */
export function StaffHeading({ title, description, children }: { title?: string; description: string; children?: ReactNode }) {
  return <div className="staff-heading" role={title ? 'group' : undefined} aria-label={title}><div><p className="!mt-0">{description}</p></div>{children && <div className="staff-actions">{children}</div>}</div>;
}
export function StaffPeriod({ start, end }: { start: string; end: string }) {
  const format = (value: string, time: boolean) => !Number.isFinite(Date.parse(value)) ? 'Không có thông tin' : new Intl.DateTimeFormat('vi-VN', time
    ? { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }
    : { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value));
  return <div className="staff-period">{[[start, 'Bắt đầu'], [end, 'Kết thúc']].map(([value, label]) => <div key={label}><span className="staff-meta">{label}</span><time dateTime={value}><span><Clock size={18} aria-hidden="true" />{format(value, true)}</span><span><CalendarBlank size={16} aria-hidden="true" />{format(value, false)}</span></time></div>)}</div>;
}
export function useStaffAccess() {
  const user = useAuthStore(s => s.user);
  const manager = user?.roles.includes('MANAGER') === true;
  const officer = user?.roles.includes('FRONT_DESK_OFFICER') === true && !manager;
  return { user, manager, officer, can: (permission: string) => user?.permissions.includes(permission) === true };
}
export function useStaffQuery<T>(key: readonly unknown[], fn: (signal: AbortSignal) => Promise<T>, enabled = true, refetchInterval?: number) {
  const { user } = useStaffAccess();
  return useQuery({ queryKey: ['staffing', user?.id, user?.wardId, user?.roles.slice().sort().join('|'), user?.permissions.slice().sort().join('|'), ...key], queryFn: ({ signal }) => fn(signal), enabled: Boolean(user) && enabled, retry: false, refetchOnMount: 'always', refetchInterval });
}
/** `name`: tra tên cán bộ để diễn giải mã vi phạm giờ làm (DAILY_HOURS_EXCEEDED/WEEKLY_HOURS_EXCEEDED). */
export function useStaffOperation(name?: OfficerNameLookup, describeError = staffingError, successMessage: string | false = 'Đã lưu thay đổi.') {
  const client = useQueryClient();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState(false);
  const refresh = () => Promise.all(['staffing', 'workflow', 'document-form'].map(key => client.invalidateQueries({ queryKey: [key] })));
  const run = async <T,>(fn: () => Promise<T>, success?: (value: T) => void, replay = false, readOnly = false) => {
    if (lock.current || (review && !replay)) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const result = await fn();
      if (!readOnly) await refresh(); setReview(false); success?.(result);
      if (!readOnly && successMessage) toast.success(successMessage);
      return result;
    } catch (e) {
      const status = axios.isAxiosError(e) ? e.response?.status : undefined;
      // Vi phạm giờ làm (409 chỉ gồm mã 8 giờ/48 giờ) không lưu gì: giữ bản đang soạn, cho sửa và gửi lại.
      const needsReview = !isHoursOnlyConflict(e) && (status === undefined || [403, 404, 409, 422].includes(status) || status >= 500);
      setReview(needsReview); setError(describeError(e, name));
      if (needsReview) await refresh();
    } finally { lock.current = false; setBusy(false); }
  };
  return { busy, error, review, run, refresh, reset: () => { setReview(false); setError(''); } };
}
export function OperationError({ operation, compact = false }: { operation: { error: string; review: boolean }; compact?: boolean }) {
  return operation.error ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"><p className="whitespace-pre-line">{operation.error}</p>{!compact && operation.review && <p className="mt-2">Đọc lại dữ liệu trước khi thao tác tiếp. Nội dung đang soạn được giữ lại.</p>}</div> : null;
}
export function useStaffDirectory(enabled: boolean) {
  return useStaffQuery(['directory'], async () => {
    const first = await getManagerOfficers({ page: 1, pageSize: 100 });
    const items = [...first.items];
    for (let p = 2; items.length < first.total; p++) {
      const next = await getManagerOfficers({ page: p, pageSize: 100 });
      if (!next.items.length) throw new Error('Danh sách cán bộ chưa đầy đủ. Vui lòng tải lại.');
      items.push(...next.items);
    }
    return items;
  }, enabled);
}
export const searchStaffName = (value: string) => value.toLocaleLowerCase('vi-VN').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').trim();

export function QueryState({ query, empty, emptyTitle, emptyDescription, describeError = staffingError }: { query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }; empty?: boolean; emptyTitle?: string; emptyDescription?: string; describeError?: (error: unknown) => string }) {
  if (query.isPending) return <div role="status" className="staff-state"><ArrowsClockwise size={24} className="motion-safe:animate-spin" aria-hidden="true" /><p>Đang tải dữ liệu…</p></div>;
  if (query.isError) return <ErrorAlert onRetry={() => void query.refetch()}>{describeError(query.error)}</ErrorAlert>;
  return empty ? <EmptyState title={emptyTitle ?? 'Chưa có dữ liệu trong phạm vi đang xem.'} description={emptyDescription ?? 'Bạn có thể đổi bộ lọc hoặc làm mới để kiểm tra lại.'} /> : null;
}
export function Pager({ page, total, setPage, pageSize = 20 }: { page: number; total: number; setPage: (page: number) => void; pageSize?: number }) {
  return <Pagination className="staff-pager" page={page} total={total} pageSize={pageSize} onPageChange={setPage} />;
}
// Danh sách trên 7 lựa chọn mới hiện ô tìm kiếm; ngắn hơn thì cuộn/nhìn là thấy (ngưỡng chung với bộ lọc)
const SEARCH_THRESHOLD = LIST_SEARCH_THRESHOLD;
// 'listbox': ô chọn tùy biến (ListSelect) cho lựa chọn cần nhiều dòng thông tin, danh sách nằm trong hộp thoại
type Field = { name: string; label: string; type?: 'text' | 'textarea' | 'time' | 'datetime-local' | 'select' | 'listbox'; options?: ListSelectOption[]; max?: number; placeholder?: string };
export function ActionForm({ title, description, fields, validate, beforeSubmit, submit, onClose, children, defaultValues, inline = false, compact = false, onDirtyChange, submitLabel = 'Xác nhận', submitDisabled = false, successMessage = 'Đã lưu thay đổi.', describeError, canRetry }: {
  title: string; description?: string; fields: Field[]; validate?: (values: Record<string, string>) => string | undefined;
  submit: (values: Record<string, string>) => Promise<unknown>; onClose: () => void; children?: ReactNode; defaultValues?: Record<string, string>;
  beforeSubmit?: () => Promise<boolean>;
  inline?: boolean; onDirtyChange?: (dirty: boolean) => void;
  /** false: màn hình tự báo kết quả. */
  compact?: boolean; successMessage?: string | false;
  /** Nhãn nút lưu (mặc định "Xác nhận") và khóa nút khi chưa có lựa chọn hợp lệ */
  submitLabel?: string; submitDisabled?: boolean;
  /** Thông báo lỗi riêng cho màn hình; trả undefined để dùng thông báo chung. */
  describeError?: (error: unknown) => string | undefined;
  /** Lỗi chưa lưu gì và chỉ cần chọn lại: làm mới dữ liệu nhưng không khóa biểu mẫu. */
  canRetry?: (error: unknown) => boolean;
}) {
  const formId = useId();
  const client = useQueryClient();
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const pendingFocus = useRef<string | null>(null);
  const form = useForm<Record<string, string>>({ resolver: zodResolver(staffingFormSchema(fields)), defaultValues: defaultValues ?? Object.fromEntries(fields.map(f => [f.name, ''])) });
  const busy = form.formState.isSubmitting;
  const dirty = form.formState.isDirty;
  useEffect(() => { onDirtyChange?.(dirty || busy); }, [dirty, busy, onDirtyChange]);
  useEffect(() => {
    if (!busy && pendingFocus.current) { form.setFocus(pendingFocus.current); pendingFocus.current = null; }
  }, [busy, form]);
  const handle = form.handleSubmit(async values => {
    if (lock.current || conflict || submitDisabled) return;
    const message = validate?.(values);
    if (message) { setError(message); return; }
    lock.current = true;
    setError('');
    try {
      if (beforeSubmit && !await beforeSubmit()) return;
      await submit(values);
      await Promise.all(['staffing', 'workflow', 'document-form'].map(key => client.invalidateQueries({ queryKey: [key] })));
      if (successMessage) toast.success(successMessage);
      if (inline) form.reset(values);
      onClose();
    } catch (e) {
      const status = axios.isAxiosError(e) ? e.response?.status : undefined;
      if (status === 400 && axios.isAxiosError(e)) {
        const errors: unknown = e.response?.data?.errors;
        if (errors && typeof errors === 'object') {
          for (const [key, messages] of Object.entries(errors)) {
            const name = fields.find(f => f.name.toLowerCase() === key.replace(/^\$\./, '').toLowerCase())?.name;
            if (name && Array.isArray(messages) && typeof messages[0] === 'string') {
              form.setError(name, { message: compact ? 'Kiểm tra lại thông tin đã nhập.' : messages[0] });
              pendingFocus.current ??= name;
            }
          }
        }
      }
      const uncertain = status === undefined || status >= 500;
      const retry = canRetry?.(e) ?? false;
      const review = !retry && ([403, 404, 409, 422].includes(status ?? 0) || uncertain);
      if (review || retry) {
        setConflict(review);
        await Promise.all(['staffing', 'workflow', 'document-form'].map(key => client.invalidateQueries({ queryKey: [key] })));
      }
      setError(describeError?.(e) ?? `${staffingError(e)}${review ? ' Đóng hộp thoại và kiểm tra dữ liệu mới nhất trước khi thao tác lại.' : ''}`);
    } finally { lock.current = false; }
  });
  // Ô nhập dài (textarea có giới hạn) hiện bộ đếm ký tự thay vì ghi "(tối đa … ký tự)" vào nhãn
  const counter = (f: Field) => f.type === 'textarea' && f.max ? <span className="justify-self-end text-xs font-normal tabular-nums text-slate-500" aria-live="polite">{(form.watch(f.name) ?? '').length}/{f.max} ký tự</span> : null;
  const content = <div className={compact ? 'grid gap-3' : 'grid gap-5'}>{children}<form id={formId} onSubmit={e => void handle(e)} noValidate className={`grid ${compact ? 'gap-3' : 'gap-5'} ${inline ? 'sm:grid-cols-2' : ''}`}>{fields.map(f => f.type === 'listbox' ? <div key={f.name} className={`grid gap-1.5 text-sm font-semibold text-slate-800 ${inline ? 'sm:col-span-2' : ''}`}>
      {/* Không bọc trong <label>: label chuyển cú bấm về nút làm danh sách mở lại khi chọn */}
      <label htmlFor={`${formId}-${f.name}`}>{f.label}<span className="sr-only"> (bắt buộc)</span></label>
      <Controller control={form.control} name={f.name} render={({ field }) => <ListSelect id={`${formId}-${f.name}`} value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} options={f.options ?? []} searchable={(f.options?.length ?? 0) > SEARCH_THRESHOLD} searchPlaceholder="Tìm theo tên…" placeholder={f.placeholder ?? 'Chọn…'} disabled={busy || conflict} invalid={Boolean(form.formState.errors[f.name])} describedBy={form.formState.errors[f.name] ? `${formId}-${f.name}-error` : undefined} />} />
      {form.formState.errors[f.name] && <span id={`${formId}-${f.name}-error`} role="alert" className="text-xs font-medium text-red-700">{form.formState.errors[f.name]?.message}</span>}
    </div> : <label key={f.name} className={`grid gap-1.5 text-sm font-semibold text-slate-800 ${inline && f.type === 'textarea' ? 'sm:col-span-2' : ''}`}>{f.label}<span className="sr-only"> (bắt buộc)</span>
      {f.type === 'textarea' ? <textarea rows={compact ? 2 : 4} maxLength={f.max ?? 2000} placeholder={f.placeholder} className={`${fieldClass} resize-y font-normal leading-relaxed placeholder:text-slate-400`} disabled={busy || conflict} {...form.register(f.name)} aria-invalid={Boolean(form.formState.errors[f.name])} aria-describedby={form.formState.errors[f.name] ? `${formId}-${f.name}-error` : undefined} /> : f.type === 'select' ? <select className={fieldClass} disabled={busy || conflict} {...form.register(f.name)} aria-invalid={Boolean(form.formState.errors[f.name])} aria-describedby={form.formState.errors[f.name] ? `${formId}-${f.name}-error` : undefined}><option value="">Chọn…</option>{f.options?.map(o => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}</select> : <input type={f.type ?? 'text'} className={fieldClass} disabled={busy || conflict} {...form.register(f.name)} aria-invalid={Boolean(form.formState.errors[f.name])} aria-describedby={form.formState.errors[f.name] ? `${formId}-${f.name}-error` : undefined} />}
      {form.formState.errors[f.name] ? <span id={`${formId}-${f.name}-error`} role="alert" className="text-xs font-medium text-red-700">{form.formState.errors[f.name]?.message}</span> : counter(f)}</label>)}{error && <p role="alert" className={compact ? 'text-sm text-red-800' : `rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 ${inline ? 'sm:col-span-2' : ''}`}>{error}</p>}</form></div>;
  if (inline) return <div className="space-y-3">{content}<div className="flex flex-wrap items-center gap-3"><Button type="submit" form={formId} disabled={busy || conflict || !dirty}>{busy ? 'Đang lưu…' : 'Lưu thông tin nghỉ'}</Button><p className="text-sm text-slate-600" role="status">{dirty ? 'Có thay đổi chưa lưu. Lưu trước khi soạn Word.' : 'Thông tin đã lưu. Bạn có thể tiếp tục soạn Word.'}</p></div></div>;
  return <Modal open onOpenChange={open => !open && !busy && onClose()} title={title} description={description}
    headerClassName={compact ? 'px-4 py-3 pr-16' : undefined} bodyClassName={compact ? 'p-4' : undefined} footerClassName={compact ? 'shrink-0 px-4 py-3' : undefined}
    footer={<><Button variant="outline" disabled={busy} onClick={onClose}>Đóng</Button><Button type="submit" form={formId} disabled={busy || conflict || submitDisabled}>{busy ? 'Đang lưu…' : submitLabel}</Button></>}>
    {content}
  </Modal>;
}
