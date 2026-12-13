import React, { useState } from 'react';
import { EmptyState, Pagination } from '@/components/ui';
import { useClientPagination } from '@/hooks/useClientPagination';
import {
  Bell,
  ArrowCounterClockwise,
  Hourglass,
  Info,
  Check,
  UserFocus,
  UsersThree,
} from '@phosphor-icons/react';
import type { OfficerNotification, OfficerNotificationCategory, OfficerNotificationPriority } from '@/types/officer';
import type { NotificationConnectionStatus } from '@/hooks/useNotificationHub';

interface OfficerNotificationViewProps {
  notifications: OfficerNotification[];
  connectionStatus: NotificationConnectionStatus;
  onMarkAllAsRead: () => void;
  onMarkAsRead?: (notificationId: string) => void;
  onOpenApplication?: (notificationId: string, applicationId: string) => void;
}

type Filter = 'urgent' | 'unread' | 'all';

// FE-OFFICER-NOTIFY-1213: mỗi mức ưu tiên có màu viền trái, nhãn riêng để cán bộ nhận ra việc cần làm trước.
const PRIORITY_STYLE: Record<OfficerNotificationPriority, { border: string; unreadBg: string; label?: string; labelClass?: string }> = {
  high: { border: 'border-l-red-600', unreadBg: 'bg-red-50', label: 'Cần xử lý ngay', labelClass: 'bg-red-600 text-white' },
  normal: { border: 'border-l-amber-500', unreadBg: 'bg-amber-50/70', label: 'Hàng đợi phường', labelClass: 'bg-amber-100 text-amber-900' },
  low: { border: 'border-l-slate-300', unreadBg: 'bg-slate-50' },
};

const CATEGORY_ICON: Record<OfficerNotificationCategory, { icon: React.ElementType; className: string }> = {
  assigned: { icon: UserFocus, className: 'bg-red-100 text-red-800' },
  resubmitted: { icon: ArrowCounterClockwise, className: 'bg-purple-100 text-purple-800' },
  consultation: { icon: UsersThree, className: 'bg-sky-100 text-sky-800' },
  new_pending: { icon: Hourglass, className: 'bg-amber-100 text-amber-900' },
  system: { icon: Info, className: 'bg-slate-100 text-slate-700' },
};

export const OfficerNotificationView: React.FC<OfficerNotificationViewProps> = ({
  notifications,
  connectionStatus,
  onMarkAllAsRead,
  onMarkAsRead,
  onOpenApplication,
}) => {
  const hasUnread = notifications.some((n) => !n.isRead);
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const urgent = notifications.filter((n) => n.priority === 'high');
  const urgentUnread = urgent.filter((n) => !n.isRead).length;
  const [filter, setFilter] = useState<Filter>('all');
  const visible = filter === 'urgent' ? urgent : filter === 'unread' ? notifications.filter((n) => !n.isRead) : notifications;
  const pager = useClientPagination(visible, 10, filter);
  const canMark = connectionStatus === 'connected';

  const tabs: Array<{ id: Filter; label: string; count: number; alert?: boolean }> = [
    { id: 'all', label: 'Tất cả', count: notifications.length },
    { id: 'urgent', label: 'Cần xử lý ngay', count: urgentUnread, alert: urgentUnread > 0 },
    { id: 'unread', label: 'Chưa đọc', count: unreadCount },
  ];

  return (
    <section aria-label="Danh sách thông báo ca trực" className="space-y-6">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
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
          disabled={!hasUnread || !canMark}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Check size={14} weight="bold" />
          <span>Đánh dấu đã đọc tất cả</span>
        </button>
      </header>

      {urgentUnread > 0 && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 border-l-4 border-l-red-600 bg-red-50 px-5 py-3">
          <p className="text-sm font-semibold text-red-900">
            Bạn có {urgentUnread} thông báo cần xử lý ngay (hồ sơ được giao, hồ sơ công dân gửi lại hoặc yêu cầu tham vấn).
          </p>
          {filter !== 'urgent' && (
            <button type="button" onClick={() => setFilter('urgent')} className="rounded-lg bg-red-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-900">
              Xem ngay
            </button>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
        <div role="group" aria-label="Lọc thông báo" className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                filter === tab.id ? 'bg-red-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`grid min-w-5 place-items-center rounded-full px-1 text-[10px] font-bold ${
                  tab.alert ? 'bg-red-600 text-white' : filter === tab.id ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {visible.length === 0 ? (
          notifications.length === 0 ? (
            <EmptyState icon={Bell} title="Chưa có thông báo." description="Khi có hồ sơ mới cần tiếp nhận hoặc được giao cho bạn, thông báo sẽ hiện tại đây." />
          ) : (
            <EmptyState
              icon={Check}
              title={filter === 'urgent' ? 'Không có việc cần xử lý ngay.' : 'Bạn đã đọc hết thông báo.'}
              description="Xem tab Tất cả để xem lại các thông báo trước đó."
            />
          )
        ) : (
          <ul className="divide-y divide-slate-100">
            {pager.pageItems.map((n) => {
              const style = PRIORITY_STYLE[n.priority];
              const { icon: Icon, className: iconClass } = CATEGORY_ICON[n.type];
              return (
                <li
                  key={n.id}
                  className={`flex items-start gap-4 border-l-4 p-5 transition-colors ${
                    n.isRead ? 'border-l-transparent hover:bg-slate-50' : `${style.border} ${style.unreadBg}`
                  }`}
                >
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${n.isRead ? 'bg-slate-100 text-slate-500' : iconClass}`}>
                    <Icon size={20} weight="bold" aria-hidden="true" />
                  </span>

                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <strong className={`text-sm ${n.isRead ? 'font-semibold text-slate-700' : 'font-bold text-slate-950'}`}>{n.title}</strong>
                        {!n.isRead && style.label && (
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${style.labelClass}`}>{style.label}</span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400">{n.time}</span>
                    </div>
                    <p className={`text-xs mt-1 leading-5 ${n.isRead ? 'text-slate-500' : 'text-slate-700'}`}>{n.message}</p>
                    {(n.applicationId && onOpenApplication) || (!n.isRead && onMarkAsRead) ? (
                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        {n.applicationId && onOpenApplication && (
                          <button
                            type="button"
                            onClick={() => onOpenApplication(n.id, n.applicationId!)}
                            className={n.priority === 'high' && !n.isRead
                              ? 'inline-flex items-center gap-1 rounded-lg bg-red-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-900'
                              : 'inline-flex items-center gap-1 text-xs font-bold text-red-800 hover:underline'}
                          >
                            <span>Mở hồ sơ</span>
                            <span aria-hidden="true">→</span>
                          </button>
                        )}
                        {!n.isRead && onMarkAsRead && (
                          <button
                            type="button"
                            onClick={() => onMarkAsRead(n.id)}
                            disabled={!canMark}
                            aria-label={`Đánh dấu đã đọc: ${n.title}`}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Check size={13} weight="bold" aria-hidden="true" />
                            <span>Đã đọc</span>
                          </button>
                        )}
                      </div>
                    ) : null}
                  </div>

                  {!n.isRead && (
                    <span className="size-2.5 rounded-full bg-red-600 mt-2 shrink-0" title="Chưa đọc" />
                  )}
                </li>
              );
            })}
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
