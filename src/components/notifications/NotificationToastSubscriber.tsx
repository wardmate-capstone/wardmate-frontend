import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { useAuthStore } from '@/stores/authStore';
import { useNotificationStore } from '@/stores/notificationStore';
import { HOLIDAY_NOTIFICATION_TITLE, type NotificationDto, resolveNotificationUrl } from '@/lib/api/notifications';
import { holidayNoticeShown } from '@/components/staffing/HolidayLoginNotice';
import { classifyOfficerNotification, isFrontDeskOfficer } from '@/lib/officerNotifications';
import type { OfficerNotificationPriority } from '@/types/officer';
import { Bell, ArrowRight, X, WarningCircle, Hourglass } from '@phosphor-icons/react';

/** Gộp toast "Có hồ sơ cần tiếp nhận" đến dồn dập trong khoảng này thành một toast đếm số. */
const QUEUE_GROUP_WINDOW_MS = 10_000;
const QUEUE_TOAST_ID = 'officer-queue-notifications';

type ToastTone = 'default' | OfficerNotificationPriority;

const TONE: Record<ToastTone, { box: string; icon: string; Icon: React.ElementType; label?: string; labelClass?: string; duration: number }> = {
  default: { box: 'border-red-200/80', icon: 'bg-red-100 text-red-800', Icon: Bell, duration: 6000 },
  // FE-OFFICER-NOTIFY-1213: việc cần làm ngay không tự tắt, giữ đến khi cán bộ mở hoặc đóng.
  high: { box: 'border-red-300 border-l-4 border-l-red-600', icon: 'bg-red-600 text-white', Icon: WarningCircle, label: 'Cần xử lý ngay', labelClass: 'bg-red-600 text-white', duration: Infinity },
  normal: { box: 'border-amber-200 border-l-4 border-l-amber-500', icon: 'bg-amber-100 text-amber-900', Icon: Hourglass, label: 'Hàng đợi phường', labelClass: 'bg-amber-100 text-amber-900', duration: 6000 },
  low: { box: 'border-slate-200', icon: 'bg-slate-100 text-slate-600', Icon: Bell, duration: 4000 },
};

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
          <div
            role={options.tone === 'high' ? 'alert' : undefined}
            className={`flex w-full max-w-sm flex-col gap-2 rounded-2xl border bg-white p-4 shadow-xl ring-1 ring-black/5 transition-all ${tone.box}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className={`grid size-8 shrink-0 place-items-center rounded-xl ${tone.icon}`}>
                  <Icon size={18} weight="fill" />
                </div>
                <div>
                  {tone.label && (
                    <span className={`mb-0.5 inline-block rounded-full px-1.5 py-px text-[9px] font-bold uppercase tracking-wide ${tone.labelClass}`}>{tone.label}</span>
                  )}
                  <h4 className="text-xs font-bold text-slate-900 leading-tight">{options.title}</h4>
                  <span className="text-[10px] text-slate-400">Vừa xong • WardMate</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => toast.dismiss(t)}
                className="grid size-6 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition"
                aria-label="Đóng thông báo"
              >
                <X size={14} />
              </button>
            </div>

            <p className="line-clamp-2 text-xs text-slate-600 leading-relaxed pl-1">{options.content}</p>

            <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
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
        { id: options.id, duration: tone.duration, position: 'top-right' }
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
      // Banner ngày lễ đã hiện trong phiên: thông báo vẫn vào chuông, không bật thêm toast trùng nội dung.
      if (holiday && holidayNoticeShown(user?.id)) return;

      const openTarget = () => {
        void markRead(notification.id).catch(() => undefined);
        navigate(resolveNotificationUrl(notification, user?.roles));
      };
      // Thông báo hệ thống (lịch ca, nghỉ phép, tham vấn) không gắn với một hồ sơ.
      const actionLabel = notification.type === 'SYSTEM_ALERT' ? 'Xem chi tiết' : 'Xem hồ sơ';

      if (!isFrontDeskOfficer(user?.roles)) {
        showToast({ tone: 'default', title: notification.title, content: notification.content, actionLabel, onAction: openTarget });
        return;
      }

      // FE-OFFICER-NOTIFY-1213: cán bộ Một cửa — toast theo mức ưu tiên.
      const { priority } = classifyOfficerNotification(notification);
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
