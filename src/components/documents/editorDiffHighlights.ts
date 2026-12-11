import type { Editor, HighlightRange, TextMatch } from '@docx-editor.dev/react';
import { docxBodyParagraphs, docxChangeKind, locateDocxChanges, type DocxChangeInput } from '@/lib/docxDiffLocate';

/**
 * Tô các đoạn thay đổi so với lần gửi trước ngay trong trình soạn thảo trực tuyến (bản mới, cán bộ vẫn sửa/bình luận).
 *
 * `setHighlights` của @docx-editor.dev chỉ là lớp hiển thị: không đổi nội dung, không vào lịch sử hoàn tác, không lưu vào tệp,
 * không làm tài liệu thành "chưa lưu". Vị trí đoạn lấy bằng cách đọc thẳng tệp Word (đếm giống BE), rồi tìm chữ của từng
 * đoạn chạy trong trình soạn thảo và chỉ giữ kết quả nằm đúng thứ tự đoạn đó (`TextMatch.paragraphIndex`).
 */

const SETS = { modified: 'wmdiffmodified', added: 'wmdiffadded', active: 'wmdiffactive' } as const;

export async function paintEditorChanges(editor: Editor, bytes: Uint8Array, changes: DocxChangeInput[]): Promise<Map<string, HighlightRange[]>> {
  const paragraphs = await docxBodyParagraphs(bytes);
  const located = locateDocxChanges(paragraphs.map(p => p.text), changes, 'new');
  const queries = [...new Set([...located.values()].flat().flatMap(i => paragraphs[i].runs))];
  const found = queries.length ? editor.findMatches(queries) : [];
  const byQuery = new Map<string, readonly TextMatch[]>(queries.map((q, i) => [q, (found[i] ?? []).filter(m => !m.scope)]));

  const result = new Map<string, HighlightRange[]>();
  const painted: Record<'modified' | 'added', HighlightRange[]> = { modified: [], added: [] };
  for (const change of changes) {
    const ranges: HighlightRange[] = [];
    for (const index of located.get(change.fieldKey) ?? []) {
      const { runs, ordinal } = paragraphs[index];
      if (ordinal === undefined || !runs.length) continue;
      // Đoạn đúng thứ tự; lệch (trình soạn thảo đếm khác) thì lấy đoạn gần nhất có chữ dài nhất của đoạn
      let target = ordinal;
      const inTarget = (r: string) => (byQuery.get(r) ?? []).some(m => m.paragraphIndex === target);
      if (!runs.some(inTarget)) {
        const longest = runs.reduce((a, b) => (b.length > a.length ? b : a));
        const near = (byQuery.get(longest) ?? []).reduce<number | undefined>(
          (best, m) => (best === undefined || Math.abs(m.paragraphIndex - ordinal) < Math.abs(best - ordinal) ? m.paragraphIndex : best), undefined);
        if (near === undefined) continue;
        target = near;
      }
      const seen = new Set<string>();
      for (const run of runs) {
        for (const m of byQuery.get(run) ?? []) {
          const id = `${m.blockId}:${m.start}`;
          if (m.paragraphIndex !== target || seen.has(id)) continue;
          seen.add(id);
          ranges.push({ blockId: m.blockId, start: m.start, length: m.length });
        }
      }
    }
    result.set(change.fieldKey, ranges);
    const kind = docxChangeKind(change);
    if (kind !== 'removed') painted[kind].push(...ranges);
  }
  editor.setHighlights(SETS.modified, painted.modified, { color: 'rgba(245, 158, 11, 0.32)', priority: 1 });
  editor.setHighlights(SETS.added, painted.added, { color: 'rgba(22, 163, 74, 0.26)', priority: 1 });
  return result;
}

/** Đánh dấu chỗ đang chọn (đậm hơn, nằm trên) và cuộn tới; trả về false khi không có vị trí. */
export function revealEditorChange(editor: Editor, ranges: HighlightRange[] | undefined, scroll: boolean) {
  editor.setHighlights(SETS.active, ranges ?? [], { color: 'rgba(220, 38, 38, 0.30)', priority: 5 });
  if (!scroll || !ranges?.length) return Boolean(ranges?.length);
  return editor.scrollToBlock(ranges[0].blockId, { block: 'center', behavior: 'smooth' });
}

export function clearEditorChanges(editor: Editor) {
  Object.values(SETS).forEach(name => editor.clearHighlights(name));
}
