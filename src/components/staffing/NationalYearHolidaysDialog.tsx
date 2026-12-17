import { useId, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowsClockwise, Info, WarningCircle } from '@phosphor-icons/react';
import { Badge, Button, ErrorAlert, Modal, formSelectClass, toast } from '@/components/ui';
import { calendarClosuresApi, type NationalYearOptions, type NationalYearPreview } from '@/lib/api/calendarClosures';
import { staffingError } from '@/lib/api/staffingError';
import { calendarDateText, calendarWeekdayText, vietnamToday } from '@/lib/calendarRules';
import { useAuthStore } from '@/stores/authStore';
import { cn } from '@/lib/utils';

type PreviewItem = NationalYearPreview['items'][number];
type ItemState = 'new' | 'existing' | 'past';
type Tab = ItemState | 'all';

/** Trạng thái một ngày trong bản xem trước, đúng thứ tự BE đếm: đã có (kể cả đã qua) → đã qua → sẽ thêm. */
const itemState = (item: PreviewItem): ItemState => item.alreadyExists ? 'existing' : item.isPast ? 'past' : 'new';

/**
 * Lỗi khi đồng bộ cả năm. 400: tiêu đề BE ghi rõ năm được phép; 403: mất quyền; lỗi mạng/5xx: BE có thể đã lưu.
 * `uncertain`: không chắc BE đã ghi hay chưa → đọc lại xem trước trước khi cho gửi lại.
 */
function describeSyncError(error: unknown): { message: string; uncertain: boolean } {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  const data = axios.isAxiosError(error) ? error.response?.data : undefined;
  if (status === 400 && data && typeof data === 'object' && typeof data.title === 'string' && data.title.trim()) return { message: data.title.trim(), uncertain: false };
  if (status === 403) return { message: 'Tài khoản không còn quyền quản lý lịch toàn quốc. Đăng nhập lại hoặc liên hệ quản trị viên hệ thống.', uncertain: false };
  if (axios.isAxiosError(error) && (status === undefined || status >= 500)) {
    return { message: 'Chưa nhận được kết quả từ máy chủ, lịch có thể đã được lưu. Hệ thống đã tải lại bản xem trước: kiểm tra số ngày còn cần thêm trước khi thử lại.', uncertain: true };
  }
  // Phản hồi thành công nhưng sai cấu trúc cũng có thể là đã lưu.
  if (!axios.isAxiosError(error)) return { message: `${staffingError(error)} Hệ thống đã tải lại bản xem trước để kiểm tra.`, uncertain: true };
  return { message: staffingError(error), uncertain: false };
}

/**
 * CALENDAR-YEARLY-1210 / FE-CALENDAR-YEARLY-UX-1213: IT Admin tạo lịch nghỉ lễ Việt Nam cả năm bằng bộ sinh ngày lễ của BE.
 * - GET .../national/yearly/preview: xem trước (không ghi), gọi lại mỗi khi đổi năm/tùy chọn (khóa truy vấn theo tùy chọn,
 *   yêu cầu cũ bị hủy qua AbortSignal nên không hiện kết quả của tùy chọn trước).
 * - POST .../national/yearly: chỉ gọi khi bấm Xác nhận. BE giữ nguyên ngày toàn quốc đang hiệu lực (kể cả ngày thêm tay),
 *   bỏ qua ngày đã qua; chỉ cho năm hiện tại hoặc năm sau; không cho bỏ chọn từng ngày.
 * - GET .../yearly?includeCancelled=true: chỉ để cảnh báo ngày từng bị hủy mà BE sẽ tạo lại (BE chỉ coi ngày đang hiệu lực là "đã có").
 */
export function NationalYearHolidaysDialog({ currentYear, onClose, onSaved }: { currentYear: number; onClose: () => void; onSaved: (year: number) => void }) {
  const user = useAuthStore(s => s.user);
  const client = useQueryClient();
  const ids = useId();
  // Từ tháng 10, ngày lễ năm hiện tại gần như đã qua: mặc định chọn năm sau.
  const [options, setOptions] = useState<NationalYearOptions>(() => ({ year: Number(vietnamToday().slice(5, 7)) >= 10 ? currentYear + 1 : currentYear, includeSubstituteDays: true, nationalDayAdjacentBefore: false }));
  const [tab, setTab] = useState<Tab>();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const submitLock = useRef(false);

  const preview = useQuery({
    queryKey: ['staffing', user?.id, 'national-year-preview', options],
    queryFn: ({ signal }) => calendarClosuresApi.previewNationalYear(options, signal),
    retry: false, refetchOnWindowFocus: false, staleTime: 0,
  });
  const yearly = useQuery({
    queryKey: ['staffing', user?.id, 'closures-yearly', options.year, 'with-cancelled'],
    queryFn: ({ signal }) => calendarClosuresApi.listByYear(options.year, true, signal),
    retry: false, refetchOnWindowFocus: false, staleTime: 0,
  });

  const data = preview.data?.year === options.year ? preview.data : undefined;
  // Ngày toàn quốc từng bị hủy và hiện không có bản ghi hiệu lực: BE sẽ tạo lại nếu ngày đó nằm trong mẫu và chưa qua.
  const cancelledDates = useMemo(() => {
    const items = yearly.data?.year === options.year ? yearly.data.items.filter(x => x.wardCode === null) : [];
    const active = new Set(items.filter(x => !x.cancelled).map(x => x.date));
    return new Set(items.filter(x => x.cancelled && !active.has(x.date)).map(x => x.date));
  }, [yearly.data, options.year]);
  const recreated = data?.items.filter(item => itemState(item) === 'new' && cancelledDates.has(item.date)) ?? [];

  const counts = { new: data?.newCount ?? 0, existing: data?.existingCount ?? 0, past: data?.pastCount ?? 0, all: data?.items.length ?? 0 };
  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'all', label: 'Tất cả' }, { id: 'new', label: 'Cần thêm' },
    { id: 'existing', label: 'Đã có' }, { id: 'past', label: 'Đã qua' },
  ];
  const activeTab = tab ?? (counts.new ? 'new' : 'all');
  const rows = data?.items.filter(item => activeTab === 'all' || itemState(item) === activeTab) ?? [];

  const ready = Boolean(data) && preview.isSuccess && !preview.isFetching && !preview.isError;
  const canSubmit = ready && counts.new > 0 && !submitting;
  const change = (next: Partial<NationalYearOptions>) => {
    if (submitting) return;
    setError('');
    setTab(undefined);
    setOptions(prev => ({ ...prev, ...next }));
  };

  const submit = async () => {
    if (submitLock.current || !canSubmit || !data) return;
    submitLock.current = true; setSubmitting(true); setError('');
    const submitted = options;
    const expected = data.newCount;
    try {
      const result = await calendarClosuresApi.syncNationalYear(submitted);
      await Promise.all(['staffing', 'workflow', 'analytics'].map(key => client.invalidateQueries({ queryKey: [key] })));
      toast.success(`Đã thêm ${result.addedCount} ngày lễ năm ${result.year}${result.cancelledShifts ? `; đã hủy ${result.cancelledShifts} ca` : ''}; ${result.rescheduledApplications} hồ sơ được cập nhật hạn tiền kiểm.`);
      // Lịch có thể đã đổi giữa lúc xem trước và lúc gửi: báo đúng theo kết quả BE.
      if (result.addedCount !== expected) {
        toast.warning(`Lịch đã thay đổi sau lúc xem trước: dự kiến thêm ${expected} ngày, thực tế thêm ${result.addedCount} ngày (bỏ qua ${result.skippedExistingCount} ngày đã có, ${result.skippedPastCount} ngày đã qua).`);
      }
      onSaved(result.year);
      onClose();
    } catch (e) {
      const { message, uncertain } = describeSyncError(e);
      setError(message);
      // Giữ nguyên cấu hình để thử lại; đọc lại dữ liệu để không thêm trùng khi BE có thể đã lưu.
      if (uncertain) await Promise.all([preview.refetch(), yearly.refetch(), client.invalidateQueries({ queryKey: ['staffing', user?.id, 'closures'] })]);
    } finally {
      submitLock.current = false; setSubmitting(false);
    }
  };

  const noNewHolidays = ready && counts.new === 0;

  return <Modal open title="Tạo lịch nghỉ lễ cả năm"
    className="inset-auto left-2 right-2 top-1/2 max-h-[calc(100dvh-1rem)] -translate-y-1/2 rounded-xl sm:max-h-[90dvh] sm:max-w-2xl"
    headerClassName="px-5 py-4 pr-16" bodyClassName="space-y-3 p-4 sm:p-5" footerClassName="items-center justify-between gap-2 px-5 py-3"
    onOpenChange={v => { if (!v && !submitting) onClose(); }}
    footer={<><p role="status" className="mr-auto text-sm text-slate-600">{noNewHolidays ? 'Không còn ngày lễ cần thêm' : preview.isFetching ? 'Đang tải bản xem trước…' : ''}</p>
      <div className="ml-auto flex flex-wrap justify-end gap-2">
        <Button variant="outline" size="small" disabled={submitting} onClick={onClose}>Hủy</Button>
        <Button size="small" loading={submitting} disabled={!canSubmit} onClick={() => void submit()}>Xác nhận thêm</Button>
      </div>
    </>}>
    <fieldset aria-label="Thiết lập lịch nghỉ lễ" disabled={submitting} className="grid min-w-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 gap-y-2">
      <div className="grid min-w-0 content-end gap-1">
        <label htmlFor={ids + "-year"} className="text-sm font-semibold text-slate-800">Năm áp dụng</label>
        <select id={ids + "-year"} className={formSelectClass} value={options.year} aria-describedby={ids + "-rules"} onChange={e => change({ year: Number(e.target.value) })}>
          {[currentYear, currentYear + 1].map(y => <option key={y} value={y}>Năm {y}</option>)}
        </select>
      </div>
      <div className="grid min-w-0 content-end gap-1">
        <label htmlFor={ids + "-adjacent"} className="text-sm font-semibold text-slate-800">Nghỉ liền kề Quốc khánh</label>
        <select id={ids + "-adjacent"} className={formSelectClass} value={options.nationalDayAdjacentBefore ? "before" : "after"} aria-describedby={ids + "-rules"} onChange={e => change({ nationalDayAdjacentBefore: e.target.value === "before" })}>
          <option value="after">03/09 · Sau 02/09</option><option value="before">01/09 · Trước 02/09</option>
        </select>
      </div>
      <div className="col-span-2 flex items-center justify-between gap-2">
        <label className="flex min-h-10 items-center gap-2 text-sm text-slate-800">
          <input type="checkbox" className="size-4 shrink-0 accent-red-700" checked={options.includeSubstituteDays} aria-describedby={ids + "-rules"} onChange={e => change({ includeSubstituteDays: e.target.checked })} />
          Nghỉ bù khi ngày lễ trùng cuối tuần
        </label>
        <details className="relative shrink-0">
          <summary aria-label="Quy tắc tạo lịch nghỉ lễ" title="Chọn năm hiện tại hoặc năm sau. Ngày đã có được giữ nguyên, ngày đã qua được bỏ qua." className="grid size-8 cursor-pointer list-none place-items-center rounded-md text-slate-600 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-red-800 [&::-webkit-details-marker]:hidden"><Info size={19} aria-hidden="true" /></summary>
          <p id={ids + "-rules"} className="absolute right-0 z-20 w-[min(17rem,75vw)] rounded-lg border border-slate-200 bg-white p-3 text-xs leading-5 text-slate-700 shadow-lg">Chọn năm hiện tại hoặc năm sau và ngày liền kề 02/09 theo thông báo của Chính phủ. Nghỉ bù vào ngày làm việc kế tiếp. Ngày đã có được giữ nguyên, ngày đã qua được bỏ qua. Khi thêm ngày lễ, hệ thống tính lại hạn tiền kiểm cho hồ sơ đang xử lý.</p>
        </details>
      </div>
    </fieldset>

    <section aria-label="Xem trước lịch nghỉ lễ" aria-busy={preview.isFetching} className="min-w-0 space-y-2">
      {preview.isPending ? <p role="status" className="flex items-center gap-2 text-sm text-slate-600"><ArrowsClockwise size={18} className="motion-safe:animate-spin" aria-hidden="true" />Đang tải ngày lễ năm {options.year}…</p>
        : preview.isError ? <ErrorAlert onRetry={() => void preview.refetch()}>{staffingError(preview.error)}</ErrorAlert>
        : data && <>
          {recreated.length > 0 && <p role="note" className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2 py-2 text-sm text-amber-950">
            <WarningCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{recreated.length} ngày từng bị hủy sẽ được thêm lại: {recreated.map(i => calendarDateText(i.date)).join(", ")}.</span>
          </p>}
          {yearly.isError && <p role="note" className="text-xs text-slate-600">Chưa kiểm tra được các ngày đã hủy của năm {options.year}.</p>}

          <div role="tablist" aria-label="Lọc bản xem trước" className="flex flex-wrap gap-x-1 border-b border-slate-200">
            {tabs.map((t, index) => <button key={t.id} type="button" role="tab" id={ids + "-tab-" + t.id} aria-selected={activeTab === t.id} aria-controls={ids + "-panel"} tabIndex={activeTab === t.id ? 0 : -1}
              onClick={() => setTab(t.id)}
              onKeyDown={event => {
                const positions: Record<string, number> = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 };
                if (!Object.hasOwn(positions, event.key)) return;
                event.preventDefault();
                const next = tabs[positions[event.key]].id;
                setTab(next);
                document.getElementById(ids + "-tab-" + next)?.focus();
              }}
              className={cn("-mb-px inline-flex items-center gap-1 border-b-2 px-2 py-2 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-red-800 sm:px-3 sm:text-sm",
                activeTab === t.id ? "border-red-700 text-red-800" : "border-transparent text-slate-600 hover:text-slate-900")}>
              {t.label}<span className={cn("rounded-full px-1.5 text-xs tabular-nums", activeTab === t.id ? "bg-red-50 text-red-800" : "bg-slate-100 text-slate-600")}>{counts[t.id]}</span>
            </button>)}
          </div>
          <div id={`${ids}-panel`} role="tabpanel" aria-labelledby={`${ids}-tab-${activeTab}`} tabIndex={0} className="rounded-lg border border-slate-200 focus-visible:ring-2 focus-visible:ring-red-800">
            {rows.length === 0 ? <p className="px-4 py-4 text-center text-sm text-slate-500">
              {activeTab === 'new' && !noNewHolidays ? 'Không có ngày cần thêm.' : 'Không có ngày nào trong mục này.'}
            </p> : <table className="w-full text-xs sm:text-sm">
              <caption className="sr-only">Ngày lễ năm {data.year}</caption>
              <thead className="bg-slate-50 text-xs text-slate-600"><tr>
                <th scope="col" className="px-2 py-2 text-left font-semibold sm:px-3">Ngày nghỉ</th>
                <th scope="col" className="px-2 py-2 text-left font-semibold sm:px-3">Thứ</th>
                <th scope="col" className="px-3 py-2 text-left font-semibold">Tên ngày lễ</th>
                <th scope="col" className="px-2 py-2 text-right sm:px-3 font-semibold whitespace-nowrap">Trạng thái</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">{rows.map(item => {
                const state = itemState(item);
                const renamed = state === 'existing' && item.existingReason && item.existingReason.trim() !== item.reason.trim();
                const wasCancelled = state === 'new' && cancelledDates.has(item.date);
                return <tr key={item.date} className={state === 'new' ? '' : 'text-slate-500'}>
                  <td className="whitespace-nowrap px-3 py-2 align-top tabular-nums"><time dateTime={item.date} className={state === 'new' ? 'font-semibold text-slate-900' : ''}>{calendarDateText(item.date)}</time></td>
                  <td className="px-2 py-2 align-top text-slate-600 sm:px-3">{calendarWeekdayText(item.date)}</td>
                  <td className="px-2 py-2 align-top [overflow-wrap:anywhere] sm:px-3">
                    <span className={state === 'new' ? 'text-slate-900' : ''}>{item.reason}</span>
                    {item.isSubstitute && !item.reason.toLocaleLowerCase('vi').startsWith('nghỉ bù') && <span className="block text-xs text-slate-500">Nghỉ bù</span>}
                    {renamed && <span className="mt-0.5 block text-xs text-slate-500">Đang lưu với tên: {item.existingReason}</span>}
                    {wasCancelled && <span className="mt-0.5 block text-xs font-medium text-amber-800">Từng bị hủy, sẽ được thêm lại</span>}
                  </td>
                  <td className="px-3 py-2 text-right align-top">{state === 'new'
                    ? <Badge variant={wasCancelled ? 'warning' : 'success'} className="whitespace-nowrap px-2 py-0.5 text-xs font-medium">Sẽ thêm</Badge>
                    : <span className="text-xs font-medium text-slate-500">{state === 'existing' ? 'Đã có' : 'Đã qua'}</span>}</td>
                </tr>;
              })}</tbody>
            </table>}
          </div>
        </>}
      {error && <ErrorAlert>{error}</ErrorAlert>}
    </section>
  </Modal>;
}
