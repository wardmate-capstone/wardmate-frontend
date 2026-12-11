import { useState } from 'react';
import { Modal } from '@/components/ui';
import { DocumentFilePreview } from '@/components/documents/DocumentFilePreview';
import { DocxChangeList, usePreviewHighlights } from '@/components/documents/DocxChangeHighlights';
import { useFileVersionDiff } from '@/hooks/useDocumentForms';
import { documentFormApi, documentFormError, type FileVersionDto } from '@/lib/api/documentForms';
import { displayDocumentFileName } from '@/lib/documentFileName';

/**
 * So sánh tờ khai Word hai lần gửi trên một màn: bản cũ bên trái, bản mới ở giữa (đoạn thay đổi tô ở cả hai bên),
 * danh sách thay đổi bên phải bấm để cùng cuộn hai bên tới đúng chỗ. Chỉ xem, không bình luận.
 * Dùng lại API so sánh tờ khai (theo đoạn hoặc theo ô điền), không cần thêm API.
 */
export function DocxCompareModal({ applicationId, before, after, checklistId, label, fromVersion, toVersion, onClose }: {
  applicationId: string;
  before: FileVersionDto;
  after: FileVersionDto;
  checklistId: string;
  label: string;
  fromVersion: number;
  toVersion: number;
  onClose: () => void;
}) {
  const diff = useFileVersionDiff(applicationId, fromVersion, toVersion, checklistId);
  const [oldDoc, setOldDoc] = useState<Document>();
  const [newDoc, setNewDoc] = useState<Document>();
  const [active, setActive] = useState<string>();
  const oldSide = usePreviewHighlights(oldDoc, diff.data, 'old', active);
  const newSide = usePreviewHighlights(newDoc, diff.data, 'new', active);
  // Một bên không dựng được (tệp cũ mất khỏi kho…) vẫn nhảy được ở bên còn lại
  const located = oldSide.targets || newSide.targets;

  const select = (key: string) => {
    setActive(key);
    newSide.reveal(key);
    oldSide.reveal(key);
  };

  const pane = (file: FileVersionDto, title: string, onReady: (doc: Document) => void) => (
    <section aria-label={title} className="min-w-0 space-y-2">
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      <DocumentFilePreview
        fileId={`file-version-${file.id}`}
        fileName={file.fileName}
        load={signal => documentFormApi.downloadFileVersion(applicationId, file.id, signal)}
        onDocxReady={onReady}
        frameClassName="h-[55dvh] min-h-80 xl:h-[calc(94dvh-17rem)]"
      />
    </section>
  );

  return (
    <Modal
      open
      onOpenChange={open => { if (!open) onClose(); }}
      title="So sánh 2 bản tờ khai"
      description={`${label} · ${displayDocumentFileName(after.fileName)}`}
      className="sm:max-h-[96dvh] sm:max-w-[min(110rem,calc(100%-2rem))]"
      bodyClassName="p-4"
    >
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_20rem]">
        {pane(before, `Lần gửi ${fromVersion} (bản cũ)`, setOldDoc)}
        {pane(after, `Lần gửi ${toVersion} (bản mới)`, setNewDoc)}
        <aside aria-label="Danh sách thay đổi" className="rounded-xl border border-slate-200 bg-slate-50/60 lg:col-span-2 xl:col-span-1 xl:max-h-[calc(94dvh-10rem)]">
          <DocxChangeList
            className="h-full max-xl:max-h-72"
            changes={diff.data}
            isPending={diff.isPending}
            error={diff.isError ? documentFormError(diff.error) : undefined}
            onRetry={() => void diff.refetch()}
            retrying={diff.isFetching}
            active={active}
            onSelect={select}
            canJump={located ? key => Boolean(oldSide.targets?.get(key)?.length || newSide.targets?.get(key)?.length) : undefined}
          />
        </aside>
      </div>
    </Modal>
  );
}
