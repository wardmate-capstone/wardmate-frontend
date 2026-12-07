import type { ScheduleSlot } from '@/lib/api/workSchedules';
import { calendarDays, scheduleDay } from '@/lib/scheduleCalendar';
import { vietnamIso } from '@/lib/staffingValidation';
import { MAX_WEEKLY_MINUTES, MIN_DAILY_MINUTES, coveredWeeks, periodMinutes, weekMinutes } from '@/lib/scheduleHours';

// Lịch mặc định của cán bộ Một cửa (07/12/2026): Thứ Hai–Thứ Sáu, hai ca độc lập, nghỉ trưa 11:30–13:00 không tính giờ làm.
// Mỗi ca là một bản ghi riêng (shiftId riêng) để cán bộ xin nghỉ theo từng ca; tổng 8 giờ/ngày, 40 giờ/tuần.
// Không thay đổi khung tính hạn tiền kiểm (WF-05, 07:30–16:30 do BE tính): BE không đọc lịch ca khi tính hạn.
export const DEFAULT_SHIFTS = [
  { key: 'morning', label: 'Ca sáng', start: '07:30', end: '11:30' },
  { key: 'afternoon', label: 'Ca chiều', start: '13:00', end: '17:00' },
] as const;
export const DEFAULT_WORKDAYS_LABEL = 'Thứ Hai – Thứ Sáu';
export const DEFAULT_LUNCH_BREAK = { start: DEFAULT_SHIFTS[0].end, end: DEFAULT_SHIFTS[1].start } as const;
const shiftMinutes = (start: string, end: string) => (Number(end.slice(0, 2)) * 60 + Number(end.slice(3))) - (Number(start.slice(0, 2)) * 60 + Number(start.slice(3)));
export const DEFAULT_SHIFT_DETAILS = DEFAULT_SHIFTS.map(shift => ({ ...shift, minutes: shiftMinutes(shift.start, shift.end) }));
export const DEFAULT_DAILY_MINUTES = DEFAULT_SHIFT_DETAILS.reduce((sum, shift) => sum + shift.minutes, 0);
export const DEFAULT_WEEKLY_MINUTES = DEFAULT_DAILY_MINUTES * 5;
/** Dạng một dòng cho chỗ chỉ cần chữ (ví dụ giải thích cho cán bộ). */
export const defaultWorkingHours = `${DEFAULT_WORKDAYS_LABEL}: ${DEFAULT_SHIFTS.map(s => `${s.label.toLowerCase()} ${s.start}–${s.end}`).join(', ')} (${DEFAULT_DAILY_MINUTES / 60} giờ/ngày).`;

// Prepare real slots for the existing draft/publish API, never fabricate a published calendar.
export function defaultStaffSchedule(
  month: string, officerIds: string[], current: ScheduleSlot[],
  leaves: { officerId: string; startsAtUtc: string; endsAtUtc: string }[],
  closures: { closureDate: string }[],
  options: { now?: number; editedDays?: { officerId: string; day: string }[]; carry?: ScheduleSlot[] } = {},
): ScheduleSlot[] {
  const now = options.now ?? Date.now();
  const occupied = new Set(current.map(slot => `${slot.officerId}:${scheduleDay(slot.startsAt)}`));
  options.editedDays?.forEach(row => occupied.add(`${row.officerId}:${row.day}`));
  const closed = new Set(closures.map(row => row.closureDate));
  const result: ScheduleSlot[] = [];
  for (const day of calendarDays(month)) {
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    if (!weekday || weekday === 6 || closed.has(day)) continue;
    for (const officerId of new Set(officerIds)) {
      if (occupied.has(`${officerId}:${day}`)) continue;
      const daySlots: ScheduleSlot[] = [];
      for (const { start, end } of DEFAULT_SHIFTS) {
        const startsAt = vietnamIso(`${day}T${start}`), endsAt = vietnamIso(`${day}T${end}`);
        if (Date.parse(startsAt) <= now) continue;
        const overlaps = (from: string, to: string) => Date.parse(from) < Date.parse(endsAt) && Date.parse(to) > Date.parse(startsAt);
        // Ca mặc định giữ nguyên khung giờ, không cắt: ca trùng ca tháng bên cạnh hoặc nghỉ phép đã duyệt thì không tạo ca đó.
        if (options.carry?.some(slot => slot.officerId === officerId && overlaps(slot.startsAt, slot.endsAt))) continue;
        if (leaves.some(leave => leave.officerId === officerId && overlaps(leave.startsAtUtc, leave.endsAtUtc))) continue;
        daySlots.push({ shiftId: crypto.randomUUID(), officerId, startsAt, endsAt, shiftVersion: 0 });
      }
      // WF-WS-03: ngày có ca phải đủ 8 giờ. Thiếu ca sáng hoặc chiều (nghỉ phép, ca đã bắt đầu) thì để trống cả ngày (ngày nghỉ hợp lệ) thay vì tạo ngày bị BE từ chối.
      if (daySlots.reduce((sum, slot) => sum + periodMinutes(slot), 0) < MIN_DAILY_MINUTES) continue;
      // WF-WS-04: không tạo ngày làm tuần (Thứ Hai–Chủ nhật, gồm ca tháng bên cạnh) vượt 48 giờ; để trống cho Manager tự xếp.
      const existing = [...current, ...(options.carry ?? []), ...result].filter(slot => slot.officerId === officerId);
      if (daySlots.flatMap(coveredWeeks).some(week => weekMinutes([...existing, ...daySlots], week) > MAX_WEEKLY_MINUTES)) continue;
      result.push(...daySlots);
    }
  }
  if (current.length + result.length > 500) throw new Error('Lịch mặc định vượt giới hạn 500 ca/tháng của hệ thống. Chưa điền thêm ca; cần nhờ bộ phận kỹ thuật nâng giới hạn trước khi áp dụng cho toàn bộ cán bộ.');
  return result;
}
