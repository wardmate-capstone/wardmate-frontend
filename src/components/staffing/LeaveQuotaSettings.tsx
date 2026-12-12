import { useId, useState } from 'react';
import { Info, Warning } from '@phosphor-icons/react';
import { Badge, Button, EmptyState, ErrorAlert, Modal, Pagination, RefreshButton, SearchInput, Skeleton, TableSkeleton } from '@/components/ui';
import { formatDays, leaveQuotasApi, quotaIssues, type LeaveQuotaPolicy, type OfficerQuotaBalance } from '@/lib/api/leaveQuotas';
import { staffingError } from '@/lib/api/staffingError';
import { formatDateTime } from '@/lib/dateFormat';
import { matchesSearch } from '@/lib/utils';
import { OperationError, fieldClass, useStaffAccess, useStaffOperation, useStaffQuery } from './shared';
import { MyLeaveQuotaCard, quotaTone, quotaYears, vietnamPeriodNow, type QuotaTone } from './LeaveQuotaPanels';

// HOLIDAY-QUOTA-1211: cấu hình hạn mức ngày nghỉ 2 cấp. IT Admin đặt mức trần năm (toàn hệ thống);
// Manager đặt hạn mức phường không vượt mức trần. Hạn mức hiệu lực = min(phường, toàn hệ thống) do BE tính.
const daysText = (value: number) => `${formatDays(value)} ngày`;
type QuotaValues = { monthly: number; yearly: number };

/** Hai ô số ngày (bước 0,5). Validation trùng quy tắc BE; `ceiling` = trần IT Admin khi Manager nhập. */
function QuotaForm({ initial, ceiling, disabled, busy, submitLabel, onSubmit }: {
  initial?: QuotaValues; ceiling?: QuotaValues; disabled: boolean; busy: boolean; submitLabel: string; onSubmit: (values: QuotaValues) => void;
}) {
  const id = useId();
  const [monthly, setMonthly] = useState(initial ? String(initial.monthly) : '');
  const [yearly, setYearly] = useState(initial ? String(initial.yearly) : '');
  const [touched, setTouched] = useState(false);
  const toNumber = (value: string) => value.trim() === '' ? NaN : Number(value.replace(',', '.'));
  const values = { monthly: toNumber(monthly), yearly: toNumber(yearly) };
  const issues = quotaIssues(values.monthly, values.yearly, ceiling);
  const invalid = Boolean(issues.monthly || issues.yearly);
  const unchanged = Boolean(initial && initial.monthly === values.monthly && initial.yearly === values.yearly);
  const field = (key: 'monthly' | 'yearly', label: string, hint: string, value: string, set: (v: string) => void, max: number) => <label className="staff-field">
    {label}
    <input type="number" inputMode="decimal" min={0} max={max} step={0.5} className={fieldClass} value={value} disabled={disabled || busy}
      onChange={e => set(e.target.value)} onBlur={() => setTouched(true)} aria-invalid={touched && Boolean(issues[key])} aria-describedby={`${id}-${key}-hint${touched && issues[key] ? ` ${id}-${key}-error` : ''}`} />
    <span id={`${id}-${key}-hint`} className="text-xs font-normal text-slate-500">{hint}</span>
    {touched && issues[key] && <span id={`${id}-${key}-error`} role="alert" className="text-xs font-medium text-red-700">{issues[key]}</span>}
  </label>;
  return <form noValidate className="space-y-4" onSubmit={e => { e.preventDefault(); setTouched(true); if (!invalid && !disabled && !busy) onSubmit(values); }}>
    <div className="grid gap-4 sm:grid-cols-2">
      {field('monthly', 'Số ngày nghỉ tối đa mỗi tháng', `Từ 0 đến 31, bước 0,5${ceiling ? `; không quá ${daysText(ceiling.monthly)}` : ''}.`, monthly, setMonthly, 31)}
      {field('yearly', 'Số ngày nghỉ tối đa mỗi năm', `Từ 0 đến 366, bước 0,5${ceiling ? `; không quá ${daysText(ceiling.yearly)}` : ''}.`, yearly, setYearly, 366)}
    </div>
    <Button type="submit" disabled={disabled || busy || unchanged || (touched && invalid)}>{busy ? 'Đang lưu…' : submitLabel}</Button>
  </form>;
}

function PolicyMeta({ policy }: { policy: LeaveQuotaPolicy }) {
  return <p className="text-xs text-slate-500">Cập nhật {formatDateTime(policy.updatedAtUtc)}{policy.updatedByName ? ` bởi ${policy.updatedByName}` : ''}.</p>;
}

function YearSelect({ year, onChange, disabled }: { year: number; onChange: (year: number) => void; disabled?: boolean }) {
  const { year: current } = vietnamPeriodNow();
  const options = [...new Set([...quotaYears(year), current + 2])].sort((a, b) => a - b);
  return <label className="staff-field w-32">Năm áp dụng<select className={fieldClass} value={year} disabled={disabled} onChange={e => onChange(Number(e.target.value))}>{options.map(y => <option key={y} value={y}>{y}</option>)}</select></label>;
}

/** IT Admin: GET/PUT /api/v1/staffing/leave-quotas/global. */
export function GlobalLeaveQuotaView() {
  const { can } = useStaffAccess();
  const allowed = can('workflow.calendar.manage');
  const [year, setYear] = useState(vietnamPeriodNow().year);
  const [pending, setPending] = useState<QuotaValues | null>(null);
  const query = useStaffQuery(['leave-quota', 'global', year], signal => leaveQuotasApi.global({ year }, signal), allowed);
  const operation = useStaffOperation();
  if (!allowed) return <p role="alert">Bạn không có quyền cấu hình hạn mức nghỉ phép toàn hệ thống.</p>;
  const current = query.data;
  const decreased = Boolean(current && pending && (pending.monthly < current.maxMonthlyDays || pending.yearly < current.maxYearlyDays));
  const changeYear = (value: number) => { operation.reset(); setPending(null); setYear(value); };
  return <section className="admin-card min-w-0 space-y-5 p-4 sm:p-6" aria-labelledby="global-quota-heading">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl space-y-1"><h2 id="global-quota-heading" className="text-lg font-bold">Hạn mức nghỉ phép toàn hệ thống</h2>
        <p className="text-sm text-slate-600">Đây là <strong>mức trần</strong> theo năm. Quản lý phường chỉ được đặt hạn mức của phường bằng hoặc thấp hơn mức này; hạn mức áp dụng cho cán bộ là mức thấp hơn giữa hạn mức phường và mức trần.</p></div>
      <div className="flex flex-wrap items-end gap-2"><YearSelect year={year} onChange={changeYear} disabled={operation.busy} /><RefreshButton label="Làm mới hạn mức" loading={query.isFetching} onClick={() => { operation.reset(); void query.refetch(); }} /></div>
    </div>
    {query.isPending ? <div aria-busy="true" aria-label="Đang tải hạn mức" className="space-y-3"><Skeleton className="h-20 rounded-xl" /><Skeleton className="h-28 rounded-xl" /></div>
      : query.isError ? <ErrorAlert onRetry={() => void query.refetch()}>{staffingError(query.error)}</ErrorAlert>
      : <>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold text-slate-900">Năm {year}</h3>{current ? <Badge variant="success">Đã thiết lập</Badge> : <Badge variant="warning">Chưa thiết lập</Badge>}</div>
          {current ? <><dl className="mt-3 grid gap-3 sm:grid-cols-2"><div><dt className="text-xs text-slate-500">Tối đa mỗi tháng</dt><dd className="text-xl font-bold tabular-nums">{daysText(current.maxMonthlyDays)}</dd></div><div><dt className="text-xs text-slate-500">Tối đa mỗi năm</dt><dd className="text-xl font-bold tabular-nums">{daysText(current.maxYearlyDays)}</dd></div></dl><div className="mt-2"><PolicyMeta policy={current} /></div></>
            : <p className="mt-2 text-sm text-slate-600">Năm {year} chưa có mức trần. Khi chưa thiết lập, quản lý phường chưa thể đặt hạn mức cho phường trong năm này.</p>}
        </div>
        <div className="space-y-2"><h3 className="font-semibold text-slate-900">{current ? 'Cập nhật hạn mức' : 'Thiết lập hạn mức'}</h3>
          <QuotaForm key={`${year}:${current?.updatedAtUtc ?? 'none'}`} initial={current ? { monthly: current.maxMonthlyDays, yearly: current.maxYearlyDays } : undefined}
            disabled={operation.review || query.isFetching} busy={operation.busy} submitLabel={current ? 'Lưu thay đổi' : 'Thiết lập hạn mức'} onSubmit={setPending} />
        </div>
        <OperationError operation={operation} />
      </>}
    {pending && <Modal open title={`Lưu hạn mức nghỉ phép năm ${year}?`} description="Mức trần áp dụng cho toàn bộ phường trong năm đã chọn." onOpenChange={v => !v && !operation.busy && setPending(null)}
      footer={<><Button variant="outline" disabled={operation.busy} onClick={() => setPending(null)}>Quay lại</Button><Button disabled={operation.busy || operation.review} onClick={() => void operation.run(() => leaveQuotasApi.saveGlobal({ year, maxMonthlyDays: pending.monthly, maxYearlyDays: pending.yearly }), () => setPending(null))}>{operation.busy ? 'Đang lưu…' : 'Xác nhận lưu'}</Button></>}>
      <div className="space-y-3 text-sm">
        <dl className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
          <div><dt className="text-slate-500">Tối đa mỗi tháng</dt><dd className="font-semibold tabular-nums">{current ? `${daysText(current.maxMonthlyDays)} → ` : ''}{daysText(pending.monthly)}</dd></div>
          <div><dt className="text-slate-500">Tối đa mỗi năm</dt><dd className="font-semibold tabular-nums">{current ? `${daysText(current.maxYearlyDays)} → ` : ''}{daysText(pending.yearly)}</dd></div>
        </dl>
        {decreased && <p role="alert" className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950"><Warning size={18} className="mt-0.5 shrink-0" aria-hidden="true" />Bạn đang giảm mức trần. Phường nào đã đặt hạn mức cao hơn sẽ tự áp dụng mức trần mới; cán bộ có thể còn ít ngày nghỉ hơn hoặc bị từ chối đơn mới. Đơn đã duyệt không bị thay đổi.</p>}
        <OperationError operation={operation} />
      </div>
    </Modal>}
  </section>;
}

function worstTone(a: QuotaTone, b: QuotaTone): QuotaTone {
  const rank = { danger: 3, warning: 2, success: 1, neutral: 0 };
  return rank[a.variant] >= rank[b.variant] ? a : b;
}

function PolicyCard({ title, hint, monthly, yearly, empty, tone, meta }: { title: string; hint: string; monthly?: number | null; yearly?: number | null; empty: string; tone: 'slate' | 'blue' | 'red'; meta?: LeaveQuotaPolicy | null }) {
  const set = monthly != null && yearly != null ? { monthly, yearly } : null;
  const border = { slate: 'border-slate-200', blue: 'border-blue-200 bg-blue-50/40', red: 'border-red-200 bg-red-50/40' }[tone];
  return <article className={`min-w-0 space-y-2 rounded-xl border p-4 ${border}`}>
    <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
    <p className="text-xs text-slate-500">{hint}</p>
    {set ? <dl className="grid grid-cols-2 gap-2"><div><dt className="text-xs text-slate-500">Mỗi tháng</dt><dd className="text-lg font-bold tabular-nums">{daysText(set.monthly)}</dd></div><div><dt className="text-xs text-slate-500">Mỗi năm</dt><dd className="text-lg font-bold tabular-nums">{daysText(set.yearly)}</dd></div></dl>
      : <p className="text-sm font-medium text-slate-700">{empty}</p>}
    {meta && <PolicyMeta policy={meta} />}
  </article>;
}

const PAGE_SIZE = 10;

/** Manager: GET/PUT /api/v1/staffing/leave-quotas/ward + bảng theo dõi hạn mức từng cán bộ. */
export function WardLeaveQuotaView() {
  const { can } = useStaffAccess();
  const now = vietnamPeriodNow();
  const [year, setYear] = useState(now.year);
  const [month, setMonth] = useState(now.month);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const canManage = can('workflow.staffing.manage');
  const query = useStaffQuery(['leave-quota', 'ward', year, month], signal => leaveQuotasApi.ward({ year, month }, signal), canManage);
  const operation = useStaffOperation();
  if (!canManage) return <p role="alert">Bạn không có quyền xem hạn mức nghỉ phép của phường.</p>;
  const data = query.data;
  const global = data?.globalPolicy ?? null, ward = data?.wardPolicy ?? null;
  const officers = (data?.officers ?? []).filter(o => matchesSearch(search, o.fullName));
  const pageCount = Math.max(1, Math.ceil(officers.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = officers.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const exhausted = (data?.officers ?? []).filter(o => worstTone(quotaTone(o.maxMonthlyDays, o.monthlyRemainingDays), quotaTone(o.maxYearlyDays, o.yearlyRemainingDays)).variant === 'danger').length;
  const changePeriod = (next: { year?: number; month?: number }) => { operation.reset(); setPage(1); if (next.year) setYear(next.year); if (next.month) setMonth(next.month); };
  const num = (value: number | null) => value === null ? '—' : formatDays(value);
  const columns = ['Cán bộ', 'Hạn mức tháng', 'Đã duyệt', 'Đang chờ', 'Còn lại', 'Hạn mức năm', 'Đã duyệt', 'Đang chờ', 'Còn lại', 'Trạng thái'];
  const row = (o: OfficerQuotaBalance) => {
    const tone = worstTone(quotaTone(o.maxMonthlyDays, o.monthlyRemainingDays), quotaTone(o.maxYearlyDays, o.yearlyRemainingDays));
    return <tr key={o.officerId} className={`border-t border-slate-100 ${tone.variant === 'danger' ? 'bg-red-50/50' : tone.variant === 'warning' ? 'bg-amber-50/50' : ''}`}>
      <th scope="row" className="px-3 py-2.5 text-left font-semibold text-slate-900"><span className="break-words">{o.fullName?.trim() || 'Cán bộ chưa cập nhật tên'}</span></th>
      <td className="px-3 py-2.5 text-right tabular-nums">{num(o.maxMonthlyDays)}</td>
      <td className="px-3 py-2.5 text-right tabular-nums text-blue-800">{formatDays(o.monthlyApprovedDays)}</td>
      <td className="px-3 py-2.5 text-right tabular-nums text-amber-800">{formatDays(o.monthlyPendingDays)}</td>
      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{num(o.monthlyRemainingDays)}</td>
      <td className="border-l border-slate-100 px-3 py-2.5 text-right tabular-nums">{num(o.maxYearlyDays)}</td>
      <td className="px-3 py-2.5 text-right tabular-nums text-blue-800">{formatDays(o.yearlyApprovedDays)}</td>
      <td className="px-3 py-2.5 text-right tabular-nums text-amber-800">{formatDays(o.yearlyPendingDays)}</td>
      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{num(o.yearlyRemainingDays)}</td>
      <td className="px-3 py-2.5"><Badge variant={tone.variant}>{tone.label}</Badge></td>
    </tr>;
  };
  return <div className="space-y-5">
    <div className="staff-filter"><div className="staff-filter-fields">
      <label>Tháng<select className={fieldClass} value={month} onChange={e => changePeriod({ month: Number(e.target.value) })}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>Tháng {i + 1}</option>)}</select></label>
      <label>Năm<select className={fieldClass} value={year} onChange={e => changePeriod({ year: Number(e.target.value) })}>{quotaYears(year).map(y => <option key={y} value={y}>{y}</option>)}</select></label>
      <RefreshButton label="Làm mới hạn mức" loading={query.isFetching} onClick={() => { operation.reset(); void query.refetch(); }} />
    </div><p className="staff-hint">Hạn mức đặt theo năm. Tháng chỉ dùng để xem số ngày nghỉ của cán bộ trong tháng đó.</p></div>

    {query.isPending ? <div aria-busy="true" aria-label="Đang tải hạn mức" className="grid gap-4 md:grid-cols-3"><Skeleton className="h-36 rounded-xl" /><Skeleton className="h-36 rounded-xl" /><Skeleton className="h-36 rounded-xl" /></div>
      : query.isError ? <ErrorAlert onRetry={() => void query.refetch()}>{staffingError(query.error)}</ErrorAlert>
      : data && <>
        <section aria-label={`Hạn mức nghỉ phép năm ${year}`} className="grid gap-4 md:grid-cols-3">
          <PolicyCard title="Hạn mức toàn hệ thống" hint="Mức trần do IT Admin quy định; chỉ xem." tone="slate" monthly={global?.maxMonthlyDays} yearly={global?.maxYearlyDays} meta={global} empty="IT Admin chưa thiết lập" />
          <PolicyCard title="Hạn mức cấp phường" hint="Do quản lý phường đặt, không vượt mức trần." tone="blue" monthly={ward?.maxMonthlyDays} yearly={ward?.maxYearlyDays} meta={ward} empty="Phường chưa thiết lập" />
          <PolicyCard title="Hạn mức hiệu lực" hint="Áp dụng cho cán bộ: mức thấp hơn giữa phường và toàn hệ thống." tone="red" monthly={data.effectiveMonthlyDays} yearly={data.effectiveYearlyDays} empty="Chưa áp dụng hạn mức" />
        </section>

        <section aria-labelledby="ward-quota-form" className="admin-card space-y-3 p-4 sm:p-5">
          <h3 id="ward-quota-form" className="font-semibold text-slate-900">{ward ? `Cập nhật hạn mức phường năm ${year}` : `Thiết lập hạn mức phường năm ${year}`}</h3>
          {!global ? <p role="alert" className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><Info size={18} className="mt-0.5 shrink-0" aria-hidden="true" />IT Admin chưa thiết lập hạn mức nghỉ phép cho năm này. Vui lòng liên hệ quản trị viên hệ thống.</p>
            : <QuotaForm key={`${year}:${ward?.updatedAtUtc ?? 'none'}:${global.updatedAtUtc}`} initial={ward ? { monthly: ward.maxMonthlyDays, yearly: ward.maxYearlyDays } : undefined}
              ceiling={{ monthly: global.maxMonthlyDays, yearly: global.maxYearlyDays }} disabled={operation.review || query.isFetching} busy={operation.busy}
              submitLabel={ward ? 'Lưu hạn mức phường' : 'Thiết lập hạn mức phường'}
              onSubmit={values => void operation.run(() => leaveQuotasApi.saveWard({ year, monthlyDays: values.monthly, yearlyDays: values.yearly }))} />}
          {ward && global && (ward.maxMonthlyDays > global.maxMonthlyDays || ward.maxYearlyDays > global.maxYearlyDays) && <p className="text-sm text-amber-900">Hạn mức phường đang cao hơn mức trần mới của IT Admin nên hệ thống áp dụng mức trần.</p>}
          <OperationError operation={operation} />
        </section>

        <section aria-labelledby="ward-quota-officers" className="admin-card min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
            <div><h3 id="ward-quota-officers" className="font-bold">Theo dõi hạn mức cán bộ · tháng {month}/{year}</h3>
              <p className="text-xs text-slate-500">{data.officers.length} cán bộ{exhausted ? ` · ${exhausted} cán bộ đã hết hạn mức` : ''}. Số ngày theo ca thực tế (0,5 ngày khi nghỉ 1 trong 2 ca).</p></div>
            <SearchInput containerClassName="w-full sm:w-72" placeholder="Tìm theo tên cán bộ" aria-label="Tìm theo tên cán bộ" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} onClear={() => { setSearch(''); setPage(1); }} />
          </div>
          {query.isFetching && !visible.length ? <TableSkeleton columns={columns.length} rows={4} />
            : !officers.length ? <EmptyState title={search ? 'Không tìm thấy cán bộ phù hợp.' : 'Phường chưa có cán bộ Một cửa để theo dõi.'} description={search ? 'Thử từ khóa khác hoặc xóa ô tìm kiếm.' : undefined} />
            : <div className="overflow-x-auto" role="region" aria-label="Bảng hạn mức nghỉ phép theo cán bộ, cuộn ngang trên màn hình nhỏ" tabIndex={0}>
              <table className={`w-full min-w-[60rem] text-sm transition-opacity ${query.isFetching ? 'opacity-60' : ''}`}>
                <caption className="sr-only">Hạn mức nghỉ phép theo cán bộ tháng {month}/{year}</caption>
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr><th scope="col" rowSpan={2} className="px-3 py-2 text-left font-semibold">{columns[0]}</th><th scope="colgroup" colSpan={4} className="px-3 py-1.5 text-center font-semibold">Tháng {month}/{year}</th><th scope="colgroup" colSpan={4} className="border-l border-slate-200 px-3 py-1.5 text-center font-semibold">Năm {year}</th><th scope="col" rowSpan={2} className="px-3 py-2 text-left font-semibold">{columns[9]}</th></tr>
                  <tr>{columns.slice(1, 9).map((label, i) => <th key={i} scope="col" className={`px-3 py-1.5 text-right font-semibold ${i === 4 ? 'border-l border-slate-200' : ''}`}>{label}</th>)}</tr>
                </thead>
                <tbody>{visible.map(row)}</tbody>
              </table>
            </div>}
          {officers.length > PAGE_SIZE && <div className="border-t border-slate-100 px-4 py-3"><Pagination page={currentPage} total={officers.length} pageSize={PAGE_SIZE} onPageChange={setPage} unit="cán bộ" label="Phân trang bảng hạn mức cán bộ" /></div>}
        </section>
      </>}
    <MyLeaveQuotaCard />
  </div>;
}
