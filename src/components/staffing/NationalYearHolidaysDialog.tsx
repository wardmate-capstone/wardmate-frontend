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
  const [tab, setTab] = useState<Tab>('new');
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
    { id: 'new', label: 'Cần thêm' }, { id: 'existing', label: 'Đã có' },
    ...(counts.past ? [{ id: 'past' as const, label: 'Đã qua' }] : []), { id: 'all', label: 'Tất cả' },
  ];
  const activeTab = tabs.some(t => t.id === tab) ? tab : 'new';
  const rows = data?.items.filter(item => activeTab === 'all' || itemState(item) === activeTab) ?? [];

  const ready = Boolean(data) && preview.isSuccess && !preview.isFetching && !preview.isError;
  const canSubmit = ready && counts.new > 0 && !submitting;
  const change = (next: Partial<NationalYearOptions>) => {
    if (submitting) return;
    setError('');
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
      toast.success(`Đã thêm ${result.addedCount} ngày lễ năm ${result.year}; ${result.rescheduledApplications} hồ sơ được cập nhật hạn tiền kiểm.`);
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

  const footerText = !data ? (preview.isError ? 'Chưa có bản xem trước hợp lệ.' : 'Đang lấy bản xem trước…')
    : preview.isFetching ? 'Đang cập nhật bản xem trước…'
    : counts.new ? <>Sẽ thêm <strong className="text-slate-900">{counts.new} ngày lễ</strong> vào lịch toàn quốc năm {data.year}.</>
    : `Năm ${data.year} không còn ngày lễ cần thêm.`;

  return <Modal open title="Tạo lịch nghỉ lễ cả năm"
    description="Thêm ngày lễ theo quy định của Việt Nam vào lịch toàn quốc. Ngày đã có được giữ nguyên, ngày đã qua được bỏ qua."
    className="sm:max-h-[92dvh] sm:max-w-[980px] lg:h-[min(780px,92dvh)]"
    headerClassName="px-5 py-4 pr-16 sm:px-6" bodyClassName="p-0 lg:overflow-hidden" footerClassName="items-center justify-between gap-3 px-5 py-3 sm:px-6"
    onOpenChange={v => { if (!v && !submitting) onClose(); }}
    footer={<>
      <p className="hidden min-w-0 flex-1 text-sm text-slate-600 sm:block" aria-live="polite">{footerText}</p>
      <div className="flex w-full shrink-0 justify-end gap-2 sm:w-auto">
        <Button variant="outline" size="small" disabled={submitting} onClick={onClose}>Hủy</Button>
        <Button size="small" loading={submitting} disabled={!canSubmit} onClick={() => void submit()}>
          {counts.new && data ? `Xác nhận thêm ${counts.new} ngày` : 'Xác nhận thêm'}
        </Button>
      </div>
    </>}>
    <div className="grid min-h-0 lg:h-full lg:grid-cols-[300px_minmax(0,1fr)]">
      {/* Khu vực A — Thiết lập */}
      <section aria-labelledby={`${ids}-settings`} className="space-y-4 border-b border-slate-200 bg-slate-50/60 p-5 sm:px-6 lg:overflow-y-auto lg:border-b-0 lg:border-r">
        <h3 id={`${ids}-settings`} className="text-sm font-bold uppercase tracking-wide text-slate-500">Thiết lập</h3>
        <fieldset disabled={submitting} className="grid min-w-0 gap-4">
          <div className="grid gap-1.5">
            <label htmlFor={`${ids}-year`} className="text-sm font-semibold text-slate-800">Năm áp dụng</label>
            <select id={`${ids}-year`} className={formSelectClass} value={options.year} aria-describedby={`${ids}-year-hint`} onChange={e => change({ year: Number(e.target.value) })}>
              {[currentYear, currentYear + 1].map(y => <option key={y} value={y}>Năm {y}</option>)}
            </select>
            <p id={`${ids}-year-hint`} className="text-xs leading-5 text-slate-500">Hệ thống chỉ cho tạo lịch cho năm hiện tại hoặc năm sau.</p>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={`${ids}-adjacent`} className="text-sm font-semibold text-slate-800">Nghỉ liền kề Quốc khánh</label>
            <select id={`${ids}-adjacent`} className={formSelectClass} value={options.nationalDayAdjacentBefore ? 'before' : 'after'} aria-describedby={`${ids}-adjacent-hint`} onChange={e => change({ nationalDayAdjacentBefore: e.target.value === 'before' })}>
              <option value="after">03/09 (sau ngày 02/09)</option><option value="before">01/09 (trước ngày 02/09)</option>
            </select>
            <p id={`${ids}-adjacent-hint`} className="text-xs leading-5 text-slate-500">Ngoài ngày 02/09 được nghỉ thêm một ngày liền kề. Chọn theo thông báo của Chính phủ năm đó.</p>
          </div>
          <div className="grid gap-1.5">
            <label className="flex items-start gap-2.5 text-sm font-semibold text-slate-800">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-red-700" checked={options.includeSubstituteDays} aria-describedby={`${ids}-substitute-hint`} onChange={e => change({ includeSubstituteDays: e.target.checked })} />
              Nghỉ bù khi ngày lễ trùng Thứ Bảy, Chủ nhật
            </label>
            <p id={`${ids}-substitute-hint`} className="pl-6 text-xs leading-5 text-slate-500">Ngày lễ rơi vào cuối tuần được nghỉ bù vào ngày làm việc kế tiếp.</p>
          </div>
        </fieldset>
        <p className="flex gap-2 rounded-lg border border-slate-200 bg-white p-3 text-xs leading-5 text-slate-600">
          <Info size={16} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
          Ngày lễ được trừ khi tính hạn tiền kiểm; hồ sơ đang xử lý sẽ được cập nhật hạn sau khi thêm. Có thể hủy từng ngày sắp tới trên trang lịch.
        </p>
      </section>

      {/* Khu vực B — Xem trước */}
      <section aria-labelledby={`${ids}-preview`} aria-busy={preview.isFetching} className="flex min-h-0 min-w-0 flex-col gap-4 p-5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={`${ids}-preview`} className="text-sm font-bold uppercase tracking-wide text-slate-500">Xem trước năm {options.year}</h3>
          {preview.isFetching && data && <span role="status" className="flex items-center gap-1.5 text-xs text-slate-500"><ArrowsClockwise size={14} className="motion-safe:animate-spin" aria-hidden="true" />Đang cập nhật…</span>}
        </div>

        {preview.isPending ? <p role="status" className="flex items-center gap-2 text-sm text-slate-600"><ArrowsClockwise size={18} className="motion-safe:animate-spin" aria-hidden="true" />Đang lấy danh sách ngày lễ năm {options.year}…</p>
          : preview.isError ? <ErrorAlert onRetry={() => void preview.refetch()}>{staffingError(preview.error)}</ErrorAlert>
          : data && <>
            <dl className="grid grid-cols-3 gap-2 sm:gap-3" aria-live="polite">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5"><dt className="text-xs font-semibold text-emerald-800">Sẽ thêm mới</dt><dd className="text-2xl font-bold tabular-nums text-emerald-800">{counts.new}</dd></div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"><dt className="text-xs font-semibold text-slate-600">Đã có</dt><dd className="text-2xl font-bold tabular-nums text-slate-700">{counts.existing}</dd></div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"><dt className="text-xs font-semibold text-slate-600">Đã qua (bỏ qua)</dt><dd className="text-2xl font-bold tabular-nums text-slate-700">{counts.past}</dd></div>
            </dl>
            <p className="sr-only" aria-live="polite">{counts.new ? `${counts.new} ngày sẽ thêm` : 'Không có ngày cần thêm'}</p>

            {recreated.length > 0 && <p role="note" className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
              <WarningCircle size={18} className="mt-0.5 shrink-0 text-amber-700" weight="fill" aria-hidden="true" />
              <span>{recreated.length} ngày từng bị hủy sẽ được thêm lại: {recreated.map(i => calendarDateText(i.date)).join(', ')}. Hệ thống tạo lịch theo mẫu và không giữ trạng thái hủy trước đó; nếu không muốn nghỉ những ngày này, hãy hủy lại sau khi thêm.</span>
            </p>}
            {yearly.isError && <p role="note" className="text-xs text-slate-500">Chưa kiểm tra được các ngày đã hủy trước đó của năm {options.year}.</p>}

            <div role="tablist" aria-label="Lọc bản xem trước" className="flex flex-wrap gap-1 border-b border-slate-200">
              {tabs.map(t => <button key={t.id} type="button" role="tab" id={`${ids}-tab-${t.id}`} aria-selected={activeTab === t.id} aria-controls={`${ids}-panel`}
                onClick={() => setTab(t.id)}
                className={cn('-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800',
                  activeTab === t.id ? 'border-red-700 text-red-800' : 'border-transparent text-slate-500 hover:text-slate-800')}>
                {t.label}<span className={cn('rounded-full px-1.5 text-xs tabular-nums', activeTab === t.id ? 'bg-red-50 text-red-800' : 'bg-slate-100 text-slate-600')}>{counts[t.id]}</span>
              </button>)}
            </div>

            <div id={`${ids}-panel`} role="tabpanel" aria-labelledby={`${ids}-tab-${activeTab}`} className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-slate-200">
              {rows.length === 0 ? <p className="px-4 py-8 text-center text-sm text-slate-500">
                {activeTab === 'new' ? `Không có ngày cần thêm cho năm ${data.year}: các ngày lễ đã có hoặc đã qua.` : 'Không có ngày nào trong mục này.'}
              </p> : <table className="w-full text-sm">
                <caption className="sr-only">Ngày lễ năm {data.year}</caption>
                <thead className="sticky top-0 z-10 bg-slate-50 text-xs text-slate-500"><tr>
                  <th scope="col" className="w-36 px-3 py-2 text-left font-semibold">Ngày</th>
                  <th scope="col" className="px-3 py-2 text-left font-semibold">Tên ngày lễ</th>
                  <th scope="col" className="hidden w-28 px-3 py-2 text-left font-semibold sm:table-cell">Loại</th>
                  <th scope="col" className="w-28 px-3 py-2 text-right font-semibold">Trạng thái</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">{rows.map(item => {
                  const state = itemState(item);
                  const renamed = state === 'existing' && item.existingReason && item.existingReason.trim() !== item.reason.trim();
                  const wasCancelled = state === 'new' && cancelledDates.has(item.date);
                  const kind = item.isSubstitute ? <Badge variant="warning" className="px-2 py-0.5 text-xs font-medium">Nghỉ bù</Badge> : <Badge variant="info" className="px-2 py-0.5 text-xs font-medium">Ngày lễ</Badge>;
                  return <tr key={item.date} className={state === 'new' ? '' : 'text-slate-500'}>
                    <td className="whitespace-nowrap px-3 py-2 align-top tabular-nums"><time dateTime={item.date} className={state === 'new' ? 'font-semibold text-slate-900' : ''}>{calendarDateText(item.date)}</time><span className="block text-xs text-slate-500">{calendarWeekdayText(item.date)}</span></td>
                    <td className="px-3 py-2 align-top">
                      <span className={state === 'new' ? 'text-slate-900' : ''}>{item.reason}</span>
                      <span className="mt-1 block sm:hidden">{kind}</span>
                      {renamed && <span className="mt-0.5 block text-xs text-slate-500">Đang lưu với tên: {item.existingReason}</span>}
                      {wasCancelled && <span className="mt-0.5 block text-xs font-medium text-amber-800">Từng bị hủy, sẽ được thêm lại</span>}
                    </td>
                    <td className="hidden px-3 py-2 align-top sm:table-cell">{kind}</td>
                    <td className="px-3 py-2 text-right align-top">{state === 'new'
                      ? <Badge variant={wasCancelled ? 'warning' : 'success'} className="px-2 py-0.5 text-xs font-medium">Sẽ thêm</Badge>
                      : <span className="text-xs font-medium text-slate-500">{state === 'existing' ? 'Đã có' : 'Đã qua'}</span>}</td>
                  </tr>;
                })}</tbody>
              </table>}
            </div>
          </>}
        {error && <ErrorAlert>{error}</ErrorAlert>}
      </section>
    </div>
  </Modal>;
}
