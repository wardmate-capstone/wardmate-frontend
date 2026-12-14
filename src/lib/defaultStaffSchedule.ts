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
