import { addCalendarDays } from './calendarRules';
import { scheduleDay } from './scheduleCalendar';

/**
 * WF-WS-09 (BE WORK-HOURS-CLAIM-1216): theo giờ Việt Nam, tuần Thứ Hai–Chủ nhật.
 * - Ngày được thêm/sửa ca: tổng giờ làm mỗi ngày lịch <= 8 giờ; ca qua đêm được chia theo từng ngày.
 * - Tổng thời lượng ca hoạt động giao với mỗi tuần <= 48 giờ (tính cả ca thuộc tháng bên cạnh).
 * Tính bằng phút nguyên để tránh lỗi làm tròn. BE vẫn là nơi kiểm tra cuối cùng.
 */
export const MAX_DAILY_MINUTES = 8 * 60;
export const MAX_WEEKLY_MINUTES = 48 * 60;

type Period = { startsAt: string; endsAt: string };

const dayStartMs = (day: string) => Date.parse(`${day}T00:00:00+07:00`);

export function periodMinutes(period: Period): number {
  const ms = Date.parse(period.endsAt) - Date.parse(period.startsAt);
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms / 60000) : 0;
}

/** Thời lượng một dòng giờ "HH:mm" (có thể kết thúc ngày hôm sau); 0 khi giờ chưa hợp lệ. */
export function clockMinutes(start: string, end: string, nextDay: boolean): number {
  const parse = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5)) : NaN;
  const value = parse(end) + (nextDay ? 1440 : 0) - parse(start);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Thứ Hai của tuần chứa ngày (yyyy-MM-dd). */
export function weekStartOf(day: string): string {
  const offset = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addCalendarDays(day, -offset);
}

/** Các tuần (Thứ Hai) mà ca giao vào, kể cả ca qua đêm Chủ nhật sang tuần sau. */
export function coveredWeeks(period: Period): string[] {
  const first = weekStartOf(scheduleDay(period.startsAt));
  const last = weekStartOf(scheduleDay(new Date(Math.max(Date.parse(period.startsAt), Date.parse(period.endsAt) - 1)).toISOString()));
  const weeks = [first];
  while (weeks.at(-1)! < last) weeks.push(addCalendarDays(weeks.at(-1)!, 7));
  return weeks;
}

/** Tổng phút của các ca trong `days` ngày kể từ `first` (chỉ phần giao nhau, giống BE). */
function minutesWithin(periods: Period[], first: string, days: number): number {
  const from = dayStartMs(first), to = dayStartMs(addCalendarDays(first, days));
  return periods.reduce((sum, p) => {
    const start = Math.max(Date.parse(p.startsAt), from), end = Math.min(Date.parse(p.endsAt), to);
    return end > start ? sum + Math.round((end - start) / 60000) : sum;
  }, 0);
}

export const weekMinutes = (periods: Period[], weekStart: string) => minutesWithin(periods, weekStart, 7);
export const dayMinutes = (periods: Period[], day: string) => minutesWithin(periods, day, 1);

/** Ngày đầu tiên mà các ca (cùng ngày bắt đầu) làm tổng giờ vượt 8 giờ. */
export function overHoursDay(periods: Period[]): string | undefined {
  const days = periods.flatMap(p => [scheduleDay(p.startsAt), scheduleDay(new Date(Date.parse(p.endsAt) - 1).toISOString())]);
  return [...new Set(days)].sort().find(day => dayMinutes(periods, day) > MAX_DAILY_MINUTES);
}

export function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60), minutes = total % 60;
  if (!hours) return `${minutes} phút`;
  return minutes ? `${hours} giờ ${minutes} phút` : `${hours} giờ`;
}
