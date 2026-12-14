import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ClipboardText, FileDoc, Plus } from '@phosphor-icons/react';
import { FileText, RefreshCw } from 'lucide-react';
import { Badge, Button, Modal, RefreshButton, DateField, EmptyState, Pagination, UserAvatar } from '@/components/ui';
import { describeLeavePeriod, durationText, leaveDateText, leaveKindLabel, shiftNameFor, weekdayText } from '@/lib/leavePeriod';
import { staffingApi, type DispatchApplication, type Leave } from '@/lib/api/staffing';
import { workScheduleApi } from '@/lib/api/workSchedules';
import { validStaffingRange } from '@/lib/staffingValidation';
import { AssignDialog } from './DispatchView';
import { LeaveDraftsView, WordViewer } from './LeaveDraftsView';
import { LeaveTemplatesDialog } from './LeaveTemplatesDialog';
import { LeavePeriodSummary, PersonalLeaveListToolbar, PersonalLeaveTable } from './PersonalLeaveList';
import { ShiftChangesView } from './ShiftChangesView';
import { OfficerQuotaInline } from './LeaveQuotaPanels';
import { ActionForm, dateText, fieldClass, QueryState, StaffHeading, StaffStatus, statusText, useStaffAccess, useStaffDirectory, useStaffQuery } from './shared';
import { useClientPagination } from '@/hooks/useClientPagination';

const decisionCopy: Record<string, { title: string; description: string; submit: string }> = {
  APPROVED: { title: 'Duyệt đơn nghỉ phép', description: 'Quyết định áp dụng cho đơn đang xem. Duyệt nghỉ không tự chuyển hồ sơ.', submit: 'Xác nhận duyệt' },
  REJECTED: { title: 'Từ chối đơn nghỉ phép', description: 'Quyết định áp dụng cho đơn đang xem. Cán bộ sẽ thấy lý do bạn nhập.', submit: 'Xác nhận từ chối' },
  CANCELLED: { title: 'Hủy đơn nghỉ phép?', description: 'Đơn chỉ chuyển sang Đã hủy sau khi hệ thống xác nhận. Không thể hoàn tác.', submit: 'Xác nhận hủy đơn' },
};
const timelineText: Record<string, string> = { APPROVED: 'Đã phê duyệt', REJECTED: 'Đã từ chối', CANCELLED: 'Đã hủy', PENDING: 'Chờ duyệt' };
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
  const sources = useStaffQuery(['leave-shift-source'], signal => workScheduleApi.changes(1, 'APPROVED', signal), query.isSuccess && noDocx);
  const shiftSource = noDocx ? sources.data?.items.find(c => c.leaveId?.toLowerCase() === id.toLowerCase()) : undefined;
  const [assign, setAssign] = useState<DispatchApplication>();
  const [word, setWord] = useState(false);
  const [decision, setDecision] = useState<{ leave: Leave; value: string }>();
  const item = query.data?.leave;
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
    {canDecide && item && <><Button variant="outline" onClick={() => setDecision({ leave: item, value: 'REJECTED' })}>Từ chối</Button><Button onClick={() => setDecision({ leave: item, value: 'APPROVED' })}>Duyệt</Button></>}
    <Button variant="ghost" className="border border-slate-200 bg-white text-slate-800 hover:text-slate-950" onClick={onClose}>Đóng</Button>
  </>;

  return <Modal open title="Chi tiết nghỉ phép" description="Thông tin đơn và tiến trình phê duyệt." headerAside={headerAside} footer={footer}
    className="sm:max-h-[90dvh] sm:max-w-[46rem]" bodyClassName="space-y-5 p-5 sm:p-6" onOpenChange={v => !v && onClose()}>
    <QueryState query={query} />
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
            <InfoRow label="Số ngày lịch"><span className="font-semibold tabular-nums">{period.calendarDays} ngày</span><span className="block text-xs text-slate-500">Tính cả ngày nghỉ cuối tuần, lễ; không phải số ngày làm việc.</span></InfoRow>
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
          <p className="flex flex-wrap items-center gap-2 font-semibold text-slate-950">Đơn xin nghỉ (Word)<Badge variant="neutral">Đã nộp · chỉ xem</Badge></p>
          <p className="mt-0.5 text-xs text-slate-500">Bản Word đã nộp cùng đơn, không chỉnh sửa được.</p>
        </div>
        <Button variant="outline" size="small" className="min-h-10" disabled={!current} onClick={() => setWord(true)}>Xem đơn</Button>
      </section>
        : noDocx && !shiftSource && !sources.isPending && <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">Đơn này không kèm tệp Word.</p>}

      {manage && item.status === 'PENDING' && <OfficerQuotaInline officerId={item.officerId} at={item.startsAtUtc} period={{ startsAt: item.startsAtUtc, endsAt: item.endsAtUtc }} />}
      {manage && <><section className="space-y-3"><h3 className="text-sm font-semibold text-slate-950">Ca bị ảnh hưởng</h3><p className="text-sm text-slate-600">Giữ nguyên ca gốc; thời gian nghỉ chỉ ảnh hưởng phần giao nhau.</p><QueryState query={shifts} empty={!shifts.data?.length} />{!shifts.isError && shifts.data?.map(row => <div key={row.shiftId} className="rounded-lg border border-slate-200 p-3 text-sm"><p>Ca gốc: {dateText(row.shiftStartsAtUtc)} — {dateText(row.shiftEndsAtUtc)}</p><p className="mt-2 font-semibold">Phần nghỉ: {dateText(row.overlapStartsAtUtc)} — {dateText(row.overlapEndsAtUtc)}</p></div>)}</section>
        <section className="space-y-3"><h3 className="text-sm font-semibold text-slate-950">Hồ sơ cần xem xét bàn giao</h3><p className="text-sm text-slate-600">Hồ sơ cán bộ đang giữ, không phải dự báo theo ngày nghỉ. Duyệt nghỉ không tự chuyển hồ sơ.</p><QueryState query={impact} empty={!impact.data?.length} />{!impact.isError && impact.data?.map(app => <div key={app.id} className="rounded-lg border border-slate-200 p-3"><p className="break-words text-sm">{app.applicationCode || app.id} · {app.procedureTitle}</p>{can('workflow.dispatch.write') && <Button variant="outline" className="mt-3" onClick={() => setAssign(app)}>Bàn giao hồ sơ</Button>}</div>)}</section></>}

      <section aria-labelledby={`leave-history-${id}`} className="space-y-3">
        <h3 id={`leave-history-${id}`} className="text-sm font-semibold text-slate-950">Tiến trình xử lý</h3>
        <QueryState query={history} />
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
            <p className="text-xs text-slate-500">Chưa có quyết định. Bấm biểu tượng tải lại để cập nhật trạng thái mới nhất.</p>
          </li>}
        </ol>}
      </section>
    </>}
    {assign && <AssignDialog application={assign} leave onClose={() => setAssign(undefined)} />}
    {word && query.data && !query.isError && <WordViewer title="Đơn nghỉ đã nộp — chỉ xem" load={async signal => { const latest = await workScheduleApi.leaveDetail(id, signal); if (!latest.hasSubmittedDocx || latest.submittedRevisionId !== query.data.submittedRevisionId) throw new Error('Tài liệu đã thay đổi. Đóng trình đọc và tải lại trạng thái.'); return workScheduleApi.submittedDocx(id, latest.sha256, signal); }} onClose={() => setWord(false)} />}
    {decision && <ActionForm title={decisionCopy[decision.value].title} description={decisionCopy[decision.value].description} submitLabel={decisionCopy[decision.value].submit}
      fields={[{ name: 'reason', label: decision.value === 'CANCELLED' ? 'Lý do hủy đơn' : 'Lý do quyết định', type: 'textarea' }]} submit={async v => {
        const latest = await workScheduleApi.leaveDetail(id);
        if (latest.leave.version !== decision.leave.version || latest.leave.status !== decision.leave.status) throw new Error('Đơn đã thay đổi. Đóng biểu mẫu và tải lại trạng thái trước khi thao tác.');
        return staffingApi.decide(id, latest.leave.version, decision.value, v.reason);
      }} onClose={() => { setDecision(undefined); refresh(); }} />}
  </Modal>;
}

export function LeaveRequestsView({ initialLeaveId, createActionTarget, showSubmitted }: { initialLeaveId?: string; showSubmitted?: boolean; createActionTarget?: HTMLDivElement | null }) {
  const { manager, officer, can, user } = useStaffAccess();
  const canRequestLeave = officer && can('workflow.leave.request');
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  const [from, setFrom] = useState(today.slice(0, 7) + '-01');
  const [to, setTo] = useState(today.slice(0, 7) + '-' + new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate());
  const [tab, setTab] = useState<'submitted' | 'drafts' | 'shifts'>(canRequestLeave && !initialLeaveId && !showSubmitted ? 'drafts' : 'submitted');
  const [createOpen, setCreateOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [selected, setSelected] = useState(initialLeaveId);
  const valid = validStaffingRange(from, to);
  const query = useStaffQuery(['leaves', from, to], signal => staffingApi.leaves(new Date(`${from}T00:00:00+07:00`).toISOString(), new Date(`${to}T23:59:59.999+07:00`).toISOString(), signal), valid && can('workflow.staffing.read') && tab === 'submitted');
  const capabilities = useStaffQuery(['capabilities'], signal => workScheduleApi.capabilities(signal), canRequestLeave);
  const template = useStaffQuery(['leave-template'], signal => workScheduleApi.template(signal), templateOpen && canRequestLeave);
  const directory = useStaffDirectory(manager);
  const canManageTemplates = manager && Boolean(user?.wardId) && can('workflow.staffing.manage');
  const name = (id: string) => {
    if (id === user?.id) return user.profile?.fullName?.trim() || user.username;
    const person = directory.data?.find(o => o.id.toLowerCase() === id.toLowerCase());
    return person?.fullName?.trim() || person?.username?.trim() || (directory.isPending ? 'Đang tải tên cán bộ…' : 'Chưa tìm thấy tên cán bộ');
  };
  const leavePager = useClientPagination(query.data ?? [], 10, `${from}:${to}`);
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
    const switcher = canRequestLeave && <div role="group" aria-label="Loại đơn nghỉ" className="inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
      {([['drafts', 'Đơn đang soạn'], ['submitted', 'Đơn đã gửi'], ['shifts', 'Yêu cầu nghỉ theo ca']] as const).map(([value, label]) =>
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
      {canRequestLeave && <QueryState query={capabilities} />}
      {tab === 'drafts' && draftsReady && capabilities.data && <LeaveDraftsView capabilities={capabilities.data}
        createOpen={createOpen} createAction={createAction} switcher={switcher} templateAction={templateAction} onCreateClose={() => setCreateOpen(false)}
        onSubmitted={id => { setTab('submitted'); setSelected(id); }} onShiftLeaveSent={() => setTab('shifts')} />}
      {/* Yêu cầu nghỉ theo ca dùng API riêng (shift-change-requests) với trạng thái và phân trang riêng; không gộp với đơn nghỉ phép. */}
      {canRequestLeave && tab === 'shifts' && <div className="min-w-0 space-y-4">{switcher}<ShiftChangesView /></div>}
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
          <QueryState query={query} />
          {query.isSuccess && (query.data.length > 0
            ? <><PersonalLeaveTable kind="submitted" items={leavePager.pageItems} onSelect={setSelected} />{leavePagination}</>
            : !query.isFetching && <EmptyState icon={ClipboardText} title="Chưa có đơn đã gửi"
              description="Các đơn nghỉ phép đã gửi sẽ xuất hiện tại đây để bạn theo dõi kết quả xử lý." />)}
        </>}
      </div>}
      {detail}
      {templateOpen && (template.isSuccess
        ? <WordViewer title="Mẫu đơn nghỉ phép đang áp dụng" load={signal => workScheduleApi.templateDocx(template.data.versionId, template.data.sha256, signal)} onClose={() => setTemplateOpen(false)} />
        : <Modal open title="Mẫu đơn nghỉ phép đang áp dụng" onOpenChange={v => !v && setTemplateOpen(false)}><QueryState query={template} /></Modal>)}
    </section>;
  }

  return <section className="staff-workspace"><StaffHeading title={manager ? 'Duyệt nghỉ phép' : 'Nghỉ phép của tôi'} description={manager ? 'Theo dõi đơn nghỉ, tài liệu Word và lịch sử. Kiểm tra hồ sơ cần bàn giao trước khi quyết định.' : 'Tạo đơn nghỉ phép mới, tiếp tục soạn đơn hoặc theo dõi kết quả duyệt.'}>
      {canManageTemplates && <Button size="toolbar" variant="outline" onClick={() => setTemplatesOpen(true)}><FileDoc size={18} aria-hidden="true" />Mẫu đơn nghỉ phép</Button>}
    </StaffHeading>
    {tab === 'submitted' && <><div className="staff-filter"><div className="staff-filter-fields"><label>Từ ngày<DateField className={fieldClass} value={from} onChange={e => setFrom(e.target.value)} /></label><label>Đến ngày<DateField className={fieldClass} value={to} onChange={e => setTo(e.target.value)} /></label><RefreshButton loading={query.isFetching} disabled={!valid} onClick={() => void query.refetch()} /></div><p className="staff-hint">Thời gian theo giờ Việt Nam. Xem tối đa 93 ngày.</p></div>
      {manager && directory.isError && <div className="space-y-2"><p className="text-sm text-slate-600">Chưa tải được tên cán bộ từ danh sách nhân sự.</p><QueryState query={directory} /></div>}
      {!valid ? <p role="alert" className="text-sm text-red-800">Chọn khoảng ngày tăng dần, tối đa 93 ngày.</p> : <><QueryState query={query} empty={manager && !query.data?.length} />{!query.isError && <><div className="staff-grid">{leavePager.pageItems.map(item => <article key={item.id} className="staff-card"><div className="staff-card-heading"><div className="min-w-0"><span className="staff-meta">Cán bộ</span><h3>{name(item.officerId)}</h3></div><StaffStatus value={item.status} /></div><LeavePeriodSummary start={item.startsAtUtc} end={item.endsAtUtc} /><p className="staff-note">{item.reason}</p><div className="staff-card-footer"><Button variant="outline" onClick={() => setSelected(item.id)}>{manager ? 'Chi tiết / lịch sử / bàn giao' : 'Xem đơn và kết quả duyệt'}</Button></div></article>)}</div>{leavePagination}</>}</>}
    </>}
    {selected && <LeaveDetail key={selected} id={selected} name={name} onClose={() => setSelected(undefined)} />}
    {canManageTemplates && templatesOpen && <LeaveTemplatesDialog onClose={() => setTemplatesOpen(false)} />}
  </section>;
}
