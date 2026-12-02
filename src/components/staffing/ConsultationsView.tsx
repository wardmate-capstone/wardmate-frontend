import { useState } from 'react';
import { isAxiosError } from 'axios';
import { personName } from '@/lib/personName';
import { useQuery } from '@tanstack/react-query';
import { Button, EmptyState, Modal, RefreshButton } from '@/components/ui';
import { staffingApi, type Consultation, type ConsultationDecision, type DispatchApplication } from '@/lib/api/staffing';
import { officerBlockers } from '@/lib/api/staffingError';
import { documentFormApi } from '@/lib/api/documentForms';
import { workflowApi } from '@/lib/api/workflow';
import { formDataFields, workflowStatusLabel } from '@/lib/api/workflowAdapters';
import { DocumentFilePreview } from '@/components/documents/DocumentFilePreview';
import { ActionForm, ShiftCheckTestNotice, StaffHeading, StaffStatus, dateText, fieldClass, Pager, QueryState, useStaffAccess, useStaffQuery } from './shared';

// Tóm tắt hồ sơ chỉ đọc cho chuyên viên tham vấn. Lỗi quyền/không tìm thấy chỉ ẩn khối này, không chặn phần xem tài liệu.
function ConsultationApplicationSummary({ applicationId }: { applicationId: string }) {
  const { can } = useStaffAccess();
  const allowed = can('workflow.read');
  const detail = useStaffQuery(['consultation-application', applicationId], signal => workflowApi.getOfficerApplication(applicationId, signal), allowed);
  const note = (text: string) => <p role="note" className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-600">{text}</p>;
  if (!allowed) return note('Tài khoản của bạn chưa được cấp quyền xem thông tin hồ sơ. Bạn vẫn xem được tài liệu và tờ khai ở thẻ bên cạnh.');
  if (detail.isError) {
    const status = isAxiosError(detail.error) ? detail.error.response?.status : undefined;
    return status === 403 || status === 404 ? note('Chưa xem được thông tin hồ sơ với tài khoản hiện tại. Bạn vẫn xem được tài liệu và tờ khai ở thẻ bên cạnh.') : <QueryState query={detail} />;
  }
  if (!detail.data) return <QueryState query={detail} />;
  const app = detail.data;
  const fields = formDataFields(app.formData).filter(field => field.value.trim());
  const checklists = [...(app.checklists ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const info: [string, string][] = [
    ['Mã hồ sơ', app.applicationCode || 'Chưa có mã hồ sơ'],
    ['Thủ tục', app.procedureTitle || 'Chưa có tên thủ tục'],
    ['Trường hợp', app.caseCode || 'Không phân trường hợp'],
    ['Trạng thái', workflowStatusLabel(app.status)],
    ['Cán bộ phụ trách', app.assignedOfficerName || 'Chưa phân công'],
  ];
  return <div className="space-y-4">
    <dl className="grid gap-3 sm:grid-cols-2">{info.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs font-medium text-slate-500">{label}</dt><dd className="break-words text-sm font-semibold text-slate-900">{value}</dd></div>)}</dl>
    <div className="space-y-2"><h4 className="text-sm font-semibold">Thông tin công dân khai</h4>
      {fields.length ? <dl className="divide-y rounded-lg border">{fields.map(field => <div key={field.key} className="grid gap-1 px-3 py-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"><dt className="break-words text-sm text-slate-600">{field.label}</dt><dd className="break-words text-sm text-slate-900">{field.value}</dd></div>)}</dl>
        : <EmptyState title="Hồ sơ chưa có thông tin tờ khai trực tuyến." />}
    </div>
    <div className="space-y-2"><h4 className="text-sm font-semibold">Thành phần hồ sơ</h4>
      {checklists.length ? <ul className="divide-y rounded-lg border">{checklists.map(item => <li key={item.id} className="px-3 py-2 text-sm">
        <p className="break-words font-medium text-slate-900">{item.title || 'Giấy tờ chưa có tên'}{item.isRequired && <span className="ml-1 text-red-600" aria-label="bắt buộc">*</span>}</p>
        <p className="text-slate-600">{[item.submissionType && workflowStatusLabel(item.submissionType), item.documentCopyType && item.documentCopyType !== 'OTHER' && workflowStatusLabel(item.documentCopyType), item.quantityText || `Số lượng: ${item.quantity}`].filter(Boolean).join(' · ')}</p>
      </li>)}</ul> : <EmptyState title="Hồ sơ chưa có danh sách thành phần." />}
    </div>
  </div>;
}

function ConsultationWorkspace({ applicationId }: { applicationId: string }) {
  const [tab, setTab] = useState<'documents' | 'summary'>('documents');
  const tabs = [{ value: 'documents', label: 'Tài liệu & Tờ khai' }, { value: 'summary', label: 'Thông tin hồ sơ' }] as const;
  return <div className="space-y-4">
    <p className="text-sm text-slate-600">Hồ sơ ở chế độ tham khảo chuyên môn. Bạn có thể xem chi tiết nhưng không chỉnh sửa thay cán bộ phụ trách.</p>
    <div role="tablist" aria-label="Nội dung tham vấn" className="flex flex-wrap gap-2">{tabs.map(item => <Button key={item.value} role="tab" aria-selected={tab === item.value} size="small"
      variant={tab === item.value ? 'primary' : 'outline'} onClick={() => setTab(item.value)}>{item.label}</Button>)}</div>
    {tab === 'documents' ? <ConsultationDocuments applicationId={applicationId} /> : <ConsultationApplicationSummary applicationId={applicationId} />}
  </div>;
}

function ConsultationDocuments({ applicationId }: { applicationId: string }) {
  const { user } = useStaffAccess();
  const access = useQuery({ queryKey: ['staffing', user?.id, 'document-access', applicationId], queryFn: ({ signal }) => staffingApi.documentAccess(applicationId, signal), enabled: Boolean(user), retry: false, refetchOnMount: 'always', refetchOnWindowFocus: 'always', refetchOnReconnect: 'always' });
  const contents = useStaffQuery(['contents', applicationId, access.data?.version], signal => documentFormApi.getContents(applicationId, signal), access.isSuccess && access.data.allowed && access.isFetchedAfterMount);
  const [choice, setChoice] = useState<{ id: string; version: number }>();
  const version = access.data?.version;
  const groups = [
    { label: 'Tờ khai', form: true, files: contents.data?.submissions ?? [] },
    { label: 'Giấy tờ đính kèm', form: false, files: contents.data?.supportingDocuments ?? [] },
  ];
  const files = groups.flatMap(group => group.files.map(file => ({ ...file, form: group.form })));
  const available = files.filter(file => file.fileExists);
  const selected = available.find(file => choice?.version === version && choice?.id === file.id) ?? available[0];
  const deniedMessage = 'Không còn quyền xem tài liệu tham vấn. Phiếu có thể đã đóng hoặc hồ sơ đã thay đổi phiên bản hay người phụ trách.';
  return <section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-bold">Tài liệu chỉ đọc</h3>
      <RefreshButton label="Kiểm tra lại quyền xem" loading={access.isFetching} onClick={() => void access.refetch()} />
    </div>
    <QueryState query={access} />
    {access.isSuccess && !access.data.allowed && <p role="alert">{deniedMessage}</p>}
    {access.isSuccess && access.data.allowed && access.isFetchedAfterMount && <>
      <QueryState query={contents} />
      {contents.isSuccess && (files.length === 0 ? <EmptyState title="Hồ sơ chưa có tệp đính kèm hoặc tờ khai." />
        : !selected ? <EmptyState title="Tệp không còn trên kho lưu trữ." />
        : <>
          {files.length > 1 && <p className="text-sm text-slate-600">Chọn tệp bên dưới để xem trước.</p>}
          {groups.filter(group => group.files.length).map(group => <div key={group.label} className="space-y-2">
            <h4 className="text-sm font-semibold">{group.label}</h4>
            <div className="flex flex-wrap gap-2">{group.files.map(file => <Button key={file.id}
              variant={selected.id === file.id ? 'primary' : 'outline'} aria-pressed={selected.id === file.id}
              disabled={!file.fileExists} title={file.fileName} className="max-w-full"
              onClick={() => setChoice({ id: file.id, version: access.data.version })}>
              <span className="truncate">{file.fileName}{!file.fileExists ? ' (tệp không khả dụng)' : ''}</span>
            </Button>)}</div>
          </div>)}
          <DocumentFilePreview key={`${selected.id}-${version}`} fileId={selected.id} fileName={selected.fileName}
            revision={`consultation-${applicationId}-${version}`} accessDeniedMessage={deniedMessage}
            load={async signal => {
              const latest = await staffingApi.documentAccess(applicationId, signal);
              if (!latest.allowed || latest.version !== version) {
                void access.refetch();
                throw new Error(deniedMessage);
              }
              try {
                return await (selected.form ? documentFormApi.officerDownloadSubmission(selected.id, signal) : documentFormApi.downloadSupportingDocument(selected.id, signal));
              } catch (error) {
                if (isAxiosError(error) && [403, 404].includes(error.response?.status ?? 0)) void access.refetch();
                throw error;
              }
            }} />
        </>)}
    </>}
  </section>;
}
// Ngữ cảnh hồ sơ cán bộ phụ trách đang mở: dùng để gửi yêu cầu tham vấn (STAFFING-01)
type RequestContext = { status?: string | null; assignedOfficerId?: string | null; assignmentVersion?: number | null };
export function ApplicationConsultations({ applicationId, context }: { applicationId: string; context?: RequestContext }) {
  const { user, officer, can } = useStaffAccess();
  const query = useStaffQuery(['consultations', applicationId], signal => staffingApi.consultations(applicationId, signal), can('workflow.consultation.read'));
  const [request, setRequest] = useState(false);
  if (!can('workflow.consultation.read')) return <p role="alert">Bạn không có quyền xem tham vấn.</p>;
  // Chỉ cán bộ đang phụ trách hồ sơ đang kiểm tra mới được yêu cầu; mỗi lượt phân công chỉ có một yêu cầu chờ điều phối
  const assignmentVersion = context?.assignmentVersion;
  const assignee = officer && can('workflow.consultation.request') && context?.assignedOfficerId === user?.id && context?.status === 'UNDER_REVIEW' && typeof assignmentVersion === 'number';
  const pending = query.data?.find(item => item.status === 'PENDING_DISPATCH' && item.assignmentVersion === assignmentVersion);
  return <section className="space-y-3"><h3 className="font-bold">Tham vấn chuyên môn</h3>
    <div className="flex flex-wrap gap-2"><RefreshButton loading={query.isFetching} onClick={() => void query.refetch()} />
      {assignee && query.isSuccess && !pending && <Button onClick={() => setRequest(true)}>Yêu cầu tham vấn</Button>}</div>
    {assignee && pending && <p role="note" className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm leading-6 text-amber-900">Đã gửi yêu cầu tham vấn, đang chờ Quản lý cán bộ chọn cán bộ tư vấn. Bạn vẫn là người phụ trách hồ sơ.</p>}
    <QueryState query={query} empty={!query.data?.length} />{!query.isError && <ConsultationCards items={query.data ?? []} />}
    {request && assignee && <ActionForm title="Yêu cầu tham vấn chuyên môn" description="Quản lý cán bộ sẽ chọn cán bộ cùng lĩnh vực để góp ý. Bạn vẫn phụ trách hồ sơ cho đến khi Quản lý cán bộ quyết định khác." fields={[{ name: 'question', label: 'Nội dung cần tham vấn', type: 'textarea', max: 4000 }]}
      submit={v => staffingApi.requestConsultation(applicationId, { expectedAssignmentVersion: assignmentVersion as number, question: v.question })} onClose={() => setRequest(false)} />}
  </section>;
}
const decisionText: Record<string, string> = { DECLINE_REQUEST: 'Từ chối yêu cầu', KEEP_ASSIGNEE: 'Giữ cán bộ đang phụ trách', TRANSFER_TO_SPECIALIST: 'Chuyển hồ sơ cho cán bộ tư vấn' };
type CardAction = { item: Consultation; kind: 'answer' | 'close' | 'dispatch' | ConsultationDecision };
// Đọc lại tham vấn ngay trước khi gửi để không ghi đè thao tác vừa xảy ra ở tab/người khác
async function latestOf(item: Consultation) {
  const latest = (await staffingApi.consultations(item.applicationId)).find(row => row.id === item.id);
  if (!latest || latest.version !== item.version || latest.status !== item.status) throw new Error('Tham vấn đã thay đổi. Đóng biểu mẫu và tải lại trước khi gửi.');
  return latest;
}
function DispatchDialog({ item, onClose }: { item: Consultation; onClose: () => void }) {
  const candidates = useStaffQuery(['specialist-candidates', item.applicationId], signal => staffingApi.specialistCandidates(item.applicationId, signal));
  const ready = !candidates.isFetching && !candidates.isError && !!candidates.data;
  const shiftCheckSkipped = Boolean(candidates.data?.shiftCheckSkipped);
  const options = [...(candidates.data?.items ?? [])].sort((a, b) => Number(b.eligible) - Number(a.eligible)).map(c => ({
    value: c.officerId, label: c.fullName || 'Cán bộ chưa cập nhật tên', disabled: !c.eligible,
    group: c.eligible ? 'Có thể tư vấn' : 'Chưa đủ điều kiện',
    description: c.eligible ? (shiftCheckSkipped ? 'Đủ quyền, đúng lĩnh vực' : 'Đủ quyền, đúng lĩnh vực và đang trong ca') : c.blockingReasons.map(r => officerBlockers[r] || r).join(' · ') || 'Chưa đủ điều kiện',
  }));
  return <ActionForm title="Chọn cán bộ tư vấn" description={`Hồ sơ ${item.applicationCode || item.applicationId}. Người được chọn chỉ góp ý; cán bộ đang phụ trách không thay đổi.`} onClose={onClose}
    fields={[{ name: 'specialistId', label: 'Cán bộ tư vấn', type: 'listbox', placeholder: 'Chọn cán bộ', options: ready ? options : [] }]}
    validate={() => !ready ? 'Danh sách cán bộ chưa tải xong. Vui lòng thử lại.' : undefined}
    submit={async v => staffingApi.dispatchConsultation(await latestOf(item), v.specialistId)}>
    <QueryState query={candidates} empty={ready && !options.length} />
    {shiftCheckSkipped && <ShiftCheckTestNotice />}
    {ready && options.length > 0 && !options.some(o => !o.disabled) && <p role="note" className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-900">Hiện chưa có cán bộ đủ điều kiện. Kiểm tra ca làm, lĩnh vực và quyền của cán bộ, hoặc từ chối yêu cầu kèm lý do.</p>}
  </ActionForm>;
}
function ConsultationCards({ items, onViewApplication }: { items: Consultation[]; onViewApplication?: (id: string) => void }) {
  const { user, manager, officer, can } = useStaffAccess();
  const [action, setAction] = useState<CardAction>();
  const [documents, setDocuments] = useState<string>();
  const dispatcher = manager && can('workflow.dispatch.write');
  const close = () => setAction(undefined);
  // Tham vấn do cán bộ yêu cầu (có dispatchedBy) chỉ chuyển được khi cán bộ tư vấn đồng ý nhận; tham vấn Quản lý cán bộ tự mở thì không cần
  const canTransfer = (item: Consultation) => item.willingToTakeOver === true || !item.dispatchedBy;
  const renderForm = ({ item, kind }: CardAction) => {
    if (kind === 'dispatch') return dispatcher ? <DispatchDialog item={item} onClose={close} /> : null;
    if (kind === 'answer') return officer && can('workflow.consultation.respond') && item.specialistId === user?.id ? <ActionForm title="Trả lời tham vấn" defaultValues={{ text: '', willing: 'no' }}
      fields={[{ name: 'text', label: 'Ý kiến chuyên môn', type: 'textarea', max: 4000 }, { name: 'willing', label: 'Đề nghị về hồ sơ', type: 'select', options: [{ value: 'no', label: 'Chỉ góp ý, không nhận hồ sơ' }, { value: 'yes', label: 'Tôi sẵn sàng tiếp nhận hồ sơ' }] }]}
      submit={async v => staffingApi.answer(await latestOf(item), v.text, v.willing === 'yes')} onClose={close} /> : null;
    if (!dispatcher) return null;
    const description = kind === 'TRANSFER_TO_SPECIALIST' ? `Người phụ trách hồ sơ sẽ chuyển sang ${item.specialistId ? personName(item.specialistId, item.specialistName) : 'cán bộ tư vấn'}. Hệ thống kiểm tra lại ca làm, quyền và lĩnh vực khi lưu và ghi vào lịch sử phân công.`
      : kind === 'KEEP_ASSIGNEE' ? 'Cán bộ đang phụ trách tiếp tục xử lý hồ sơ theo góp ý đã nhận.'
      : kind === 'DECLINE_REQUEST' ? 'Yêu cầu sẽ đóng mà không giao cho cán bộ tư vấn. Người gửi sẽ thấy lý do.' : undefined;
    return <ActionForm title={kind === 'close' ? 'Đóng tham vấn' : decisionText[kind]} description={description} fields={[{ name: 'text', label: kind === 'close' ? 'Lý do đóng' : 'Lý do quyết định', type: 'textarea', max: 4000 }]}
      submit={async v => {
        const latest = await latestOf(item);
        // Chuyển hồ sơ: BE yêu cầu revision phân công của hồ sơ trùng với revision lúc mở tham vấn
        return kind === 'close' ? staffingApi.close(latest, v.text) : staffingApi.close(latest, v.text, kind, latest.assignmentVersion);
      }} onClose={close} />;
  };
  return <div className="grid min-w-0 gap-4">{items.map(item => <article key={item.id} className="staff-card"><div className="staff-card-heading"><StaffStatus value={item.status} /><time dateTime={item.createdAtUtc} className="text-sm text-slate-500">{dateText(item.createdAtUtc)}</time></div>
    <div className="staff-note"><span className="staff-meta">Câu hỏi tham vấn</span><h3 className="!font-semibold">{item.question}</h3></div>
    {item.answer && <div className="staff-note rounded-lg border border-emerald-100 bg-emerald-50 p-4"><span className="staff-meta">Ý kiến chuyên môn</span><p>{item.answer}</p>{item.dispatchedBy && <p className="mt-2 text-sm font-medium text-emerald-900">{item.willingToTakeOver ? 'Cán bộ tư vấn sẵn sàng tiếp nhận hồ sơ.' : 'Cán bộ tư vấn chỉ góp ý, không đề nghị nhận hồ sơ.'}</p>}</div>}
    {item.decision && <div className="staff-note"><span className="staff-meta">Quyết định</span><p className="font-semibold">{decisionText[item.decision] || item.decision}</p></div>}
    {item.closeReason && <div className="staff-note"><span className="staff-meta">{item.decision ? 'Lý do quyết định' : 'Lý do đóng'}</span><p>{item.closeReason}</p></div>}
    <dl className="staff-consult-meta"><div><dt>Hồ sơ</dt><dd>{item.applicationCode || <span title={item.applicationId}>Chưa có mã hồ sơ</span>}</dd></div><div><dt>Người hỏi</dt><dd>{personName(item.requestedBy, item.requestedByName)}</dd></div><div><dt>Người được hỏi</dt><dd>{item.specialistId ? personName(item.specialistId, item.specialistName) : 'Chờ chọn cán bộ'}</dd></div>{item.status === 'CLOSED' && item.closedByName && <div><dt>Người đóng</dt><dd>{item.closedByName}</dd></div>}</dl>
    {dispatcher && item.status === 'ANSWERED' && !canTransfer(item) && <p role="note" className="text-sm text-slate-600">Cán bộ tư vấn chưa đồng ý nhận hồ sơ nên chỉ có thể giữ cán bộ đang phụ trách.</p>}
    <div className="staff-card-footer">
    {onViewApplication && <Button variant="outline" onClick={() => onViewApplication(item.applicationId)}>Xem tham vấn cùng hồ sơ</Button>}
    {officer && item.specialistId === user?.id && item.status === 'OPEN' && can('workflow.consultation.respond') && <Button onClick={() => setAction({ item, kind: 'answer' })}>Trả lời</Button>}
    {dispatcher && item.status === 'PENDING_DISPATCH' && <><Button onClick={() => setAction({ item, kind: 'dispatch' })}>Chọn cán bộ tư vấn</Button><Button variant="outline" onClick={() => setAction({ item, kind: 'DECLINE_REQUEST' })}>Từ chối yêu cầu</Button></>}
    {dispatcher && item.status === 'OPEN' && <Button variant="outline" onClick={() => setAction({ item, kind: 'close' })}>Đóng tham vấn</Button>}
    {dispatcher && item.status === 'ANSWERED' && <><Button variant="outline" onClick={() => setAction({ item, kind: 'KEEP_ASSIGNEE' })}>Giữ cán bộ phụ trách</Button>{canTransfer(item) && <Button onClick={() => setAction({ item, kind: 'TRANSFER_TO_SPECIALIST' })}>Chuyển hồ sơ cho cán bộ tư vấn</Button>}</>}
    {officer && item.specialistId === user?.id && item.status !== 'CLOSED' && can('workflow.consultation.respond') && <Button variant="outline" onClick={() => setDocuments(item.applicationId)}>Xem tài liệu</Button>}
  </div></article>)}
    {action && renderForm(action)}
    {documents && officer && can('workflow.consultation.respond') && <Modal open onOpenChange={open => !open && setDocuments(undefined)} title="Tài liệu tham vấn" className="sm:max-w-4xl"><ConsultationWorkspace applicationId={documents} /></Modal>}
  </div>;
}
export function ConsultationPanel({ application }: { application: DispatchApplication }) {
  const { manager, can } = useStaffAccess();
  const query = useStaffQuery(['consultations', application.id], signal => staffingApi.consultations(application.id, signal));
  const [create, setCreate] = useState(false);
  const candidates = useStaffQuery(['specialist-candidates', application.id], signal => staffingApi.specialistCandidates(application.id, signal), create && manager && can('workflow.dispatch.write'));
  const candidatesReady = candidates.isSuccess && !candidates.isFetching;
  return <section className="space-y-3"><RefreshButton label="Làm mới tham vấn" loading={query.isFetching} onClick={() => void query.refetch()} />
    {manager && can('workflow.dispatch.write') && application.status === 'UNDER_REVIEW' && application.assignedOfficerId && <Button onClick={() => setCreate(true)}>Gửi yêu cầu tham vấn</Button>}
    {/* Backend chỉ cho tham vấn hồ sơ đang kiểm tra và đã có cán bộ phụ trách: giải thích khi chưa đủ điều kiện */}
    {manager && can('workflow.dispatch.write') && (application.status !== 'UNDER_REVIEW' || !application.assignedOfficerId) && <p role="note" className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm leading-6 text-amber-900">
      Chỉ gửi được yêu cầu tham vấn khi hồ sơ <strong>đang kiểm tra</strong> và <strong>đã có cán bộ phụ trách</strong>.
      {!application.assignedOfficerId ? ' Hồ sơ này chưa được phân công: đóng hộp thoại và bấm "Phân công" cho một cán bộ trước.' : ' Hồ sơ này không còn ở bước kiểm tra nên không tạo tham vấn mới được.'}
    </p>}
    <QueryState query={query} empty={!query.data?.length} />{!query.isError && <ConsultationCards items={query.data ?? []} />}
    {create && <ActionForm title="Gửi yêu cầu tham vấn" description="Hệ thống sẽ chuyển yêu cầu đến chuyên viên cùng lĩnh vực đang trong ca trực để hỗ trợ giải đáp." fields={[
      { name: 'specialistId', label: 'Chuyên viên', type: 'listbox', placeholder: 'Chọn chuyên viên', options: candidatesReady ? candidates.data.items.map(o => ({ value: o.officerId, label: o.fullName || 'Cán bộ chưa cập nhật tên', disabled: !o.eligible, description: o.blockingReasons.map(reason => officerBlockers[reason] || reason).join(' · ') })) : [] },
      { name: 'question', label: 'Câu hỏi', type: 'textarea', max: 4000 },
    ]} validate={v => !candidatesReady || !candidates.data.items.some(o => o.officerId === v.specialistId && o.eligible) ? 'Vui lòng chọn chuyên viên đủ điều kiện.' : undefined} submit={v => staffingApi.createConsultation(application.id, { specialistId: v.specialistId, expectedAssignmentVersion: application.assignmentVersion, question: v.question })} onClose={() => setCreate(false)}><QueryState query={candidates} empty={candidatesReady && !candidates.data.items.length} />{candidates.data?.shiftCheckSkipped && <ShiftCheckTestNotice />}</ActionForm>}
  </section>;
}
const inboxFilters = [{ value: '', label: 'Tất cả trạng thái' }, { value: 'PENDING_DISPATCH', label: 'Chờ điều phối' }, { value: 'OPEN', label: 'Chờ trả lời' }, { value: 'ANSWERED', label: 'Đã trả lời' }, { value: 'CLOSED', label: 'Đã đóng' }];
export function ConsultationsView() {
  const { manager, can } = useStaffAccess();
  const [page, setPage] = useState(1);
  // Quản lý cán bộ mở hộp thư thấy ngay các yêu cầu đang chờ điều phối
  const [status, setStatus] = useState(manager ? 'PENDING_DISPATCH' : '');
  const query = useStaffQuery(['inbox', status, page], signal => staffingApi.inbox(page, signal, status), can('workflow.consultation.read'));
  const [applicationId, setApplicationId] = useState<string>();
  const byApplication = useStaffQuery(['consultations', applicationId], signal => staffingApi.consultations(applicationId!, signal), Boolean(applicationId) && can('workflow.consultation.read'));
  if (!can('workflow.consultation.read')) return <p role="alert">Bạn không có quyền xem tham vấn.</p>;
  return <section className="staff-workspace"><StaffHeading title="Hộp thư tham vấn chuyên môn" description="Quản lý cán bộ xem và điều phối tham vấn trong phường; cán bộ xem tham vấn mình đã gửi hoặc được giao.">
    <label className="grid gap-1 text-sm font-medium">Trạng thái<select className={fieldClass} value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>{inboxFilters.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}</select></label>
    <RefreshButton loading={query.isFetching} onClick={() => void query.refetch()} /></StaffHeading><QueryState query={query} empty={!query.data?.items.length} />{!query.isError && !query.isPending && <ConsultationCards items={query.data?.items ?? []} onViewApplication={setApplicationId} />}<Pager page={page} total={query.data?.total ?? 0} setPage={setPage} />
    {applicationId && <Modal open onOpenChange={v => !v && setApplicationId(undefined)} title="Tham vấn theo hồ sơ"><QueryState query={byApplication} empty={!byApplication.data?.length} />{!byApplication.isError && <ConsultationCards items={byApplication.data ?? []} />}</Modal>}
  </section>;
}
