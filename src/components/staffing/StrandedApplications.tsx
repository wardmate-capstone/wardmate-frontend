import { useState } from "react";
import { ArrowUUpLeft, CaretDown, CheckCircle, UserSwitch, WarningCircle, X } from "@phosphor-icons/react";
import { Button, ErrorAlert, ProcedureName } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { ApplicationStatusBadge } from "@/components/workflow/ApplicationStatusBadge";
import { staffingApi, type StrandedApplication, type StrandedReleaseResult } from "@/lib/api/staffing";
import { staffingError, staffingErrorCode } from "@/lib/api/staffingError";
import { formatDateTime } from "@/lib/dateFormat";
import { PROCEDURE_NAME_MAX } from "@/lib/procedureName";
import { ActionForm, type useStaffQuery } from "./shared";

// BE nhận tối đa 50 hồ sơ mỗi lần gỡ (WF-ASSIGN-STRANDED-01)
const MAX_RELEASE = 50;

const reasonLabels: Record<string, string> = {
  NOT_IN_WARD: "Cán bộ đã chuyển khỏi phường",
  ACCOUNT_INACTIVE: "Tài khoản cán bộ đã bị khóa",
  WARD_MISMATCH: "Cán bộ không thuộc phường của hồ sơ",
  ROLE_MISMATCH: "Cán bộ không còn vai trò tiếp nhận",
  CATEGORY_MISMATCH: "Cán bộ không còn được phân lĩnh vực này",
  APPROVED_LEAVE: "Cán bộ đang nghỉ đã duyệt",
};
const skippedLabels: Record<string, string> = {
  NOT_FOUND: "Không tìm thấy hồ sơ",
  NOT_ASSIGNED: "Hồ sơ đã không còn cán bộ phụ trách",
  USE_TRANSFER: "Hồ sơ đã đủ giấy tờ, cần chuyển cho cán bộ khác",
  INVALID_STATUS: "Hồ sơ đã tiếp nhận hoặc kết thúc",
  OFFICER_AVAILABLE: "Cán bộ đã xử lý được trở lại, không gỡ",
};
// BE không gỡ hồ sơ đã đủ giấy tờ (USE_TRANSFER), chỉ chuyển cho cán bộ khác
const canRelease = (app: StrandedApplication) => app.status !== "DOCUMENTS_READY";
const codeOf = (app: StrandedApplication) =>
  app.applicationCode || `HS-${app.id.slice(0, 8).toUpperCase()}`;

/** ASSIGN-GAPS-1216: hồ sơ đang gắn cán bộ không còn xử lý được; Manager gỡ hàng loạt về hàng chờ. */
export function StrandedApplications({
  query,
  canWrite,
  onTransfer,
}: {
  query: ReturnType<typeof useStaffQuery<StrandedApplication[]>>;
  canWrite: boolean;
  onTransfer: (app: StrandedApplication) => void;
}) {
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  // Giữ bản chụp các hồ sơ đã gửi: sau khi gỡ, chúng không còn trong danh sách mà vẫn cần mã để báo kết quả
  const [releasing, setReleasing] = useState<StrandedApplication[]>();
  const [result, setResult] = useState<{ sent: StrandedApplication[]; data: StrandedReleaseResult }>();

  const rows = query.isError ? [] : (query.data ?? []);
  const releasable = rows.filter(canRelease);
  const selected = releasable.filter((app) => checked.has(app.id));
  const selectable = releasable.slice(0, MAX_RELEASE);
  const allSelected = selected.length > 0 && selected.length >= selectable.length;
  const toggle = (id: string) =>
    setChecked((current) => {
      const next = new Set(rows.filter((app) => current.has(app.id)).map((app) => app.id));
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const skipped = result?.data.items.filter((item) => !item.released) ?? [];

  return (
    <>
      {query.isError && (
        <ErrorAlert onRetry={() => void query.refetch()} retrying={query.isFetching}>
          {staffingErrorCode(query.error) === "dispatch.dependency_unavailable"
            ? staffingError(query.error)
            : `Chưa kiểm tra được hồ sơ bị kẹt. ${staffingError(query.error)}`}
        </ErrorAlert>
      )}

      {result && skipped.length > 0 && (
        <div role="status" aria-label="Kết quả gỡ hồ sơ" className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 font-semibold text-slate-900">
              {result.data.released > 0 && <CheckCircle size={18} weight="fill" className="text-green-600" aria-hidden />}
              Đã gỡ {result.data.released} hồ sơ, bỏ qua {skipped.length}
            </p>
            <button
              type="button"
              aria-label="Đóng kết quả"
              onClick={() => setResult(undefined)}
              className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
          <ul className="mt-1 divide-y divide-slate-100">
            {skipped.map((item) => {
              const sent = result.sent.find((app) => app.id === item.applicationId);
              // Lấy dòng mới nhất để chuyển đúng phiên bản phân công; đã chuyển xong thì không còn trong danh sách
              const current = rows.find((app) => app.id === item.applicationId);
              return (
                <li key={item.applicationId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-mono text-xs text-slate-500">
                      {sent ? codeOf(sent) : item.applicationId}
                    </span>
                    <span className="block text-slate-700">
                      {skippedLabels[item.skipped ?? ""] ?? "Chưa gỡ được hồ sơ này"}
                    </span>
                  </span>
                  {item.skipped === "USE_TRANSFER" && current && canWrite && (
                    <Button size="small" variant="outline" className="gap-1.5" onClick={() => onTransfer(current)}>
                      <UserSwitch size={15} weight="bold" aria-hidden />
                      Chuyển cán bộ
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {rows.length > 0 && (
        <section aria-label="Hồ sơ bị kẹt" className="overflow-hidden rounded-xl border border-amber-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-amber-50 px-4 py-3">
            <p className="flex items-center gap-2 text-sm font-semibold text-amber-900">
              <WarningCircle size={20} weight="fill" className="shrink-0 text-amber-500" aria-hidden />
              {rows.length} hồ sơ đang gắn cán bộ không còn xử lý được
            </p>
            <Button size="small" variant="outline" className="gap-1.5" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? "Thu gọn" : "Xem và xử lý"}
              <CaretDown size={14} weight="bold" className={open ? "rotate-180" : undefined} aria-hidden />
            </Button>
          </div>
          {open && (
            <>
              {canWrite && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-amber-200 px-4 py-2">
                  <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      className="size-4 shrink-0 accent-red-700"
                      checked={allSelected}
                      disabled={!selectable.length}
                      onChange={() => setChecked(new Set(allSelected ? [] : selectable.map((app) => app.id)))}
                    />
                    {releasable.length > MAX_RELEASE ? `Chọn ${MAX_RELEASE} hồ sơ đầu` : "Chọn tất cả"}
                  </label>
                  <Button size="small" className="gap-1.5" disabled={!selected.length} onClick={() => setReleasing(selected)}>
                    <ArrowUUpLeft size={15} weight="bold" aria-hidden />
                    Gỡ về hàng chờ{selected.length > 0 && ` (${selected.length})`}
                  </Button>
                </div>
              )}
              <div className="admin-table-wrap max-h-[28rem] overflow-y-auto border-t border-slate-100">
                <table className="mgr-stack min-w-[820px]">
                  <caption className="sr-only">Danh sách hồ sơ bị kẹt</caption>
                  <thead>
                    <tr>
                      {canWrite && <th scope="col"><span className="sr-only">Chọn</span></th>}
                      <th scope="col">Hồ sơ</th>
                      <th scope="col">Trạng thái</th>
                      <th scope="col">Cán bộ và lý do</th>
                      <th scope="col">Hạn tiền kiểm</th>
                      {canWrite && <th scope="col"><span className="sr-only">Thao tác</span></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((app) => (
                      <tr key={app.id} className="border-b border-slate-100 align-middle last:border-0">
                        {canWrite && (
                          <td data-label="">
                            <input
                              type="checkbox"
                              aria-label={`Chọn hồ sơ ${codeOf(app)}`}
                              className="size-4 accent-red-700"
                              checked={canRelease(app) && checked.has(app.id)}
                              disabled={!canRelease(app) || (!checked.has(app.id) && selected.length >= MAX_RELEASE)}
                              onChange={() => toggle(app.id)}
                            />
                          </td>
                        )}
                        <td className="max-w-md" data-label="">
                          <ProcedureName as="p" name={app.procedureTitle} max={PROCEDURE_NAME_MAX.compact} className="font-semibold text-slate-900" />
                          <p className="mt-0.5 font-mono text-xs text-slate-500">{codeOf(app)}</p>
                        </td>
                        <td className="whitespace-nowrap" data-label="Trạng thái">
                          <ApplicationStatusBadge status={app.status} />
                          {canWrite && !canRelease(app) && (
                            <p className="mt-1 text-xs text-slate-500">Chỉ chuyển được</p>
                          )}
                        </td>
                        <td data-label="Cán bộ và lý do">
                          <p className="font-medium text-slate-900 [overflow-wrap:anywhere]">
                            {app.officerName?.trim() || "Cán bộ chưa rõ tên"}
                          </p>
                          {app.reasons.map((reason) => (
                            <p key={reason} className="text-xs text-amber-800">
                              {reasonLabels[reason] ?? "Cán bộ không còn xử lý được hồ sơ"}
                            </p>
                          ))}
                        </td>
                        <td className="whitespace-nowrap" data-label="Hạn tiền kiểm">
                          {formatDateTime(app.dueAtUtc)}
                        </td>
                        {canWrite && (
                          <td className="mgr-stack-actions" data-label="">
                            <Button size="small" variant="outline" className="gap-1.5 whitespace-nowrap" onClick={() => onTransfer(app)}>
                              <UserSwitch size={15} weight="bold" aria-hidden />
                              Chuyển cán bộ
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {releasing && (
        <ActionForm
          title="Gỡ về hàng chờ"
          description={`${releasing.length} hồ sơ sẽ không còn cán bộ phụ trách để người khác nhận.`}
          onClose={() => setReleasing(undefined)}
          fields={[
            { name: "reason", label: "Lý do gỡ", type: "textarea", max: 500, placeholder: "Ví dụ: Cán bộ đã nghỉ việc." },
          ]}
          submitLabel="Gỡ hồ sơ"
          successMessage={false}
          validate={(v) => (v.reason.length < 5 ? "Lý do cần ít nhất 5 ký tự." : undefined)}
          // IAM lỗi thì BE chưa ghi gì: giữ lý do đã nhập để bấm gửi lại
          canRetry={(e) => staffingErrorCode(e) === "dispatch.dependency_unavailable"}
          describeError={(e) =>
            staffingErrorCode(e) === "dispatch.invalid_input"
              ? `Cần chọn 1–${MAX_RELEASE} hồ sơ và nhập lý do 5–500 ký tự.`
              : undefined
          }
          submit={async (v) => {
            const data = await staffingApi.releaseStranded(releasing.map((app) => app.id), v.reason);
            setResult({ sent: releasing, data });
            setChecked(new Set());
            if (data.released > 0) toast.success(`Đã gỡ ${data.released} hồ sơ về hàng chờ.`);
          }}
        />
      )}
    </>
  );
}
