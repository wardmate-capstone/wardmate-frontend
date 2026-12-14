import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarStar, X } from '@phosphor-icons/react';
import { Button } from '@/components/ui';
import { holidayNotificationUrl } from '@/lib/api/notifications';
import { calendarClosuresApi } from '@/lib/api/calendarClosures';
import { calendarDateText, vietnamToday } from '@/lib/calendarRules';
import { useAuthStore } from '@/stores/authStore';

// HOLIDAY-QUOTA-1211: thông báo ngày nghỉ lễ khi MANAGER / FRONT_DESK_OFFICER vào workspace lần đầu trong phiên.
// GET /api/v1/staffing/closures/today?notifyInApp=true — BE tự chống gửi trùng In-App (1 lần/ngày/tài khoản) và trả no-store.
// FE không tự tạo thông báo; notificationQueued=false chỉ nghĩa là đã gửi trước đó, không phải "không phải ngày lễ".

const storageKey = (kind: 'ack' | 'shown', userId: string, day: string) => `wm-holiday-${kind}:${userId}:${day}`;
const readFlag = (key: string) => { try { return sessionStorage.getItem(key) === '1'; } catch { return false; } };
const writeFlag = (key: string) => { try { sessionStorage.setItem(key, '1'); } catch { /* Trình duyệt chặn sessionStorage: chỉ ẩn trong lần hiển thị này. */ } };

/** Dùng ở NotificationToastSubscriber để không bật thêm toast trùng khi banner ngày lễ đã hiện trong phiên. */
export const holidayNoticeShown = (userId: string | undefined) => Boolean(userId) && readFlag(storageKey('shown', userId!, vietnamToday()));

export function HolidayLoginNotice({ workspace }: { workspace: 'manager' | 'officer' }) {
  const user = useAuthStore(s => s.user);
  const navigate = useNavigate();
  const today = vietnamToday();
  const eligible = Boolean(user && (user.roles.includes('MANAGER') || user.roles.includes('FRONT_DESK_OFFICER')) && user.permissions.includes('workflow.staffing.read'));
  const [ack, setAck] = useState(() => Boolean(user) && readFlag(storageKey('ack', user!.id, today)));
  // Khóa ngoài nhánh 'staffing' để thao tác lịch/nghỉ (invalidate 'staffing') không gọi lại API kèm notifyInApp.
  // Cache bị xóa khi đổi tài khoản (QueryProvider), nên đăng nhập lại/F5 sẽ gọi mới; trong phiên chỉ gọi một lần mỗi ngày.
  const query = useQuery({
    queryKey: ['holiday-notice', user?.id, today],
    queryFn: ({ signal }) => calendarClosuresApi.today(signal),
    enabled: eligible && !ack,
    staleTime: Infinity, gcTime: Infinity, retry: false,
    refetchOnMount: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const data = query.data;
  const visible = Boolean(user && eligible && !ack && data?.isHoliday);
  useEffect(() => { if (visible && user) writeFlag(storageKey('shown', user.id, today)); }, [visible, user, today]);
  if (!user || !visible || !data) return null;
  const dismiss = () => { writeFlag(storageKey('ack', user.id, today)); setAck(true); };
  const closures = data.closures.filter(c => !c.cancelled);
  return <section aria-live="polite" aria-labelledby="holiday-notice-title" className="mb-5 flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 shadow-xs sm:p-5">
    <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-800"><CalendarStar size={22} weight="fill" /></span>
    <div className="min-w-0 flex-1 space-y-2">
      <h2 id="holiday-notice-title" className="text-base font-semibold">Thông báo ngày nghỉ lễ hôm nay · {calendarDateText(data.date)}</h2>
      {data.message && <p className="text-sm leading-6">{data.message}</p>}
      {closures.length > 0 && <ul className="space-y-1 text-sm">{closures.map(c => <li key={c.id} className="flex flex-wrap gap-x-2"><span className="font-medium">{c.wardCode === null ? 'Toàn quốc' : c.wardName || 'Phường'}:</span><span className="[overflow-wrap:anywhere]">{c.reason}</span></li>)}</ul>}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button size="small" onClick={dismiss}>Đã hiểu</Button>
        <Button size="small" variant="outline" onClick={() => navigate(holidayNotificationUrl(workspace, data.date))}>{workspace === 'manager' ? 'Xem lịch ngày nghỉ' : 'Xem lịch ca làm'}</Button>
      </div>
    </div>
    <button type="button" onClick={dismiss} aria-label="Đóng thông báo ngày nghỉ lễ" className="grid size-8 shrink-0 place-items-center rounded-lg text-amber-800 hover:bg-amber-100"><X size={16} aria-hidden="true" /></button>
  </section>;
}
