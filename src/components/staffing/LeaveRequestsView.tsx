import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ClipboardText, FileDoc, Plus } from '@phosphor-icons/react';
import { FileText, RefreshCw } from 'lucide-react';
import { Badge, Button, Modal, RefreshButton, DateField, EmptyState, Pagination, UserAvatar, Input } from '@/components/ui';
import { describeLeavePeriod, durationText, leaveDateText, leaveKindLabel, shiftNameFor, weekdayText } from '@/lib/leavePeriod';
import { staffingApi, type DispatchApplication, type Leave } from '@/lib/api/staffing';
import { workScheduleApi } from '@/lib/api/workSchedules';
import { validStaffingRange } from '@/lib/staffingValidation';
import { AssignDialog } from './DispatchView';
import { LeaveDraftsView, WordViewer } from './LeaveDraftsView';
import { LeaveTemplatesDialog } from './LeaveTemplatesDialog';
import { PersonalLeaveListToolbar, PersonalLeaveTable } from './PersonalLeaveList';
import { ShiftChangesView } from './ShiftChangesView';
import { LeaveFacts, LeaveQuotaPreview, quotaDaysText, useLeaveQuotaAssessment } from './LeaveQuotaPanels';
import { loadApprovedShiftChanges } from '@/lib/leaveDayEstimate';
import { leaveActionError } from '@/lib/api/staffingError';
import { ActionForm, dateText, fieldClass, QueryState, searchStaffName, StaffStatus, statusText, useStaffAccess, useStaffDirectory, useStaffQuery } from './shared';
import { useClientPagination } from '@/hooks/useClientPagination';

const decisionCopy: Record<string, { title: string; description: string; submit: string }> = {
  APPROVED: { title: 'Duyệt đơn nghỉ phép', description: 'Quyết định áp dụng cho đơn đang xem. Duyệt nghỉ không tự chuyển hồ sơ.', submit: 'Xác nhận duyệt' },
  REJECTED: { title: 'Từ chối đơn nghỉ phép', description: 'Quyết định áp dụng cho đơn đang xem. Cán bộ sẽ thấy lý do bạn nhập.', submit: 'Xác nhận từ chối' },
  CANCELLED: { title: 'Hủy đơn nghỉ phép?', description: 'Đơn chỉ chuyển sang Đã hủy sau khi hệ thống xác nhận. Không thể hoàn tác.', submit: 'Xác nhận hủy đơn' },
};
const timelineText: Record<string, string> = { APPROVED: 'Đã phê duyệt', REJECTED: 'Đã từ chối', CANCELLED: 'Đã hủy', PENDING: 'Chờ duyệt' };
const leaveStatuses: Leave['status'][] = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];
const submittedAt = (leave: Leave) => Date.parse(leave.createdAtUtc ?? '') || 0;
const decisionSuccess: Record<string, string> = { APPROVED: 'Đã duyệt đơn nghỉ phép.', REJECTED: 'Đã từ chối đơn nghỉ phép.', CANCELLED: 'Đã hủy đơn nghỉ phép.' };
const initialsOf = (value: string) => value.trim().split(/\s+/).filter(Boolean).slice(-2).map(w => w[0]?.toUpperCase()).join('') || 'CB';

function InfoRow({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return <div className={wide ? 'sm:col-span-2' : undefined}><dt className="text-xs font-medium text-slate-500">{label}</dt><dd className="mt-1 text-sm text-slate-900">{children}</dd></div>;
}
const dayWithWeekday = (date: string) => <><span className="font-semibold tabular-nums">{leaveDateText(date)}</span><span className="text-slate-500"> · {weekdayText(date)}</span></>;

function LeaveDetail({ id, name, onClose }: { id: string; name: (id: string) => string; onClose: () => void }) {
  const { manager, officer, user, can } = useStaffAccess();
  const query = useStaffQuery(['leave-detail', id], signal => workScheduleApi.leaveDetail(id, signal));
  const history = useStaffQuery(['leave-history', id], signal => staffingApi.leaveHistory(id, signal), query.isSuccess);
  const manage = manager && can('workflow.staffing.manage');
  const impact = useStaffQuery(['impact', id], signal => staffingApi.impact(id, signal), manage && query.isSuccess);
  const shifts = useStaffQuery(['shift-impact', id], signal => workScheduleApi.shiftImpact(id, signal), manage && query.isSuccess);
  // Nghỉ theo ca đã duyệt là một OfficerLeave không kèm Word; BE gắn leaveId lên yêu cầu nghỉ theo ca APPROVED. Chỉ khi tìm thấy liên kết này mới gọi là "Nghỉ theo ca".
  const noDocx = query.data?.hasSubmittedDocx === false;
  const sources = useStaffQuery(['leave-shift-source'], loadApprovedShiftChanges, query.isSuccess && noDocx);
  const shiftSource = noDocx ? sources.data?.find(c => c.leaveId?.toLowerCase() === id.toLowerCase()) : undefined;
  const [assign, setAssign] = useState<DispatchApplication>();
  const [word, setWord] = useState(false);
  const [decision, setDecision] = useState<{ leave: Leave; value: string }>();
  const item = query.data?.leave;
  const approvalQuota = useLeaveQuotaAssessment(manage && item?.status === 'PENDING' ? { startsAt: item.startsAtUtc, endsAt: item.endsAtUtc } : {}, item?.officerId);
  const current = query.isSuccess && query.isFetchedAfterMount && !query.isFetching;
  const canDecide = Boolean(current && item && manage && item.officerId !== user?.id && item.status === 'PENDING' && Date.parse(item.endsAtUtc) > Date.now());
  // Đơn đã duyệt (APPROVED) là quyết định cuối; chỉ hủy được khi còn PENDING.
  const canCancel = Boolean(current && item && item.status === 'PENDING' && Date.parse(item.endsAtUtc) > Date.now() && (manage || (officer && can('workflow.leave.request') && item.officerId === user?.id)));
  const period = item ? describeLeavePeriod(item.startsAtUtc, item.endsAtUtc) : null;
  const shiftName = period && shiftSource ? shiftNameFor(period) : undefined;
  const fetching = query.isFetching || history.isFetching;
  const refresh = () => { void query.refetch(); if (query.isSuccess) void history.refetch(); if (noDocx) void sources.refetch(); };
  const actor = (actorId: string) => actorId.toLowerCase() === user?.id.toLowerCase() ? 'Bạn'
    : item && actorId.toLowerCase() === item.officerId.toLowerCase() ? name(item.officerId)
    : 'Quản lý phường'; // BE chỉ cho Manager quyết định đơn của người khác.
  const shown = Boolean(item && !query.isError);
  const officerName = item ? name(item.officerId) : '';

  const headerAside = <>
    {item && !query.isError && <StaffStatus value={item.status} label={item.status === 'REJECTED' ? 'Đã từ chối' : undefined} />}
    <Button variant="ghost" size="small" className="size-9 p-0 text-slate-600 hover:text-slate-900" title="Tải lại trạng thái" aria-label="Tải lại trạng thái"
      aria-busy={fetching} disabled={fetching} onClick={refresh}>
      <RefreshCw size={16} className={fetching ? 'motion-safe:animate-spin' : undefined} aria-hidden="true" />
    </Button>
  </>;
  const footer = <>
    {canCancel && item && <Button variant="outline" className="mr-auto border-red-200 text-red-800 hover:bg-red-50" onClick={() => setDecision({ leave: item, value: 'CANCELLED' })}>Hủy đơn</Button>}
    {canDecide && item && <><Button variant="outline" onClick={() => setDecision({ leave: item, value: 'REJECTED' })}>Từ chối</Button><Button disabled={Boolean(approvalQuota.warning)} onClick={() => setDecision({ leave: item, value: 'APPROVED' })}>Duyệt</Button></>}
    <Button variant="ghost" className="border border-slate-200 bg-white text-slate-800 hover:text-slate-950" onClick={onClose}>Đóng</Button>
  </>;

  return <Modal open title="Chi tiết nghỉ phép" headerAside={headerAside} footer={footer}
    className="sm:max-h-[90dvh] sm:max-w-[42rem]" bodyClassName="space-y-3 p-4 sm:p-5" headerClassName="px-4 py-3 pr-16" footerClassName="px-4 py-3" onOpenChange={v => !v && onClose()}>
    <QueryState describeError={leaveActionError} query={query} />
    {shown && item && <>
      <div className="flex items-center gap-3">
        <UserAvatar initials={initialsOf(officerName)} className="size-10 rounded-full bg-red-50 text-sm font-semibold text-red-800" />
        <div className="min-w-0"><p className="truncate font-semibold text-slate-950">{officerName}</p><p className="text-xs text-slate-500">Người gửi đơn</p></div>
      </div>

      <section aria-labelledby={`leave-info-${id}`} className="rounded-xl border border-slate-200 p-4 sm:p-5">
        <h3 id={`leave-info-${id}`} className="mb-4 text-sm font-semibold text-slate-950">Thông tin nghỉ phép</h3>
        {period ? <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <InfoRow label="Hình thức nghỉ"><span className="font-semibold">{leaveKindLabel(period, Boolean(shiftSource))}</span></InfoRow>
          {period.kind === 'single-day' && <><InfoRow label="Ngày nghỉ">{dayWithWeekday(period.startDate)}</InfoRow><InfoRow label="Thời gian">Trọn ngày</InfoRow></>}
          {period.kind === 'multi-day' && <>
            <InfoRow label="Số ngày lịch"><span className="font-semibold tabular-nums">{period.calendarDays} ngày</span></InfoRow>
            <InfoRow label="Từ ngày">{dayWithWeekday(period.startDate)}</InfoRow><InfoRow label="Đến ngày">{dayWithWeekday(period.endDate)}</InfoRow>
          </>}
          {period.kind === 'timed' && (period.startDate === period.endDate ? <>
            <InfoRow label="Ngày nghỉ">{dayWithWeekday(period.startDate)}</InfoRow>
            {shiftName && <InfoRow label="Ca làm việc">{shiftName}</InfoRow>}
            <InfoRow label="Thời gian"><span className="tabular-nums">{period.startTime} – {period.endTime}</span></InfoRow>
            <InfoRow label="Thời lượng">{durationText(period.minutes)}</InfoRow>
          </> : <>
            <InfoRow label="Bắt đầu"><span className="tabular-nums">{leaveDateText(period.startDate)} {period.startTime}</span></InfoRow>
            <InfoRow label="Kết thúc"><span className="tabular-nums">{leaveDateText(period.endDate)} {period.endTime}</span></InfoRow>
          </>)}
          {item.createdAtUtc && <InfoRow label={shiftSource ? 'Gửi yêu cầu lúc' : 'Gửi đơn lúc'}><time className="tabular-nums" dateTime={item.createdAtUtc}>{dateText(item.createdAtUtc)}</time></InfoRow>}
          <InfoRow label="Lý do nghỉ" wide><p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{item.reason}</p></InfoRow>
        </dl> : <p className="text-sm text-slate-600">Không đọc được thời gian nghỉ của đơn này.</p>}
      </section>

      {query.data?.hasSubmittedDocx ? <section aria-label="Tài liệu đơn" className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700"><FileDoc size={22} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold text-slate-950">Đơn xin nghỉ (Word)<Badge variant="neutral">Chỉ xem</Badge></p>
        </div>
        <Button variant="outline" size="small" className="min-h-10" disabled={!current} onClick={() => setWord(true)}>Xem đơn</Button>
      </section>
        : noDocx && !shiftSource && !sources.isPending && <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">Đơn này không kèm tệp Word.</p>}

      {manage && item.status === 'PENDING' && <LeaveQuotaPreview assessment={approvalQuota} />}
      {manage && (item.status === 'PENDING' || item.status === 'APPROVED') && <>
        <section className="space-y-2"><h3 className="text-sm font-semibold text-slate-950">Ca bị ảnh hưởng</h3>
          {shifts.isSuccess && !shifts.data.length ? <p className="text-sm text-slate-500">Không có ca bị ảnh hưởng.</p> : <QueryState describeError={leaveActionError} query={shifts} />}
          {shifts.isSuccess && shifts.data.length > 0 && <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">{shifts.data.map(row => <li key={row.shiftId} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-2 tabular-nums">
            <span>Ca {dateText(row.shiftStartsAtUtc)} – {dateText(row.shiftEndsAtUtc).slice(-5)}</span><span className="font-semibold">Nghỉ {dateText(row.overlapStartsAtUtc).slice(-5)} – {dateText(row.overlapEndsAtUtc).slice(-5)}</span>
          </li>)}</ul>}
        </section>
        <section className="space-y-2"><h3 className="text-sm font-semibold text-slate-950">Hồ sơ cần bàn giao</h3>
          {impact.isSuccess && !impact.data.length ? <p className="text-sm text-slate-500">Cán bộ không giữ hồ sơ nào.</p> : <QueryState describeError={leaveActionError} query={impact} />}
          {impact.isSuccess && impact.data.length > 0 && <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">{impact.data.map(app => <li key={app.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5">
            <span className="min-w-0"><span className="block font-semibold tabular-nums text-slate-900">{app.applicationCode || app.id}</span><span className="line-clamp-2 break-words text-slate-600" title={app.procedureTitle}>{app.procedureTitle}</span></span>
            {can('workflow.dispatch.write') && <Button variant="outline" size="small" className="shrink-0" onClick={() => setAssign(app)}>Bàn giao</Button>}
          </li>)}</ul>}
        </section>
      </>}

      <section aria-labelledby={`leave-history-${id}`} className="space-y-3">
        <h3 id={`leave-history-${id}`} className="text-sm font-semibold text-slate-950">Tiến trình xử lý</h3>
        <QueryState describeError={leaveActionError} query={history} />
        {history.isSuccess && <ol className="relative space-y-4 border-l border-slate-200 pl-5">
          {item.createdAtUtc && <li className="relative">
            <span aria-hidden="true" className="absolute -left-[1.6rem] top-1 size-3 rounded-full border-2 border-white bg-slate-400 ring-1 ring-slate-300" />
            <p className="text-sm font-semibold text-slate-900">{shiftSource ? 'Đã gửi yêu cầu nghỉ theo ca' : 'Đã gửi đơn'}</p>
            <p className="text-xs text-slate-500">{officerName} · <time className="tabular-nums" dateTime={item.createdAtUtc}>{dateText(item.createdAtUtc)}</time></p>
          </li>}
          {history.data.map(row => <li key={row.id} className="relative">
            <span aria-hidden="true" className={`absolute -left-[1.6rem] top-1 size-3 rounded-full border-2 border-white ring-1 ${row.toStatus === 'APPROVED' ? 'bg-emerald-600 ring-emerald-300' : row.toStatus === 'REJECTED' ? 'bg-red-700 ring-red-300' : 'bg-slate-500 ring-slate-300'}`} />
            <p className="text-sm font-semibold text-slate-900">{timelineText[row.toStatus] ?? statusText(row.toStatus)}</p>
            <p className="text-xs text-slate-500">{actor(row.actorId)} · <time className="tabular-nums" dateTime={row.createdAtUtc}>{dateText(row.createdAtUtc)}</time></p>
            {row.reason && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700 [overflow-wrap:anywhere]"><span className="text-slate-500">Lý do xử lý: </span>{row.reason}</p>}
          </li>)}
          {item.status === 'PENDING' && <li className="relative">
            <span aria-hidden="true" className="absolute -left-[1.6rem] top-1 size-3 rounded-full border-2 border-white bg-amber-500 ring-1 ring-amber-300" />
            <p className="text-sm font-semibold text-slate-900">Chờ quản lý phê duyệt</p>
          </li>}
        </ol>}
      </section>
    </>}
    {assign && <AssignDialog application={assign} leave onClose={() => setAssign(undefined)} />}
    {word && query.data && !query.isError && <WordViewer title="Đơn nghỉ đã nộp — chỉ xem" load={async signal => { const latest = await workScheduleApi.leaveDetail(id, signal); if (!latest.hasSubmittedDocx || latest.submittedRevisionId !== query.data.submittedRevisionId) throw new Error('Tài liệu đã thay đổi. Đóng trình đọc và tải lại trạng thái.'); return workScheduleApi.submittedDocx(id, latest.sha256, signal); }} onClose={() => setWord(false)} />}
    {decision && <ActionForm compact title={decisionCopy[decision.value].title} submitLabel={decisionCopy[decision.value].submit} successMessage={decisionSuccess[decision.value]} describeError={leaveActionError} submitDisabled={Date.parse(decision.leave.endsAtUtc) <= Date.now() || (decision.value === 'APPROVED' && Boolean(approvalQuota.warning))}
      fields={[{ name: 'reason', label: decision.value === 'CANCELLED' ? 'Lý do hủy đơn' : 'Lý do quyết định', type: 'textarea' }]} submit={async v => {
        const latest = await workScheduleApi.leaveDetail(id);
        if (latest.leave.version !== decision.leave.version || latest.leave.status !== decision.leave.status) throw new Error('Đơn đã thay đổi. Đóng biểu mẫu và tải lại trạng thái trước khi thao tác.');
        return staffingApi.decide(id, latest.leave.version, decision.value, v.reason);
      }} onClose={() => { setDecision(undefined); refresh(); }}>
      {period && <LeaveFacts rows={[
        ['Cán bộ', officerName, true],
        ['Ngày nghỉ', leaveDateText(period.startDate) + (period.endDate !== period.startDate ? ' – ' + leaveDateText(period.endDate) : '')],
        ['Ca nghỉ', period.kind === 'timed' ? `${shiftNameFor(period) ?? 'Theo giờ'} · ${period.startTime}–${period.endTime}` : 'Cả ngày'],
        ['Thời lượng', period.kind === 'timed' ? durationText(period.minutes) : approvalQuota.scheduledMinutes > 0 ? durationText(Math.round(approvalQuota.scheduledMinutes)) : '—'],
        decision.value === 'APPROVED' && ['Tính vào hạn mức', quotaDaysText(approvalQuota)],
      ]} />}
      {decision.value === 'APPROVED' && <LeaveQuotaPreview assessment={approvalQuota} hideTotal />}
    </ActionForm>}
  </Modal>;
}

export function LeaveRequestsView({ initialLeaveId, createActionTarget, initialTab = 'drafts' }: { initialLeaveId?: string; initialTab?: 'drafts' | 'submitted' | 'shifts'; createActionTarget?: HTMLDivElement | null }) {
  const { manager, officer, can, user } = useStaffAccess();
  const canRequestLeave = officer && can('workflow.leave.request');
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  const [from, setFrom] = useState(today.slice(0, 7) + '-01');
  const [to, setTo] = useState(today.slice(0, 7) + '-' + new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate());
  const [tab, setTab] = useState(initialLeaveId || (initialTab === 'drafts' && !canRequestLeave) ? 'submitted' : initialTab);
  const [createOpen, setCreateOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [selected, setSelected] = useState(initialLeaveId);
  const [search, setSearch] = useState('');
  const [officerFilter, setOfficerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const valid = validStaffingRange(from, to);
  const query = useStaffQuery(['leaves', from, to], signal => staffingApi.leaves(new Date(`${from}T00:00:00+07:00`).toISOString(), new Date(`${to}T23:59:59.999+07:00`).toISOString(), signal), valid && can('workflow.staffing.read') && tab === 'submitted');
  const rangeFrom = valid ? Date.parse(`${from}T00:00:00+07:00`) : 0;
  const rangeTo = valid ? Date.parse(`${to}T00:00:00+07:00`) + 86400000 : 0;
  const shiftQuery = useStaffQuery(['leave-list-shifts', from, to], signal => staffingApi.shifts(new Date(rangeFrom).toISOString(), new Date(rangeTo).toISOString(), signal), valid && manager && tab === 'submitted');
  const capabilities = useStaffQuery(['capabilities'], signal => workScheduleApi.capabilities(signal), canRequestLeave);
  const template = useStaffQuery(['leave-template'], signal => workScheduleApi.template(signal), templateOpen && canRequestLeave);
  const directory = useStaffDirectory(manager);
  const canManageTemplates = manager && Boolean(user?.wardId) && can('workflow.staffing.manage');
  const name = (id: string) => {
    if (id === user?.id) return user.profile?.fullName?.trim() || user.username;
    const person = directory.data?.find(o => o.id.toLowerCase() === id.toLowerCase());
    return person?.fullName?.trim() || person?.username?.trim() || (directory.isPending ? 'Đang tải tên cán bộ…' : 'Chưa tìm thấy tên cán bộ');
  };
  const orders = query.data ?? [];
  const officerOptions = [...new Set([...(directory.data ?? []).filter(person => person.roles.includes('FRONT_DESK_OFFICER')).map(person => person.id), ...orders.map(item => item.officerId)])]
    .sort((a, b) => name(a).localeCompare(name(b), 'vi'));
  const visibleOrders = manager ? orders.filter(item => (!officerFilter || item.officerId === officerFilter)
    && (!statusFilter || item.status === statusFilter) && searchStaffName(name(item.officerId)).includes(searchStaffName(search)))
    .sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING') || submittedAt(b) - submittedAt(a) || a.id.localeCompare(b.id)) : orders;
  const leavePager = useClientPagination(visibleOrders, 10, JSON.stringify([from, to, search, officerFilter, statusFilter]));
  const leavePagination = leavePager.paged && <Pagination className="staff-pager" page={leavePager.page} total={leavePager.total} pageSize={leavePager.pageSize} onPageChange={leavePager.setPage} unit="đơn" label="Phân trang đơn nghỉ phép" />;
  if (!can('workflow.staffing.read')) return <p role="alert">Bạn không có quyền xem nghỉ phép.</p>;
  if (officer) {
    const openCreate = () => { setTab('drafts'); setCreateOpen(true); };
    const createAction = <Button size="toolbar" disabled={!capabilities.data || capabilities.isError} onClick={openCreate}>
      <Plus size={16} weight="bold" aria-hidden="true" />Tạo đơn nghỉ phép
    </Button>;
    const templateAction = canRequestLeave && <Button size="small" variant="ghost" aria-label="Xem mẫu đơn nghỉ phép"
      className="min-h-11 border border-slate-200 bg-white px-3 hover:text-slate-900"
      disabled={!capabilities.data?.templateConfigured || capabilities.isError} onClick={() => setTemplateOpen(true)}>
      <FileText size={16} aria-hidden="true" />Mẫu đơn nghỉ phép
    </Button>;
    // Bộ chuyển cấp 2 (segmented control) nằm bên trái toolbar danh sách; nút phụ nằm bên phải.
    const switcher = <div role="group" aria-label="Loại đơn nghỉ" className="inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
      {([['drafts', 'Đơn đang soạn'], ['submitted', 'Đơn đã gửi'], ['shifts', 'Yêu cầu nghỉ theo ca']] as const).filter(([value]) => value !== 'drafts' || canRequestLeave).map(([value, label]) =>
        <Button key={value} size="small" variant="ghost" aria-pressed={tab === value} onClick={() => setTab(value)}
          className="flex-1 whitespace-nowrap rounded-md px-3 font-medium hover:text-slate-900 aria-pressed:bg-white aria-pressed:font-semibold aria-pressed:text-slate-950 aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,.12)]">
          {label}
        </Button>)}
    </div>;
    const draftsReady = Boolean(capabilities.data && !capabilities.isError);
    const detail = selected && <LeaveDetail key={selected} id={selected} name={name} onClose={() => setSelected(undefined)} />;

    return <section className="admin-card min-w-0 space-y-5 p-4 sm:p-6" aria-label="Danh sách đơn nghỉ phép">
      {canRequestLeave && createActionTarget && createPortal(createAction, createActionTarget)}
      {canRequestLeave && tab === 'drafts' && !draftsReady && switcher}
      {canRequestLeave && <QueryState describeError={leaveActionError} query={capabilities} />}
      {tab === 'drafts' && draftsReady && capabilities.data && <LeaveDraftsView capabilities={capabilities.data}
        createOpen={createOpen} createAction={createAction} switcher={switcher} templateAction={templateAction} onCreateClose={() => setCreateOpen(false)}
        onSubmitted={id => { setTab('submitted'); setSelected(id); }} onShiftLeaveSent={() => setTab('shifts')} />}
      {/* Yêu cầu nghỉ theo ca dùng API riêng (shift-change-requests) với trạng thái và phân trang riêng; không gộp với đơn nghỉ phép. */}
      {tab === 'shifts' && <div className="min-w-0 space-y-4">{switcher}<ShiftChangesView /></div>}
      {tab === 'submitted' && <div className="min-w-0 space-y-4">
        <PersonalLeaveListToolbar title="Đơn đã gửi" switcher={switcher} templateAction={templateAction} fetching={query.isFetching}
          refreshDisabled={!valid} onRefresh={() => void query.refetch()} />
        <div>
          <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2 sm:flex sm:flex-wrap">
            <label className="staff-field sm:w-44">Từ ngày<DateField className={fieldClass} value={from} onChange={e => setFrom(e.target.value)} /></label>
            <label className="staff-field sm:w-44">Đến ngày<DateField className={fieldClass} value={to} onChange={e => setTo(e.target.value)} /></label>
          </div>
          <p className="staff-hint mt-2">Thời gian theo giờ Việt Nam. Xem tối đa 93 ngày.</p>
        </div>
        {!valid ? <p role="alert" className="text-sm text-red-800">Chọn khoảng ngày tăng dần, tối đa 93 ngày.</p> : <>
          <QueryState describeError={leaveActionError} query={query} />
          {query.isSuccess && (query.data.length > 0
            ? <><PersonalLeaveTable kind="submitted" items={leavePager.pageItems} onSelect={setSelected} />{leavePagination}</>
            : !query.isFetching && <EmptyState icon={ClipboardText} title="Chưa có đơn đã gửi"
              description="Các đơn nghỉ phép đã gửi sẽ xuất hiện tại đây để bạn theo dõi kết quả xử lý." />)}
        </>}
      </div>}
      {detail}
      {templateOpen && (template.isSuccess
        ? <WordViewer title="Mẫu đơn nghỉ phép đang áp dụng" load={signal => workScheduleApi.templateDocx(template.data.versionId, template.data.sha256, signal)} onClose={() => setTemplateOpen(false)} />
        : <Modal open title="Mẫu đơn nghỉ phép đang áp dụng" onOpenChange={v => !v && setTemplateOpen(false)}><QueryState describeError={leaveActionError} query={template} /></Modal>)}
    </section>;
  }

  return <section className="staff-workspace">
    {canManageTemplates && <div className="flex justify-end"><Button size="toolbar" variant="outline" onClick={() => setTemplatesOpen(true)}><FileDoc size={18} aria-hidden="true" />Mẫu đơn nghỉ phép</Button></div>}
    <div className="staff-filter"><div className="staff-filter-fields">
      <label>Tìm theo tên cán bộ<Input type="search" value={search} placeholder="Nhập họ tên" onChange={e => setSearch(e.target.value)} /></label>
      <label>Cán bộ<select className={fieldClass} value={officerFilter} onChange={e => setOfficerFilter(e.target.value)}><option value="">Tất cả cán bộ</option>{officerOptions.map(id => <option key={id} value={id}>{name(id)}</option>)}</select></label>
      <label>Trạng thái đơn<select className={fieldClass} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="">Tất cả trạng thái</option>{leaveStatuses.map(value => <option key={value} value={value}>{statusText(value)}</option>)}</select></label>
      <label>Từ ngày<DateField className={fieldClass} value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label>Đến ngày<DateField className={fieldClass} value={to} onChange={e => setTo(e.target.value)} /></label>
      <RefreshButton loading={query.isFetching || directory.isFetching || shiftQuery.isFetching} disabled={!valid} onClick={() => void Promise.all([query.refetch(), manager ? directory.refetch() : undefined, manager ? shiftQuery.refetch() : undefined])} />
    </div></div>
    {manager && directory.isError && <p className="text-sm text-slate-600">Chưa tải được tên cán bộ. Bấm Làm mới để thử lại.</p>}
    {!valid ? <p role="alert" className="text-sm text-red-800">Chọn khoảng ngày tăng dần, tối đa 93 ngày.</p> : <>
      <QueryState describeError={leaveActionError} query={query} />
      {query.data && !query.isError && (visibleOrders.length ? <section className="admin-card min-w-0 overflow-hidden">
        <div className="overflow-x-auto" role="region" aria-label="Danh sách đơn nghỉ phép" tabIndex={0}>
          <table className="w-full min-w-[48rem] text-left text-sm">
            <caption className="sr-only">Đơn nghỉ phép của cán bộ</caption>
            <thead className="bg-slate-50 text-xs text-slate-600"><tr>{['Cán bộ', 'Ngày nghỉ', 'Ca nghỉ', 'Số giờ nghỉ', 'Lý do', 'Trạng thái', 'Thao tác'].map(label =>
              <th className="px-4 py-3 font-semibold" key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">{leavePager.pageItems.map(item => {
              const period = describeLeavePeriod(item.startsAtUtc, item.endsAtUtc);
              const date = period && (period.startDate === period.endDate ? leaveDateText(period.startDate) : leaveDateText(period.startDate) + ' – ' + leaveDateText(period.endDate));
              const shift = period && (period.kind === 'timed' ? shiftNameFor(period) ?? 'Theo giờ' : 'Cả ngày');
              const start = Date.parse(item.startsAtUtc), end = Date.parse(item.endsAtUtc);
              const scheduled = start >= rangeFrom && end <= rangeTo && !shiftQuery.isError ? shiftQuery.data?.filter(shift =>
                !shift.cancelledAtUtc && shift.officerId.toLowerCase() === item.officerId.toLowerCase()).reduce((sum, shift) =>
                sum + Math.max(0, Math.min(end, Date.parse(shift.endsAtUtc)) - Math.max(start, Date.parse(shift.startsAtUtc))) / 60000, 0) : undefined;
              const minutes = period?.kind === 'timed' ? period.minutes : scheduled || undefined;
              return <tr key={item.id} className="hover:bg-slate-50">
                <th className="max-w-44 break-words px-4 py-3 font-semibold" scope="row">{name(item.officerId)}</th>
                <td className="whitespace-nowrap px-4 py-3 tabular-nums">{date || '—'}</td>
                <td className="whitespace-nowrap px-4 py-3">{shift || '—'}{period?.kind === 'timed' && <span className="block text-xs text-slate-500">{period.startTime} – {period.endTime}</span>}</td>
                <td className="whitespace-nowrap px-4 py-3 tabular-nums">{minutes === undefined ? '—' : durationText(minutes)}</td>
                <td className="max-w-52 px-4 py-3"><span className="line-clamp-2 break-words">{item.reason}</span></td>
                <td className="px-4 py-3"><StaffStatus value={item.status} /></td>
                <td className="px-4 py-3"><Button size="small" variant="outline" onClick={() => setSelected(item.id)}>Chi tiết</Button></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        {leavePagination && <div className="border-t border-slate-100 px-4 py-3">{leavePagination}</div>}
      </section> : <EmptyState icon={ClipboardText} title={orders.length ? 'Không có đơn khớp bộ lọc.' : 'Chưa có đơn nghỉ phép trong khoảng này.'} />)}
    </>}
    {selected && <LeaveDetail key={selected} id={selected} name={name} onClose={() => setSelected(undefined)} />}
    {canManageTemplates && templatesOpen && <LeaveTemplatesDialog onClose={() => setTemplatesOpen(false)} />}
  </section>;
}
