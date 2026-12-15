import { useEffect, useId, useState } from 'react';
import { Sparkle } from '@phosphor-icons/react';
import { Button, Modal, formSelectClass, textareaClass } from '@/components/ui';
import type { DossierAssistFindingDto } from '@/lib/api/aiOcr';

export interface CommentTarget { id: string; label: string; type: 'CHECKLIST_ITEM' | 'FORM_FIELD' }

/** Mục của phát hiện nếu BE đã gắn và mục vẫn còn trong hồ sơ đang xem; không thì cán bộ tự chọn. */
export function findingTarget(finding: DossierAssistFindingDto, targets: CommentTarget[]) {
  if (!finding.targetType || !finding.targetId) return undefined;
  return targets.find(t => t.type === finding.targetType && t.id === finding.targetId);
}

const MAX = 4000;

/**
 * AI-REVIEW-COMMENT-01: cán bộ thêm nhận xét từ một phát hiện của AI.
 * Nội dung là câu AI gợi ý, cán bộ đọc và sửa trước khi lưu; AI không tự thêm nhận xét.
 */
export function AiFindingCommentModal({ finding, targets, onClose, onSave }: {
  finding: DossierAssistFindingDto | null;
  targets: CommentTarget[];
  onClose: () => void;
  /** Trả về thông báo lỗi nếu lưu thất bại. */
  onSave: (target: CommentTarget, text: string) => Promise<string | undefined>;
}) {
  const id = useId();
  const fixed = finding ? findingTarget(finding, targets) : undefined;
  const [targetId, setTargetId] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!finding) return;
    setTargetId('');
    setText((finding.suggestedComment || '').slice(0, MAX));
    setError('');
  }, [finding]);

  const target = fixed ?? targets.find(t => t.id === targetId);

  async function save() {
    const value = text.trim();
    if (!target) { setError('Chọn mục cần nhận xét.'); return; }
    if (!value) { setError('Nhập nội dung nhận xét.'); return; }
    setSaving(true);
    setError('');
    const failure = await onSave(target, value);
    setSaving(false);
    if (failure) setError(failure);
    else onClose();
  }

  return (
    <Modal
      open={Boolean(finding)}
      onOpenChange={open => { if (!open && !saving) onClose(); }}
      title="Thêm nhận xét từ gợi ý AI"
      description="Đọc và sửa lại câu gợi ý trước khi lưu. Nhận xét được lưu dưới tên bạn."
      footer={(
        <>
          <Button variant="ghost" disabled={saving} onClick={onClose}>Hủy</Button>
          <Button loading={saving} disabled={!text.trim() || !target} onClick={() => void save()}>Thêm nhận xét</Button>
        </>
      )}
    >
      {finding && (
        <div className="space-y-4 text-sm">
          <p className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-slate-800">
            <Sparkle size={16} weight="fill" className="mt-0.5 shrink-0 text-purple-600" aria-hidden />
            <span><span className="font-semibold">AI thấy:</span> {finding.message}</span>
          </p>

          {fixed ? (
            <div>
              <p className="text-xs font-bold text-slate-700">Mục nhận xét</p>
              <p className="mt-1 font-semibold text-slate-900">{fixed.label}</p>
            </div>
          ) : (
            <div className="space-y-1">
              <label htmlFor={`${id}-target`} className="text-xs font-bold text-slate-700">Mục nhận xét</label>
              <p className="text-xs text-slate-500">AI chưa gắn điểm này với mục nào. Chọn mục người dân cần sửa.</p>
              <select id={`${id}-target`} className={formSelectClass} value={targetId} disabled={saving}
                onChange={e => { setTargetId(e.target.value); setError(''); }}>
                <option value="">Chọn mục…</option>
                <optgroup label="Giấy tờ">
                  {targets.filter(t => t.type === 'CHECKLIST_ITEM').map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </optgroup>
                <optgroup label="Ô tờ khai">
                  {targets.filter(t => t.type === 'FORM_FIELD').map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </optgroup>
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor={`${id}-text`} className="text-xs font-bold text-slate-700">Nội dung gửi người dân</label>
            <textarea id={`${id}-text`} rows={5} maxLength={MAX} value={text} disabled={saving}
              onChange={e => { setText(e.target.value); setError(''); }}
              placeholder="Nhập điểm người dân cần chỉnh sửa…" className={textareaClass} />
            <p className="text-right text-[11px] text-slate-400">{text.length}/4.000 ký tự</p>
          </div>
          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">{error}</p>}
        </div>
      )}
    </Modal>
  );
}

/** Thêm một lần mọi phát hiện đã có mục; cán bộ xem lại danh sách trước khi bấm. */
export function AiFindingsAddAllModal({ items, onClose, onConfirm }: {
  items: { finding: DossierAssistFindingDto; target: CommentTarget }[] | null;
  onClose: () => void;
  onConfirm: () => Promise<string | undefined>;
}) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const isOpen = Boolean(items);
  useEffect(() => { if (isOpen) setError(''); }, [isOpen]);

  async function confirm() {
    setSaving(true);
    setError('');
    const failure = await onConfirm();
    setSaving(false);
    if (failure) setError(failure);
    else onClose();
  }

  const count = items?.length ?? 0;
  return (
    <Modal
      open={Boolean(items)}
      onOpenChange={open => { if (!open && !saving) onClose(); }}
      title={`Thêm ${count} nhận xét từ gợi ý AI`}
      description="Chỉ gồm các điểm AI đã gắn với mục cụ thể. Điểm chung cần thêm riêng để chọn mục."
      footer={(
        <>
          <Button variant="ghost" disabled={saving} onClick={onClose}>Hủy</Button>
          <Button loading={saving} disabled={!count} onClick={() => void confirm()}>Thêm {count} nhận xét</Button>
        </>
      )}
    >
      <ol className="space-y-2 text-sm">
        {items?.map(({ finding, target }, index) => (
          <li key={finding.id} className="rounded-xl border border-slate-200 p-3">
            <p className="text-xs font-semibold text-slate-500">{index + 1}. {target.label}</p>
            <p className="mt-1 whitespace-pre-wrap text-slate-900">{finding.suggestedComment?.trim() || finding.message}</p>
          </li>
        ))}
      </ol>
      {error && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">{error}</p>}
    </Modal>
  );
}
