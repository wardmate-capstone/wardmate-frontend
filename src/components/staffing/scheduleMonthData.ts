import { workScheduleApi, type ScheduleSlot } from '@/lib/api/workSchedules';
import { staffingApi } from '@/lib/api/staffing';
import { addCalendarDays } from '@/lib/calendarRules';
import { calendarDays } from '@/lib/scheduleCalendar';
import { weekStartOf } from '@/lib/scheduleHours';
import { vietnamIso } from '@/lib/staffingValidation';

export type MonthData = Awaited<ReturnType<typeof workScheduleApi.month>> & { carry?: ScheduleSlot[] };

const nextDate = (day: string) => new Date(Date.parse(day + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);

/**
 * Đọc lịch tháng (yyyy-MM-01) kèm ca của các tuần giao với tháng ở tháng bên cạnh (`carry`).
 * WF-WS-04: cần đủ các tuần Thứ Hai–Chủ nhật để tính 48 giờ/tuần như BE.
 * Ca bên cạnh chỉ dùng để đối chiếu, không bao giờ gửi lại trong bản nháp tháng.
 */
export async function loadMonthData(month: string, signal?: AbortSignal): Promise<MonthData> {
  const start = vietnamIso(month + 'T00:00');
  const lastDay = calendarDays(month).at(-1)!;
  const nextMonth = nextDate(lastDay);
  const end = vietnamIso(nextMonth + 'T00:00');
  const fetchFrom = vietnamIso(weekStartOf(month) + 'T00:00');
  const weekEnd = addCalendarDays(weekStartOf(lastDay), 7);
  const fetchTo = vietnamIso((weekEnd > nextDate(nextMonth) ? weekEnd : nextDate(nextMonth)) + 'T00:00');
  const [data, shifts] = await Promise.all([workScheduleApi.month(month, signal), staffingApi.shifts(fetchFrom, fetchTo, signal)]);
  const carry = shifts.filter(s => !s.cancelledAtUtc && (Date.parse(s.startsAtUtc) < Date.parse(start) || Date.parse(s.startsAtUtc) >= Date.parse(end))).map(s => {
    if (s.version === undefined) throw new Error('Lịch tháng bên cạnh chưa tải đủ. Vui lòng bấm Lấy lịch mới.');
    return { shiftId: s.id, officerId: s.officerId, startsAt: s.startsAtUtc, endsAt: s.endsAtUtc, shiftVersion: s.version };
  });
  return { ...data, carry };
}
