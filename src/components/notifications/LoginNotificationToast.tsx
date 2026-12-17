import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Bell, X } from '@phosphor-icons/react';
import { toast } from '@/components/ui/Toast';
import { useStaffAccess, useStaffQuery } from '@/components/staffing/shared';
import { useAssignmentSummary } from '@/hooks/useWorkflow';
import { staffingApi } from '@/lib/api/staffing';
import { workScheduleApi } from '@/lib/api/workSchedules';
import { workflowApi } from '@/lib/api/workflow';
import { addCalendarDays, vietnamToday } from '@/lib/calendarRules';
import { loadShiftChanges } from '@/lib/leaveDayEstimate';
import { classifyOfficerNotification } from '@/lib/officerNotifications';
import { useAuthStore } from '@/stores/authStore';
import { useNotificationStore } from '@/stores/notificationStore';

/**
 * Một toast tóm tắt việc cần chú ý khi vào workspace (Quản lý, Cán bộ Một cửa, Công dân), mỗi phiên đăng nhập một lần.
 * Chỉ dùng số liệu từ API và thông báo chưa đọc hiện có; không có việc gì thì không hiện.
 */
type Item = { id: string; count: number; label: string; to: string; urgent?: boolean; notificationIds?: string[] };
type Workspace = 'manager' | 'officer' | 'citizen';
type Source = { items: Item[]; ready: boolean };
const settled = (...queries: { isSuccess: boolean; isError: boolean }[]) => queries.every(q => q.isSuccess || q.isError);
const shownKey = (userId: string) => `wm-login-toast:${userId}`;
const wasShown = (userId: string) => { try { return sessionStorage.getItem(shownKey(userId)) === '1'; } catch { return false; } };
const markShown = (userId: string) => { try { sessionStorage.setItem(shownKey(userId), '1'); } catch { /* Trình duyệt chặn sessionStorage. */ } };

function useManagerSource(enabled: boolean): Source {
  const { user, can } = useStaffAccess();
  const manage = enabled && Boolean(user?.wardId) && can('workflow.staffing.manage');
  const today = vietnamToday();
  const from = new Date(Date.parse(today + 'T00:00:00+07:00')).toISOString();
  const to = new Date(Date.parse(addCalendarDays(today, 93) + 'T00:00:00+07:00')).toISOString();
  const leaves = useStaffQuery(['login-toast', 'leaves', from], signal => staffingApi.leaves(from, to, signal), manage);
  const shiftLeaves = useStaffQuery(['login-toast', 'shift-changes'], signal => loadShiftChanges('PENDING', signal), manage);
  const consult = enabled && can('workflow.consultation.read');
  const dispatchConsult = useStaffQuery(['login-toast', 'inbox', 'PENDING_DISPATCH'], signal => staffingApi.inbox(1, signal, 'PENDING_DISPATCH'), consult);
  const canAssign = enabled && Boolean(user?.wardId) && can('workflow.assign.manage');
  const summary = useAssignmentSummary(canAssign);
  if (!enabled || !user) return { items: [], ready: true };
  const now = Date.now(), me = user.id.toLowerCase();
  const data = canAssign && !summary.isError ? summary.data : undefined;
  return {
    ready: (!manage || settled(leaves, shiftLeaves)) && (!consult || settled(dispatchConsult)) && (!canAssign || settled(summary)),
    items: [
      { id: 'leaves', urgent: true, label: 'đơn nghỉ phép chờ duyệt', to: '/manager?section=leaves',
        count: leaves.data?.filter(i => i.status === 'PENDING' && i.officerId.toLowerCase() !== me && Date.parse(i.endsAtUtc) > now).length ?? 0 },
      { id: 'shift-leaves', urgent: true, label: 'yêu cầu nghỉ theo ca chờ duyệt', to: '/manager?section=leaves&view=changes',
        count: shiftLeaves.data?.filter(i => i.status === 'PENDING' && i.officerId.toLowerCase() !== me && Date.parse(i.originalStart) > now).length ?? 0 },
      { id: 'consult', label: 'hồ sơ cần tham vấn chờ chọn cán bộ', to: '/manager?section=consultations', count: dispatchConsult.data?.total ?? 0 },
      { id: 'dispatch', label: 'hồ sơ chờ điều phối', to: '/manager?section=dispatch', count: data && can('workflow.dispatch.read') ? data.unassignedSubmitted : 0 },
      { id: 'overdue', urgent: true, label: 'hồ sơ quá hạn tiền kiểm', to: '/manager?section=applications&overdue=true', count: data && can('workflow.queue.read') ? data.overdue : 0 },
    ],
  };
}

function useOfficerSource(enabled: boolean): Source {
  const { user, can } = useStaffAccess();
  const notifications = useNotificationStore(s => s.items);
  const recipientId = useNotificationStore(s => s.recipientId);
  // Hub thông báo lỗi kết nối thì vẫn tóm tắt phần số liệu đọc được từ API.
  const hubOffline = useNotificationStore(s => s.status === 'offline');
  const queue = enabled && can('workflow.queue.read');
  const pending = useQuery({ queryKey: ['workflow', 'login-toast', user?.id, 'pending'], queryFn: ({ signal }) => workflowApi.listOfficerPending({ pageSize: 1 }, signal), enabled: queue, retry: false });
  const resubmitted = useQuery({ queryKey: ['workflow', 'login-toast', user?.id, 'resubmitted'], queryFn: ({ signal }) => workflowApi.listOfficerApplications({ status: 'RESUBMITTED', assignee: 'me', pageSize: 1 }, signal), enabled: queue, retry: false });
  const month = vietnamToday().slice(0, 7) + '-01';
  const readSchedule = enabled && Boolean(user?.wardId) && can('workflow.staffing.read');
  const schedule = useStaffQuery(['login-toast', 'schedule', month], signal => workScheduleApi.month(month, signal), readSchedule);
  if (!enabled || !user) return { items: [], ready: true };
  const me = user.id.toLowerCase();
  const mySlots = schedule.data?.slots.filter(slot => slot.officerId.toLowerCase() === me).length ?? 0;
  const confirmed = schedule.data?.confirmations.some(c => c.officerId.toLowerCase() === me && Boolean(c.confirmedAtUtc));
  const unread = recipientId === user.id ? notifications.filter(n => !n.isRead) : [];
  const assigned = unread.filter(n => classifyOfficerNotification(n).category === 'assigned');
  const consult = unread.filter(n => classifyOfficerNotification(n).category === 'consultation' && n.content.includes('cần trả lời'));
  const staffing = unread.filter(n => n.type === 'SYSTEM_ALERT' && n.title === 'Cập nhật lịch và nghỉ phép');
  const scheduleChanged = staffing.filter(n => n.content === 'Lịch trực của bạn đã thay đổi.');
  const leaveResults = staffing.filter(n => n.content === 'Trạng thái đơn nghỉ đã thay đổi.' || n.content === 'Đơn xin nghỉ theo ca đã có kết quả.');
  const ids = (list: typeof unread) => list.map(n => n.id);
  return {
    ready: (!queue || settled(pending, resubmitted)) && (!readSchedule || settled(schedule)) && (recipientId === user.id || hubOffline),
    items: [
      { id: 'schedule', urgent: true, label: `ca làm tháng ${Number(month.slice(5, 7))} chưa xác nhận đã xem`, to: '/officer?section=shifts&view=month', count: schedule.data?.confirmationRequired !== false && !confirmed ? mySlots : 0 },
      { id: 'schedule-changed', urgent: true, label: 'thông báo lịch trực thay đổi', to: '/officer?section=shifts&view=month', count: scheduleChanged.length, notificationIds: ids(scheduleChanged) },
      { id: 'assigned', urgent: true, label: 'hồ sơ mới được giao cho bạn', to: '/officer?section=apps-reviewing', count: assigned.length, notificationIds: ids(assigned) },
      { id: 'resubmitted', urgent: true, label: 'hồ sơ công dân đã sửa, gửi lại', to: '/officer?section=apps-resubmitted', count: resubmitted.data?.total ?? 0 },
      { id: 'pending', label: 'hồ sơ mới chờ tiếp nhận', to: '/officer?section=apps-pending', count: pending.data?.total ?? 0 },
      { id: 'consult', label: 'tham vấn cần bạn trả lời', to: '/officer?section=consultations', count: consult.length, notificationIds: ids(consult) },
      { id: 'leave-results', label: 'đơn nghỉ đã có kết quả', to: '/officer?section=leaves&view=submitted', count: leaveResults.length, notificationIds: ids(leaveResults) },
    ],
  };
}

function useCitizenSource(enabled: boolean): Source {
  const user = useAuthStore(s => s.user);
  const notifications = useNotificationStore(s => s.items);
  const recipientId = useNotificationStore(s => s.recipientId);
  // Hub thông báo lỗi kết nối thì vẫn tóm tắt phần số liệu đọc được từ API.
  const hubOffline = useNotificationStore(s => s.status === 'offline');
  if (!enabled || !user) return { items: [], ready: true };
  const unread = recipientId === user.id ? notifications.filter(n => !n.isRead) : [];
  const revision = unread.filter(n => n.type.toLowerCase().includes('revision'));
  const ready = unread.filter(n => !revision.includes(n) && (n.type.toLowerCase().includes('approved') || n.title.toLowerCase().includes('sẵn sàng')));
  const other = unread.length - revision.length - ready.length;
  return {
    ready: recipientId === user.id || hubOffline,
    items: [
      { id: 'revision', urgent: true, label: 'hồ sơ cần bổ sung', to: '/citizen?section=dossiers_need_revision', count: revision.length, notificationIds: revision.map(n => n.id) },
      { id: 'ready', label: 'hồ sơ đã có giấy tờ sẵn sàng', to: '/citizen?section=dossiers_all', count: ready.length, notificationIds: ready.map(n => n.id) },
      { id: 'other', label: 'thông báo mới', to: '/citizen?section=notifications', count: other },
    ],
  };
}

export function LoginNotificationToast({ workspace }: { workspace: Workspace }) {
  const user = useAuthStore(s => s.user);
  const markRead = useNotificationStore(s => s.markRead);
  const navigate = useNavigate();
  const hasRole = Boolean(user && (workspace === 'manager' ? user.roles.includes('MANAGER')
    : workspace === 'officer' ? user.roles.includes('FRONT_DESK_OFFICER') && !user.roles.includes('MANAGER') : true));
  const sources = [useManagerSource(hasRole && workspace === 'manager'), useOfficerSource(hasRole && workspace === 'officer'), useCitizenSource(hasRole && workspace === 'citizen')];
  const ready = sources.every(source => source.ready);
  const items = sources.flatMap(source => source.items).filter(item => item.count > 0)
    .sort((a, b) => Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)));
  const signature = JSON.stringify(items.map(item => [item.id, item.count]));

  useEffect(() => {
    if (!user || !hasRole || !ready || wasShown(user.id)) return;
    markShown(user.id);
    if (!items.length) return;
    const total = items.reduce((sum, item) => sum + item.count, 0);
    toast.custom(t => <div role="status" className="w-full max-w-sm rounded-2xl border border-red-200 border-l-4 border-l-red-600 bg-white p-4 shadow-xl ring-1 ring-black/5">
      <div className="flex items-center gap-2.5">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-xl bg-red-600 text-white"><Bell size={18} weight="fill" /></span>
        <p className="min-w-0 flex-1 text-sm font-bold text-slate-900">Bạn có {total.toLocaleString('vi-VN')} việc cần chú ý</p>
        <button type="button" onClick={() => toast.dismiss(t)} aria-label="Đóng thông báo" className="grid size-7 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={14} /></button>
      </div>
      <ul className="mt-2 space-y-0.5">{items.slice(0, 5).map(item => <li key={item.id}>
        <button type="button" onClick={() => {
          toast.dismiss(t);
          for (const id of item.notificationIds ?? []) void markRead(id).catch(() => undefined);
          navigate(item.to);
        }} className="group flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-sm text-slate-700 hover:bg-slate-50">
          <strong className={`tabular-nums ${item.urgent ? 'text-red-700' : 'text-slate-900'}`}>{item.count.toLocaleString('vi-VN')}</strong>
          <span className="min-w-0 flex-1">{item.label}</span>
          <ArrowRight size={14} aria-hidden="true" className="shrink-0 text-slate-400 group-hover:text-red-700" />
        </button>
      </li>)}</ul>
    </div>, { id: 'login-notification', duration: 12_000, position: 'top-right' });
    // Chỉ chạy lại khi dữ liệu đổi; toast đã hiện thì cờ phiên chặn lần sau.
  }, [user?.id, hasRole, ready, signature]);
  return null;
}
