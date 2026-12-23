import { useState, useMemo, useEffect } from "react";
import axios from "axios";
import { personName } from "@/lib/personName";
import { ActionMenu, EmptyState, ProcedureName, Button, ErrorAlert, Modal, RefreshButton, SearchInput, Select } from "@/components/ui";
import { ApplicationStatusBadge } from "@/components/workflow/ApplicationStatusBadge";
import { staffingApi, type DispatchApplication, type StrandedApplication } from "@/lib/api/staffing";
import { getAllManagerOfficers } from "@/lib/api";
import { officerBlockers, staffingError, staffingErrorCode } from "@/lib/api/staffingError";
import {
  ActionForm,
  dateText,
  Pager,
  QueryState,
  searchStaffName,
  ShiftCheckTestNotice,
  useStaffAccess,
  useStaffQuery,
} from "./shared";
import { StrandedApplications } from "./StrandedApplications";
import { ConsultationPanel } from "./ConsultationsView";
import { ReleaseApplicationModal } from "@/components/workflow/AssignmentModals";
import { useManagerReleaseMutation } from "@/hooks/useWorkflow";
import { workflowApi, type ApplicationSummaryDto } from "@/lib/api/workflow";
import { formatDateTime } from "@/lib/dateFormat";
import { useClientPagination } from "@/hooks/useClientPagination";
import { toast } from "@/components/ui/Toast";
import { PROCEDURE_NAME_MAX } from '@/lib/procedureName';
import {
  User,
  UserSwitch,
  UserPlus,
  UserMinus,
  ClockCounterClockwise,
  ChatCircleText,
  WarningCircle,
  ArrowsClockwise,
  X,
} from "@phosphor-icons/react";

// Tên tiếng Việt cho mã hành động trong lịch sử phân công
const historyActions: Record<string, string> = {
  CLAIM: "Cán bộ tự nhận xử lý",
  RELEASE: "Trả hồ sơ về hàng đợi",
  ASSIGN: "Phân công cán bộ",
  TRANSFER: "Chuyển cán bộ phụ trách",
};
const blockers = officerBlockers;

export function AssignDialog({
  application,
  onClose,
  leave = false,
}: {
  application: Pick<
    DispatchApplication,
    "id" | "applicationCode" | "assignedOfficerId" | "assignmentVersion"
  >;
  onClose: () => void;
  leave?: boolean;
}) {
  const candidates = useStaffQuery(["candidates", application.id], (signal) =>
    staffingApi.candidates(application.id, signal),
  );
  const ready =
    !candidates.isFetching && !candidates.isError && !!candidates.data;
  const list = candidates.data?.items ?? [];
  const shiftCheckSkipped = Boolean(candidates.data?.shiftCheckSkipped);
  const noneEligible =
    ready && list.length > 0 && !list.some((c) => c.eligible);
  // Chia cán bộ thành 3 nhóm: chọn được → đang phụ trách → chưa đủ điều kiện.
  // Tên ở dòng chính, số hồ sơ / lý do ở dòng phụ để dễ đọc thay vì nối một dòng dài.
  const groupOf = (c: (typeof list)[number]) =>
    !c.eligible ? 2 : c.officerId === application.assignedOfficerId ? 1 : 0;
  const groupLabels = [
    "Có thể nhận hồ sơ",
    "Đang phụ trách",
    "Chưa đủ điều kiện",
  ];
  const officerOptions = [...list]
    .sort(
      (a, b) =>
        groupOf(a) - groupOf(b) ||
        a.activeApplicationCount - b.activeApplicationCount,
    )
    .map((c) => {
      const g = groupOf(c);
      const load = c.activeApplicationCount
        ? `Đang xử lý ${c.activeApplicationCount} hồ sơ`
        : "Chưa xử lý hồ sơ nào";
      return {
        value: c.officerId,
        label: c.fullName || "Cán bộ chưa cập nhật tên",
        description:
          g === 2
            ? c.blockingReasons.map((r) => blockers[r] || r).join(" · ") ||
              "Chưa đủ điều kiện"
            : g === 1
              ? `Cán bộ hiện tại của hồ sơ · ${load}`
              : load,
        group: groupLabels[g],
        disabled: g !== 0,
      };
    });
  return (
    <ActionForm
      title={
        application.assignedOfficerId
          ? "Chuyển cán bộ phụ trách"
          : "Phân công cán bộ"
      }
      description={`Hồ sơ ${application.applicationCode || application.id}. ${shiftCheckSkipped ? 'Hệ thống kiểm tra điều kiện của cán bộ khi lưu (đang bỏ qua ca trực).' : 'Hệ thống sẽ kiểm tra ca trực và điều kiện của cán bộ khi lưu.'}`}
      onClose={onClose}
      fields={[
        {
          name: "officerId",
          label: "Cán bộ nhận hồ sơ",
          type: "listbox",
          placeholder: "Chọn cán bộ",
          options: ready ? officerOptions : [],
        },
        // BE đã bỏ reasonCode (loại phân công): chỉ cần cán bộ nhận và lý do (BE lưu tối đa 500 ký tự)
        {
          name: "reason",
          label: leave
            ? "Lý do chuyển do cán bộ nghỉ phép"
            : "Lý do phân công",
          type: "textarea",
          max: 500,
          placeholder: leave
            ? "Ví dụ: Cán bộ phụ trách nghỉ phép từ 12/11 đến 15/11."
            : "Ví dụ: Cân bằng khối lượng công việc giữa các cán bộ.",
        },
      ]}
      // Không còn cán bộ nào chọn được thì khóa nút lưu, tránh bấm rồi mới báo lỗi
      submitDisabled={noneEligible}
      validate={(v) =>
        candidates.isFetching ||
        candidates.isError ||
        !list.some(
          (c) =>
            c.officerId === v.officerId &&
            c.eligible &&
            c.officerId !== application.assignedOfficerId,
        )
          ? "Vui lòng tải lại và chọn cán bộ đủ điều kiện."
          : undefined
      }
      submit={(v) =>
        staffingApi.assign(application.id, {
          officerId: v.officerId,
          expectedAssignmentVersion: application.assignmentVersion,
          reason: v.reason,
        })
      }
      // Cán bộ vừa hết ca: tải lại danh sách để Manager chọn người khác ngay.
      canRetry={(e) => staffingErrorCode(e) === 'dispatch.officer_unavailable'}
    >
      {/* Đang tải: chỉ hiện một dòng gọn thay cho khung lớn */}
      {candidates.isFetching && !candidates.isError && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-600"
        >
          <ArrowsClockwise
            size={16}
            className="shrink-0 motion-safe:animate-spin"
            aria-hidden="true"
          />
          Đang tải danh sách cán bộ…
        </p>
      )}
      {!candidates.isFetching && (
        <QueryState query={candidates} empty={ready && list.length === 0} />
      )}
      {shiftCheckSkipped && <ShiftCheckTestNotice />}
      {/* Không còn cán bộ nào chọn được: một dòng gợi ý ngắn, lý do chi tiết xem trong ô chọn */}
      {noneEligible && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <WarningCircle
            size={20}
            weight="fill"
            className="mt-px shrink-0 text-amber-500"
            aria-hidden="true"
          />
          <div className="grid gap-0.5">
            <p className="font-semibold">Chưa có cán bộ đủ điều kiện nhận hồ sơ</p>
            <p className="text-amber-800">
              Kiểm tra ca trực hoặc giao lĩnh vực cho cán bộ tại mục{" "}
              <strong className="font-semibold">Cán bộ Một cửa</strong>, sau đó
              mở lại hộp thoại này.
            </p>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

function AssignmentHistory({
  application,
  onClose,
}: {
  application: DispatchApplication;
  onClose: () => void;
}) {
  const query = useStaffQuery(["assignments", application.id], (signal) =>
    staffingApi.assignments(application.id, signal),
  );
  return (
    <Modal
      open
      onOpenChange={(v) => !v && onClose()}
      title="Lịch sử phân công"
      description={application.applicationCode || application.id}
    >
      <QueryState query={query} empty={!query.data?.length} />
      {!query.isError &&
        query.data?.map((row) => (
          <article
            key={row.id}
            className="mb-3 space-y-1 rounded-lg border p-3 text-sm"
          >
            <strong className="block">
              {historyActions[row.action] || row.action}
            </strong>
            {row.reason && (
              <p>
                <span className="text-slate-500">Lý do:</span> {row.reason}
              </p>
            )}
            {/* Ghi rõ bằng chữ thay cho mũi tên "Từ … → …" */}
            <p>
              <span className="text-slate-500">Cán bộ trước:</span>{" "}
              {row.fromOfficerId
                ? personName(row.fromOfficerId, row.fromOfficerName)
                : "Chưa có (hồ sơ chưa được phân công)"}
            </p>
            <p>
              <span className="text-slate-500">Cán bộ nhận:</span>{" "}
              {personName(row.toOfficerId, row.toOfficerName)}
            </p>
            <p>
              <span className="text-slate-500">Người thực hiện:</span>{" "}
              {personName(row.actorId, row.actorName)}
            </p>
            <p>
              <span className="text-slate-500">Thời gian:</span>{" "}
              <time>{dateText(row.createdAt)}</time>
            </p>
          </article>
        ))}
    </Modal>
  );
}

// Trạng thái lọc gửi lên server (DISPATCH-SEARCH-01 nhận mọi trạng thái Workflow, không phân biệt hoa thường)
const DISPATCH_STATUS_OPTIONS = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "SUBMITTED", label: "Chờ tiền kiểm" },
  { value: "UNDER_REVIEW", label: "Đang kiểm tra" },
  { value: "NEED_REVISION", label: "Cần bổ sung" },
  { value: "DOCUMENTS_READY", label: "Giấy tờ sẵn sàng" },
  { value: "OFFICIALLY_RECEIVED", label: "Đã tiếp nhận tại quầy" },
  { value: "CANCELLED", label: "Đã hủy" },
];

// Mỗi trang điều phối hiển thị 10 hồ sơ
const DISPATCH_PAGE_SIZE = 10;

const ASSIGNABLE = ["SUBMITTED", "UNDER_REVIEW", "NEED_REVISION", "DOCUMENTS_READY"];
const codeText = (app: { id: string; applicationCode?: string | null }) =>
  app.applicationCode || `HS-${app.id.slice(0, 8).toUpperCase()}`;

type DispatchTab = "unassigned" | "stranded" | "all";
type SelectionMode = "assign" | "history" | "consult" | "release";

/** Mọi hồ sơ chờ tiền kiểm chưa có cán bộ, hạn gần nhất lên đầu. */
async function loadUnassigned(signal: AbortSignal): Promise<ApplicationSummaryDto[]> {
  const load = (page: number) =>
    workflowApi.listOfficerApplications({ status: "SUBMITTED", assignee: "unassigned", page, pageSize: 100 }, signal);
  const first = await load(1);
  const items = [...(first.items ?? [])];
  for (let page = 2; page <= Math.ceil(first.total / 100); page++) items.push(...((await load(page)).items ?? []));
  const due = (app: ApplicationSummaryDto) => (app.dueAtUtc ? Date.parse(app.dueAtUtc) : Infinity);
  return [...new Map(items.map((app) => [app.id, app])).values()].sort((a, b) => due(a) - due(b) || 0);
}

const toDispatch = (app: ApplicationSummaryDto): DispatchApplication => ({
  id: app.id,
  applicationCode: app.applicationCode,
  procedureId: app.procedureId,
  procedureTitle: app.procedureTitle ?? "",
  status: app.status ?? "SUBMITTED",
  assignedOfficerId: app.assignedOfficerId,
  assignedOfficerName: app.assignedOfficerName,
  // Thiếu phiên bản thì gửi 0: BE trả 409 và Manager tải lại, không ghi đè phân công mới hơn
  assignmentVersion: app.assignmentVersion ?? 0,
  procedureCategoryId: app.categoryId,
});

/** Một nút chính (Phân công / Chuyển cán bộ), các thao tác phụ gom vào menu ⋯. */
function RowActions({ app, disabled = false, onSelect }: {
  app: DispatchApplication;
  disabled?: boolean;
  onSelect: (mode: SelectionMode) => void;
}) {
  const { can } = useStaffAccess();
  const assigned = Boolean(app.assignedOfficerId);
  // WF-ASSIGN-REL-01: gỡ cán bộ vắng khỏi hồ sơ đang chờ người dân bổ sung để hồ sơ không bị kẹt khi nộp lại
  const canRelease = can("workflow.assign.manage") && app.status === "NEED_REVISION" && assigned;
  const PrimaryIcon = assigned ? UserSwitch : UserPlus;
  return (
    <div className="flex items-center justify-end gap-1">
      {can("workflow.dispatch.write") && ASSIGNABLE.includes(app.status) && (
        <Button
          size="small"
          variant={assigned ? "outline" : "primary"}
          disabled={disabled}
          onClick={() => onSelect("assign")}
          className="gap-1.5 whitespace-nowrap font-semibold"
        >
          <PrimaryIcon size={15} weight="bold" aria-hidden />
          {assigned ? "Chuyển cán bộ" : "Phân công"}
        </Button>
      )}
      <ActionMenu
        label={`Thao tác khác với hồ sơ ${codeText(app)}`}
        items={[
          ...(canRelease ? [{ label: "Gỡ cán bộ", icon: UserMinus, disabled, onSelect: () => onSelect("release") }] : []),
          { label: "Lịch sử phân công", icon: ClockCounterClockwise, onSelect: () => onSelect("history") },
          ...(can("workflow.consultation.read")
            ? [{ label: "Tham vấn", icon: ChatCircleText, onSelect: () => onSelect("consult") }]
            : []),
        ]}
      />
    </div>
  );
}

export function DispatchView({
  focusApplicationId,
}: { focusApplicationId?: string | null } = {}) {
  const { manager, can } = useStaffAccess();
  // Mở từ thông báo (ví dụ "Hồ sơ nộp lại chưa có cán bộ thụ lý"): hiện riêng hồ sơ đó để Manager xử lý ngay
  const [dismissedFocus, setDismissedFocus] = useState<string | null>(null);
  const focusId =
    focusApplicationId && focusApplicationId !== dismissedFocus
      ? focusApplicationId
      : null;
  const focusQuery = useStaffQuery(
    ["dispatch-focus", focusId],
    (signal) => workflowApi.getOfficerApplication(focusId!, signal),
    Boolean(manager && focusId),
  );
  const focusApp: DispatchApplication | null = focusQuery.data
    ? {
        id: focusQuery.data.id,
        applicationCode: focusQuery.data.applicationCode,
        procedureId: focusQuery.data.procedureId,
        procedureTitle: focusQuery.data.procedureTitle ?? "",
        status: focusQuery.data.status,
        assignedOfficerId: focusQuery.data.assignedOfficerId,
        assignedOfficerName: focusQuery.data.assignedOfficerName,
        // Thiếu phiên bản thì gửi 0: BE trả 409 và Manager tải lại, không ghi đè phân công mới hơn
        assignmentVersion: focusQuery.data.assignmentVersion ?? 0,
        procedureCategoryId: focusQuery.data.categoryId,
      }
    : null;
  const [page, setPage] = useState(1);
  const [selection, setSelection] = useState<{
    app: DispatchApplication;
    mode: SelectionMode;
  }>();
  const releaseMutation = useManagerReleaseMutation();
  const strandedQuery = useStaffQuery(
    ["dispatch-stranded"],
    (signal) => staffingApi.stranded(signal),
    manager && can("workflow.dispatch.read"),
  );
  // Danh sách chưa phân công dùng API hàng đợi cán bộ nên cần thêm quyền workflow.queue.read
  const canQueue = manager && can("workflow.dispatch.read") && can("workflow.queue.read");
  const unassignedQuery = useStaffQuery(["dispatch-unassigned"], loadUnassigned, canQueue);
  const [tab, setTab] = useState<DispatchTab>(canQueue ? "unassigned" : "all");
  const [transfer, setTransfer] = useState<StrandedApplication>();
  // Ô tìm kiếm: chờ người dùng ngừng gõ 300ms mới tìm, đổi từ khóa thì quay về trang 1
  const [searchInput, setSearchInput] = useState("");
  const [term, setTerm] = useState("");
  // Lọc theo trạng thái do server xử lý (DISPATCH-SEARCH-01); đổi trạng thái thì về trang 1
  const [statusFilter, setStatusFilter] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = searchInput.trim();
      setTerm((current) => {
        if (current !== next) setPage(1);
        return next;
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);
  // Mới nhất lên đầu; tìm kiếm và lọc trạng thái làm ở server, mỗi trang một lần gọi
  const query = useStaffQuery(
    ["dispatch", term, statusFilter, page],
    (signal) =>
      staffingApi.listApplications(
        { page, pageSize: DISPATCH_PAGE_SIZE, search: term, sort: "createdAt_desc", status: statusFilter },
        signal,
      ),
    manager && can("workflow.dispatch.read") && tab === "all",
  );
  // Hai tab việc cần làm đã tải đủ danh sách nên tìm ngay trên trình duyệt: không dấu, mọi từ phải khớp
  const words = searchStaffName(term).split(/\s+/).filter(Boolean);
  const matchesTerm = (...values: (string | null | undefined)[]) => {
    const text = searchStaffName(values.filter(Boolean).join(" "));
    return words.every((word) => text.includes(word));
  };
  const unassigned = unassignedQuery.isError ? [] : (unassignedQuery.data ?? []);
  const unassignedRows = unassigned.filter((app) => matchesTerm(app.applicationCode, app.procedureTitle, app.categoryName));
  const unassignedPager = useClientPagination(unassignedRows, DISPATCH_PAGE_SIZE, term);

  // Nạp danh bạ cán bộ để ánh xạ GUID sang Tên đầy đủ
  const canReadDirectory = manager && can("workflow.dispatch.read") && can("iam.accounts.read");
  const officersQuery = useStaffQuery(
    ["managerOfficersDirectory"],
    () => getAllManagerOfficers(),
    canReadDirectory,
  );
  const officerDir = useMemo(() => {
    const map = new Map<string, string>();
    officersQuery.data?.forEach((o) => {
      if (o.id) map.set(o.id.toLowerCase(), o.fullName?.trim() || o.username);
    });
    return map;
  }, [officersQuery.data]);

  const formatOfficer = (id: string, savedName?: string | null) => {
    return officerDir.get(id.toLowerCase()) || savedName?.trim() || `Cán bộ (${id.slice(0, 8)})`;
  };

  const refreshing = query.isFetching || focusQuery.isFetching || officersQuery.isFetching || strandedQuery.isFetching || unassignedQuery.isFetching;
  const refresh = async () => {
    const [result] = await Promise.all([
      tab === "all" ? query.refetch({ cancelRefetch: false }) : undefined,
      canReadDirectory ? officersQuery.refetch({ cancelRefetch: false }) : undefined,
      focusId ? focusQuery.refetch({ cancelRefetch: false }) : undefined,
      strandedQuery.refetch({ cancelRefetch: false }),
      canQueue ? unassignedQuery.refetch({ cancelRefetch: false }) : undefined,
    ]);
    if (result?.isSuccess) {
      const lastPage = Math.max(1, Math.ceil(result.data.total / DISPATCH_PAGE_SIZE));
      setPage(current => current === page ? Math.min(current, lastPage) : current);
    }
  };
  const errorStatus = axios.isAxiosError(query.error) ? query.error.response?.status : undefined;
  const showStaleList = query.isRefetchError && (errorStatus === undefined || errorStatus === 429 || errorStatus >= 500);
  const list = query.isSuccess || showStaleList ? query.data : undefined;

  // Nhãn trạng thái dùng chung với Hàng đợi cán bộ và Giám sát hồ sơ (cùng màu, cùng icon)
  const renderStatusBadge = (status: string) => (
    <ApplicationStatusBadge status={status} />
  );

  if (!manager || !can("workflow.dispatch.read"))
    return <p role="alert">Bạn không có quyền xem điều phối hồ sơ.</p>;

  const tabs: { id: DispatchTab; label: string; query?: { isError: boolean }; count?: number; alert?: boolean }[] = [
    ...(canQueue ? [{ id: "unassigned" as const, label: "Cần phân công", query: unassignedQuery, count: unassignedQuery.data?.length }] : []),
    { id: "stranded", label: "Cần chuyển cán bộ", query: strandedQuery, count: strandedQuery.data?.length, alert: true },
    { id: "all", label: "Tất cả hồ sơ" },
  ];

  return (
    <section className="staff-workspace">
      <div role="tablist" aria-label="Nhóm hồ sơ điều phối" className="workspace-tabs">
        {tabs.map(({ id, label, query: source, count, alert }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`dispatch-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="dispatch-panel"
            onClick={() => { setTab(id); setPage(1); }}
            className="workspace-tab inline-flex items-center gap-2"
          >
            {label}
            {source?.isError ? (
              <WarningCircle size={17} weight="fill" className="text-red-600" aria-label="Chưa tải được" />
            ) : count !== undefined && (
              <span className={`min-w-6 rounded-full px-2 py-0.5 text-center text-xs tabular-nums ${alert && count > 0 ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"}`}>
                {count}
              </span>
            )}
          </button>
        ))}
      </div>
      <div role="search" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:flex sm:flex-wrap">
        <label htmlFor="dispatch-search" className="sr-only">
          Tìm hồ sơ điều phối
        </label>
        <SearchInput
          id="dispatch-search"
          containerClassName="col-span-2 w-full sm:min-w-[220px] sm:max-w-md sm:flex-1"
          maxLength={200}
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onClear={() => setSearchInput("")}
          placeholder={tab === "unassigned" ? "Tìm theo mã hồ sơ, tên thủ tục hoặc lĩnh vực…" : "Tìm theo mã hồ sơ, tên thủ tục hoặc cán bộ…"}
        />
        {tab === "all" && <Select
          aria-label="Lọc theo trạng thái hồ sơ"
          containerClassName="w-full sm:w-52"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
        >
          {DISPATCH_STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </Select>}
        <RefreshButton
          loading={refreshing}
          disabled={searchInput.trim() !== term}
          onClick={() => void refresh()}
        />
      </div>
      {tab === "all" && term && query.isSuccess && (
        <p role="status" className="text-sm text-slate-600">
          {query.data.total
            ? `Tìm thấy ${query.data.total} hồ sơ khớp “${term}”.`
            : `Không có hồ sơ nào khớp “${term}”. Thử mã hồ sơ đầy đủ hoặc từ khóa ngắn hơn.`}
        </p>
      )}

      {focusId && (
        <div
          role="region"
          aria-label="Hồ sơ từ thông báo"
          className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-4"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-bold uppercase tracking-wider text-amber-900">
              Hồ sơ từ thông báo
            </p>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setDismissedFocus(focusId)}
              className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-900"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
          {focusQuery.isPending ? (
            <p role="status" className="text-sm text-slate-600">
              Đang tải hồ sơ…
            </p>
          ) : focusQuery.isError || !focusApp ? (
            <p role="alert" className="text-sm text-red-800">
              Không mở được hồ sơ này (có thể đã ngoài phạm vi phường). Vui lòng
              tìm trong danh sách bên dưới.
            </p>
          ) : (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <ProcedureName as="p" name={focusApp.procedureTitle} lines={3} className="font-semibold text-slate-900" />
                <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span className="font-mono">
                    {focusApp.applicationCode ||
                      `HS-${focusApp.id.slice(0, 8).toUpperCase()}`}
                  </span>
                  {renderStatusBadge(focusApp.status)}
                  <span>
                    {focusApp.assignedOfficerId
                      ? `Cán bộ: ${formatOfficer(focusApp.assignedOfficerId, focusApp.assignedOfficerName)}`
                      : "Chưa có cán bộ thụ lý"}
                  </span>
                </p>
              </div>
              <RowActions app={focusApp} onSelect={(mode) => setSelection({ app: focusApp, mode })} />
            </div>
          )}
        </div>
      )}

      <div role="tabpanel" id="dispatch-panel" aria-labelledby={`dispatch-tab-${tab}`} className="space-y-4">
      {tab === "unassigned" && (
        unassignedQuery.isPending || unassignedQuery.isError ? (
          <QueryState query={unassignedQuery} />
        ) : !unassignedRows.length ? (
          <EmptyState
            title={unassigned.length ? "Không có hồ sơ cần phân công khớp từ khóa." : "Không còn hồ sơ chờ phân công"}
            description={unassigned.length ? undefined : "Hồ sơ mới chưa có cán bộ sẽ hiện ở đây."}
          />
        ) : (
          <>
            <div className="admin-card overflow-hidden">
              <div className="admin-table-wrap">
                <table className="mgr-stack min-w-[720px]">
                  <caption className="sr-only">Hồ sơ cần phân công</caption>
                  <thead>
                    <tr>
                      <th scope="col">Hồ sơ</th>
                      <th scope="col">Lĩnh vực</th>
                      <th scope="col">Hạn tiền kiểm</th>
                      <th scope="col"><span className="sr-only">Thao tác</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {unassignedPager.pageItems.map((app) => {
                      const overdue = Boolean(app.dueAtUtc && !app.deadlinePausedAtUtc && Date.parse(app.dueAtUtc) < Date.now());
                      return (
                        <tr key={app.id} className="border-b border-slate-100 align-middle transition-colors last:border-0 hover:bg-slate-50/70">
                          <td className="max-w-md" data-label="">
                            <ProcedureName as="p" name={app.procedureTitle ?? ""} max={PROCEDURE_NAME_MAX.compact} className="font-semibold text-slate-900" />
                            <p className="mt-0.5 font-mono text-xs text-slate-500">{codeText(app)}</p>
                          </td>
                          <td data-label="Lĩnh vực">{app.categoryName || "—"}</td>
                          <td className="whitespace-nowrap" data-label="Hạn tiền kiểm">
                            <span className={overdue ? "font-semibold text-red-700" : undefined}>{formatDateTime(app.dueAtUtc)}</span>
                            {overdue && <span className="block text-xs text-red-700">Quá hạn</span>}
                          </td>
                          <td className="mgr-stack-actions" data-label="">
                            <RowActions app={toDispatch(app)} onSelect={(mode) => setSelection({ app: toDispatch(app), mode })} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            {unassignedPager.paged && (
              <Pager page={unassignedPager.page} total={unassignedPager.total} setPage={unassignedPager.setPage} pageSize={DISPATCH_PAGE_SIZE} />
            )}
          </>
        )
      )}
      {tab === "stranded" && (
        <StrandedApplications
          query={strandedQuery}
          matches={(app) => matchesTerm(app.applicationCode, app.procedureTitle, app.officerName)}
          canWrite={can("workflow.dispatch.write")}
          onTransfer={setTransfer}
        />
      )}
      {tab === "all" && (
        <>
      {/* Khi đang tìm, câu "không có hồ sơ khớp" phía trên đã thay cho trạng thái trống chung */}
      {showStaleList ? (
        <ErrorAlert onRetry={() => void refresh()} retrying={refreshing}>
          Chưa làm mới được danh sách. Đang hiển thị dữ liệu đã tải trước đó. {staffingError(query.error)}
        </ErrorAlert>
      ) : (
        <QueryState query={{ ...query, refetch: refresh }} empty={!term && !list?.items.length} />
      )}

      {!!list?.items.length && (
        <div className="admin-card overflow-hidden">
          <div className="admin-table-wrap">
            <table className="mgr-stack min-w-[820px]">
              <caption className="sr-only">Danh sách hồ sơ điều phối</caption>
              <thead>
                <tr>
                  <th scope="col">
                    Hồ sơ
                  </th>
                  <th scope="col">
                    Trạng thái
                  </th>
                  <th scope="col">
                    Cán bộ phụ trách
                  </th>
                  <th scope="col" className="text-right">
                    <span className="sr-only">Thao tác</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((app) => (
                    <tr
                      key={app.id}
                      className="border-b border-slate-100 align-middle transition-colors last:border-0 hover:bg-slate-50/70"
                    >
                      <td className="max-w-md" data-label="">
                        <ProcedureName as="p" name={app.procedureTitle} max={PROCEDURE_NAME_MAX.compact} className="font-semibold text-slate-900" />
                        <p className="mt-0.5 font-mono text-xs text-slate-500">
                          {app.applicationCode ||
                            `HS-${app.id.slice(0, 8).toUpperCase()}`}
                        </p>
                      </td>
                      <td className="whitespace-nowrap" data-label="Trạng thái">
                        {renderStatusBadge(app.status)}
                      </td>
                      <td data-label="Cán bộ phụ trách">
                        {app.assignedOfficerId ? (
                          <span className="inline-flex items-center gap-2 text-slate-800">
                            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500">
                              <User size={14} aria-hidden />
                            </span>
                            <span className="font-medium [overflow-wrap:anywhere]">
                              {formatOfficer(app.assignedOfficerId, app.assignedOfficerName)}
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                            Chưa phân công
                          </span>
                        )}
                      </td>
                      <td className="mgr-stack-actions" data-label="">
                        <RowActions app={app} disabled={showStaleList} onSelect={(mode) => setSelection({ app, mode })} />
                      </td>
                    </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pager
        page={page}
        total={list?.total ?? 0}
        setPage={setPage}
        pageSize={DISPATCH_PAGE_SIZE}
      />
        </>
      )}
      </div>
      {transfer && (
        <AssignDialog
          application={{ ...transfer, assignedOfficerId: transfer.officerId }}
          onClose={() => setTransfer(undefined)}
        />
      )}
      {selection?.mode === "assign" && (
        <AssignDialog
          application={selection.app}
          onClose={() => setSelection(undefined)}
        />
      )}
      {selection?.mode === "history" && (
        <AssignmentHistory
          application={selection.app}
          onClose={() => setSelection(undefined)}
        />
      )}
      {selection?.mode === "release" && (
        <ReleaseApplicationModal
          open
          variant="manager"
          onOpenChange={(open) => {
            if (!open) setSelection(undefined);
          }}
          applicationNumber={
            selection.app.applicationCode ||
            `HS-${selection.app.id.slice(0, 8).toUpperCase()}`
          }
          onConfirm={async (reason) => {
            // Gửi assignmentVersion vừa tải để BE trả 409 nếu phân công vừa đổi
            await releaseMutation.mutateAsync({
              id: selection.app.id,
              input: {
                reason,
                expectedAssignmentVersion: selection.app.assignmentVersion,
              },
            });
            toast.success(
              `Đã gỡ cán bộ khỏi hồ sơ ${selection.app.applicationCode || ""}. Khi người dân nộp lại, hồ sơ vào hàng chờ chung.`.replace(
                "  ",
                " ",
              ),
            );
            setSelection(undefined);
          }}
        />
      )}
      {selection?.mode === "consult" && (
        <Modal
          open
          onOpenChange={(v) => !v && setSelection(undefined)}
          title="Tham vấn theo hồ sơ"
          description={selection.app.applicationCode || selection.app.id}
        >
          <ConsultationPanel
            application={
              query.data?.items.find((app) => app.id === selection.app.id) ??
              selection.app
            }
          />
        </Modal>
      )}
    </section>
  );
}
