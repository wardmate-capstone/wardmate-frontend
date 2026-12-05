import { useRef, useState } from 'react';
import { formatDateTime } from '@/lib/dateFormat';
import { Button, ListSkeleton, toast } from '@/components/ui';
import { useApplicationContents, useDocumentMutations, useGeneratedDocuments } from '@/hooks/useDocumentForms';
import { documentFormApi, documentFormError, type GeneratedDocumentDto } from '@/lib/api/documentForms';
import { displayDocumentFileName } from '@/lib/documentFileName';
import { DocumentFilePreview } from '@/components/documents/DocumentFilePreview';
import { latestPdf, pdfIsCurrent } from '@/lib/generatedPdf';

/** Mount only after Workflow confirms DOCUMENTS_READY. */
export function GeneratedDocumentsPanel({ applicationId }: { applicationId: string }) {
  const contents = useApplicationContents(applicationId);
  const generated = useGeneratedDocuments(applicationId);
  const mutations = useDocumentMutations();
  const [selected, setSelected] = useState<GeneratedDocumentDto>();
  const [error, setError] = useState('');
  const lock = useRef(false);
  const approved = contents.data?.submissions.filter(x => ['ReadyForDownload', 'Approved'].includes(x.status)) ?? [];
  const knownIds = new Set(contents.data?.submissions.map(x => x.id));
  const unmatched = generated.data?.filter(x => !x.submissionId || !knownIds.has(x.submissionId)) ?? [];
  // PDF-DEDUP-1205: mỗi tờ khai chỉ hiện bản PDF mới nhất; bản trùng cũ ẩn đi.
  // Bản không gắn tờ khai (dữ liệu cũ) vẫn hiện đủ vì không biết bản nào trùng bản nào.
  function renderPdfs(items: GeneratedDocumentDto[], onlyLatest = true) {
    const latest = latestPdf(items);
    const shown = onlyLatest ? (latest ? [latest] : []) : items;
    return shown.length ? <ul className="space-y-2">{shown.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"><span>PDF · {formatDateTime(item.createdAtUtc)}</span><Button variant="outline" size="small" onClick={() => setSelected(item)}>Xem và tải PDF</Button></li>)}</ul> : <p className="text-sm text-slate-600">Chưa có bản PDF.</p>;
  }
  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
    <h3 className="font-bold text-slate-900">Bản PDF sau tiền kiểm</h3>
    <p className="text-sm text-slate-600">PDF được tạo từ tờ khai đã lưu và được xác nhận sẵn sàng. Không thay thế việc tiếp nhận hồ sơ chính thức.</p>
    {(contents.isPending || generated.isPending) && <ListSkeleton rows={2} />}
    {(contents.isError || generated.isError) && <div role="alert"><p>{documentFormError(contents.error || generated.error)}</p><Button variant="outline" onClick={() => { void contents.refetch(); void generated.refetch(); }}>Thử lại</Button></div>}
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    {approved.map(item => {
      const pdfs = generated.data?.filter(x => x.submissionId === item.id) ?? [];
      // Chỉ cho tạo khi chưa có PDF, hoặc tờ khai được cập nhật (cán bộ xác nhận lại) sau bản PDF gần nhất.
      const canGenerate = generated.isSuccess && !pdfIsCurrent(latestPdf(pdfs), item.updatedAtUtc);
      const creating = mutations.generatePdf.isPending && mutations.generatePdf.variables?.submissionId === item.id;
      return <div key={item.id} className="space-y-3 rounded-xl border p-4"><h4 className="break-all font-semibold">{item.fileName}</h4>
        {(canGenerate || creating) && <Button size="small" disabled={!item.fileExists || mutations.generatePdf.isPending || generated.isFetching} loading={creating} onClick={async () => {
          if (lock.current) return; lock.current = true; setError('');
          try { await mutations.generatePdf.mutateAsync({ applicationId, submissionId: item.id }); await generated.refetch(); toast.success('Đã tạo bản PDF sau tiền kiểm.'); }
          catch (err) { setError(documentFormError(err)); }
          finally { lock.current = false; }
        }}>{pdfs.length ? 'Tạo lại PDF' : 'Tạo PDF'}: {displayDocumentFileName(item.fileName)}</Button>}
        {pdfs.length > 0 && canGenerate && <p className="text-xs text-amber-800">Tờ khai đã được cập nhật sau bản PDF hiện có. Bạn nên tạo lại PDF.</p>}
        {!item.fileExists && <p role="alert">Không tìm thấy tệp tờ khai.</p>}{renderPdfs(pdfs)}</div>;
    })}
    {contents.isSuccess && !approved.length && <p>Chưa có tờ khai sẵn sàng để tạo PDF.</p>}
    {!!unmatched.length && <div className="space-y-2"><h4 className="font-semibold">Bản PDF chưa gắn với tờ khai nào</h4>{renderPdfs(unmatched, false)}</div>}
    {selected && <div className="space-y-3"><h4 className="font-semibold">Bản PDF được chọn</h4><DocumentFilePreview key={selected.id} fileId={selected.id} fileName={`ban-khai-${selected.id}.pdf`} load={signal => documentFormApi.downloadGeneratedDocument(selected.id, signal)} /></div>}
  </section>;
}
