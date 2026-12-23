import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { useAuthStore } from '@/stores/authStore';
import { useNotificationStore } from '@/stores/notificationStore';
import { HOLIDAY_NOTIFICATION_TITLE, type NotificationDto, resolveNotificationUrl } from '@/lib/api/notifications';
import { holidayNoticeShown } from '@/components/staffing/HolidayHeaderNotice';
import { classifyOfficerNotification, isFrontDeskOfficer } from '@/lib/officerNotifications';
import type { OfficerNotificationPriority } from '@/types/officer';
import { Bell, ArrowRight, X, WarningCircle, Hourglass, CalendarCheck, CalendarX, ChatsCircle, CheckCircle } from '@phosphor-icons/react';

/** Gộp toast "Có hồ sơ cần tiếp nhận" đến dồn dập trong khoảng này thành một toast đếm số. */
const QUEUE_GROUP_WINDOW_MS = 10_000;
const QUEUE_TOAST_ID = 'officer-queue-notifications';

type ToastTone = 'default' | 'schedule' | 'leave' | 'consultation' | 'success' | OfficerNotificationPriority;

const TONE: Record<ToastTone, { box: string; icon: string; Icon: React.ElementType; label?: string; labelClass?: string; duration: number }> = {
  default: { box: 'border-red-200 border-l-4 border-l-red-700', icon: 'bg-red-100 text-red-800', Icon: Bell, duration: 6000 },
  // FE-OFFICER-NOTIFY-1213: việc cần làm ngay không tự tắt, giữ đến khi cán bộ mở hoặc đóng.
  high: { box: 'border-red-300 border-l-4 border-l-red-600', icon: 'bg-red-100 text-red-700', Icon: WarningCircle, label: 'Cần xử lý ngay', labelClass: 'bg-red-600 text-white', duration: Infinity },
  normal: { box: 'border-amber-200 border-l-4 border-l-amber-500', icon: 'bg-amber-100 text-amber-900', Icon: Hourglass, label: 'Hàng đợi phường', labelClass: 'bg-amber-100 text-amber-900', duration: 6000 },
  // Manager công bố/cập nhật lịch: nổi bật hơn thông tin thường, giữ 10 giây để cán bộ kịp thấy.
  schedule: { box: 'border-emerald-200 border-l-4 border-l-emerald-600', icon: 'bg-emerald-100 text-emerald-800', Icon: CalendarCheck, label: 'Lịch làm việc', labelClass: 'bg-emerald-100 text-emerald-900', duration: 10000 },
  leave: { box: 'border-amber-200 border-l-4 border-l-amber-500', icon: 'bg-amber-100 text-amber-900', Icon: CalendarX, label: 'Nghỉ phép', labelClass: 'bg-amber-100 text-amber-900', duration: 10000 },
  consultation: { box: 'border-sky-200 border-l-4 border-l-sky-600', icon: 'bg-sky-100 text-sky-800', Icon: ChatsCircle, label: 'Tham vấn', labelClass: 'bg-sky-100 text-sky-900', duration: 10000 },
  success: { box: 'border-emerald-200 border-l-4 border-l-emerald-600', icon: 'bg-emerald-100 text-emerald-800', Icon: CheckCircle, label: 'Hồ sơ', labelClass: 'bg-emerald-100 text-emerald-900', duration: 8000 },
  low: { box: 'border-slate-200 border-l-4 border-l-slate-400', icon: 'bg-slate-100 text-slate-600', Icon: Bell, duration: 4000 },
};

/**
 * Kiểu toast cho Manager và người dân theo loại thông báo (BE chưa có trường phân loại, dựa vào type/tiêu đề/nội dung như resolveNotificationUrl).
 * Mọi thông báo realtime đều bật toast; chỉ khác màu, nhãn, thời gian giữ và nút mở.
 */
function nonOfficerToast(n: NotificationDto, staffing: boolean, manager: boolean): { tone: ToastTone; actionLabel: string } {
  // Thông báo FE tự tạo khi Manager có đơn nghỉ/nghỉ theo ca mới (ManagerPendingLeaveWatcher).
  if (n.id.startsWith('local-consult-')) return { tone: 'consultation', actionLabel: 'Mở tham vấn' };
  if (n.id.startsWith('local-')) return { tone: 'leave', actionLabel: 'Xem đơn' };
  const text = n.content ?? '';
  if (staffing && (text.includes('nghỉ theo ca') || text.includes('đổi giờ ca'))) return { tone: 'leave', actionLabel: manager ? 'Xem yêu cầu' : 'Xem chi tiết' };
  if (staffing && text.includes('đơn nghỉ')) return { tone: 'leave', actionLabel: manager ? 'Xem đơn' : 'Xem chi tiết' };
  if (staffing) return { tone: 'schedule', actionLabel: 'Xem lịch' };
  if (n.type === 'SYSTEM_ALERT' && n.title === 'Tham vấn chuyên môn') return { tone: 'consultation', actionLabel: 'Mở tham vấn' };
  if (!n.applicationId) return { tone: 'default', actionLabel: 'Xem chi tiết' };
  if (manager) return { tone: 'default', actionLabel: 'Xem hồ sơ' };
  // Người dân: cần bổ sung là việc phải làm — giữ đến khi đóng; sẵn sàng/tiếp nhận là tin tốt.
  const lower = (n.title + ' ' + text).toLocaleLowerCase('vi');
  if (lower.includes('bổ sung')) return { tone: 'high', actionLabel: 'Bổ sung hồ sơ' };
  if (lower.includes('sẵn sàng') || lower.includes('tiếp nhận')) return { tone: 'success', actionLabel: 'Xem hồ sơ' };
  return { tone: 'default', actionLabel: 'Xem hồ sơ' };
}

export const NotificationToastSubscriber: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const authStatus = useAuthStore((state) => state.status);
  const { connect, disconnect, setOnNotificationReceived, markRead } = useNotificationStore();
  const queueGroup = useRef<{ count: number; at: number }>({ count: 0, at: 0 });

  useEffect(() => {
    if (authStatus === 'authenticated' && user?.id) {
      connect();
    } else if (authStatus === 'anonymous' || !user) {
      disconnect();
    }

    return () => {
      // Khi unmount subscriber
    };
  }, [authStatus, user?.id, connect, disconnect]);

  useEffect(() => {
    const showToast = (options: {
      tone: ToastTone; title: string; content: string; actionLabel: string; onAction: () => void; id?: string;
    }) => {
      const tone = TONE[options.tone];
      const Icon = tone.Icon;
      toast.custom(
        (t) => (
          // Khung cố định: cùng bề rộng, viền nhấn trái, lề trong cho mọi loại để các toast xếp chồng thẳng hàng.
          <div
            role={options.tone === 'high' ? 'alert' : 'status'}
            className={`flex w-[356px] max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-2xl border bg-white p-4 shadow-lg ring-1 ring-black/5 ${tone.box}`}
          >
            <div className="flex items-start gap-3">
              <div className={`grid size-9 shrink-0 place-items-center rounded-xl ${tone.icon}`}>
                <Icon size={18} weight="fill" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${tone.labelClass ?? 'bg-slate-100 text-slate-600'}`}>{tone.label ?? 'Thông báo'}</span>
                  <span className="text-[11px] text-slate-400">Vừa xong</span>
                </div>
                <h4 className="mt-1 line-clamp-2 text-sm font-semibold leading-snug text-slate-900">{options.title}</h4>
                <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-600">{options.content}</p>
              </div>
              <button
                type="button"
                onClick={() => toast.dismiss(t)}
                className="-mr-1 -mt-1 grid size-7 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                aria-label="Đóng thông báo"
              >
                <X size={14} />
              </button>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  toast.dismiss(t);
                  options.onAction();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-800 px-3 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-red-900 active:scale-95 transition"
              >
                <span>{options.actionLabel}</span>
                <ArrowRight size={13} weight="bold" />
              </button>
            </div>
          </div>
        ),
        { id: options.id, duration: tone.duration, position: 'top-right', unstyled: true }
      );
    };

    setOnNotificationReceived((notification: NotificationDto) => {
      const holiday = notification.type === 'SYSTEM_ALERT' && notification.title === HOLIDAY_NOTIFICATION_TITLE;
      const staffing = holiday || (notification.type === 'SYSTEM_ALERT' && notification.title === 'Cập nhật lịch và nghỉ phép');
      if (staffing && !holiday) {
        void queryClient.invalidateQueries({ queryKey: ['staffing'] });
        void queryClient.invalidateQueries({ queryKey: ['workflow'] });
      }
      if (notification.applicationId && user?.roles.includes('MANAGER')) {
        void queryClient.invalidateQueries({ queryKey: ['workflow', 'manager', 'assignment-summary', user.id] });
      }
      // Nhãn ngày lễ trên đầu trang đã hiện trong phiên: thông báo vẫn vào chuông, không bật thêm toast trùng nội dung.
      if (holiday && holidayNoticeShown(user?.id)) return;

      const openTarget = () => {
        void markRead(notification.id).catch(() => undefined);
        navigate(resolveNotificationUrl(notification, user?.roles));
      };
      // Thông báo hệ thống (lịch ca, nghỉ phép, tham vấn) không gắn với một hồ sơ.
      const actionLabel = notification.type === 'SYSTEM_ALERT' ? 'Xem chi tiết' : 'Xem hồ sơ';

      if (!isFrontDeskOfficer(user?.roles)) {
        showToast({ ...nonOfficerToast(notification, staffing && !holiday, Boolean(user?.roles.includes('MANAGER'))), title: notification.title, content: notification.content, onAction: openTarget });
        return;
      }

      // Lịch trực vừa được công bố/cập nhật (BE: "Lịch trực của bạn đã thay đổi."): toast riêng, mở thẳng lịch tháng.
      if (staffing && !holiday && /lịch (trực|làm)/i.test(notification.content)) {
        showToast({ id: 'schedule-updated', tone: 'schedule', title: 'Lịch làm việc đã được cập nhật', content: 'Quản lý vừa công bố hoặc thay đổi lịch của bạn.', actionLabel: 'Xem lịch', onAction: openTarget });
        return;
      }

      // FE-OFFICER-NOTIFY-1213: cán bộ Một cửa — toast theo mức ưu tiên.
      const { priority } = classifyOfficerNotification(notification);
      // Đơn nghỉ/nghỉ theo ca và tham vấn thông tin: dùng chung kiểu toast với Manager thay vì toast xám 4 giây.
      if (priority === 'low' && ((staffing && !holiday) || (notification.type === 'SYSTEM_ALERT' && notification.title === 'Tham vấn chuyên môn'))) {
        showToast({ ...nonOfficerToast(notification, staffing && !holiday, false), title: notification.title, content: notification.content, onAction: openTarget });
        return;
      }
      if (priority === 'normal') {
        const now = Date.now();
        const group = queueGroup.current;
        group.count = now - group.at <= QUEUE_GROUP_WINDOW_MS ? group.count + 1 : 1;
        group.at = now;
        if (group.count > 1) {
          showToast({
            id: QUEUE_TOAST_ID, tone: 'normal',
            title: `Có ${group.count} hồ sơ mới cần tiếp nhận`,
            content: 'Nhiều hồ sơ vừa vào hàng đợi của phường. Mở danh sách chờ tiền kiểm để nhận xử lý.',
            actionLabel: 'Xem hàng đợi',
            onAction: () => navigate('/officer?section=apps-pending'),
          });
          return;
        }
        showToast({ id: QUEUE_TOAST_ID, tone: 'normal', title: notification.title, content: notification.content, actionLabel, onAction: openTarget });
        return;
      }
      showToast({ tone: priority, title: notification.title, content: notification.content, actionLabel, onAction: openTarget });
    });

    return () => {
      setOnNotificationReceived(undefined);
    };
  }, [setOnNotificationReceived, markRead, navigate, user?.roles, user?.id, queryClient]);

  return null;
};
