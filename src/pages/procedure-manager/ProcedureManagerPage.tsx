import { useCallback, useEffect, useRef, useState } from "react";
import '@/styles/workspace-ui.css';
import { useAutoStackTables } from '@/hooks/useAutoStackTables';
import { Plus } from '@phosphor-icons/react';
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { UnifiedProcedureSidebar as ProcedureManagerSidebar, type ProcedureNavSection } from "@/components/layout/RoleWorkspaceSidebars";
import {
  ProcedureManagerHeader,
  sectionTitles,
} from "./ProcedureManagerHeader";
import { UnifiedSelfProfileView } from "@/components/profile/UnifiedSelfProfileView";
import { Button, CardGridSkeleton } from "@/components/ui";
import { ProcedureFeedback } from "@/components/ui/ProcedureFeedback";
import { useProcedureQuery } from "@/hooks/useProcedureQuery";
import {
  procedureApi,
  procedureError,
  type ProcedureSummary,
} from "@/lib/api/procedures";
import { ProcedureDashboardView } from "./ProcedureDashboardView";
import { ProcedureCategoriesView } from "./ProcedureCategoriesView";
import { ProcedureApiList } from "./ProcedureApiList";
import { ProcedureApiDetail } from "./ProcedureApiDetail";
import {
  emptyProcedure,
  validateProcedure,
} from "./ProcedureApiEditor";
import { ProcedureCreatePage } from "./ProcedureCreatePage";
import { ProcedureDraftWorkspace } from "./ProcedureDraftWorkspace";
import { ProcedureVersionsModal } from "./ProcedureVersionsModal";
import { toast } from "@/components/ui/Toast";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useAuthStore } from "@/stores/authStore";
import { getGreeting } from "@/lib/utils";
import { FormsView } from '@/pages/admin/FormsView';
import { KnowledgeBaseView } from '@/components/ai/KnowledgeBaseView';
import { ProcedureValidationError } from '@/lib/procedureValidation';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';

export function ProcedureManagerPage({ embedded = false, readOnly = false, initialSection = "dashboard" }: { embedded?: boolean; readOnly?: boolean; initialSection?: ProcedureNavSection } = {}) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const routerNavigate = useNavigate();
  // Thêm thủ tục là trang riêng: /procedure-manager/procedures/create (hoặc /quan-ly-thu-tuc/...).
  // Khi nhúng trong workspace khác (embedded) không đổi URL, trang tạo hiện tại chỗ.
  const basePath = location.pathname.startsWith("/quan-ly-thu-tuc") ? "/quan-ly-thu-tuc" : "/procedure-manager";
  const onCreatePath = !embedded && /\/procedures\/create\/?$/.test(location.pathname);
  const rawParamSection = params.get("section") as ProcedureNavSection | null;
  const validSection = (rawParamSection && ['dashboard', 'procedures', 'drafts', 'categories', 'forms', 'ai-knowledge', 'profile'].includes(rawParamSection)) ? rawParamSection : null;
  const [section, setSection] = useState<ProcedureNavSection>(readOnly || onCreatePath ? 'procedures' : (validSection ?? initialSection));

  useEffect(() => {
    const s = params.get("section") as ProcedureNavSection | null;
    if (s && ['dashboard', 'procedures', 'drafts', 'categories', 'forms', 'ai-knowledge', 'profile'].includes(s)) {
      setSection(s);
    }
  }, [params]);
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [selected, setSelected] = useState<ProcedureSummary>();
  const [viewingVersions, setViewingVersions] = useState<ProcedureSummary | null>(null);
  const [revision, setRevision] = useState(0);
  const [embeddedCreating, setEmbeddedCreating] = useState(false);
  const [input, setInput] = useState<Record<string, unknown>>(emptyProcedure);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draftPending, setDraftPending] = useState(false);
  const lock = useRef(false);
  const [validationError, setValidationError] = useState<ProcedureValidationError | null>(null);
  const { profile } = useUserProfile();
  const user = useAuthStore((s) => s.user);
  const can = (permission: string) => !readOnly && (user?.permissions.includes(permission) ?? false);
  const creatingRequested = !readOnly && (embedded ? embeddedCreating : onCreatePath);
  const creating = creatingRequested && can("procedure.create");
  const createDirty = creating && JSON.stringify(input) !== JSON.stringify(emptyProcedure());
  const guard = useUnsavedChanges(createDirty, busy);
  // Rời trang tạo (thay cho đóng Modal): về danh sách thủ tục, hoặc mục khác khi chọn trên thanh bên
  const closeCreate = (next: ProcedureNavSection = "procedures") => {
    if (embedded) {
      setEmbeddedCreating(false);
      return;
    }
    routerNavigate({ pathname: basePath, search: next === "dashboard" ? "" : `?section=${next}` });
  };
  // Nút Back của trình duyệt trên trang Thêm thủ tục: đã nhập dữ liệu thì hỏi như nút Hủy, chưa nhập thì Back bình thường.
  // BrowserRouter không có useBlocker nên chèn một mục lịch sử cùng URL làm "chốt chặn": Back chỉ lùi về chốt này,
  // app đặt lại chốt rồi hiện hộp thoại "Bỏ thay đổi chưa lưu?".
  const backGuard = useRef({ requestClose: guard.requestClose, closeCreate });
  backGuard.current = { requestClose: guard.requestClose, closeCreate };
  useEffect(() => {
    if (embedded || !createDirty) return;
    const pushGuard = () => window.history.pushState({ ...window.history.state, pmCreateGuard: true }, "");
    if (!window.history.state?.pmCreateGuard) pushGuard();
    const onBack = () => {
      pushGuard();
      backGuard.current.requestClose(() => backGuard.current.closeCreate());
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [embedded, createDirty]);
  const procedureManagerName =
    profile?.fullName?.trim() || user?.username || "Chuyên viên";
  const categories = useProcedureQuery(
    useCallback((signal: AbortSignal) => procedureApi.categories(signal), []),
  );
  const stats = useProcedureQuery(
    useCallback(
      async (signal: AbortSignal) => {
        void revision;
        const [active, inactive] = await Promise.all([
          procedureApi.list({ isActive: true, pageSize: 1 }, true, signal),
          procedureApi.list({ isActive: false, pageSize: 1 }, true, signal),
        ]);
        return { active: active.totalCount, inactive: inactive.totalCount };
      },
      [revision],
    ),
  );
  const drafts = !readOnly && (section === "drafts" || params.get("section") === "drafts" || params.has("draft"));
  const navigate = (next: ProcedureNavSection) => {
    if (readOnly && next !== 'procedures') return;
    if (draftPending) {
      toast.info(
        "Hãy lưu hoặc bỏ thay đổi và chờ thao tác hoàn tất trước khi rời bản nháp.",
      );
      return;
    }
    const go = () => {
      setSection(next);
      setSelected(undefined);
      if (creatingRequested) {
        closeCreate(next);
      } else if (next === "drafts") {
        setParams({ section: "drafts" });
      } else {
        setParams({});
      }
    };
    // Đang ở trang Thêm thủ tục: dùng cùng cơ chế hỏi trước khi bỏ thay đổi như nút Hủy
    if (creating) guard.requestClose(go);
    else go();
  };
  const openCreate = () => {
    if (!can('procedure.create')) return;
    setValidationError(null);
    setInput(emptyProcedure());
    setConfirmed(false);
    setError("");
    setSection("procedures");
    setSelected(undefined);
    if (embedded) setEmbeddedCreating(true);
    else routerNavigate(`${basePath}/procedures/create`);
  };
  const submitCreate = async () => {
    if (!can('procedure.create') || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const data = validateProcedure(input);
      // Ô xác nhận quyết định trạng thái: không tick = lưu ẩn (isActive: false)
      const created = await procedureApi.create(data, confirmed);
      closeCreate();
      setRevision((v) => v + 1);
      setSelected(created);
      toast.success(confirmed ? "Đã tạo và công khai thủ tục." : "Đã lưu thủ tục ở trạng thái ẩn.");
    } catch (e) {
      if (e instanceof ProcedureValidationError) {
        setValidationError(e);
        setError("");
      } else {
        setError(procedureError(e));
      }
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };
  // Sau khi xuất bản: rời màn bản nháp, mở chi tiết thủ tục để bấm "Mở công khai" hoặc "Hủy xuất bản"
  const openProcedure = (procedure: ProcedureSummary) => {
    setDraftPending(false);
    setParams({});
    setSection("procedures");
    setSelected(procedure);
  };
  // Hủy xuất bản thành công: thủ tục đã bị xóa, quay về danh sách bản nháp (bản nháp nguồn về "Chờ đối soát")
  const backToDrafts = () => {
    setSelected(undefined);
    setRevision((v) => v + 1);
    setSection("drafts");
    setParams({ section: "drafts" });
  };
  const isEditingDraft = !readOnly && Boolean(params.get("draft"));
  // Bảng tự thành thẻ có nhãn trên điện thoại (giống Admin/Manager).
  const mainRef = useRef<HTMLElement>(null);
  useAutoStackTables(mainRef);
  const currentTitle = creating ? "Thêm thủ tục" : selected ? "Chi tiết thủ tục" : sectionTitles[section]?.title;

  if (isEditingDraft && !embedded) {
    return (
      <div className="min-h-screen bg-slate-100 text-slate-900 antialiased">
        <main id="procedure-manager-main" tabIndex={-1}>
          <ProcedureDraftWorkspace
            onPendingChange={setDraftPending}
            categories={categories.data ?? []}
            onPublished={() => setRevision((v) => v + 1)}
            onOpenProcedure={openProcedure}
          />
        </main>
      </div>
    );
  }

  return (
    <div className={embedded ? "" : "admin-layout procedure-manager-layout"}>
      {!embedded && <a href="#procedure-manager-main" className="skip-link">
        Đến nội dung chính
      </a>}
      {!embedded && <ProcedureManagerSidebar
        currentSection={section}
        onSelectSection={navigate}
        isOpenMobile={mobile}
        onCloseMobile={() => setMobile(false)}
        isCollapsedDesktop={collapsed}
        onToggleCollapseDesktop={() => setCollapsed(!collapsed)}
        publishedCount={stats.data?.active}
      />}
      <div
        className={embedded ? "" : `admin-workspace ${collapsed ? "is-sidebar-collapsed" : ""} ${creating ? "is-procedure-create" : ""}`}
      >
        {!embedded && <ProcedureManagerHeader
          onOpenMobileSidebar={() => setMobile(true)}
          isCollapsedDesktop={collapsed}
          onToggleCollapseDesktop={() => setCollapsed(!collapsed)}
          currentTitle={currentTitle}
        />}
        <main
          ref={mainRef}
          id={embedded ? undefined : "procedure-manager-main"}
          className={embedded ? "space-y-5" : `admin-main space-y-5 ${creating ? "pm-create-main" : ""}`}
          tabIndex={-1}
        >
          {creatingRequested && !creating ? (
            <section className="admin-card space-y-3 p-6" role="alert">
              <h1 className="text-xl font-bold">Bạn chưa có quyền thêm thủ tục</h1>
              <p>Liên hệ quản trị viên để được cấp quyền thêm thủ tục.</p>
              <Button variant="outline" onClick={() => closeCreate()}>Mở danh sách thủ tục</Button>
            </section>
          ) : creating ? (
            <ProcedureCreatePage
              value={input}
              onChange={setInput}
              categories={categories.data ?? []}
              validationError={validationError}
              error={error}
              busy={busy}
              confirmed={confirmed}
              onConfirmedChange={setConfirmed}
              onCancel={() => guard.requestClose(() => closeCreate())}
              onSubmit={submitCreate}
            />
          ) : <>
          {!drafts && !selected && section !== "profile" && (
            <div className="admin-page-heading">
              <div>
                <h1>{sectionTitles[section].title}</h1>
                {section === "dashboard" && (
                  <p>{getGreeting()}, Chuyên viên {procedureManagerName}</p>
                )}
                {section === "procedures" && <p>Tra cứu, lọc và mở chi tiết các thủ tục đang công khai hoặc đang ẩn.</p>}
              </div>
              {(section === "procedures" || section === "dashboard") && can("procedure.create") && <div className="flex flex-wrap gap-3">
                <Button size="toolbar" onClick={openCreate}><Plus size={16} weight="bold" aria-hidden="true" />Thêm thủ tục</Button>
              </div>}
            </div>
          )}
          <ProcedureFeedback
            error={categories.error}
            retry={categories.refresh}
          />
          {readOnly && <p className="text-sm text-slate-600">Chỉ xem thông tin thủ tục.</p>}
          {drafts && !can("procedure.drafts.read") ? (
            <section className="admin-card space-y-3 p-6" role="alert">
              <h1 className="text-xl font-bold">Bạn chưa có quyền xem PDF và bản nháp</h1>
              <p>Liên hệ quản trị viên để được cấp quyền xem bản nháp thủ tục.</p>
            </section>
          ) : drafts ? (
            <ProcedureDraftWorkspace
              onPendingChange={setDraftPending}
              categories={categories.data ?? []}
              onPublished={() => setRevision((v) => v + 1)}
              onOpenProcedure={openProcedure}
            />
          ) : selected ? (
            <ProcedureApiDetail
              readOnly={readOnly}
              key={selected.id}
              row={selected}
              categories={categories.data ?? []}
              onBack={() => setSelected(undefined)}
              onUnpublished={backToDrafts}
              onChange={(active) => {
                setSelected((value) =>
                  value ? { ...value, isActive: active } : undefined,
                );
                setRevision((v) => v + 1);
              }}
            />
          ) : section === "profile" ? (
            <UnifiedSelfProfileView />
          ) : section === "categories" ? (
            categories.loading
              ? <CardGridSkeleton />
              : categories.error ? <ProcedureFeedback error={categories.error} retry={categories.refresh} />
              : <ProcedureCategoriesView categories={categories.data ?? []} onChange={categories.refresh} />
          ) : section === "dashboard" ? (
            <>
              {stats.error && (
                <ProcedureFeedback
                  error={stats.error}
                  retry={stats.refresh}
                />
              )}
              <ProcedureDashboardView
                key={revision}
                stats={stats.data}
                statsLoading={stats.loading}
                categoriesCount={categories.data?.length}
                canReadDrafts={can('procedure.drafts.read')}
                onNavigateSection={navigate}
                onSelectProcedure={setSelected}
              />
            </>
          ) : section === "forms" || section === "upload-form" ? (
            <FormsView />
          ) : section === "ai-knowledge" ? (
            <KnowledgeBaseView />
          ) : section === "procedures" ? (
            <ProcedureApiList
              categories={categories.data ?? []}
              onSelect={setSelected}
              onViewVersions={user?.permissions.includes('procedure.versions.read') ? setViewingVersions : undefined}
              revision={revision}
            />
          ) : (
            <section className="admin-card space-y-3 p-6">
              <h2 className="text-lg font-bold">
                Chưa có kết nối cho chức năng này
              </h2>
              <p>
                {section === "checklists"
                  ? "Thành phần hồ sơ (giấy tờ nộp / xuất trình) được cấu hình theo từng thủ tục hành chính cụ thể. Vui lòng vào Danh sách thủ tục, chọn thủ tục tương ứng để xem hoặc chỉnh sửa danh mục giấy tờ."
                  : section === "steps"
                    ? "Quy trình và các bước thực hiện được cấu hình theo từng trường hợp nghiệp vụ của mỗi thủ tục. Vui lòng mở Danh sách thủ tục để cấu hình trực tiếp trong thủ tục cần thiết lập."
                    : section === "attach-forms"
                      ? "Biểu mẫu được gắn trong từng thủ tục. Hiện chưa hỗ trợ gắn nhiều biểu mẫu cùng lúc."
                      : section === "procedure-legal-links"
                        ? "Căn cứ pháp lý được quản lý trong từng thủ tục. Hiện chưa có kho văn bản riêng."
                        : ["forms", "upload-form", "form-versions"].includes(section)
                          ? "Chức năng quản lý kho biểu mẫu đang được hoàn thiện."
                          : section === "audit-logs"
                            ? "Bạn có thể xem lịch sử của từng thủ tục tại Danh sách thủ tục. Hiện chưa có lịch sử tổng hợp."
                            : "Căn cứ pháp lý được quản lý trong từng thủ tục. Hiện chưa có kho văn bản riêng."}
              </p>
              <Button variant="outline" onClick={() => navigate("procedures")}>
                Mở danh sách thủ tục
              </Button>
            </section>
          )}
          </>}
          {guard.confirmation}
          <ProcedureVersionsModal
            readOnly={readOnly}
            procedure={viewingVersions}
            categories={categories.data ?? []}
            onClose={() => setViewingVersions(null)}
            onChanged={() => setRevision(value => value + 1)}
          />
        </main>
      </div>
    </div>
  );
}
