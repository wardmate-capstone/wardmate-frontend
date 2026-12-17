import { useCallback, useRef, useState } from 'react';
import { formatDateTime } from '@/lib/dateFormat';
import { Modal, Button, Input, Pagination, ListSkeleton, EmptyState } from '@/components/ui';
import { ProcedureFeedback } from '@/components/ui/ProcedureFeedback';
import { useProcedureQuery } from '@/hooks/useProcedureQuery';
import { useClientPagination } from '@/hooks/useClientPagination';
import { procedureApi, procedureError, type Category, type ProcedureSummary, type ProcedureVersion } from '@/lib/api/procedures';
import { ProcedureApiEditor } from './ProcedureApiEditor';
import { PdfSource } from './ProcedureDraftWorkspace';
import { toast } from '@/components/ui/Toast';

interface ProcedureVersionsModalProps {
  procedure: ProcedureSummary | null;
  categories: Category[];
  onClose: () => void;
  onChanged: () => void;
  readOnly?: boolean;
}

export function ProcedureVersionsModal({ procedure, categories, onClose, onChanged, readOnly = false }: ProcedureVersionsModalProps) {
  const [rollback, setRollback] = useState<ProcedureVersion>();
  const [reason, setReason] = useState('');
  const [decisionNumber, setDecisionNumber] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const versions = useProcedureQuery(
    useCallback(
      (signal: AbortSignal) => (procedure ? procedureApi.versions(procedure.id, signal) : Promise.resolve([])),
      [procedure]
    )
  );
  // Mỗi phiên bản chứa trọn nội dung thủ tục nên chỉ dựng 5 bản một trang.
  const versionPager = useClientPagination(versions.data ?? [], 5, procedure?.id);

  return (
    <Modal
      open={!!procedure}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Lịch sử phiên bản: ${procedure?.title ?? ''}`}
      description={`Mã thủ tục: ${procedure?.procedureCode ?? ''}`}
      className="sm:max-w-4xl"
      footer={<Button variant="outline" onClick={onClose}>Đóng</Button>}
    >
      <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
        <ProcedureFeedback error={versions.error} retry={versions.refresh} />
        {versions.loading && <ListSkeleton rows={4} />}

        {versions.data?.length === 0 && !versions.loading && (
          <EmptyState title="Chưa có phiên bản." />
        )}

        {procedure && versionPager.pageItems.map((version) => (
          <details key={version.id} className="rounded-xl border border-slate-200 bg-white p-4 transition-all">
            <summary className="cursor-pointer font-semibold text-slate-900 select-none">
              Phiên bản {version.versionNumber} · {version.decisionNumber ? `QĐ: ${version.decisionNumber}` : 'Chưa có số quyết định'} · Ngày hiệu lực: {version.effectiveDate}
            </summary>
            <div className="mt-3 space-y-3 pt-3 border-t border-slate-100 text-sm">
              <p className="text-xs text-slate-500">
                Thời điểm ghi nhận bản lưu: {formatDateTime(version.createdAt)}
              </p>
              <ProcedureApiEditor
                value={version.snapshotData}
                categories={categories}
                onChange={() => {}}
                disabled
              />
              {version.pdfFileName && (
                <div><p className="mb-2 text-xs italic text-slate-600">Tệp PDF đính kèm: {version.pdfFileName}</p><PdfSource id={procedure!.id} versionId={version.id} /></div>
              )}
              {!readOnly && <Button size="small" variant="outline" onClick={() => { setRollback(version); setReason(''); setDecisionNumber(''); setEffectiveDate(''); setError(''); }}>Khôi phục phiên bản này</Button>}
            </div>
          </details>
        ))}
        {versionPager.paged && <Pagination page={versionPager.page} total={versionPager.total} pageSize={versionPager.pageSize} onPageChange={versionPager.setPage} unit="phiên bản" label="Phân trang phiên bản" />}
      </div>
      <Modal open={!readOnly && !!rollback} onOpenChange={open => { if (!open && !busy) setRollback(undefined); }} title={`Khôi phục phiên bản ${rollback?.versionNumber ?? ''}`} description="Nội dung của phiên bản này sẽ được khôi phục thành bản mới. Các phiên bản cũ vẫn được giữ lại." footer={<Button loading={busy} onClick={async () => { if (readOnly || lock.current || !procedure || !rollback) return; lock.current = true; setBusy(true); setError(''); try { if (!reason.trim() || !decisionNumber.trim() || !effectiveDate) throw new Error('Nhập đủ lý do, số quyết định và ngày hiệu lực.'); await procedureApi.rollback(procedure.id, rollback.versionNumber, { reason: reason.trim(), decisionNumber: decisionNumber.trim(), effectiveDate }); setRollback(undefined); versions.refresh(); onChanged(); toast.success('Đã khôi phục nội dung và tạo phiên bản mới.'); } catch (e) { setError(procedureError(e)); } finally { setBusy(false); lock.current = false; } }}>Xác nhận khôi phục</Button>}>
        <ProcedureFeedback error={error} /><div className="space-y-4"><Input label="Lý do khôi phục" value={reason} disabled={busy} onChange={e => setReason(e.target.value)} /><Input label="Số quyết định" value={decisionNumber} disabled={busy} onChange={e => setDecisionNumber(e.target.value)} /><Input label="Ngày hiệu lực" type="date" value={effectiveDate} disabled={busy} onChange={e => setEffectiveDate(e.target.value)} /></div>
      </Modal>
    </Modal>
  );
}
