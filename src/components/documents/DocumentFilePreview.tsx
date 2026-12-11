import { useEffect, useState } from 'react';
import axios from 'axios';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/authStore';
import { Button, Skeleton } from '@/components/ui';
import { DocxPreview } from '@/components/forms/DocxPreview';
import { documentFormError, downloadBlob, isDocumentFileMissing } from '@/lib/api/documentForms';

type BinaryLoader = (signal: AbortSignal) => Promise<{ blob: Blob; fileName: string }>;

/** Binary is fetched only for the selected file, through the authenticated client. */
export function DocumentFilePreview({ fileId, fileName, load, revision = '', accessDeniedMessage, fileMissingMessage, onDocxReady, frameClassName, bare = false }: {
  fileId: string; fileName: string; load: BinaryLoader; revision?: string; accessDeniedMessage?: string; fileMissingMessage?: string;
  /** Chỉ với tệp Word: tài liệu đã dựng trong khung xem trước */
  onDocxReady?: (doc: Document) => void;
  frameClassName?: string;
  /** Chỉ hiện nội dung: không nút "Tải xuống", không thanh thu phóng (khung so sánh lần gửi trong trình soạn thảo). */
  bare?: boolean;
}) {
  const userId = useAuthStore(s => s.user?.id);
  const binary = useQuery({ queryKey: ['document-binary', userId, fileId, revision], queryFn: ({ signal }) => load(signal), enabled: Boolean(userId), gcTime: 0 });
  return <div className={bare ? 'h-full' : 'space-y-3'}>
    {binary.isPending && (
      <div role="status" aria-label="Đang tải tệp" className="space-y-3 py-2">
        <Skeleton className="h-9 w-36 rounded-lg" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    )}
    {binary.isError && (isDocumentFileMissing(binary.error)
      ? <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{fileMissingMessage ?? documentFormError(binary.error)}</p>
      : <div role="alert"><p>{accessDeniedMessage && axios.isAxiosError(binary.error) && binary.error.response?.status === 403 ? accessDeniedMessage : documentFormError(binary.error)}</p><Button variant="outline" onClick={() => void binary.refetch()}>Thử tải lại tệp</Button></div>)}
    {binary.data && <>{!bare && <Button size="small" variant="outline" title={fileName} aria-label={`Tải xuống ${fileName}`} onClick={() => downloadBlob(binary.data.blob, binary.data.fileName === 'tai-lieu' ? fileName : binary.data.fileName)}>Tải xuống</Button>}<BinaryPreview key={`${fileId}-${revision}`} blob={binary.data.blob} fileName={fileName} onDocxReady={onDocxReady} frameClassName={frameClassName} bare={bare} /></>}
  </div>;
}

export function BinaryPreview({ blob, fileName, onDocxReady, frameClassName, bare }: { blob: Blob; fileName: string; onDocxReady?: (doc: Document) => void; frameClassName?: string; bare?: boolean }) {
  const [url, setUrl] = useState('');
  useEffect(() => { const next = URL.createObjectURL(blob); setUrl(next); return () => URL.revokeObjectURL(next); }, [blob]);
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (ext === 'docx') return <DocxPreview key={url} blob={blob} onReady={onDocxReady} frameClassName={frameClassName} bare={bare} />;
  if (['png', 'jpg', 'jpeg'].includes(ext || '')) return url ? <img src={url} alt={fileName} className="mx-auto max-h-[60vh] max-w-full object-contain" /> : null;
  // Mở PDF vừa khít chiều ngang khung xem (#view=FitH) thay vì mức thu phóng mặc định ~80% của trình duyệt.
  if (ext === 'pdf') return url ? <iframe src={`${url}#view=FitH`} title={`Nội dung ${fileName}`} className="h-[70vh] w-full rounded-xl border" /> : null;
  return <p className="text-sm text-slate-600">Tải tệp về để xem bằng ứng dụng phù hợp. Bản xem trước không thay thế việc kiểm tra trong Word; ghi chú Word cần mở trong Word.</p>;
}
