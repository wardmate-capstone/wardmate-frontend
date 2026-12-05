import { useEffect, useRef, useState } from 'react';
import {
  DocxEditor,
  runToolbarCommand,
  toolbarCommandState,
  type DocxEditorRef,
  type Editor,
  type ChromeSlotId,
  type EditorSnapshot,
} from '@docx-editor.dev/react';
import { packagedFonts } from '@docx-editor.dev/fonts';
import '@docx-editor.dev/core/styles/editor.css';
import {
  ArrowLeft,
  ArrowUUpLeft,
  ArrowUUpRight,
  TextB,
  TextItalic,
  TextUnderline,
  TextStrikethrough,
  TextAlignLeft,
  TextAlignCenter,
  TextAlignRight,
  TextAlignJustify,
  ListBullets,
  ListNumbers,
  FileDoc,
  DownloadSimple,
  FloppyDisk,
  X,
  SidebarSimple,
  CheckCircle,
  Warning,
  Info,
  ChatCircleDots,
  ChatCircleText,
  Trash,
} from '@phosphor-icons/react';
import { Button } from '@/components/ui';
import { BrandMark } from '@/components/brand/BrandMark';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { documentFormError, downloadBlob, validateDocumentFile } from '@/lib/api/documentForms';
import { displayDocumentFileName } from '@/lib/documentFileName';
import { formatDateTime } from '@/lib/dateFormat';
import {
  addDocxComments,
  MAX_COMMENT_LENGTH,
  readDocxComments,
  type DocxComment,
  type DocxCommentDraft,
} from '@/lib/docxComments';

const fonts = packagedFonts();

const tools: { id: ChromeSlotId; label: string; icon: typeof TextB }[] = [
  { id: 'history.undo', label: 'Hoàn tác', icon: ArrowUUpLeft },
  { id: 'history.redo', label: 'Làm lại', icon: ArrowUUpRight },
  { id: 'text.bold', label: 'In đậm', icon: TextB },
  { id: 'text.italic', label: 'In nghiêng', icon: TextItalic },
  { id: 'text.underline', label: 'Gạch chân', icon: TextUnderline },
  { id: 'text.strike', label: 'Gạch ngang', icon: TextStrikethrough },
  { id: 'alignment.left', label: 'Căn trái', icon: TextAlignLeft },
  { id: 'alignment.center', label: 'Căn giữa', icon: TextAlignCenter },
  { id: 'alignment.right', label: 'Căn phải', icon: TextAlignRight },
  { id: 'alignment.justify', label: 'Căn đều', icon: TextAlignJustify },
  { id: 'list.bullet', label: 'Danh sách dấu đầu dòng', icon: ListBullets },
  { id: 'list.numbered', label: 'Danh sách đánh số', icon: ListNumbers },
];

// Bảng bên phải: trên điện thoại phủ lên vùng tài liệu, từ sm trở lên nằm cạnh tài liệu.
const sidePanelClass =
  'absolute inset-y-0 right-0 z-20 flex w-full max-w-sm min-h-0 flex-col border-l border-slate-300 bg-white shadow-xl sm:relative sm:w-80 sm:shrink-0 animate-in slide-in-from-right duration-200';

const paraIdOf = (target: unknown) =>
  target && typeof target === 'object' && 'paraId' in target && typeof target.paraId === 'string' ? target.paraId : undefined;

const selectClass =
  'min-h-9 max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs sm:text-sm text-slate-800 shadow-2xs focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-100 disabled:opacity-50';

const vi = {
  editor: {
    documentContent: 'Nội dung tài liệu',
    documentViewport: 'Các trang tài liệu',
    previewContent: 'Xem trước thay đổi',
    showDocumentOutline: 'Mục lục tài liệu',
    linkCopied: 'Đã sao chép liên kết',
    fontSubstitutionNotice: 'Đang dùng phông thay thế: {fonts}',
  },
  common: {
    cancel: 'Hủy',
    apply: 'Áp dụng',
    close: 'Đóng',
    comment: 'Bình luận',
    dismiss: 'Đóng thông báo',
  },
  headerFooter: {
    chromeAriaLabel: 'Chỉnh sửa đầu trang và chân trang',
    header: 'Đầu trang',
    footer: 'Chân trang',
    firstPageHeader: 'Đầu trang đầu tiên',
    firstPageFooter: 'Chân trang đầu tiên',
    evenPageHeader: 'Đầu trang chẵn',
    evenPageFooter: 'Chân trang chẵn',
    sameAsPrevious: 'Giống phần trước',
    sameAsPreviousHint: 'Thay đổi cũng áp dụng cho các trang của phần trước.',
    options: 'Tùy chọn',
    differentFirstPage: 'Trang đầu khác biệt',
    differentOddEven: 'Trang chẵn lẻ khác nhau',
    differentOddEvenHint: 'Áp dụng cho toàn bộ tài liệu.',
    linkToPrevious: 'Liên kết phần trước',
    unlinkFromPrevious: 'Hủy liên kết phần trước',
    headerDistance: 'Khoảng cách đầu trang',
    footerDistance: 'Khoảng cách chân trang',
    removeHeader: 'Xóa đầu trang',
    removeFooter: 'Xóa chân trang',
    insertPageNumber: 'Chèn số trang hiện tại',
    insertTotalPages: 'Chèn tổng số trang',
    insertSectionPages: 'Chèn số trang của phần',
    insertPageXofY: 'Chèn trang X trên Y',
  },
  image: {
    unsupportedFormat: 'Định dạng ảnh chưa hỗ trợ ({format})',
    nonPictureGraphic: 'Đồ họa chưa hỗ trợ ({kind})',
    missingResource: 'Không tìm thấy ảnh',
    externalResource: 'Chưa tải ảnh bên ngoài',
    invalidResource: 'Ảnh không hợp lệ',
    contentMismatch: 'Tệp ảnh bị lỗi hoặc không đúng loại ảnh',
    decodeFailed: 'Không đọc được ảnh',
    resourceLimit: 'Ảnh vượt giới hạn kích thước',
    pendingResource: 'Đang tải ảnh',
  },
};

export interface DocxOnlineEditorProps {
  sourceKey: string;
  title: string;
  subtitle?: string;
  load: (signal: AbortSignal) => Promise<{ blob: Blob; fileName: string }>;
  onSave?: (file: File) => Promise<void>;
  onClose: () => void;
  readOnly?: boolean;
  author: string;
  referenceData?: { label: string; value: string }[];
  errorMessage?: (error: unknown) => string;
  saveLabel?: string;
  savedLabel?: string;
  saveAndCloseLabel?: string;
  /** Cho phép bôi đen văn bản và thêm bình luận Word (dùng cho cán bộ thụ lý). */
  commentable?: boolean;
}

export default function DocxOnlineEditor({
  sourceKey,
  title,
  subtitle,
  load,
  onSave,
  onClose,
  readOnly = false,
  author,
  referenceData,
  errorMessage = documentFormError,
  saveLabel = 'Lưu vào hồ sơ',
  savedLabel = 'Đã lưu vào hồ sơ',
  saveAndCloseLabel,
  commentable = false,
}: DocxOnlineEditorProps) {
  const editorRef = useRef<DocxEditorRef>(null);
  const loader = useRef(load);
  /** Bản tệp gần nhất đã tải/lưu, dùng để ghi bình luận khi cán bộ không sửa chữ. */
  const source = useRef<Uint8Array>(undefined);
  const unsubscribe = useRef<(() => void)[]>([]);
  const lock = useRef(false);
  const revision = useRef(0);
  const [bytes, setBytes] = useState<Uint8Array>();
  const [name, setName] = useState('ban-khai.docx');
  const [snapshot, setSnapshot] = useState<EditorSnapshot>();
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [compatibilityWarning, setCompatibilityWarning] = useState(false);
  const [panel, setPanel] = useState<'reference' | 'comments' | null>(referenceData && referenceData.length > 0 ? 'reference' : null);
  const [comments, setComments] = useState<DocxComment[]>([]);
  const [drafts, setDrafts] = useState<DocxCommentDraft[]>([]);
  const [composer, setComposer] = useState<Omit<DocxCommentDraft, 'key' | 'text' | 'createdAt'>>();
  const [composerText, setComposerText] = useState('');
  const [composerError, setComposerError] = useState('');

  const guard = useUnsavedChanges(dirty || drafts.length > 0, busy);

  useEffect(() => {
    loader.current = load;
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setBytes(undefined);
    setSnapshot(undefined);
    setDirty(false);
    setSaved(false);
    setCompatibilityWarning(false);
    setComments([]);
    setDrafts([]);
    setComposer(undefined);
    source.current = undefined;

    void loader
      .current(controller.signal)
      .then(async (file) => {
        // FE-10: tên tải về là tên trong kho (mã + "_" + tên, có thể lặp đuôi); bỏ trước khi lưu lại để không ghi mã vào tên tờ khai
        const cleanName = displayDocumentFileName(file.fileName, 'ban-khai.docx');
        const fileName = cleanName.toLowerCase().endsWith('.docx') ? cleanName : 'ban-khai.docx';
        const issue = validateDocumentFile(new File([file.blob], fileName), true);
        if (issue) throw new Error(issue);
        const data = new Uint8Array(await file.blob.arrayBuffer());
        // Không đọc được bình luận thì vẫn mở tài liệu bình thường.
        const existing = await readDocxComments(data).catch(() => []);
        if (!controller.signal.aborted) {
          source.current = data;
          setName(fileName);
          setBytes(data);
          setComments(existing);
          // Người xem tờ khai có ghi chú của cán bộ: mở sẵn bảng bình luận.
          if (existing.length && !commentable) setPanel((current) => current ?? 'comments');
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(errorMessage(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
      unsubscribe.current.forEach((dispose) => dispose());
      unsubscribe.current = [];
    };
  }, [sourceKey, retry, errorMessage, commentable]);

  function ready(editor: Editor) {
    unsubscribe.current.forEach((dispose) => dispose());
    const update = () => setSnapshot(editor.snapshot());
    update();
    unsubscribe.current = [
      editor.on('selectionChange', update),
      editor.on('change', update),
      editor.on('error', () => {
        if (editor.snapshot().parseError) {
          setError('Không mở được tài liệu. Hãy tải về và mở bằng Word để kiểm tra.');
        } else {
          setCompatibilityWarning(true);
        }
      }),
    ];
  }

  async function exportFile() {
    const pending = drafts;
    // Chỉ thêm bình luận, không sửa chữ: ghi vào đúng bản đã tải để giữ nguyên định dạng gốc.
    const base = !dirty && pending.length && source.current ? source.current : await editorRef.current?.save();
    if (!base) throw new Error('Tài liệu chưa sẵn sàng. Vui lòng chờ rồi thử lại.');
    const data = pending.length ? await addDocxComments(new Uint8Array(base), pending, author) : base;
    if (commentable && (pending.length || comments.length)) {
      const kept = await readDocxComments(new Uint8Array(data)).catch(() => []);
      if (kept.length < comments.length + pending.length) {
        throw new Error('Trình soạn thảo không giữ được bình luận cũ sau khi sửa chữ. Hãy đóng, mở lại tờ khai, chỉ thêm bình luận rồi lưu.');
      }
    }
    const file = new File([data], name, {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const issue = validateDocumentFile(file, true);
    if (issue) throw new Error(issue);
    return { file, data: new Uint8Array(data), pending };
  }

  async function save(closeAfterSave = false) {
    if (lock.current || readOnly || !onSave) return;
    lock.current = true;
    setBusy(true);
    setError('');
    const savingRevision = revision.current;
    try {
      const result = await exportFile();
      await onSave(result.file);
      if (result.pending.length) {
        // Tệp trên hồ sơ giờ đã có bình luận: nạp lại để lần lưu sau không làm mất chúng.
        source.current = result.data;
        setDrafts((current) => current.filter((draft) => !result.pending.includes(draft)));
        setComments(await readDocxComments(result.data).catch(() => comments));
        if (savingRevision === revision.current) setBytes(result.data);
      }
      if (savingRevision === revision.current) {
        setDirty(false);
        if (closeAfterSave) onClose();
      }
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function download() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const { file } = await exportFile();
      downloadBlob(file, file.name);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function startComment() {
    const editor = editorRef.current?.getEditor();
    if (!editor) return;
    const quote = editor.query({ type: 'selectedText' }).trim();
    if (!quote) {
      setError('Hãy bôi đen đoạn văn bản cần nhận xét trong tờ khai, rồi bấm “Thêm bình luận”.');
      return;
    }
    const range = editor.snapshot().selection;
    setError('');
    setComposerError('');
    setComposerText('');
    setComposer({ quote: quote.slice(0, 2000), fromParaId: paraIdOf(range?.from), toParaId: paraIdOf(range?.to) });
    setPanel('comments');
  }

  function addDraft() {
    const text = composerText.trim();
    if (!composer) return;
    if (!text) return setComposerError('Nhập nội dung bình luận.');
    if (text.length > MAX_COMMENT_LENGTH) return setComposerError(`Bình luận tối đa ${MAX_COMMENT_LENGTH} ký tự.`);
    setDrafts((current) => [...current, { ...composer, key: crypto.randomUUID(), text, createdAt: new Date().toISOString() }]);
    setComposer(undefined);
    setComposerText('');
    setSaved(false);
  }

  const engine = editorRef.current?.getEditor() ?? null;
  const editable = !readOnly && !busy && Boolean(snapshot?.editable);
  const pendingChanges = dirty || drafts.length > 0;
  const canComment = commentable && !readOnly && Boolean(onSave);
  const commentCount = comments.length + drafts.length;

  return (
    <div
      className="fixed inset-0 z-[10000] flex flex-col bg-slate-900/40 backdrop-blur-none text-slate-900 select-none overflow-hidden animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          guard.requestClose(onClose);
        }
      }}
    >
      {/* ======================================================== */}
      {/* 1. TOP APPLICATION STUDIO BAR                            */}
      {/* ======================================================== */}
      <header className="relative flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 sm:px-5 shadow-2xs z-20">
        {/* Left: Back button + File Title + Status Pill. Từ xl chừa nửa giữa cho logo để không đè lên nhau. */}
        <div className="flex min-w-0 items-center gap-2 sm:gap-3 xl:max-w-[calc(50%-5.5rem)]">
          <Button
            variant="ghost"
            size="small"
            onClick={() => guard.requestClose(onClose)}
            aria-label="Đóng hộp thoại"
            className="gap-1 px-2 text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            title="Quay lại"
          >
            <ArrowLeft size={18} weight="bold" />
            <span className="hidden sm:inline xl:hidden 2xl:inline font-semibold">Quay lại</span>
          </Button>

          <div className="h-5 w-px bg-slate-200" aria-hidden="true" />

          <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-red-50 text-red-800">
            <FileDoc size={22} weight="fill" />
          </div>

          <div className="min-w-0 max-w-[200px] sm:max-w-xs md:max-w-md lg:max-w-lg">
            <h1 className="truncate text-xs sm:text-sm font-bold text-slate-900" title={name}>
              {displayDocumentFileName(name)}
            </h1>
            <p className="truncate text-[11px] text-slate-500">
              {subtitle ? `${subtitle} · ` : ''}Tác giả: <span className="font-medium text-slate-700">{author}</span>
            </p>
          </div>

          {/* Status badge pill */}
          <div className="hidden md:flex shrink-0 items-center whitespace-nowrap">
            {busy && (
              <span role="status" className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                <span className="size-2 rounded-full bg-blue-600 animate-pulse" />
                <span>Đang xử lý…</span>
              </span>
            )}
            {!busy && pendingChanges && (
              <span role="status" className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                <span className="size-2 rounded-full bg-amber-500 animate-ping" />
                <span>{drafts.length ? `${drafts.length} bình luận chưa lưu` : 'Có thay đổi chưa lưu'}</span>
              </span>
            )}
            {!busy && !pendingChanges && saved && (
              <span role="status" className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                <CheckCircle size={14} weight="bold" />
                <span>{savedLabel}</span>
              </span>
            )}
            {!busy && !pendingChanges && !saved && readOnly && (
              <span role="status" className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                Chỉ xem
              </span>
            )}
          </div>

          {/* Save to Dossier (Office Quick Access placement - avoids top-right toast interception) */}
          {!readOnly && onSave && (
            <Button
              size="small"
              variant="primary"
              disabled={!editable}
              loading={busy}
              onClick={() => void save()}
              className="shrink-0 gap-1.5 whitespace-nowrap text-xs font-bold shadow-xs bg-red-800 hover:bg-red-900 ml-1"
              title={`${saveLabel} (Ctrl + S)`}
            >
              <FloppyDisk size={16} weight="bold" />
              <span>{saveLabel}</span>
            </Button>
          )}
        </div>

        {/* Center: WardMate logo — đặt tuyệt đối giữa thanh, chỉ hiện khi đủ chỗ (xl) để không bóp nút hai bên */}
        <div className="pointer-events-none absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 items-center gap-2 select-none xl:flex" aria-hidden="true">
          <BrandMark size={28} className="size-7 object-contain" />
          <span className="text-sm font-bold tracking-tight text-red-800">WardMate</span>
        </div>

        {/* Right: Actions (Shortcut hint, Reference toggle, Download, Close) */}
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap xl:max-w-[calc(50%-5.5rem)]">
          {/* Quick keyboard hint */}
          {!readOnly && (
            <span className="hidden xl:inline text-xs text-slate-600 mr-1">
              Nhấn <kbd className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700 shadow-2xs">Ctrl + S</kbd> để lưu
            </span>
          )}

          {/* Reference panel toggle */}
          {!readOnly && onSave && saveAndCloseLabel ? (
            <Button
              size="small"
              variant="primary"
              disabled={!editable}
              loading={busy}
              onClick={() => void save(true)}
              className="gap-1.5 text-xs"
              title="Lưu tệp Word và đóng trình soạn"
            >
              <CheckCircle size={16} weight="bold" />
              <span>{saveAndCloseLabel}</span>
            </Button>
          ) : referenceData && referenceData.length > 0 && (
            <Button
              size="small"
              variant={panel === 'reference' ? 'primary' : 'outline'}
              aria-pressed={panel === 'reference'}
              onClick={() => setPanel(panel === 'reference' ? null : 'reference')}
              className="gap-1.5 text-xs"
              title="Mở bảng thông tin đối chiếu của hồ sơ"
            >
              <SidebarSimple size={16} weight="bold" />
              <span className="hidden lg:inline">Đối chiếu thông tin</span>
            </Button>
          )}

          {/* Comments panel toggle */}
          {(canComment || commentCount > 0) && (
            <Button
              size="small"
              variant={panel === 'comments' ? 'primary' : 'outline'}
              aria-pressed={panel === 'comments'}
              onClick={() => setPanel(panel === 'comments' ? null : 'comments')}
              className="gap-1.5 text-xs"
              title="Hiện hoặc ẩn bảng bình luận trên tờ khai"
            >
              <ChatCircleText size={16} weight="bold" />
              <span className="hidden lg:inline">Bình luận</span>
              <span className="rounded-full bg-white/80 px-1.5 text-[11px] font-bold text-red-800 ring-1 ring-red-200">{commentCount}</span>
            </Button>
          )}

          {/* Download DOCX */}
          <Button
            size="small"
            variant="outline"
            disabled={!bytes || busy || Boolean(snapshot?.parseError)}
            onClick={() => void download()}
            className="gap-1.5 text-xs"
            title="Tải tệp Word về máy"
          >
            <DownloadSimple size={16} />
            <span className="hidden sm:inline">Tải về (Word)</span>
          </Button>
        </div>
      </header>

      {/* ======================================================== */}
      {/* 2. OFFICE RIBBON FORMATTING TOOLBAR                      */}
      {/* ======================================================== */}
      {!readOnly && (
        <div className="flex shrink-0 flex-col border-b border-slate-200 bg-white shadow-2xs z-10">
          {/* Ribbon Actions */}
          <div
            role="toolbar"
            aria-label="Định dạng văn bản"
            className="flex min-h-12 flex-wrap items-center gap-1.5 bg-slate-50/80 px-4 py-1.5 overflow-x-auto"
          >
            {(
              <>
                {/* Font Family */}
                <select
                  aria-label="Phông chữ"
                  className={selectClass}
                  disabled={!editable}
                  value={snapshot?.formatting?.fontFamily ?? ''}
                  onChange={(e) => {
                    runToolbarCommand(engine, 'font.family', e.target.value);
                    engine?.focus();
                  }}
                >
                  <option value="">Phông chữ mặc định</option>
                  {Array.from(
                    new Set([
                      'Times New Roman',
                      'Arial',
                      'Calibri',
                      'Cambria',
                      'Courier New',
                      ...(snapshot?.formatting?.fontFamily ? [snapshot.formatting.fontFamily] : []),
                    ])
                  ).map((font) => (
                    <option key={font}>{font}</option>
                  ))}
                </select>

                {/* Font Size */}
                <select
                  aria-label="Cỡ chữ"
                  className={selectClass}
                  disabled={!editable}
                  value={snapshot?.formatting?.fontSizePt ?? ''}
                  onChange={(e) => {
                    runToolbarCommand(engine, 'font.size', Number(e.target.value) * 2);
                    engine?.focus();
                  }}
                >
                  <option value="">Cỡ chữ</option>
                  {Array.from(
                    new Set([
                      8,
                      9,
                      10,
                      11,
                      12,
                      13,
                      14,
                      16,
                      18,
                      20,
                      24,
                      28,
                      36,
                      ...(snapshot?.formatting?.fontSizePt ? [snapshot.formatting.fontSizePt] : []),
                    ])
                  )
                    .sort((a, b) => a - b)
                    .map((size) => (
                      <option key={size}>{size} pt</option>
                    ))}
                </select>

                <div className="h-6 w-px bg-slate-300 mx-1 shrink-0" aria-hidden="true" />

                {/* Text Formatting Icons */}
                {tools.map((tool) => {
                  const state = toolbarCommandState(engine, tool.id);
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      aria-label={tool.label}
                      title={tool.label}
                      aria-pressed={state.active}
                      disabled={!editable || !state.enabled}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        runToolbarCommand(engine, tool.id);
                        engine?.focus();
                      }}
                      className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-700 hover:bg-slate-200 disabled:opacity-40 aria-pressed:bg-red-100 aria-pressed:text-red-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800 focus-visible:ring-offset-2"
                    >
                      <Icon size={18} aria-hidden />
                    </button>
                  );
                })}
              </>
            )}

            {/* Bình luận Word */}
            {canComment && (
              <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
                <Button
                  variant="outline"
                  size="small"
                  disabled={!editable || snapshot?.selectionCollapsed !== false}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={startComment}
                  className="gap-1.5 border-red-200 bg-white text-xs text-red-800 hover:bg-red-50"
                  title={snapshot?.selectionCollapsed === false ? 'Thêm bình luận cho đoạn đang chọn' : 'Bôi đen đoạn văn bản để thêm bình luận'}
                >
                  <ChatCircleDots size={16} weight="bold" />
                  <span>Thêm bình luận</span>
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Warnings & Messages */}
      {error && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs sm:text-sm font-medium text-red-800"
        >
          <div className="flex items-center gap-2">
            <Warning size={16} weight="bold" className="shrink-0 text-red-700" />
            <p>{error}</p>
          </div>
          {!bytes && (
            <Button size="small" variant="outline" onClick={() => setRetry((x) => x + 1)}>
              Thử tải lại
            </Button>
          )}
        </div>
      )}

      {snapshot?.hasReviewContent && (
        <div className="flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900">
          <Info size={16} weight="bold" className="shrink-0 text-amber-700" />
          <p>Tài liệu có bình luận hoặc theo dõi thay đổi. Nội dung bình luận xem ở bảng “Bình luận”; vị trí đánh dấu và theo dõi thay đổi xem đầy đủ khi tải về mở bằng Word.</p>
        </div>
      )}

      {compatibilityWarning && (
        <div className="flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50/80 px-4 py-1.5 text-xs text-amber-900">
          <Info size={16} className="shrink-0 text-amber-700" />
          <p>Một số chi tiết đồ họa có thể hiển thị khác biệt so với Microsoft Word. Hãy đối chiếu bản in hoặc bản tải về trước khi chốt hồ sơ.</p>
        </div>
      )}

      {/* ======================================================== */}
      {/* 3. MAIN WORKSPACE CANVAS + OPTIONAL REFERENCE DRAWER     */}
      {/* ======================================================== */}
      <div className="relative flex flex-1 min-h-0 bg-slate-200/90 overflow-hidden">
        {/* Editor Main Canvas */}
        <main
          className="relative flex-1 min-h-0 h-full overflow-hidden"
          aria-label="Vùng soạn thảo tờ khai"
          onKeyDownCapture={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
              event.preventDefault();
              event.stopPropagation();
              if (!readOnly) void save();
            }
          }}
        >
          {loading && (
            <div className="flex h-full flex-col items-center justify-center gap-3 bg-slate-100 text-slate-600">
              <div className="size-8 animate-spin rounded-full border-3 border-red-800 border-t-transparent" />
              <p className="text-sm font-semibold">Đang mở tờ khai…</p>
            </div>
          )}

          {bytes && (
            <DocxEditor
              key={`${sourceKey}-${retry}`}
              ref={editorRef}
              document={bytes}
              fonts={fonts}
              locale="vi-VN"
              i18n={vi}
              author={author}
              chrome={false}
              menu={false}
              contextMenu={false}
              hyperlinkPopup={false}
              openFailure={false}
              mode={readOnly || busy ? 'view' : 'edit'}
              zoom={zoom === 'fit' ? undefined : zoom / 100}
              zoomMode={zoom === 'fit' ? 'auto' : { type: 'fixed' }}
              onReady={ready}
              onChange={(change) => {
                if (!change.source) {
                  revision.current++;
                  setDirty(true);
                  setSaved(false);
                }
              }}
              className="h-full w-full"
            />
          )}

          {snapshot?.parseError && (
            <div
              role="alert"
              className="absolute inset-x-4 top-4 rounded-xl border border-red-300 bg-red-50 p-4 shadow-lg text-sm text-red-800 space-y-2"
            >
              <p className="font-bold">Không mở được tờ khai này trên trình duyệt.</p>
              <p>Tệp có thể bị mã hóa hoặc cấu trúc không tương thích. Hãy đóng trình soạn thảo và tải tệp về để mở bằng Microsoft Word.</p>
            </div>
          )}
        </main>

        {/* Collapsible Reference Side Drawer */}
        {referenceData && referenceData.length > 0 && panel === 'reference' && (
          <aside
            aria-label="Thông tin đối chiếu của hồ sơ"
            className={sidePanelClass}
          >
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 px-4 bg-slate-50">
              <div className="flex items-center gap-2">
                <SidebarSimple size={18} weight="bold" className="text-red-800" />
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">Thông tin đối chiếu</h3>
              </div>
              <button
                type="button"
                onClick={() => setPanel(null)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200"
                aria-label="Đóng bảng đối chiếu"
              >
                <X size={16} weight="bold" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              <div className="rounded-xl bg-amber-50/80 border border-amber-200 p-3 space-y-1 text-amber-900">
                <p className="font-bold flex items-center gap-1.5">
                  <Info size={14} weight="bold" />
                  <span>Hướng dẫn tiền kiểm:</span>
                </p>
                <p className="leading-relaxed">
                  Đối chiếu từng thông tin của người gửi bên dưới với các trường trong tờ khai Word. Nếu phát hiện thông tin sai lệch, hãy sửa hoặc thêm bình luận trước khi lưu.
                </p>
              </div>

              <div className="space-y-3 divide-y divide-slate-100">
                {referenceData.map((field, idx) => (
                  <div key={idx} className={idx > 0 ? 'pt-2.5' : ''}>
                    <dt className="text-[11px] font-medium text-slate-500 uppercase tracking-wide">
                      {field.label}
                    </dt>
                    <dd className="mt-0.5 break-words font-semibold text-slate-900 text-xs sm:text-sm">
                      {field.value || 'Chưa có dữ liệu'}
                    </dd>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        )}

        {/* Bảng bình luận Word: cán bộ thêm nhận xét, người dân đọc ghi chú của cán bộ */}
        {panel === 'comments' && (
          <aside aria-label="Bình luận trên tờ khai" className={sidePanelClass}>
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50 px-4">
              <div className="flex items-center gap-2">
                <ChatCircleText size={18} weight="bold" className="text-red-800" />
                <h3 className="text-xs font-bold text-slate-900 sm:text-sm">Bình luận ({commentCount})</h3>
              </div>
              <button
                type="button"
                onClick={() => setPanel(null)}
                className="grid size-9 place-items-center rounded-md text-slate-500 hover:bg-slate-200 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800"
                aria-label="Đóng bảng bình luận"
              >
                <X size={16} weight="bold" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs sm:text-sm">
              <p className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 leading-relaxed text-amber-900">
                {canComment
                  ? 'Bôi đen đoạn cần nhận xét trong tờ khai rồi bấm “Thêm bình luận”. Bình luận chỉ được ghi vào tệp khi bấm lưu. Bình luận Word không thay cho nhận xét yêu cầu bổ sung của hồ sơ.'
                  : 'Đây là ghi chú của cán bộ trên tờ khai, giúp bạn biết chỗ cần kiểm tra lại. Tải tệp về và mở bằng Word để thấy vị trí đánh dấu.'}
              </p>

              {composer && (
                <form
                  className="space-y-2 rounded-xl border border-red-200 bg-red-50/40 p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    addDraft();
                  }}
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Đoạn được chọn</p>
                  <blockquote className="line-clamp-4 whitespace-pre-wrap wrap-break-word border-l-2 border-red-300 pl-2 italic text-slate-700">{composer.quote}</blockquote>
                  <label className="block space-y-1 font-semibold text-slate-800">
                    <span>Nội dung bình luận</span>
                    <textarea
                      autoFocus
                      rows={4}
                      maxLength={MAX_COMMENT_LENGTH}
                      value={composerText}
                      aria-invalid={Boolean(composerError)}
                      aria-describedby={composerError ? 'docx-comment-error' : undefined}
                      onChange={(e) => {
                        setComposerText(e.target.value);
                        setComposerError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setComposer(undefined);
                        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                          e.preventDefault();
                          addDraft();
                        }
                      }}
                      placeholder="Ví dụ: Chưa điền họ tên người làm đơn."
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-normal text-slate-900 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-100"
                    />
                  </label>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>{composerText.trim().length}/{MAX_COMMENT_LENGTH} · Ctrl + Enter để thêm</span>
                  </div>
                  {composerError && <p id="docx-comment-error" role="alert" className="text-xs font-medium text-red-700">{composerError}</p>}
                  <div className="flex justify-end gap-2">
                    <Button type="button" size="small" variant="ghost" onClick={() => setComposer(undefined)}>Hủy</Button>
                    <Button type="submit" size="small" variant="primary">Thêm vào tờ khai</Button>
                  </div>
                </form>
              )}

              {!composer && commentCount === 0 && (
                <p className="py-6 text-center text-slate-500">Chưa có bình luận nào trên tờ khai.</p>
              )}

              <ul className="space-y-3">
                {drafts.map((draft) => (
                  <li key={draft.key} className="space-y-2 rounded-xl border border-dashed border-amber-300 bg-white p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-red-100 text-[11px] font-bold text-red-800">
                          {author.split(/\s+/).filter(Boolean).slice(-2).map((part) => part[0]).join('').toLocaleUpperCase('vi')}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">{author}</p>
                          <span className="inline-flex rounded-full bg-amber-100 px-2 text-[11px] font-semibold text-amber-900">Chưa lưu</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setDrafts((current) => current.filter((item) => item.key !== draft.key))}
                        className="grid size-9 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800"
                        aria-label={`Xóa bình luận chưa lưu: ${draft.text.slice(0, 40)}`}
                        title="Xóa bình luận chưa lưu"
                      >
                        <Trash size={16} />
                      </button>
                    </div>
                    <blockquote className="line-clamp-3 whitespace-pre-wrap wrap-break-word border-l-2 border-slate-300 pl-2 italic text-slate-600">{draft.quote}</blockquote>
                    <p className="whitespace-pre-wrap wrap-break-word text-slate-900">{draft.text}</p>
                  </li>
                ))}
                {comments.map((comment) => (
                  <li key={comment.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-700">
                        {comment.initials}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{comment.author}</p>
                        {comment.date && <p className="text-[11px] text-slate-500">{formatDateTime(comment.date)}</p>}
                      </div>
                    </div>
                    {comment.quote && (
                      <blockquote className="line-clamp-3 whitespace-pre-wrap wrap-break-word border-l-2 border-slate-300 pl-2 italic text-slate-600">{comment.quote}</blockquote>
                    )}
                    <p className="whitespace-pre-wrap wrap-break-word text-slate-900">{comment.text || '(Bình luận trống)'}</p>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        )}
      </div>

      {/* ======================================================== */}
      {/* 4. BOTTOM STATUS BAR                                     */}
      {/* ======================================================== */}
      <footer className="flex h-9 shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 text-xs text-slate-600 z-20">
        <div className="flex items-center gap-3">
          <span className="font-medium text-slate-700">
            Trang {snapshot?.page.current ?? 0} / {snapshot?.page.total ?? 0}
          </span>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <span>{readOnly ? 'Chế độ: Chỉ đọc' : canComment ? 'Chế độ: Soạn thảo & Bình luận trực tuyến' : 'Chế độ: Soạn thảo trực tuyến'}</span>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-[11px] sm:text-xs">
            <span className="text-slate-500">Thu phóng:</span>
            <select
              aria-label="Thu phóng tài liệu"
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700 focus:border-red-600 focus:outline-none focus:ring-4 focus:ring-red-100"
              value={zoom}
              onChange={(e) => setZoom(e.target.value === 'fit' ? 'fit' : Number(e.target.value))}
            >
              <option value="fit">Vừa chiều rộng</option>
              {[50, 75, 100, 125, 150, 200].map((val) => (
                <option key={val} value={val}>
                  {val}%
                </option>
              ))}
            </select>
          </label>
        </div>
      </footer>

      {/* Confirmation modal on unsaved close */}
      {guard.confirmation}
    </div>
  );
}
