import React from 'react';
import { EmptyState, Pagination } from '@/components/ui';
import { useClientPagination } from '@/hooks/useClientPagination';
import {
  Bell,
  ArrowCounterClockwise,
  Hourglass,
  Clock,
  Check,
} from '@phosphor-icons/react';
import type { OfficerNotification } from '@/types/officer';
import type { NotificationConnectionStatus } from '@/hooks/useNotificationHub';

interface OfficerNotificationViewProps {
  notifications: OfficerNotification[];
  connectionStatus: NotificationConnectionStatus;
  onMarkAllAsRead: () => void;
  onOpenApplication?: (notificationId: string, applicationId: string) => void;
}

export const OfficerNotificationView: React.FC<OfficerNotificationViewProps> = ({
  notifications,
  connectionStatus,
  onMarkAllAsRead,
  onOpenApplication,
}) => {
  const hasUnread = notifications.some((n) => !n.isRead);
  const pager = useClientPagination(notifications, 10);
  return (
    <section aria-label="Danh sách thông báo ca trực" className="space-y-6">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-xl bg-red-50 text-red-800">
            <Bell size={24} weight="bold" />
          </span>
          <div>
            <h3 className="text-base font-bold text-slate-950">Thông báo ca làm việc</h3>
            <p role="status" className="text-xs text-slate-500">
              {connectionStatus === 'connected' ? 'Đang nhận thông báo mới tự động.'
                : connectionStatus === 'connecting' ? 'Đang tải thông báo…'
                : 'Chưa cập nhật được thông báo mới. Hệ thống sẽ tự thử lại.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onMarkAllAsRead}
          disabled={!hasUnread || connectionStatus !== 'connected'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Check size={14} weight="bold" />
          <span>Đánh dấu đã đọc tất cả</span>
        </button>
      </header>

      <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
        {notifications.length === 0 ? (
          <EmptyState icon={Bell} title="Chưa có thông báo." description="Khi có hồ sơ mới cần tiếp nhận hoặc được giao cho bạn, thông báo sẽ hiện tại đây." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {pager.pageItems.map((n) => (
            <li
              key={n.id}
              className={`p-5 flex items-start gap-4 transition-colors ${
                !n.isRead ? 'bg-red-50/20' : 'hover:bg-slate-50'
              }`}
            >
              <span
                className={`grid size-10 shrink-0 place-items-center rounded-xl ${
                  n.type === 'resubmitted'
                    ? 'bg-purple-100 text-purple-800'
                    : n.type === 'new_pending'
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {n.type === 'resubmitted' ? (
                  <ArrowCounterClockwise size={20} weight="bold" />
                ) : n.type === 'new_pending' ? (
                  <Hourglass size={20} weight="bold" />
                ) : (
                  <Clock size={20} />
                )}
              </span>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-sm font-bold text-slate-900">{n.title}</strong>
                  <span className="text-[11px] text-slate-400">{n.time}</span>
                </div>
                <p className="text-xs text-slate-600 mt-1 leading-5">{n.message}</p>
                {n.applicationId && onOpenApplication && (
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() => onOpenApplication(n.id, n.applicationId!)}
                      className="text-xs font-bold text-red-800 hover:underline inline-flex items-center gap-1"
                    >
                      <span>Mở hồ sơ</span>
                      <span>→</span>
                    </button>
                  </div>
                )}
              </div>

              {!n.isRead && (
                <span className="size-2.5 rounded-full bg-red-600 mt-2 shrink-0" title="Chưa đọc" />
              )}
            </li>
          ))}
          </ul>
        )}
        {pager.paged && (
          <div className="border-t border-slate-100 px-5 py-3">
            <Pagination page={pager.page} total={pager.total} pageSize={pager.pageSize} onPageChange={pager.setPage} unit="thông báo" label="Phân trang thông báo" />
          </div>
        )}
      </div>
    </section>
  );
};
