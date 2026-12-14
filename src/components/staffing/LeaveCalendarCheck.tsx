import { ErrorAlert } from '@/components/ui';
import { calendarClosuresApi, type CalendarClosure } from '@/lib/api/calendarClosures';
import { calendarDateText } from '@/lib/calendarRules';
import { scheduleDay } from '@/lib/scheduleCalendar';
import { useStaffQuery } from './shared';

const firstClosure = (rows: CalendarClosure[], through: string) =>
  rows.find(row => !row.cancelled && row.date <= through);

// A shift ending at local midnight does not touch the new day.
export const lastShiftDay = (endsAt: string) => scheduleDay(new Date(Date.parse(endsAt) - 1).toISOString());

export const leaveClosureMessage = (closure: CalendarClosure) =>
  `Ngày ${calendarDateText(closure.date)} là ngày nghỉ theo lịch đã công bố. Vui lòng chọn thời gian khác.`;

export function useLeaveCalendar(from: string, to: string, enabled = true) {
  const query = useStaffQuery(['leave-calendar', from, to], signal => calendarClosuresApi.list(from, to, signal), enabled);
  const ready = enabled && query.isSuccess && query.fetchStatus === 'idle';
  const closureThrough = (through = to) => firstClosure(query.data ?? [], through);
  const verify = async (through = to) => {
    if (!ready || closureThrough(through)) return false;
    const current = await query.refetch({ cancelRefetch: false });
    return current.isSuccess && !firstClosure(current.data, through);
  };
  return {
    ready, closureThrough, verify,
    loading: enabled && query.isFetching,
    unavailable: enabled && (query.isError || query.isPaused),
    retry: () => { void query.refetch(); },
  };
}

export function LeaveCalendarNotice({ calendar, closure, id }: {
  calendar: ReturnType<typeof useLeaveCalendar>;
  closure?: CalendarClosure;
  id?: string;
}) {
  if (calendar.loading) return <p role="status" className="text-sm text-slate-600">Đang kiểm tra lịch nghỉ…</p>;
  if (calendar.unavailable) return <ErrorAlert onRetry={calendar.retry}>Chưa kiểm tra được lịch nghỉ. Vui lòng thử lại.</ErrorAlert>;
  return closure ? <p id={id} role="alert" className="text-sm text-red-800">{leaveClosureMessage(closure)}</p> : null;
}
