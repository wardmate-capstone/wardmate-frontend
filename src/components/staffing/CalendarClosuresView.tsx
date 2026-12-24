import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import { CalendarPlus, Plus } from '@phosphor-icons/react';
import { personName } from '@/lib/personName';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import axios from 'axios';
import { Badge, Button, Input, Modal, toast, RefreshButton, ErrorAlert, Pagination, SearchInput } from '@/components/ui';
import { calendarClosuresApi, closureInputSchema, closureReasonSchema, type CalendarClosure } from '@/lib/api/calendarClosures';
import { staffingError } from '@/lib/api/staffingError';
import { addCalendarDays, calendarDateText, calendarWeekdayText, canCancelClosure, validClosureRange, vietnamToday } from '@/lib/calendarRules';
import { StaffHeading, dateText, fieldClass, QueryState, useStaffAccess } from './shared';
import { useClientPagination } from '@/hooks/useClientPagination';
import { getWardDirectory } from '@/lib/api';
import { NationalYearHolidaysDialog } from './NationalYearHolidaysDialog';
import { cn } from '@/lib/utils';

/**
 * Nhãn phạm vi của ngày nghỉ. Bản ghi tạo trước 08/11/2026 không có tên phường (snapshot WardName = null),
 * nên tra tên từ danh mục phường công khai; chỉ khi không tra được mới hiện mã phường.
 */
function useScopeLabel() {
  const wards = useQuery({ queryKey: ['wards', 'directory'], queryFn: getWardDirectory, staleTime: 3_600_000, retry: false });
  return (item: CalendarClosure) => {
    if (item.wardCode === null) return 'Toàn quốc';
    const code = item.wardCode.toLowerCase();
    return item.wardName || wards.data?.find(ward => ward.code.toLowerCase() === code)?.name || `Phường ${item.wardCode}`;
  };
}

function useVietnamToday() {
  const [today, setToday] = useState(vietnamToday);
  useEffect(() => {
    const refresh = () => setToday(vietnamToday());
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  return today;
}

function ClosureForm({ item, national, canSubmit, onClose, onSaved }: { item?: CalendarClosure; national: boolean; canSubmit: boolean; onClose: () => void; onSaved: (date: string) => void }) {
  const today = useVietnamToday();
  const client = useQueryClient();
  const formId = useId();
  const scopeLabel = useScopeLabel();
  const [error, setError] = useState('');
  const [reviewRequired, setReviewRequired] = useState(false);
  const lock = useRef(false);
  const pendingFocus = useRef<'date' | 'reason' | null>(null);
  const form = useForm<{ date: string; reason: string }>({
    resolver: zodResolver(item ? z.object({ date: z.string(), reason: closureReasonSchema }) : closureInputSchema),
    defaultValues: { date: item?.date ?? today, reason: '' },
  });
  const busy = form.formState.isSubmitting;
  useEffect(() => {
    if (!busy && pendingFocus.current) { form.setFocus(pendingFocus.current); pendingFocus.current = null; }
  }, [busy, form]);
  const refresh = () => Promise.all(['staffing', 'workflow', 'analytics'].map(key => client.invalidateQueries({ queryKey: [key] })));
  const handle = form.handleSubmit(async values => {
    if (reviewRequired || lock.current) return;
    if (!canSubmit) { setError('Lịch hoặc quyền thao tác đã thay đổi. Đóng hộp thoại và kiểm tra lại dữ liệu.'); return; }
    if (item && !canCancelClosure(item.date, item.cancelled)) {
      setError('Ngày nghỉ đã bắt đầu hoặc đã hủy. Đóng hộp thoại và tải lại lịch.');
      setReviewRequired(true);
      await refresh();
      return;
    }
    setError('');
    lock.current = true;
    try {
      const result = item ? await calendarClosuresApi.cancel(item.id, values.reason) : await calendarClosuresApi.create(values, national);
      await refresh();
      const shiftText = item ? result.restoredShifts && `; đã khôi phục ${result.restoredShifts} ca` : result.cancelledShifts && `; đã hủy ${result.cancelledShifts} ca trong ngày này`;
      toast.success(`${item ? 'Đã hủy ngày nghỉ' : 'Đã thêm ngày nghỉ'}${shiftText || ''}; ${result.rescheduledApplications} hồ sơ được cập nhật hạn tiền kiểm.`);
      onSaved(result.closure.date);
      onClose();
    } catch (e) {
      const status = axios.isAxiosError(e) ? e.response?.status : undefined;
      const data = axios.isAxiosError(e) ? e.response?.data : undefined;
      if (status === 400 && data && typeof data === 'object') {
        const code = data.code ?? data.extensions?.code;
        if (code === 'staffing.invalid_date' && !item) { form.setError('date', { message: staffingError(e) }); pendingFocus.current = 'date'; }
        if (code === 'staffing.reason_required') { form.setError('reason', { message: 'Nhập lý do từ 1 đến 500 ký tự sau khi bỏ khoảng trắng.' }); pendingFocus.current = 'reason'; }
        if (data.errors && typeof data.errors === 'object') {
          for (const [key, messages] of Object.entries(data.errors)) {
            const name = key.replace(/^\$\./, '').toLowerCase();
            if ((name === 'date' || name === 'reason') && Array.isArray(messages) && typeof messages[0] === 'string') {
              form.setError(name, { message: messages[0] });
              pendingFocus.current ??= name;
            }
          }
        }
      }
      // A timeout, bad success payload or 5xx may occur after the server commits.
      const uncertain = status === undefined || status >= 500;
      if (status === 409 || status === 404 || status === 403 || uncertain) {
        setReviewRequired(true);
        await refresh();
      }
      setError(`${staffingError(e)}${status === 409 || status === 404 || status === 403 || uncertain ? ' Đóng hộp thoại và kiểm tra lại lịch trước khi thao tác tiếp.' : ''}`);
    } finally { lock.current = false; }
  });
  return <Modal open title={item ? 'Hủy ngày nghỉ' : national ? 'Thêm ngày lễ toàn quốc' : 'Thêm ngày nghỉ phường'}
    description={item ? `Ngày ${calendarDateText(item.date)} · ${scopeLabel(item)}` : national ? 'Ngày lễ áp dụng toàn quốc và có thể cập nhật hạn tiền kiểm của nhiều phường.' : 'Ngày đóng cửa áp dụng cho phường bạn quản lý.'}
    onOpenChange={open => { if (!open && !busy) onClose(); }}
    footer={<><Button variant="outline" disabled={busy} onClick={onClose}>Đóng</Button><Button type="submit" form={formId} loading={busy} disabled={reviewRequired || !canSubmit}>{item ? 'Xác nhận hủy' : 'Thêm ngày nghỉ'}</Button></>}>
    {item && <p className="mb-4 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-sm">Lý do đã khai báo: {item.reason}</p>}
    <form id={formId} onSubmit={e => void handle(e)} noValidate className="space-y-4">
      <fieldset disabled={busy || reviewRequired} className="grid min-w-0 gap-4">
        {!item && <Input label="Ngày nghỉ (giờ Việt Nam)" type="date" required min={today} max={addCalendarDays(today, 366)} {...form.register('date')} error={form.formState.errors.date?.message} />}
        <div className="grid gap-2"><label htmlFor={`${formId}-reason`} className="text-sm font-semibold">{item ? 'Lý do hủy' : 'Lý do nghỉ'} <span aria-hidden="true">*</span></label>
          <textarea id={`${formId}-reason`} rows={4} required className={fieldClass} {...form.register('reason')}
            aria-invalid={Boolean(form.formState.errors.reason)} aria-describedby={`${formId}-reason-hint${form.formState.errors.reason ? ` ${formId}-reason-error` : ''}`} />
          <p id={`${formId}-reason-hint`} className="text-sm text-slate-500">Từ 1 đến 500 ký tự sau khi bỏ khoảng trắng ở hai đầu.</p>
          {form.formState.errors.reason && <p id={`${formId}-reason-error`} role="alert" className="text-sm text-red-800">{form.formState.errors.reason.message}</p>}
        </div>
      </fieldset>
      <p className="text-sm text-slate-600">{item ? 'Các ca bị hủy vì ngày này sẽ được khôi phục. Hạn tiền kiểm được tính lại, có thể khác hạn ban đầu.' : 'Các ca chưa bắt đầu trong ngày này sẽ bị hủy. Hạn tiền kiểm được tính lại.'}</p>
      {error && <ErrorAlert>{error}</ErrorAlert>}
      {!canSubmit && !busy && <p role="status" className="text-sm text-amber-900">Đang chờ lịch hợp lệ và quyền thao tác mới nhất. Nếu ngày nghỉ đã hủy hoặc đã bắt đầu, hãy đóng hộp thoại và xem lại lịch.</p>}
    </form>
  </Modal>;
}

type Period = { mode: 'year'; year: number } | { mode: 'range'; from: string; to: string };
type StatusFilter = 'all' | 'active' | 'upcoming' | 'past' | 'cancelled';
const PAGE_SIZE = 15;

/** Chuẩn hóa để tìm không phân biệt dấu/hoa thường (tên ngày lễ tiếng Việt). */
const fold = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();

/**
 * FE-CALENDAR-YEARLY-UX-1213: trang lịch ngày nghỉ (IT Admin: toàn quốc; Manager/cán bộ: toàn quốc + phường).
 * - Theo năm (mặc định): GET /closures/yearly?year&includeCancelled=true → trả đủ cả năm, kể cả ngày đã hủy.
 * - Khoảng ngày tùy chỉnh: GET /closures?from&to (tối đa 400 ngày, BE trả cả ngày đã hủy).
 * Cả hai API trả trọn phạm vi (không phân trang phía server) nên thống kê, lọc trạng thái, tìm kiếm và phân trang
 * đều tính trên toàn bộ dữ liệu của phạm vi đang xem, không chỉ một trang.
 */
export function CalendarClosuresView() {
  const { user, manager, officer, can } = useStaffAccess();
  const today = useVietnamToday();
  const currentYear = Number(today.slice(0, 4));
  const scopeLabel = useScopeLabel();
  // The backend prioritizes national scope for a user with calendar.manage, including multi-role accounts.
  const national = Boolean(user?.roles.includes('IT_ADMIN') && can('workflow.calendar.manage'));
  const allowed = national || ((manager || officer) && can('workflow.staffing.read'));
  const manageWard = manager && can('workflow.staffing.manage');
  const context = JSON.stringify([user?.id, user?.wardId, national, allowed, manageWard]);
  const [period, setPeriod] = useState<Period>(() => ({ mode: 'year', year: Number(today.slice(0, 4)) }));
  const [scope, setScope] = useState('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<string>();
  const [action, setAction] = useState<{ item?: CalendarClosure; context: string }>();
  const [yearlyOpen, setYearlyOpen] = useState(false);
  const valid = period.mode === 'year' || validClosureRange(period.from, period.to);
  const scopeKey = national ? 'national' : user?.wardId;
  const query = useQuery({
    queryKey: period.mode === 'year'
      ? ['staffing', user?.id, 'closures', scopeKey, 'year', period.year]
      : ['staffing', user?.id, 'closures', scopeKey, period.from, period.to],
    queryFn: ({ signal }) => period.mode === 'year'
      ? calendarClosuresApi.listByYear(period.year, true, signal).then(view => view.items)
      : calendarClosuresApi.list(period.from, period.to, signal),
    enabled: Boolean(user) && allowed && valid, retry: false,
    refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
  });

  // Phạm vi + tìm kiếm áp dụng cho cả thống kê; trạng thái chỉ lọc bảng (thẻ thống kê cũng là nút lọc trạng thái).
  const needle = fold(search);
  const scoped = useMemo(() => (query.data ?? [])
    .filter(item => scope === 'all' || (scope === 'national' ? item.wardCode === null : item.wardCode !== null))
    .filter(item => !needle || fold(item.reason).includes(needle))
    .slice().sort((a, b) => a.date.localeCompare(b.date) || (a.wardCode === null ? 0 : 1) - (b.wardCode === null ? 0 : 1) || a.id.localeCompare(b.id)),
  [query.data, scope, needle]);
  const stateOf = (item: CalendarClosure) => item.cancelled ? 'cancelled' : item.date < today ? 'past' : 'upcoming';
  const stats = useMemo(() => {
    const out = { active: 0, upcoming: 0, past: 0, cancelled: 0 };
    for (const item of scoped) { const s = stateOf(item); out[s] += 1; if (s !== 'cancelled') out.active += 1; }
    return out;
  }, [scoped, today]);
  const rows = scoped.filter(item => status === 'all' || (status === 'active' ? !item.cancelled : stateOf(item) === status));
  const pager = useClientPagination(rows, PAGE_SIZE, JSON.stringify([period, scope, status, needle]));
  if (!allowed) return <p role="alert">Bạn không có quyền xem lịch ngày nghỉ.</p>;
  // GET already scopes ward rows to the actor's ward; /users/me exposes wardId, not wardCode.
  const canCancel = (item: CalendarClosure) => canCancelClosure(item.date, item.cancelled, today) &&
    (item.wardCode === null ? national : manageWard && !national);
  const currentItem = action?.item && query.data?.find(item => item.id === action.item?.id);
  const hasActions = national || manageWard;
  const periodValue = period.mode === 'year' ? String(period.year) : 'range';
  const years = Array.from(new Set([currentYear - 3, currentYear - 2, currentYear - 1, currentYear, currentYear + 1, ...(period.mode === 'year' ? [period.year] : [])])).sort((a, b) => b - a);
  const periodText = period.mode === 'year' ? `năm ${period.year}` : `${calendarDateText(period.from)} – ${calendarDateText(period.to)}`;
  const showYear = (year: number) => { setPeriod({ mode: 'year', year }); setScope('all'); setStatus('all'); setSearch(''); };
  const filtered = scope !== 'all' || status !== 'all' || Boolean(needle);
  const statCards: Array<{ id: StatusFilter; label: string; value: number; tone: string }> = [
    { id: 'active', label: 'Tổng ngày nghỉ', value: stats.active, tone: 'text-slate-950' },
    { id: 'upcoming', label: 'Sắp tới', value: stats.upcoming, tone: 'text-emerald-700' },
    { id: 'past', label: 'Đã qua', value: stats.past, tone: 'text-slate-600' },
    { id: 'cancelled', label: 'Đã hủy', value: stats.cancelled, tone: 'text-amber-700' },
  ];

  return <section className="staff-workspace space-y-4" aria-label={national ? 'Lịch ngày lễ toàn quốc' : 'Lịch ngày nghỉ'}>
    <StaffHeading title={national ? 'Lịch ngày lễ toàn quốc' : 'Lịch đóng cửa phường và ngày lễ'} description={`${national ? 'Quản lý ngày lễ áp dụng cho mọi phường.' : ''}`}>
      {national && <Button size="toolbar" onClick={() => setYearlyOpen(true)}><CalendarPlus size={16} weight="bold" aria-hidden="true" />Tạo lịch nghỉ lễ cả năm</Button>}
      {hasActions && <Button size="toolbar" variant={national ? 'outline' : 'primary'} onClick={() => setAction({ context })}><Plus size={16} weight="bold" aria-hidden="true" />{national ? 'Thêm ngày lễ' : 'Thêm ngày nghỉ phường'}</Button>}
    </StaffHeading>

    <div className="staff-filter staff-filter-fields">
      <label className="grid gap-2 text-sm font-semibold">Thời gian
        <select className={fieldClass} value={periodValue} onChange={e => {
          const value = e.target.value;
          if (value === 'range') {
            const year = period.mode === 'year' ? period.year : currentYear;
            setPeriod({ mode: 'range', from: year === currentYear ? today.slice(0, 7) + '-01' : `${year}-01-01`, to: year === currentYear ? addCalendarDays(today, 90) : `${year}-12-31` });
          } else setPeriod({ mode: 'year', year: Number(value) });
        }}>
          {years.map(y => <option key={y} value={y}>Năm {y}</option>)}
          <option value="range">Khoảng ngày tùy chỉnh</option>
        </select>
      </label>
      {period.mode === 'range' && <>
        <Input type="date" label="Từ ngày" value={period.from} onChange={e => setPeriod({ ...period, from: e.target.value })} containerClassName="min-w-0 flex-1 sm:flex-none" />
        <Input type="date" label="Đến ngày" value={period.to} onChange={e => setPeriod({ ...period, to: e.target.value })} containerClassName="min-w-0 flex-1 sm:flex-none" />
      </>}
      {!national && <label className="grid gap-2 text-sm font-semibold">Phạm vi<select className={fieldClass} value={scope} onChange={e => setScope(e.target.value)}><option value="all">Tất cả phạm vi</option><option value="ward">Phường của tôi</option><option value="national">Toàn quốc</option></select></label>}
      <label className="grid gap-2 text-sm font-semibold">Trạng thái<select className={fieldClass} value={status} onChange={e => setStatus(e.target.value as StatusFilter)}>
        <option value="all">Tất cả trạng thái</option><option value="active">Đang hiệu lực</option><option value="upcoming">Sắp tới</option><option value="past">Đã qua</option><option value="cancelled">Đã hủy</option>
      </select></label>
      <label className="grid min-w-0 flex-1 gap-2 text-sm font-semibold">Tìm kiếm
        <SearchInput value={search} onChange={e => setSearch(e.target.value)} onClear={() => setSearch('')} placeholder="Tên ngày lễ, ngày nghỉ…" aria-label="Tìm theo tên ngày nghỉ" containerClassName="min-w-[12rem]" />
      </label>
      <RefreshButton loading={query.isFetching} disabled={!valid} onClick={() => void query.refetch()} />
    </div>

    {!valid ? <p role="alert" className="text-red-800">Chọn khoảng ngày hợp lệ, tối đa 400 ngày gồm cả hai đầu.</p> : <>
      {query.isSuccess && <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="group" aria-label={`Thống kê ngày nghỉ ${periodText}`}>
        {statCards.map(card => <button key={card.id} type="button" aria-pressed={status === card.id}
          onClick={() => setStatus(status === card.id ? 'all' : card.id)}
          className={cn('admin-card rounded-lg border bg-white px-4 py-3 text-left transition-colors hover:border-red-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800',
            status === card.id ? 'border-red-300 ring-1 ring-red-200' : 'border-slate-200')}>
          <span className="block text-xs font-semibold text-slate-500">{card.label}</span>
          <span className={cn('block text-2xl font-bold tabular-nums', card.tone)}>{card.value}</span>
        </button>)}
      </div>}

      <QueryState query={query} empty={!rows.length}
        emptyTitle={filtered ? 'Không có ngày nghỉ khớp bộ lọc.' : `Chưa có ngày nghỉ trong ${periodText}.`}
        emptyDescription={filtered ? 'Đổi bộ lọc hoặc xóa từ khóa tìm kiếm để xem thêm.' : national ? 'Dùng "Tạo lịch nghỉ lễ cả năm" để thêm ngày lễ theo quy định, hoặc "Thêm ngày lễ" cho từng ngày.' : 'Bạn có thể chọn năm khác hoặc làm mới để kiểm tra lại.'} />

      {query.isSuccess && rows.length > 0 && <div className="admin-card overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Danh sách ngày nghỉ {periodText}, sắp xếp theo ngày</caption>
            <thead className="bg-slate-50 text-xs text-slate-500"><tr>
              <th scope="col" className="whitespace-nowrap px-4 py-2.5 font-semibold">Ngày nghỉ</th>
              <th scope="col" className="whitespace-nowrap px-4 py-2.5 font-semibold">Thứ</th>
              <th scope="col" className="px-4 py-2.5 font-semibold">Tên ngày nghỉ</th>
              <th scope="col" className="whitespace-nowrap px-4 py-2.5 font-semibold">Phạm vi</th>
              <th scope="col" className="whitespace-nowrap px-4 py-2.5 font-semibold">Trạng thái</th>
              <th scope="col" className="whitespace-nowrap px-4 py-2.5 text-right font-semibold">Thao tác</th>
            </tr></thead>
            <tbody>{pager.pageItems.map(item => {
              const state = stateOf(item);
              const open = expanded === item.id;
              const detailId = `closure-detail-${item.id}`;
              return <Fragment key={item.id}>
                <tr className={cn('closure-row border-t border-slate-100', item.cancelled && 'text-slate-500')}>
                  <td className="whitespace-nowrap px-4 py-2.5 font-semibold tabular-nums"><time dateTime={item.date} className={item.cancelled ? 'line-through' : 'text-slate-900'}>{calendarDateText(item.date)}</time></td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{calendarWeekdayText(item.date)}</td>
                  <td className="min-w-[14rem] px-4 py-2.5"><span className={cn('whitespace-pre-wrap break-words', !item.cancelled && 'text-slate-900')}>{item.reason}</span>
                    {item.cancelled && item.cancellationReason && <span className="mt-0.5 block text-xs text-slate-500">Lý do hủy: {item.cancellationReason}</span>}</td>
                  <td className="whitespace-nowrap px-4 py-2.5"><Badge variant={item.wardCode === null ? 'info' : 'neutral'} className="px-2 py-0.5 text-xs">{scopeLabel(item)}</Badge></td>
                  <td className="whitespace-nowrap px-4 py-2.5">{state === 'cancelled' ? <Badge variant="warning" className="px-2 py-0.5 text-xs">Đã hủy</Badge>
                    : state === 'past' ? <span className="text-xs font-medium text-slate-500">Đã qua</span>
                    : <Badge variant="success" className="px-2 py-0.5 text-xs">{item.date === today ? 'Hôm nay' : 'Sắp tới'}</Badge>}</td>
                  <td className="px-4 py-2.5 text-right"><div className="flex justify-end gap-1">
                    <Button variant="ghost" size="small" className="min-h-9 px-3" aria-expanded={open} aria-controls={detailId} onClick={() => setExpanded(open ? undefined : item.id)}>Chi tiết</Button>
                    {canCancel(item) && <Button variant="dangerGhost" size="small" className="min-h-9 px-3" disabled={query.isFetching} onClick={() => setAction({ item, context })} aria-label={`Hủy ngày nghỉ ${calendarDateText(item.date)}`}>Hủy</Button>}
                  </div></td>
                </tr>
                {open && <tr id={detailId} className="bg-slate-50/70"><td colSpan={6} className="px-4 py-3">
                  <dl className="grid gap-x-6 gap-y-2 break-words text-xs text-slate-600 sm:grid-cols-3">
                    <div><dt className="font-semibold text-slate-500">Hiệu lực từ</dt><dd>{dateText(item.effectiveFromUtc)}</dd></div>
                    <div><dt className="font-semibold text-slate-500">Khai báo lúc</dt><dd>{dateText(item.createdAtUtc)}</dd></div>
                    <div><dt className="font-semibold text-slate-500">Người khai báo</dt><dd className="break-all">{personName(item.createdBy, item.createdByName)}</dd></div>
                    {item.cancelled && <>
                      <div><dt className="font-semibold text-slate-500">Hủy lúc</dt><dd>{item.cancelledAtUtc ? dateText(item.cancelledAtUtc) : 'Không có thông tin'}</dd></div>
                      <div><dt className="font-semibold text-slate-500">Người hủy</dt><dd className="break-all">{item.cancelledBy ? personName(item.cancelledBy, item.cancelledByName) : 'Không có thông tin'}</dd></div>
                      <div><dt className="font-semibold text-slate-500">Lý do hủy</dt><dd className="whitespace-pre-wrap">{item.cancellationReason || 'Không có thông tin'}</dd></div>
                    </>}
                  </dl>
                </td></tr>}
              </Fragment>;
            })}</tbody>
          </table>
        </div>
        {pager.paged && <div className="border-t border-slate-100 px-4 py-3"><Pagination page={pager.page} total={pager.total} pageSize={pager.pageSize} onPageChange={pager.setPage} unit="ngày nghỉ" label="Phân trang lịch ngày nghỉ" /></div>}
      </div>}
      <p className="text-xs leading-5 text-slate-500">Ngày trùng cả lễ toàn quốc và nghỉ của phường chỉ tính một lần khi tính hạn tiền kiểm. Chỉ hủy được ngày nghỉ chưa bắt đầu. Ca làm và phân công cán bộ được quản lý riêng.</p>
    </>}

    {action?.context === context && hasActions && <ClosureForm item={currentItem || action.item} national={national}
      canSubmit={!action.item || Boolean(query.isSuccess && !query.isFetching && currentItem && canCancel(currentItem))}
      onClose={() => setAction(undefined)} onSaved={date => {
        setScope('all'); setStatus('all'); setSearch('');
        const inView = period.mode === 'year' ? date.startsWith(`${period.year}-`) : valid && date >= period.from && date <= period.to;
        if (!inView) setPeriod({ mode: 'year', year: Number(date.slice(0, 4)) });
      }} />}
    {yearlyOpen && national && <NationalYearHolidaysDialog currentYear={currentYear} onClose={() => setYearlyOpen(false)} onSaved={showYear} />}
  </section>;
}
