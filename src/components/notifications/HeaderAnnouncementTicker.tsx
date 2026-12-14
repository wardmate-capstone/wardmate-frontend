import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { CalendarBlank, CalendarCheck, CalendarStar, CalendarX, ChatCircleDots, Files, Pause, Play, WarningCircle } from '@phosphor-icons/react';
import { Link } from 'react-router-dom';
import { useStaffAccess, useStaffQuery } from '@/components/staffing/shared';
import { useAssignmentSummary } from '@/hooks/useWorkflow';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { calendarClosuresApi, type CalendarClosure } from '@/lib/api/calendarClosures';
import { holidayNotificationUrl, resolveNotificationUrl, type NotificationDto } from '@/lib/api/notifications';
import { staffingApi } from '@/lib/api/staffing';
import { workScheduleApi } from '@/lib/api/workSchedules';
import { addCalendarDays, calendarDateText, vietnamToday } from '@/lib/calendarRules';
import { classifyOfficerNotification } from '@/lib/officerNotifications';
import { useNotificationStore } from '@/stores/notificationStore';
import './HeaderAnnouncementTicker.css';

type Announcement = { id: string; label: string; to: string; icon: typeof Files; notificationId?: string };
type Workspace = 'manager' | 'officer';
const refreshInterval = 60_000;
const holidayLookahead = 30;
const marqueeSpeed = 50;
const countText = new Intl.NumberFormat('vi-VN');

function notificationAnnouncements(items: NotificationDto[], workspace: Workspace, permissions: string[], today: string): Announcement[] {
  const can = (permission: string) => permissions.includes(permission);
  const seen = new Set<string>();
  const seenApplications = new Set<string>();
  const seenNotifications = new Set<string>();
  const announcements: Announcement[] = [];
  for (const item of items) {
    const created = Date.parse(item.createdAt);
    if (!Number.isFinite(created) || vietnamToday(new Date(created)) !== today) continue;
    const notificationId = item.id.toLowerCase();
    if (seenNotifications.has(notificationId)) continue;
    seenNotifications.add(notificationId);
    const route = '/' + workspace;
    const alert = item.type === 'SYSTEM_ALERT';
    let announcement: Omit<Announcement, 'id' | 'notificationId'> | undefined;
    if (item.applicationId) {
      const applicationId = item.applicationId.toLowerCase();
      if (seenApplications.has(applicationId)) continue;
      seenApplications.add(applicationId);
      if (workspace === 'officer' && can('workflow.queue.read')) {
        const { category } = classifyOfficerNotification(item);
        if (category === 'assigned' || category === 'resubmitted' || category === 'new_pending') {
          const to = category === 'new_pending' ? '/officer?section=apps-pending'
            : resolveNotificationUrl({ applicationId: item.applicationId }, ['FRONT_DESK_OFFICER']);
          announcement = { label: item.title, icon: Files, to };
        }
      }
    } else if (alert && item.title === 'Tham vấn chuyên môn' && can('workflow.consultation.read')) {
      announcement = { label: item.content, icon: ChatCircleDots, to: route + '?section=consultations' };
    } else if (alert && item.title === 'Cập nhật lịch và nghỉ phép' && workspace === 'officer' && can('workflow.staffing.read')) {
      const to = resolveNotificationUrl(item, ['FRONT_DESK_OFFICER']);
      if (to === '/officer?section=leaves' && item.content === 'Trạng thái đơn nghỉ đã thay đổi.') {
        announcement = { label: item.content, icon: CalendarCheck, to: to + '&view=submitted' };
      } else if (to === '/officer?section=shifts&view=changes' && item.content === 'Đơn xin nghỉ theo ca đã có kết quả.') {
        announcement = { label: item.content, icon: CalendarX, to };
      } else if (item.content === 'Lịch trực của bạn đã thay đổi.') {
        announcement = { label: item.content, icon: CalendarBlank, to };
      }
    }
    if (!announcement?.label.trim()) continue;
    const key = announcement.to + '|' + announcement.label.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
    if (seen.has(key)) continue;
    seen.add(key);
    if (!item.isRead) announcements.push({ ...announcement, id: item.id, notificationId: item.id });
  }
  return announcements;
}

function AnnouncementTrack({ announcements }: { announcements: Announcement[] }) {
  const firstGroup = useRef<HTMLDivElement>(null);
  const [distance, setDistance] = useState(0);
  const [paused, setPaused] = useState(false);
  const markRead = useNotificationStore(s => s.markRead);

  useLayoutEffect(() => {
    const group = firstGroup.current;
    if (!group) return;
    const measure = () => setDistance(group.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(group);
    return () => observer.disconnect();
  }, []);

  const style = { '--ticker-distance': -distance + 'px', '--ticker-duration': distance / marqueeSpeed + 's' } as CSSProperties;
  return <nav aria-label="Thông báo nghiệp vụ" data-paused={paused}
    className="header-announcement ml-auto mr-3 flex h-9 w-full min-w-0 max-w-lg flex-1 items-center overflow-hidden rounded-lg border border-red-100 bg-red-50/60 text-xs font-medium text-red-950 sm:mr-4">
    <div className="header-announcement-viewport min-w-0 flex-1">
      <div style={style} className="header-announcement-track flex w-max">
        {[0, 1].map(index => <div key={index}
          ref={index === 0 ? firstGroup : undefined} aria-hidden={index > 0 ? true : undefined}
          className={index > 0 ? 'header-announcement-group header-announcement-copy' : 'header-announcement-group'}>
          {announcements.map(({ id, to, label, icon: Icon, notificationId }) => <div key={id} className="header-announcement-item">
            <Link to={to} tabIndex={index > 0 ? -1 : undefined}
              onMouseDown={index > 0 ? event => { if (event.button === 0) event.preventDefault(); } : undefined}
              onClick={() => { if (notificationId) void markRead(notificationId).catch(() => undefined); }}
              className="header-announcement-link inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded px-1 hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-red-800">
              <Icon size={16} className="shrink-0 text-red-800" aria-hidden="true" />{label}
            </Link>
            <span aria-hidden="true" className="size-1 shrink-0 rounded-full bg-red-300" />
          </div>)}
        </div>)}
      </div>
    </div>
    <button type="button" aria-pressed={paused} aria-label="Tạm dừng tự cuộn thông báo"
      onClick={() => setPaused(value => !value)} className="header-announcement-pause grid size-8 shrink-0 place-items-center rounded-r-lg border-l border-red-100 text-red-800 hover:bg-red-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-red-800">
      {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
    </button>
  </nav>;
}

export function HeaderAnnouncementTicker({ workspace }: { workspace: Workspace }) {
  const { user, can } = useStaffAccess();
  const largeHeader = useMediaQuery('(min-width: 768px)');
  const items = useNotificationStore(s => s.items);
  const recipientId = useNotificationStore(s => s.recipientId);
  const [now, setNow] = useState(Date.now);
  const today = vietnamToday(new Date(now));
  const hasRole = Boolean(user?.roles.includes(workspace === 'manager' ? 'MANAGER' : 'FRONT_DESK_OFFICER'));
  const enabled = largeHeader && hasRole;
  const staffing = enabled && Boolean(user?.wardId) && can('workflow.staffing.read');
  const manager = workspace === 'manager' && staffing && can('workflow.staffing.manage');
  const route = '/' + workspace;

  useEffect(() => {
    if (!enabled) return;
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 15_000);
    window.addEventListener('focus', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); };
  }, [enabled]);

  const through = addCalendarDays(today, holidayLookahead);
  const closures = useStaffQuery(['header-closures', today, through], signal => calendarClosuresApi.list(today, through, signal), staffing, 300_000);
  const canReadAssignments = enabled && workspace === 'manager' && Boolean(user?.wardId) && can('workflow.assign.manage');
  const assignment = useAssignmentSummary(canReadAssignments, refreshInterval);
  const monthStart = today.slice(0, 7) + '-01';
  const monthEnd = today.slice(0, 7) + '-' + new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();
  const leaves = useStaffQuery(['leaves', monthStart, monthEnd], signal => staffingApi.leaves(
    new Date(monthStart + 'T00:00:00+07:00').toISOString(), new Date(monthEnd + 'T23:59:59.999+07:00').toISOString(), signal
  ), manager, refreshInterval);
  const shiftRequests = useStaffQuery(['shift-changes', 1, 'PENDING'], signal => workScheduleApi.changes(1, 'PENDING', signal), manager, refreshInterval);

  if (!user || !enabled) return null;
  const announcements: Announcement[] = [];
  const summary = canReadAssignments && !assignment.isError ? assignment.data : undefined;
  if (summary?.overdue && can('workflow.queue.read')) announcements.push({ id: 'overdue', label: countText.format(summary.overdue) + ' hồ sơ quá hạn tiền kiểm', to: route + '?section=applications&overdue=true', icon: WarningCircle });
  if (summary?.unassignedSubmitted && can('workflow.dispatch.read')) announcements.push({ id: 'dispatch', label: countText.format(summary.unassignedSubmitted) + ' hồ sơ chờ điều phối', to: route + '?section=dispatch', icon: Files });
  const pendingLeaves = manager && !leaves.isError ? leaves.data?.filter(item => item.status === 'PENDING' && item.officerId !== user.id && Date.parse(item.endsAtUtc) > now).length : 0;
  if (pendingLeaves) announcements.push({ id: 'leave', label: countText.format(pendingLeaves) + ' đơn nghỉ phép trong tháng chờ duyệt', to: route + '?section=leaves', icon: CalendarCheck });
  if (manager && !shiftRequests.isError && shiftRequests.data?.items.some(item => item.status === 'PENDING' && item.officerId !== user.id && Date.parse(item.originalStart) > now)) {
    announcements.push({ id: 'shift-leave', label: 'Có yêu cầu nghỉ theo ca chờ duyệt', to: route + '?section=shifts&view=changes', icon: CalendarX });
  }
  if (recipientId === user.id) announcements.push(...notificationAnnouncements(items, workspace, user.permissions, today));
  const holidays = new Map<string, CalendarClosure>();
  if (staffing && !closures.isError) for (const item of closures.data ?? []) {
    if (item.cancelled || item.date < today) continue;
    const existing = holidays.get(item.date);
    // Lịch toàn quốc và lịch phường trùng ngày là cùng một ngày nghỉ đối với người xem.
    if (!existing || (existing.wardCode !== null && item.wardCode === null)) holidays.set(item.date, item);
  }
  for (const [date, item] of holidays) {
    const label = (date === today ? 'Nghỉ hôm nay' : calendarDateText(date)) + ' · ' + item.reason;
    announcements.push({ id: 'closure:' + date, label, to: holidayNotificationUrl(workspace, date), icon: CalendarStar });
  }
  return announcements.length ? <AnnouncementTrack announcements={announcements} /> : null;
}
