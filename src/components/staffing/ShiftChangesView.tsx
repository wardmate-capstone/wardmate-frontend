import { useId, useRef, useState } from 'react';
import axios from 'axios';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshButton, Button, Badge, DateField, Input, Modal, toast } from '@/components/ui';
import { staffingApi, type Shift } from '@/lib/api/staffing';
import { addCalendarDays, validCalendarDate, vietnamToday } from '@/lib/calendarRules';
import { DEFAULT_SHIFTS } from '@/lib/defaultStaffSchedule';
import { vietnamIso } from '@/lib/staffingValidation';
import { shiftChangeStatuses, workScheduleApi, type ScheduleSlot, type ShiftChange, type ShiftChangeStatus } from '@/lib/api/workSchedules';
import { leaveActionError, leaveQuotaWarning } from '@/lib/api/staffingError';
import { LeaveQuotaPreview, useLeaveQuotaAssessment } from './LeaveQuotaPanels';
import { calendarDate, scheduleDay, scheduleTime } from '@/lib/scheduleCalendar';
import { formatMinutes, periodMinutes } from '@/lib/scheduleHours';
import { ActionForm, dateText, fieldClass, Pager, QueryState, searchStaffName, StaffStatus, useStaffAccess, useStaffDirectory, useStaffQuery } from './shared';
import { lastShiftDay, LeaveCalendarNotice, leaveClosureMessage, useLeaveCalendar } from './LeaveCalendarCheck';
import { loadShiftChanges } from '@/lib/leaveDayEstimate';
import { useClientPagination } from '@/hooks/useClientPagination';

// STAFFING-LEAVE-AND-SHIFT-RULES-1207: route shift-change-requests nay là "xin nghỉ theo ca" (không còn đổi giờ ca).
const statusLabels: Record<ShiftChangeStatus, string> = { PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Đã từ chối', CANCELLED: 'Đã hủy' };
const weekdayText = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', timeZone: 'Asia/Ho_Chi_Minh' });

/** Thông tin ca (chỉ đọc): ngày, giờ bắt đầu/kết thúc, tổng thời lượng nghỉ. */
function ShiftLeaveSummary({ start, end, officer }: { start: string; end: string; officer?: string }) {
  const day = scheduleDay(start);
  const rows: [string, string][] = [
    ...(officer ? [['Cán bộ', officer] as [string, string]] : []),
    ['Ngày làm việc', `${weekdayText.format(new Date(start))}, ${calendarDate(day)}`],
    ['Ca nghỉ', `${DEFAULT_SHIFTS.find(shift => shift.start === scheduleTime(start) && shift.end === scheduleTime(end) && scheduleDay(end) === day)?.label ?? 'Theo giờ'} · ${scheduleTime(start)}–${scheduleTime(end)}${scheduleDay(end) !== day ? ` (+1 ngày)` : ''}`],
    ['Thời lượng nghỉ', formatMinutes(periodMinutes({ startsAt: start, endsAt: end }))],
  ];
  return <dl className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-sm">
    {rows.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-slate-500">{label}</dt><dd className="mt-0.5 break-words font-semibold tabular-nums text-slate-900">{value}</dd></div>)}
  </dl>;
}

/** Cán bộ xin nghỉ cho một ca của chính mình chưa bắt đầu. Chỉ gửi shiftId, version thật của ca và lý do. */
export function RequestShiftChange({ slot, onClose }: { slot: ScheduleSlot; onClose: () => void }) {
  const [quotaWarning, setQuotaWarning] = useState('');
  const [conflictAfterSubmit, setConflictAfterSubmit] = useState(false);
  const calendar = useLeaveCalendar(scheduleDay(slot.startsAt), lastShiftDay(slot.endsAt));
  const holiday = calendar.ready ? calendar.closureThrough() : undefined;
  const quota = useLeaveQuotaAssessment({ startsAt: slot.startsAt, endsAt: slot.endsAt });
  const overdue = Date.parse(slot.startsAt) <= Date.now();
  const duplicate = quota.pendingShiftIds?.includes(slot.shiftId.toLowerCase()) ? 'Ca này đã có yêu cầu đang chờ duyệt.'
    : quota.overlapsLeave ? 'Ca này trùng với đơn nghỉ đã gửi.' : undefined;
  return <ActionForm compact title="Xin nghỉ theo ca" submitLabel="Gửi yêu cầu" successMessage="Đã gửi yêu cầu nghỉ phép."
    submitDisabled={!calendar.ready || !quota.scheduleReady || Boolean(holiday || quota.warning || quotaWarning || overdue || duplicate)}
    beforeSubmit={() => calendar.verify()}
    fields={[{ name: 'reason', label: 'Lý do xin nghỉ', type: 'textarea', max: 2000, placeholder: 'Ví dụ: Có việc gia đình' }]}
    validate={() => Date.parse(slot.startsAt) <= Date.now() ? 'Đã quá hạn gửi đơn nghỉ phép.' : undefined}
    submit={v => {
      setQuotaWarning('');
      return workScheduleApi.requestChange({ shiftId: slot.shiftId, expectedVersion: slot.shiftVersion, reason: v.reason });
    }}
    describeError={e => {
      const warning = leaveQuotaWarning(e);
      setQuotaWarning(warning);
      setConflictAfterSubmit(!warning && axios.isAxiosError(e) && e.response?.status === 409);
      return warning ? '' : leaveActionError(e);
    }} onClose={onClose}>
    <ShiftLeaveSummary start={slot.startsAt} end={slot.endsAt} />
    <LeaveCalendarNotice calendar={calendar} closure={holiday} />
    {calendar.ready && !holiday && !overdue && !duplicate && <LeaveQuotaPreview assessment={quota} serverWarning={quotaWarning} onQuotaReload={() => setQuotaWarning('')} />}
    {duplicate && !conflictAfterSubmit && <p role="alert" className="text-sm text-red-800">{duplicate}</p>}
    {quota.scheduleUnavailable && !quotaWarning && <Button type="button" variant="outline" size="small" onClick={() => void quota.refresh()}>Kiểm tra lại yêu cầu</Button>}
    {overdue ? <p role="alert" className="text-sm text-red-800">Đã quá hạn gửi đơn nghỉ phép.</p>
      : <p className="text-xs text-slate-600">Ca làm sẽ được hủy sau khi đơn được duyệt.</p>}
  </ActionForm>;
}

type PickerShift = { shift: Shift; label: string; minutes: number; blocked?: string };
const pickerLabel = (shift: Shift, index: number) => {
  const start = scheduleTime(shift.startsAtUtc), end = scheduleTime(shift.endsAtUtc);
  // Dữ liệu ca không có tên; chỉ gọi "Ca sáng/Ca chiều" khi khớp đúng khung giờ mặc định, còn lại đánh số theo thứ tự.
  return DEFAULT_SHIFTS.find(d => d.start === start && d.end === end)?.label ?? `Ca ${index + 1}`;
};

/**
 * Xin nghỉ theo ca từ modal Tạo đơn xin nghỉ. Dùng chung API (`requestChange`) và thông báo lỗi (`shiftLeaveError`)
 * với nút "Xin nghỉ theo ca" trên lịch tháng; chỉ khác là cán bộ tự chọn ngày rồi chọn một ca thực tế của mình.
 * Không gửi startsAt/endsAt, không dùng Word; ca chỉ bị hủy khi Manager duyệt.
 */
export function useShiftLeaveRequest({ enabled, onSent, onClose }: { enabled: boolean; onSent: () => void; onClose: () => void }) {
  const { user } = useStaffAccess();
  const client = useQueryClient();
  const today = vietnamToday();
  const [day, setDay] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [quotaWarning, setQuotaWarning] = useState('');
  const lock = useRef(false);
  const validDay = validCalendarDate(day) && day >= today;
  const active = enabled && validDay;
  const from = validDay ? vietnamIso(`${day}T00:00`) : '', to = validDay ? vietnamIso(`${addCalendarDays(day, 1)}T00:00`) : '';
  const shifts = useStaffQuery(['shift-leave-picker', 'shifts', day], signal => staffingApi.shifts(from, to, signal), active);
  const pending = useStaffQuery(['shift-changes', 'pending'], signal => loadShiftChanges('PENDING', signal), active);
  const dayShifts = (shifts.data ?? []).filter(s => s.officerId.toLowerCase() === user?.id.toLowerCase() && scheduleDay(s.startsAtUtc) === day);
  const through = dayShifts.reduce((last, shift) => {
    const end = lastShiftDay(shift.endsAtUtc);
    return end > last ? end : last;
  }, day);
  const leaves = useStaffQuery(['shift-leave-picker', 'leaves', day, through],
    signal => staffingApi.leaves(from, vietnamIso(`${addCalendarDays(through, 1)}T00:00`), signal), active);
  const calendar = useLeaveCalendar(day, through, active);
  const holiday = calendar.ready ? calendar.closureThrough(day) : undefined;
  const calendarErrorId = useId();
  const now = Date.now();
  const options: PickerShift[] = dayShifts
    .sort((a, b) => Date.parse(a.startsAtUtc) - Date.parse(b.startsAtUtc))
    .map((shift, i) => {
      const overlapsLeave = leaves.data?.some(l => (l.status === 'PENDING' || l.status === 'APPROVED') && Date.parse(l.startsAtUtc) < Date.parse(shift.endsAtUtc) && Date.parse(l.endsAtUtc) > Date.parse(shift.startsAtUtc));
      const shiftHoliday = calendar.closureThrough(lastShiftDay(shift.endsAtUtc));
      const blocked = shift.cancelledAtUtc ? 'Ca đã bị hủy'
        : Date.parse(shift.startsAtUtc) <= now ? 'Ca đã bắt đầu'
        : shift.version === undefined ? 'Chưa đọc được phiên bản ca'
        : pending.data?.some(c => c.shiftId.toLowerCase() === shift.id.toLowerCase()) ? 'Đã có yêu cầu đang chờ duyệt'
        : overlapsLeave ? 'Trùng thời gian nghỉ phép đã gửi hoặc đã duyệt'
        : shiftHoliday ? leaveClosureMessage(shiftHoliday) : undefined;
      return { shift, label: pickerLabel(shift, i), minutes: periodMinutes({ startsAt: shift.startsAtUtc, endsAt: shift.endsAtUtc }), blocked };
    });
  const chosen = calendar.ready && !holiday && shifts.isSuccess && leaves.isSuccess && pending.isSuccess
    ? options.find(o => o.shift.id === shiftId && !o.blocked) : undefined;
  const quota = useLeaveQuotaAssessment({ startsAt: chosen?.shift.startsAtUtc, endsAt: chosen?.shift.endsAtUtc });
  const loading = active && (shifts.isPending || leaves.isPending || pending.isPending);
  const loadError = shifts.isError ? shifts : leaves.isError ? leaves : pending.isError ? pending : undefined;

  const submit = async () => {
    if (lock.current || quota.warning || quotaWarning) return;
    if (!validDay) { setError('Chọn ngày nghỉ từ hôm nay trở đi.'); return; }
    if (!chosen || chosen.shift.version === undefined) { setError('Chọn một ca làm việc còn có thể xin nghỉ.'); return; }
    if (!reason.trim()) { setError('Vui lòng nhập lý do xin nghỉ.'); return; }
    if (Date.parse(chosen.shift.startsAtUtc) <= Date.now()) { setError('Đã quá hạn gửi đơn nghỉ phép.'); return; }
    lock.current = true; setBusy(true); setError(''); setQuotaWarning('');
    try {
      if (!await calendar.verify(lastShiftDay(chosen.shift.endsAtUtc))) return;
      await workScheduleApi.requestChange({ shiftId: chosen.shift.id, expectedVersion: chosen.shift.version, reason: reason.trim() });
      await Promise.all(['staffing', 'workflow'].map(key => client.invalidateQueries({ queryKey: [key] })));
      toast.success('Đã gửi yêu cầu nghỉ phép.');
      onSent();
    } catch (e) {
      // Giữ ngày, ca và lý do đã nhập; làm mới danh sách ca để hiện trạng thái mới. Không tự gửi lại với version mới.
      const status = axios.isAxiosError(e) ? e.response?.status : undefined;
      if (status === undefined || status === 404 || status === 409 || status >= 500) await Promise.all(['staffing', 'workflow'].map(key => client.invalidateQueries({ queryKey: [key] })));
      const warning = leaveQuotaWarning(e);
      setQuotaWarning(warning);
      if (!warning) setError(leaveActionError(e));
    } finally { lock.current = false; setBusy(false); }
  };

  const body = <div className="space-y-3">
    <label className="staff-field sm:max-w-xs">Ngày nghỉ<DateField className={fieldClass} value={day} min={today} disabled={busy}
      aria-invalid={Boolean(holiday)} aria-describedby={holiday ? calendarErrorId : undefined}
      onChange={e => { setDay(e.target.value); setShiftId(''); setError(''); setQuotaWarning(''); }} /></label>
    <fieldset className="space-y-3" disabled={busy}>
      <legend className="text-sm font-semibold text-slate-900">Chọn ca làm việc</legend>
      {!day ? <p className="text-sm text-slate-500">Chọn ngày để xem các ca đã được phân công cho bạn.</p>
        : !validDay ? <p role="alert" className="text-sm text-red-800">Chọn ngày nghỉ từ hôm nay trở đi.</p>
        : !calendar.ready || holiday ? <LeaveCalendarNotice calendar={calendar} closure={holiday} id={calendarErrorId} />
        : loading ? <div role="status" aria-label="Đang tải ca làm việc" className="grid gap-3 sm:grid-cols-2">{[0, 1].map(i => <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-100" />)}</div>
        : loadError ? <div role="alert" className="space-y-2 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-900"><p>Chưa tải được ca làm hoặc yêu cầu nghỉ. Vui lòng thử lại.</p><Button size="small" variant="outline" onClick={() => void Promise.all([shifts.refetch(), leaves.refetch(), pending.refetch()])}>Thử lại</Button></div>
        : !options.length ? <p role="status" className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-700">Bạn không có ca làm việc trong ngày này. Vui lòng chọn ngày khác.</p>
        : <div role="radiogroup" aria-label={`Ca làm việc ngày ${calendarDate(day)}`} className="grid gap-3 sm:grid-cols-2">{options.map(option => {
          const selected = option.shift.id === shiftId && !option.blocked;
          return <label key={option.shift.id} className={`flex min-h-16 items-start gap-2 rounded-xl border p-2.5 text-sm transition-colors ${option.blocked ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-500' : selected ? 'cursor-pointer border-red-700 bg-red-50/40 ring-1 ring-red-700' : 'cursor-pointer border-slate-200 bg-white hover:border-slate-300'}`}>
            <input type="radio" name="shift-leave-shift" value={option.shift.id} checked={selected} disabled={Boolean(option.blocked)} onChange={() => { setShiftId(option.shift.id); setError(''); setQuotaWarning(''); }} className="mt-1 size-4 shrink-0 accent-red-700" />
            <span className="grid min-w-0 gap-1">
              <span className="font-semibold text-slate-900">{option.label}</span>
              <span className="tabular-nums text-slate-800">{scheduleTime(option.shift.startsAtUtc)} – {scheduleTime(option.shift.endsAtUtc)}{scheduleDay(option.shift.endsAtUtc) !== day ? ' (+1 ngày)' : ''} · {formatMinutes(option.minutes)}</span>
              {option.blocked ? <Badge variant="neutral" className="w-fit text-xs">{option.blocked}</Badge> : <Badge variant="success" className="w-fit text-xs">Có thể xin nghỉ</Badge>}
            </span>
          </label>;
        })}</div>}
    </fieldset>
    {chosen && <LeaveQuotaPreview assessment={quota} serverWarning={quotaWarning} onQuotaReload={() => setQuotaWarning('')} />}
    <label className="staff-field">Lý do xin nghỉ<textarea rows={2} maxLength={2000} value={reason} disabled={busy} placeholder="Ví dụ: Có việc gia đình buổi sáng" className={fieldClass} onChange={e => { setReason(e.target.value); setError(''); }} /><span className="justify-self-end text-xs font-normal tabular-nums text-slate-500">{reason.length}/2000 ký tự</span></label>
    {error && <p role="alert" className="whitespace-pre-line text-sm text-red-800">{error}</p>}
  </div>;
  const footer = <><Button variant="ghost" className="border border-slate-200 hover:text-slate-900" disabled={busy} onClick={onClose}>Đóng</Button>
    <Button disabled={busy || !chosen || !reason.trim() || Boolean(quota.warning || quotaWarning)} onClick={() => void submit()}>{busy ? 'Đang gửi…' : 'Gửi yêu cầu xin nghỉ'}</Button></>;
  return { body, footer, busy };
}

type Decision = 'APPROVED' | 'REJECTED' | 'CANCELLED';
const decisionCopy: Record<Decision, { title: string; description: string; label: string; submit: string }> = {
  APPROVED: { title: 'Duyệt yêu cầu nghỉ', description: 'Ca làm sẽ được hủy sau khi đơn được duyệt.', label: 'Lý do duyệt', submit: 'Duyệt yêu cầu' },
  REJECTED: { title: 'Từ chối yêu cầu nghỉ', description: 'Ca làm việc được giữ nguyên.', label: 'Lý do từ chối', submit: 'Từ chối yêu cầu' },
  CANCELLED: { title: 'Hủy yêu cầu nghỉ theo ca', description: 'Ca làm việc được giữ nguyên.', label: 'Lý do hủy', submit: 'Hủy yêu cầu' },
};
const successMessage: Record<Decision, string> = { APPROVED: 'Đã duyệt đơn nghỉ phép.', REJECTED: 'Đã từ chối đơn nghỉ phép.', CANCELLED: 'Đã hủy đơn nghỉ phép.' };

export function ShiftChangesView({ onOpenLeave }: { onOpenLeave?: (id: string) => void }) {
  const { manager, officer, can, user } = useStaffAccess();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<ShiftChangeStatus | ''>('');
  const [search, setSearch] = useState('');
  const [officerId, setOfficerId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selected, setSelected] = useState<string>();
  const [decision, setDecision] = useState<{ item: ShiftChange; value: Decision }>();
  const approvalExpired = decision?.value === 'APPROVED' && Date.parse(decision.item.originalStart) <= Date.now();
  const approval = useLeaveQuotaAssessment(decision?.value === 'APPROVED' ? { startsAt: decision.item.originalStart, endsAt: decision.item.originalEnd } : {}, decision?.item.officerId);
  const query = useStaffQuery(['shift-changes', page, status], signal => workScheduleApi.changes(page, status || undefined, signal), !manager);
  const all = useStaffQuery(['shift-changes', 'manager', status], signal => loadShiftChanges(status || undefined, signal), manager);
  const directory = useStaffDirectory(manager);
  // Khớp policy BE workflow.staffing.decide: Manager cần workflow.staffing.manage; cán bộ chỉ hủy đơn PENDING của mình.
  const canDecide = manager && can('workflow.staffing.manage');
  const canCancel = (item: ShiftChange) => officer && can('workflow.leave.request') && item.status === 'PENDING' && item.officerId.toLowerCase() === user?.id.toLowerCase();
  const name = (id: string) => {
    const person = directory.data?.find(o => o.id.toLowerCase() === id.toLowerCase());
    return person?.fullName?.trim() || person?.username || (manager ? 'Tên cán bộ chưa có' : 'Bạn');
  };
  const results = all.data ?? [];
  const officerOptions = new Set([...directory.data?.filter(person => person.roles.includes('FRONT_DESK_OFFICER') && !person.roles.includes('MANAGER')).map(person => person.id.toLowerCase()) ?? [],
    ...results.map(item => item.officerId.toLowerCase())]);
  const validRange = !from || !to || from <= to;
  const matching = validRange ? results.filter(item => {
    const first = scheduleDay(item.originalStart), last = lastShiftDay(item.originalEnd);
    return (!officerId || item.officerId.toLowerCase() === officerId) && searchStaffName(name(item.officerId)).includes(searchStaffName(search))
      && (!from || last >= from) && (!to || first <= to);
  }).sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING')
    || (Date.parse(b.createdAtUtc ?? '') || 0) - (Date.parse(a.createdAtUtc ?? '') || 0) || a.id.localeCompare(b.id)) : [];
  const managerPager = useClientPagination(matching, 10, JSON.stringify([status, search, officerId, from, to]));
  const items = manager ? managerPager.pageItems : query.data?.items ?? [];
  const listing = manager ? all : query;
  const detail = manager ? results.find(item => item.id === selected) : undefined;
  const linkedLeaveIds = [...new Set([...items, ...(detail ? [detail] : [])].flatMap(item => item.status === 'APPROVED' && item.leaveId ? [item.leaveId.toLowerCase()] : []))].sort();
  const linkedLeaves = useStaffQuery(['shift-changes', 'linked-leaves', ...linkedLeaveIds], async signal => {
    const results = await Promise.allSettled(linkedLeaveIds.map(id => workScheduleApi.leaveDetail(id, signal)));
    return Object.fromEntries(results.flatMap((result, index) => result.status === 'fulfilled'
      ? [[linkedLeaveIds[index], result.value.leave] as const] : []));
  }, !listing.isError && linkedLeaveIds.length > 0);
  const refresh = () => void Promise.all([listing.refetch(), manager ? directory.refetch() : undefined, linkedLeaveIds.length ? linkedLeaves.refetch() : undefined]);
  const linkedStatus = (item: ShiftChange) => {
    const linked = item.leaveId ? linkedLeaves.data?.[item.leaveId.toLowerCase()] : undefined;
    const leave = linked?.officerId.toLowerCase() === item.officerId.toLowerCase() ? linked : undefined;
    const checking = Boolean(item.leaveId && linkedLeaves.isPending);
    const status = item.status === 'APPROVED' ? leave?.status ?? 'UNKNOWN' : item.status;
    const label = status === 'UNKNOWN' ? checking ? 'Đang kiểm tra đơn nghỉ' : 'Chưa xác minh đơn nghỉ'
      : item.status === 'APPROVED' && status !== 'APPROVED' ? `Đơn nghỉ ${statusLabels[status].toLocaleLowerCase('vi-VN')}` : statusLabels[status];
    return { status, label, leave, checking };
  };
  const detailStatus = detail ? linkedStatus(detail) : undefined;
  const actions = (item: ShiftChange) => <>
    {canDecide && item.status === 'PENDING' && <>
      <Button disabled={listing.isFetching} onClick={() => setDecision({ item, value: 'APPROVED' })}>Duyệt yêu cầu nghỉ</Button>
      <Button variant="outline" disabled={listing.isFetching} onClick={() => setDecision({ item, value: 'REJECTED' })}>Từ chối</Button>
    </>}
    {canCancel(item) && <Button variant="outline" disabled={listing.isFetching} onClick={() => setDecision({ item, value: 'CANCELLED' })}>Hủy yêu cầu</Button>}
  </>;
  return <div className="space-y-4">
    <div className="staff-filter"><div className="staff-filter-fields">
      {manager && <>
        <label>Tìm theo tên cán bộ<Input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>
        <label>Cán bộ<select className={fieldClass} value={officerId} onChange={e => setOfficerId(e.target.value)}>
          <option value="">Tất cả cán bộ</option>
          {[...officerOptions].sort((a, b) => name(a).localeCompare(name(b), 'vi')).map(id => <option key={id} value={id}>{name(id)}</option>)}
        </select></label>
      </>}
      <label>Trạng thái yêu cầu<select className={fieldClass} value={status} onChange={e => { setStatus(e.target.value as ShiftChangeStatus | ''); setPage(1); }}>
        <option value="">Tất cả trạng thái</option>{shiftChangeStatuses.map(value => <option key={value} value={value}>{statusLabels[value]}</option>)}
      </select></label>
      {manager && <>
        <label>Từ ngày<DateField className={fieldClass} value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label>Đến ngày<DateField className={fieldClass} value={to} onChange={e => setTo(e.target.value)} /></label>
      </>}
      <RefreshButton label="Làm mới yêu cầu nghỉ theo ca" loading={listing.isFetching || linkedLeaves.isFetching} onClick={refresh} />
    </div></div>
    {manager && directory.isError && <p className="text-sm text-amber-800">Chưa tải được tên cán bộ. Bấm Làm mới để thử lại.</p>}
    {!validRange && <p role="alert" className="text-sm text-red-800">Ngày kết thúc phải từ ngày bắt đầu trở đi.</p>}
    <QueryState query={listing} describeError={leaveActionError} empty={validRange && !items.length} emptyTitle={status ? `Không có yêu cầu nghỉ theo ca ở trạng thái "${statusLabels[status]}".` : manager ? 'Không có yêu cầu nghỉ theo ca phù hợp.' : 'Bạn chưa gửi yêu cầu nghỉ theo ca nào.'} />
    {manager && !listing.isError && items.length > 0 && <div className="admin-card overflow-hidden">
      <div className="overflow-x-auto" role="region" aria-label="Danh sách yêu cầu nghỉ theo ca" tabIndex={0}>
        <table className="w-full min-w-[48rem] text-left text-sm">
          <caption className="sr-only">Yêu cầu nghỉ theo ca của cán bộ</caption>
          <thead className="bg-slate-50 text-xs text-slate-600"><tr>{['Cán bộ', 'Ngày nghỉ', 'Ca nghỉ', 'Số giờ nghỉ', 'Lý do', 'Trạng thái', 'Thao tác'].map(label =>
            <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{items.map(item => {
            const start = scheduleTime(item.originalStart), end = scheduleTime(item.originalEnd);
            const overnight = scheduleDay(item.originalStart) !== scheduleDay(item.originalEnd);
            const shiftLabel = DEFAULT_SHIFTS.find(shift => !overnight && shift.start === start && shift.end === end)?.label ?? 'Theo giờ';
            const status = linkedStatus(item);
            return <tr key={item.id} className="hover:bg-slate-50">
              <th scope="row" className="px-4 py-3 font-semibold">{name(item.officerId)}</th>
              <td className="whitespace-nowrap px-4 py-3">{calendarDate(scheduleDay(item.originalStart))}</td>
              <td className="whitespace-nowrap px-4 py-3">{shiftLabel}<span className="block text-xs text-slate-500">{start}–{end}{overnight ? ' (+1 ngày)' : ''}</span></td>
              <td className="whitespace-nowrap px-4 py-3">{formatMinutes(periodMinutes({ startsAt: item.originalStart, endsAt: item.originalEnd }))}</td>
              <td className="max-w-52 px-4 py-3"><span className="line-clamp-2 break-words">{item.reason}</span></td>
              <td className="px-4 py-3"><StaffStatus value={status.status} label={status.label} /></td>
              <td className="px-4 py-3"><Button size="small" variant="outline" onClick={() => setSelected(item.id)}>Chi tiết</Button></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      {managerPager.paged && <Pager page={managerPager.page} total={managerPager.total} pageSize={managerPager.pageSize} setPage={managerPager.setPage} />}
    </div>}
    {detail && detailStatus && !listing.isError && <Modal open title="Chi tiết yêu cầu nghỉ theo ca" onOpenChange={open => !open && setSelected(undefined)}
      headerAside={<StaffStatus value={detailStatus.status} label={detailStatus.label} />}
      bodyClassName="space-y-3 p-4" footer={<>{actions(detail)}
        {detailStatus.leave && onOpenLeave && <Button variant="outline" onClick={() => onOpenLeave(detailStatus.leave!.id)}>Xem đơn nghỉ</Button>}
        <Button variant="ghost" onClick={() => setSelected(undefined)}>Đóng</Button>
      </>}>
      <ShiftLeaveSummary start={detail.originalStart} end={detail.originalEnd} officer={name(detail.officerId)} />
      <dl className="grid gap-2 text-sm">
        <div><dt className="text-slate-500">Lý do xin nghỉ</dt><dd className="whitespace-pre-wrap break-words">{detail.reason}</dd></div>
        {detail.createdAtUtc && <div><dt className="text-slate-500">Gửi lúc</dt><dd>{dateText(detail.createdAtUtc)}</dd></div>}
        {detail.decisionReason && <div><dt className="text-slate-500">Lý do xử lý{detail.decidedAtUtc ? ` · ${dateText(detail.decidedAtUtc)}` : ''}</dt><dd className="whitespace-pre-wrap break-words">{detail.decisionReason}</dd></div>}
        {detailStatus.leave?.status === 'CANCELLED' && detailStatus.leave.decisionReason && <div><dt className="text-slate-500">Lý do hủy đơn nghỉ</dt><dd className="whitespace-pre-wrap break-words">{detailStatus.leave.decisionReason}</dd></div>}
      </dl>
      {detailStatus.status === 'APPROVED' && <p className="text-sm text-slate-600">Ca đã được hủy và nghỉ phép đã được ghi nhận.</p>}
      {detailStatus.leave?.status === 'CANCELLED' && <p className="text-sm text-slate-600">Đơn nghỉ đã hủy và không tính vào số phép đã dùng.</p>}
      {(detail.status === 'REJECTED' || detail.status === 'CANCELLED') && <p className="text-sm text-slate-600">Ca làm việc được giữ nguyên.</p>}
    </Modal>}
    {!manager && !query.isError && <div className="staff-grid">{items.map(item => {
      const { status: displayStatus, label: displayLabel, leave, checking } = linkedStatus(item);
      return <article key={item.id} className="staff-card" aria-label={`Yêu cầu nghỉ ca ngày ${calendarDate(scheduleDay(item.originalStart))}`}>
        <div className="staff-card-heading"><div className="min-w-0"><span className="staff-meta">{manager ? 'Cán bộ' : 'Ca xin nghỉ'}</span><h3>{manager ? name(item.officerId) : `Ngày ${calendarDate(scheduleDay(item.originalStart))}`}</h3></div><StaffStatus value={displayStatus} label={displayLabel} /></div>
        <dl className="mt-4 grid gap-3 rounded-lg border border-slate-100 bg-slate-50 p-3 text-sm sm:grid-cols-2">
          <div><dt className="text-slate-500">Ngày làm việc</dt><dd className="font-semibold">{calendarDate(scheduleDay(item.originalStart))}</dd></div>
          <div><dt className="text-slate-500">Khung giờ ca</dt><dd className="font-semibold tabular-nums">{scheduleTime(item.originalStart)}–{scheduleTime(item.originalEnd)}{scheduleDay(item.originalEnd) !== scheduleDay(item.originalStart) ? ' (+1 ngày)' : ''}</dd></div>
          <div><dt className="text-slate-500">Thời lượng nghỉ</dt><dd className="font-semibold">{formatMinutes(periodMinutes({ startsAt: item.originalStart, endsAt: item.originalEnd }))}</dd></div>
          <div><dt className="text-slate-500">Gửi lúc</dt><dd className="font-semibold tabular-nums">{item.createdAtUtc ? dateText(item.createdAtUtc) : '—'}</dd></div>
        </dl>
        <div className="staff-note"><span className="staff-meta">Lý do xin nghỉ</span>{item.reason}</div>
        {item.decisionReason && <div className="staff-note"><span className="staff-meta">{item.status === 'CANCELLED' ? 'Lý do hủy' : item.status === 'APPROVED' ? 'Lý do duyệt yêu cầu' : 'Lý do xử lý'}{item.decidedAtUtc ? ` · ${dateText(item.decidedAtUtc)}` : ''}</span>{item.decisionReason}</div>}
        {item.status === 'APPROVED' && displayStatus === 'APPROVED' && <p className="mt-3 text-sm text-emerald-800">Ca đã được hủy và nghỉ phép đã được ghi nhận.</p>}
        {item.status === 'APPROVED' && displayStatus === 'CANCELLED' && <>
          <p className="mt-3 text-sm text-slate-600">Yêu cầu theo ca từng được duyệt. Đơn nghỉ liên kết đã hủy và không tính vào số phép đã dùng.</p>
          {leave?.decisionReason && <div className="staff-note"><span className="staff-meta">Lý do hủy đơn nghỉ</span>{leave.decisionReason}</div>}
        </>}
        {item.status === 'APPROVED' && displayStatus === 'UNKNOWN' && !checking && <p className="mt-3 text-sm text-slate-600">Yêu cầu theo ca đã được duyệt. Chưa xác minh được trạng thái hiện tại của đơn nghỉ liên kết.</p>}
        {(item.status === 'REJECTED' || item.status === 'CANCELLED') && <p className="mt-3 text-sm text-slate-600">Ca làm việc được giữ nguyên.</p>}
        {canCancel(item) && <div className="staff-card-footer">{actions(item)}</div>}
      </article>;
    })}</div>}
    {!manager && <Pager page={page} total={query.data?.total ?? 0} setPage={setPage} />}
    {decision && <ActionForm compact title={decisionCopy[decision.value].title} description={decisionCopy[decision.value].description} submitLabel={decisionCopy[decision.value].submit} successMessage={successMessage[decision.value]}
      submitDisabled={decision.value === 'APPROVED' && Boolean(approval.warning || approvalExpired)}
      validate={() => decision.value === 'APPROVED' && Date.parse(decision.item.originalStart) <= Date.now() ? 'Đã quá hạn duyệt yêu cầu nghỉ.' : undefined}
      fields={[{ name: 'reason', label: decisionCopy[decision.value].label, type: 'textarea', max: 2000 }]}
      submit={v => workScheduleApi.decideChange(decision.item.id, decision.value, v.reason)}
      describeError={leaveActionError} onClose={() => setDecision(undefined)}>
      <ShiftLeaveSummary start={decision.item.originalStart} end={decision.item.originalEnd} officer={manager ? name(decision.item.officerId) : undefined} />
      {approvalExpired ? <p role="alert" className="text-sm text-red-800">Đã quá hạn duyệt yêu cầu nghỉ.</p>
        : decision.value === 'APPROVED' && <LeaveQuotaPreview assessment={approval} />}
    </ActionForm>}
  </div>;
}
