import { UserDropdown } from '@/components/layout/UserDropdown';
import { HolidayHeaderNotice } from '@/components/staffing/HolidayHeaderNotice';
import React from 'react';
import {
  List,
  SidebarSimple,
  Bell,
} from '@phosphor-icons/react';
import type { OfficerSection } from '@/types/officer';
import { formatUnreadCount } from '@/lib/officerNotifications';

interface OfficerHeaderProps {
  activeSection: OfficerSection;
  onOpenMobileMenu: () => void;
  isCompact: boolean;
  onToggleCompact: () => void;
  unreadNotifsCount: number;
  /** Số thông báo "Cần xử lý ngay" chưa đọc. */
  urgentUnreadCount?: number;
  onOpenNotifications: () => void;
  breadcrumbs?: Array<{ label: string; onClick?: () => void }>;
}

export const SECTION_TITLES: Record<OfficerSection, { title: string; subtitle?: string }> = {
  shifts: { title: 'Lịch ca làm của tôi' },
  closures: { title: 'Lịch ngày nghỉ' },
  leaves: { title: 'Nghỉ phép của tôi' },
  'leave-statistics': { title: 'Thống kê nghỉ phép' },
  consultations: { title: 'Tham vấn chuyên môn' },
  dashboard: { title: 'Tổng quan' },
  'apps-all': { title: 'Tất cả hồ sơ' },
  'apps-pending': { title: 'Hồ sơ chờ tiền kiểm' },
  'apps-reviewing': { title: 'Hồ sơ đang kiểm tra' },
  'apps-need-revision': { title: 'Hồ sơ cần bổ sung' },
  'apps-resubmitted': { title: 'Hồ sơ đã gửi lại' },
  'apps-approved': { title: 'Hồ sơ có giấy tờ sẵn sàng' },
  'apps-received': { title: 'Hồ sơ đã tiếp nhận tại quầy' },
  'audit-log': { title: 'Lịch sử xử lý', subtitle: 'Các thao tác tiền kiểm bạn đã thực hiện trên hồ sơ.' },
  notifications: { title: 'Thông báo' },
  profile: { title: 'Hồ sơ cá nhân' },
};

export const OfficerHeader: React.FC<OfficerHeaderProps> = ({
  activeSection,
  onOpenMobileMenu,
  isCompact,
  onToggleCompact,
  unreadNotifsCount,
  urgentUnreadCount = 0,
  onOpenNotifications,
  breadcrumbs,
}) => {
  const currentMeta = SECTION_TITLES[activeSection] || SECTION_TITLES.dashboard;

  return (
    <header className="admin-topbar sticky top-0 z-30 flex min-h-[72px] items-center justify-between gap-4 border-b border-slate-200/90 bg-white/95 px-4 backdrop-blur-md sm:px-6">
      {/* Left controls & Breadcrumb */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {/* Mobile menu trigger */}
        <button
          type="button"
          className="grid size-10 place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden"
          onClick={onOpenMobileMenu}
          aria-label="Mở menu điều hướng cán bộ"
        >
          <List size={22} weight="bold" />
        </button>

        {/* Desktop compact sidebar toggle */}
        <button
          type="button"
          className="hidden lg:grid size-10 place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors"
          onClick={onToggleCompact}
          aria-label={isCompact ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
        >
          <SidebarSimple size={20} className={isCompact ? 'rotate-180' : ''} />
        </button>

        {/* Breadcrumb tương tự Manager */}
        <div className="flex items-center gap-2 min-w-0 pl-0.5 sm:pl-1">
          <span className="hidden sm:inline-flex items-center text-xs font-semibold text-slate-400">
            Cán bộ
          </span>
          <span className="hidden sm:inline text-slate-300 text-xs select-none">/</span>
          {breadcrumbs && breadcrumbs.length > 0 ? (
            <div className="flex items-center gap-2 min-w-0">
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={crumb.label}>
                  {idx > 0 && <span className="text-slate-300 text-xs select-none">/</span>}
                  {crumb.onClick ? (
                    <button
                      type="button"
                      onClick={crumb.onClick}
                      className="hover:text-red-800 hover:underline font-medium text-slate-600 text-xs sm:text-sm truncate"
                    >
                      {crumb.label}
                    </button>
                  ) : (
                    <span className="text-xs sm:text-sm font-bold text-slate-900 truncate max-w-[170px] sm:max-w-[280px] md:max-w-[360px]">
                      {crumb.label}
                    </span>
                  )}
                </React.Fragment>
              ))}
            </div>
          ) : (
            <span className="text-xs sm:text-sm font-bold text-slate-900 truncate max-w-[170px] sm:max-w-[280px] md:max-w-[360px]">
              {currentMeta.title}
            </span>
          )}
        </div>
      </div>

      {/* Right controls */}
      <HolidayHeaderNotice workspace="officer" />
      <div className="admin-topbar-actions ml-auto flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Chuông thông báo (FE-OFFICER-NOTIFY-1213): tô đỏ khi có chưa đọc, viền nhấp nháy khi còn việc "Cần xử lý ngay". */}
        <button
          type="button"
          onClick={onOpenNotifications}
          className={`relative grid size-10 place-items-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800 focus-visible:ring-offset-2 ${
            unreadNotifsCount > 0
              ? 'border-red-200 bg-red-50 text-red-800 hover:bg-red-100'
              : 'border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
          aria-label={
            unreadNotifsCount > 0
              ? `Thông báo, có ${unreadNotifsCount} thông báo mới${urgentUnreadCount > 0 ? `, ${urgentUnreadCount} cần xử lý ngay` : ''}`
              : 'Thông báo'
          }
          title={urgentUnreadCount > 0 ? `${urgentUnreadCount} thông báo cần xử lý ngay` : undefined}
        >
          {urgentUnreadCount > 0 && (
            <span className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-red-500/70 motion-safe:animate-pulse" aria-hidden="true" />
          )}
          <Bell size={20} weight={unreadNotifsCount > 0 ? 'fill' : 'regular'} aria-hidden="true" />
          {unreadNotifsCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white shadow ring-2 ring-white" aria-hidden="true">
              {formatUnreadCount(unreadNotifsCount)}
            </span>
          )}
        </button>

        <div className="h-6 w-px bg-slate-200 hidden sm:block mx-0.5" />

        <UserDropdown />
      </div>
    </header>
  );
};
