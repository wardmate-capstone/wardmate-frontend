import { useState } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui';
import { CalendarBlank, CalendarDots, ListBullets } from '@phosphor-icons/react';
import type { ScheduleSlot } from '@/lib/api/workSchedules';
import { useStaffAccess } from './shared';
import { ScheduleListView } from './ScheduleListView';
import { MonthlyScheduleView } from './MonthlyScheduleView';
import { WardScheduleView } from './WardScheduleView';
import { LeaveRequestsView } from './LeaveRequestsView';
import { LeaveStatisticsView } from './LeaveStatisticsView';
import { RequestShiftChange, ShiftChangesView } from './ShiftChangesView';
import { WardLeaveQuotaView } from './LeaveQuotaSettings';

function ScheduleWorkspace({ initialTab, initialDate }: { initialTab: 'ward' | 'list' | 'month'; initialDate?: string }) {
  const { manager } = useStaffAccess();
  // Cán bộ dùng cùng bố cục với Manager: tab "Lịch tháng" và "Danh sách ca" (không có lịch toàn phường).
  const [tab, setTab] = useState(manager || initialTab !== 'ward' ? initialTab : 'month');
  const [change, setChange] = useState<ScheduleSlot>();
  const tabs = manager
    ? ([['ward', 'Lịch toàn phường', CalendarBlank], ['month', 'Sắp xếp lịch tháng', CalendarDots], ['list', 'Danh sách ca', ListBullets]] as const)
    : ([['month', 'Lịch tháng', CalendarDots], ['list', 'Danh sách ca', ListBullets]] as const);
  return <section className="staff-workspace manager-schedule-workspace">
    <p className="manager-schedule-intro">{manager ? 'Theo dõi ca trực toàn phường và sắp xếp lịch làm việc.' : 'Bấm ngày để xem giờ làm, xác nhận đã xem lịch hoặc xin nghỉ theo ca.'}</p>
    {<div className="manager-schedule-navigation"><div className="staff-tabs" role="group" aria-label="Chế độ lịch làm việc">{tabs.map(([value, label, Icon]) => <Button key={value} variant={tab === value ? 'primary' : 'outline'} aria-pressed={tab === value} onClick={() => setTab(value)}><Icon size={18} aria-hidden="true" />{label}</Button>)}</div><span className="manager-schedule-timezone" /></div>}
    {manager && tab === 'ward' && <WardScheduleView />}
    {tab === 'list' && <ScheduleListView />}
    <div hidden={tab !== 'month'} className="manager-schedule-month"><MonthlyScheduleView onRequestChange={setChange} initialDate={initialDate} /></div>
    {change && <RequestShiftChange slot={change} onClose={() => setChange(undefined)} />}
  </section>;
}

function PersonalLeaveWorkspace({ initialTab }: { initialTab: 'drafts' | 'submitted' | 'shifts' }) {
  const [createActionTarget, setCreateActionTarget] = useState<HTMLDivElement | null>(null);
  return <div className="min-w-0 space-y-6">
    <header className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
      <div>
        <h1 className="text-2xl font-semibold text-slate-950">Nghỉ phép của tôi</h1>
        
      </div>
      <div ref={setCreateActionTarget} className="justify-self-start empty:hidden sm:justify-self-end" />
    </header>
    <LeaveRequestsView createActionTarget={createActionTarget} initialTab={initialTab} />
  </div>;
}

type LeaveTab = 'requests' | 'statistics' | 'quotas' | 'changes';
function LeaveWorkspace({ initialTab }: { initialTab: LeaveTab }) {
  const { manager, can } = useStaffAccess();
  // HOLIDAY-QUOTA-1211: hạn mức phường + theo dõi cán bộ chỉ cho Manager có workflow.staffing.manage (khớp policy BE).
  const canQuota = manager && can('workflow.staffing.manage');
  const [tab, setTab] = useState<LeaveTab>(
    (initialTab === 'quotas' && !canQuota) || (initialTab === 'changes' && !manager) ? 'requests' : initialTab,
  );
  const [leaveId, setLeaveId] = useState<string>();
  // LeaveRequestsView tự là .staff-workspace; bọc thống kê cùng lớp để giữ style, tránh lồng hai vùng.
  return <div className="min-w-0 space-y-5">
    <div className="staff-tabs" role="group" aria-label="Chế độ nghỉ phép">
      {([
        ['requests', 'Đơn nghỉ phép'], ['statistics', 'Thống kê nghỉ phép'],
        ['quotas', 'Hạn mức nghỉ phép'], ['changes', 'Yêu cầu nghỉ theo ca'],
      ] as const).filter(([value]) => (value !== 'quotas' || canQuota) && (value !== 'changes' || manager))
        .map(([value, label]) => <Button key={value} variant={tab === value ? 'primary' : 'outline'} aria-pressed={tab === value} onClick={() => { if (value !== tab) { setLeaveId(undefined); setTab(value); } }}>{label}</Button>)}
    </div>
    {tab === 'requests' && <LeaveRequestsView initialLeaveId={leaveId} />}
    {tab === 'quotas' && <WardLeaveQuotaView />}
    {tab === 'statistics' && <section className="staff-workspace"><LeaveStatisticsView /></section>}
    {tab === 'changes' && manager && <section className="staff-workspace"><ShiftChangesView onOpenLeave={id => { setLeaveId(id); setTab('requests'); }} /></section>}
  </div>;
}

export function StaffingView({ mode }: { mode: 'shifts' | 'leaves' | 'leave-statistics' }) {
  const { user, manager, officer, can } = useStaffAccess();
  const [params] = useSearchParams();
  const location = useLocation();
  if (!user || !can('workflow.staffing.read')) return <p role="alert">Bạn không có quyền xem lịch làm và nghỉ phép.</p>;
  const key = [user.id, user.wardId, user.roles.slice().sort().join('|'), user.permissions.slice().sort().join('|'), location.key].join(':');
  const view = params.get('view');
  if (mode === 'shifts' && (manager || officer) && params.get('section') === 'shifts' && view === 'changes') {
    return <Navigate to={`/${manager ? 'manager' : 'officer'}?section=leaves&view=changes`} replace />;
  }
  if (mode === 'shifts') return <ScheduleWorkspace key={key} initialDate={officer ? params.get('date') ?? undefined : undefined} initialTab={view === 'list' || view === 'month' || (view === 'ward' && manager) ? view : manager ? 'ward' : 'month'} />;
  if (mode === 'leave-statistics') return <LeaveStatisticsView key={key} />;
  return officer ? <PersonalLeaveWorkspace key={key} initialTab={view === 'changes' ? 'shifts' : view === 'submitted' ? 'submitted' : 'drafts'} /> : <LeaveWorkspace key={key} initialTab={view === 'statistics' || view === 'quotas' || view === 'changes' ? view : 'requests'} />;
}
