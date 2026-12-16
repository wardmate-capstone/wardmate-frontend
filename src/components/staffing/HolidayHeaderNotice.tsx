import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarStar, CaretDown } from '@phosphor-icons/react';
import { Button } from '@/components/ui';
import { holidayNotificationUrl } from '@/lib/api/notifications';
import { calendarClosuresApi } from '@/lib/api/calendarClosures';
import { calendarDateText, vietnamToday } from '@/lib/calendarRules';
import { useAuthStore } from '@/stores/authStore';

// HOLIDAY-QUOTA-1211: thông báo ngày nghỉ lễ khi MANAGER / FRONT_DESK_OFFICER vào workspace lần đầu trong phiên.
// GET /api/v1/staffing/closures/today?notifyInApp=true — BE tự chống gửi trùng In-App (1 lần/ngày/tài khoản) và trả no-store.
// FE không tự tạo thông báo; notificationQueued=false chỉ nghĩa là đã gửi trước đó, không phải "không phải ngày lễ".

const shownKey = (userId: string, day: string) => `wm-holiday-shown:${userId}:${day}`;
const readFlag = (key: string) => { try { return sessionStorage.getItem(key) === '1'; } catch { return false; } };
const writeFlag = (key: string) => { try { sessionStorage.setItem(key, '1'); } catch { /* Trình duyệt chặn sessionStorage: chỉ có thể hiện thêm một toast trùng. */ } };

/** Dùng ở NotificationToastSubscriber để không bật thêm toast trùng khi nhãn ngày lễ đã hiện trong phiên. */
export const holidayNoticeShown = (userId: string | undefined) => Boolean(userId) && readFlag(shownKey(userId!, vietnamToday()));

/** Nhãn ngày lễ trên thanh đầu trang: không chiếm chỗ nội dung, hiện suốt ngày lễ; bấm để xem chi tiết. */
export function HolidayHeaderNotice({ workspace }: { workspace: 'manager' | 'officer' }) {
  const user = useAuthStore(s => s.user);
  const navigate = useNavigate();
  const today = vietnamToday();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const eligible = Boolean(user && (user.roles.includes('MANAGER') || user.roles.includes('FRONT_DESK_OFFICER')) && user.permissions.includes('workflow.staffing.read'));
  // Khóa ngoài nhánh 'staffing' để thao tác lịch/nghỉ (invalidate 'staffing') không gọi lại API kèm notifyInApp.
  // Cache bị xóa khi đổi tài khoản (QueryProvider), nên đăng nhập lại/F5 sẽ gọi mới; trong phiên chỉ gọi một lần mỗi ngày.
  const query = useQuery({
    queryKey: ['holiday-notice', user?.id, today],
    queryFn: ({ signal }) => calendarClosuresApi.today(signal),
    enabled: eligible,
    staleTime: Infinity, gcTime: Infinity, retry: false,
    refetchOnMount: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const data = query.data;
  const visible = Boolean(user && eligible && data?.isHoliday);
  useEffect(() => { if (visible && user) writeFlag(shownKey(user.id, today)); }, [visible, user, today]);
  // Đóng khung chi tiết khi bấm ra ngoài hoặc nhấn Escape.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); } };
    const onMouseDown = (e: MouseEvent) => { if (!containerRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => { document.removeEventListener('keydown', onKeyDown); document.removeEventListener('mousedown', onMouseDown); };
  }, [open]);
  if (!visible || !data) return null;
  const closures = data.closures.filter(c => !c.cancelled);
  const reason = closures.map(c => c.reason).join(', ');
  return <div ref={containerRef} className="relative ml-auto shrink-0 [&+*]:ml-0">
    <button ref={buttonRef} type="button" aria-expanded={open} aria-controls="holiday-notice" aria-label={`Hôm nay nghỉ lễ${reason ? `: ${reason}` : ''}. Xem chi tiết`} onClick={() => setOpen(v => !v)}
      className="flex h-10 items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800 focus-visible:ring-offset-2 md:px-3">
      <CalendarStar size={18} weight="fill" className="shrink-0 text-amber-700" aria-hidden="true" />
      <span className="hidden md:inline">Hôm nay nghỉ lễ</span>
      {reason && <span className="hidden max-w-56 truncate font-normal xl:inline">· {reason}</span>}
      <CaretDown size={12} weight="bold" className={`hidden shrink-0 transition-transform md:block ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
    {open && <section id="holiday-notice" aria-labelledby="holiday-notice-title" className="fixed inset-x-4 top-[76px] z-40 rounded-xl border border-slate-200 bg-white p-4 text-slate-700 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80">
      <h2 id="holiday-notice-title" className="text-sm font-semibold text-slate-950">Ngày nghỉ lễ hôm nay · {calendarDateText(data.date)}</h2>
      {closures.length > 0
        ? <ul className="mt-2 max-h-60 space-y-1.5 overflow-y-auto text-sm leading-6">{closures.map(c => <li key={c.id} className="[overflow-wrap:anywhere]"><span className="font-medium text-slate-900">{c.wardCode === null ? 'Toàn quốc' : c.wardName || 'Phường'}:</span> {c.reason}</li>)}</ul>
        : data.message && <p className="mt-2 text-sm leading-6">{data.message}</p>}
      <Button size="small" variant="outline" className="mt-3 w-full" onClick={() => { setOpen(false); navigate(holidayNotificationUrl(workspace)); }}>Xem lịch ngày nghỉ</Button>
    </section>}
  </div>;
}
