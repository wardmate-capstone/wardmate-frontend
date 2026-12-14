import { useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui';
import { CalendarBlank, CalendarDots, ListBullets, CalendarX, Clock } from '@phosphor-icons/react';
import type { ScheduleSlot } from '@/lib/api/workSchedules';
import { StaffHeading, useStaffAccess } from './shared';
import { ScheduleListView } from './ScheduleListView';
import { MonthlyScheduleView } from './MonthlyScheduleView';
import { WardScheduleView } from './WardScheduleView';
import { LeaveRequestsView } from './LeaveRequestsView';
import { LeaveStatisticsView } from './LeaveStatisticsView';
import { RequestShiftChange, ShiftChangesView } from './ShiftChangesView';
import { WardLeaveQuotaView } from './LeaveQuotaSettings';

function ScheduleWorkspace({ initialTab, initialDate }: { initialTab: 'ward' | 'list' | 'month' | 'changes'; initialDate?: string }) {
  const { manager } = useStaffAccess();
  const [tab, setTab] = useState<'ward' | 'list' | 'month' | 'changes'>((initialTab === 'list' || initialTab === 'ward') && !manager ? 'month' : initialTab);
  const [change, setChange] = useState<ScheduleSlot>();
  return <section className={`staff-workspace ${manager ? 'manager-schedule-workspace' : ''}`}>
    {manager ? <p className="manager-schedule-intro">Theo dõi ca trực toàn phường, sắp xếp lịch và xử lý yêu cầu nghỉ theo ca.</p> : <StaffHeading title="Lịch ca làm của tôi" description="Chọn tháng và bấm ngày để xem giờ làm. Bạn có thể xác nhận đã xem lịch hoặc xin nghỉ cho một ca chưa bắt đầu." />}
    <div className={manager ? 'manager-schedule-navigation' : undefined}><div className="staff-tabs" role="group" aria-label="Chế độ lịch làm việc">{([['ward', 'Lịch toàn phường', CalendarBlank], ['month', manager ? 'Sắp xếp lịch tháng' : 'Lịch tháng', CalendarDots], ['list', 'Danh sách ca', ListBullets], ['changes', 'Yêu cầu nghỉ theo ca', CalendarX]] as const).filter(([value]) => manager || (value !== 'list' && value !== 'ward')).map(([value, label, Icon]) => <Button key={value} variant={tab === value ? 'primary' : 'outline'} aria-pressed={tab === value} onClick={() => setTab(value)}>{manager && <Icon size={18} aria-hidden="true" />}{label}</Button>)}</div>{manager && <span className="manager-schedule-timezone"><Clock size={15} aria-hidden="true" />Giờ Việt Nam · 24 giờ</span>}</div>
    {manager && tab === 'ward' && <WardScheduleView />}
    {manager && tab === 'list' && <ScheduleListView />}
    <div hidden={tab !== 'month'} className={manager ? 'manager-schedule-month' : undefined}><MonthlyScheduleView onRequestChange={setChange} initialDate={initialDate} /></div>
    {tab === 'changes' && <ShiftChangesView />}{change && <RequestShiftChange slot={change} onClose={() => setChange(undefined)} />}
  </section>;
}

function PersonalLeaveWorkspace({ showSubmitted }: { showSubmitted: boolean }) {
  const [createActionTarget, setCreateActionTarget] = useState<HTMLDivElement | null>(null);
  return <div className="min-w-0 space-y-6">
    <header className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
      <div>
        <h1 className="text-2xl font-semibold text-slate-950">Nghỉ phép của tôi</h1>
        <p className="mt-1 text-sm text-slate-600">Quản lý đơn nghỉ phép và theo dõi kết quả phê duyệt.</p>
      </div>
      <div ref={setCreateActionTarget} className="justify-self-start empty:hidden sm:justify-self-end" />
    </header>
    <LeaveRequestsView createActionTarget={createActionTarget} showSubmitted={showSubmitted} />
  </div>;
}

type LeaveTab = 'requests' | 'statistics' | 'quotas';
function LeaveWorkspace({ initialTab }: { initialTab: LeaveTab }) {
  const { manager, can } = useStaffAccess();
  // HOLIDAY-QUOTA-1211: hạn mức phường + theo dõi cán bộ chỉ cho Manager có workflow.staffing.manage (khớp policy BE).
  const canQuota = manager && can('workflow.staffing.manage');
  const [tab, setTab] = useState<LeaveTab>(initialTab === 'quotas' && !canQuota ? 'requests' : initialTab);
  // LeaveRequestsView tự là .staff-workspace; bọc thống kê cùng lớp để giữ style, tránh lồng hai vùng.
  return <div className="min-w-0 space-y-5">
    <div className="staff-tabs" role="group" aria-label="Chế độ nghỉ phép">{([['requests', 'Đơn nghỉ phép'], ['statistics', 'Thống kê nghỉ phép'], ['quotas', 'Hạn mức nghỉ phép']] as const).filter(([value]) => value !== 'quotas' || canQuota).map(([value, label]) => <Button key={value} variant={tab === value ? 'primary' : 'outline'} aria-pressed={tab === value} onClick={() => setTab(value)}>{label}</Button>)}</div>
    {tab === 'requests' ? <LeaveRequestsView /> : tab === 'quotas' ? <WardLeaveQuotaView /> : <section className="staff-workspace"><LeaveStatisticsView /></section>}
  </div>;
}

export function StaffingView({ mode }: { mode: 'shifts' | 'leaves' | 'leave-statistics' }) {
  const { user, manager, officer, can } = useStaffAccess();
  const [params] = useSearchParams();
  const location = useLocation();
  if (!user || !can('workflow.staffing.read')) return <p role="alert">Bạn không có quyền xem lịch làm và nghỉ phép.</p>;
  const key = [user.id, user.wardId, user.roles.slice().sort().join('|'), user.permissions.slice().sort().join('|'), location.key].join(':');
  const view = params.get('view');
  if (mode === 'shifts') return <ScheduleWorkspace key={key} initialDate={officer ? params.get('date') ?? undefined : undefined} initialTab={view === 'list' || view === 'changes' || view === 'month' || view === 'ward' ? view : manager ? 'ward' : 'month'} />;
  if (mode === 'leave-statistics') return <LeaveStatisticsView key={key} />;
  return officer ? <PersonalLeaveWorkspace key={key} showSubmitted={view === 'submitted'} /> : <LeaveWorkspace key={key} initialTab={view === 'statistics' || view === 'quotas' ? view : 'requests'} />;
}
