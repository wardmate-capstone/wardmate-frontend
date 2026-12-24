import { useCallback, useEffect, useState } from 'react';
import { ArrowCounterClockwise, CheckCircle, PauseCircle, PencilSimple, Prohibit, WarningCircle, XCircle } from '@phosphor-icons/react';
import { ActionMenu, Button, Modal, type ActionMenuItem } from '@/components/ui';
import { toast } from '@/components/ui/Toast';
import {
  authErrorMessage,
  deactivateWard,
  getWardDeactivationCheck,
  iamErrorCode,
  reactivateWard,
  stopAcceptingWard,
  updateWardName,
  wardNotEmptyCounts,
  wardStatusLabels,
  wardStatusOf,
  type WardDeactivationCheck,
  type WardDto,
} from '@/lib/api';

/**
 * WARD-LIFECYCLE-1223: vòng đời phường 2 bước.
 * ACTIVE → (ngừng nhận) → NOT_ACCEPTING → (ngừng hoạt động) → INACTIVE; mở lại từ cả hai.
 * Không xóa phường, không đổi mã phường, không tự chuyển hồ sơ sang phường khác.
 */

const statusBadge: Record<ReturnType<typeof wardStatusOf>, string> = {
  ACTIVE: 'is-success',
  NOT_ACCEPTING: 'is-warning',
  INACTIVE: 'is-muted',
};

export function WardStatusBadge({ ward }: { ward: WardDto }) {
  const status = wardStatusOf(ward);
  return <span className={`admin-status-badge ${statusBadge[status]}`}>{wardStatusLabels[status]}</span>;
}

type Dialog = 'rename' | 'stop' | 'deactivate' | 'reactivate';

/** Nút thao tác theo trạng thái: ACTIVE (Sửa tên, Ngừng nhận); NOT_ACCEPTING (Sửa tên, Ngừng hoạt động, Mở lại); INACTIVE (Sửa tên, Mở lại). */
export function WardActions({ ward, onChanged }: { ward: WardDto; onChanged: () => void }) {
  const [dialog, setDialog] = useState<Dialog>();
  const status = wardStatusOf(ward);
  const items: ActionMenuItem[] = [{ label: 'Sửa tên', icon: PencilSimple, onSelect: () => setDialog('rename') }];
  if (status === 'ACTIVE') items.push({ label: 'Ngừng nhận hồ sơ mới', icon: PauseCircle, onSelect: () => setDialog('stop') });
  if (status === 'NOT_ACCEPTING') items.push({ label: 'Ngừng hoạt động', icon: Prohibit, onSelect: () => setDialog('deactivate') });
  if (status !== 'ACTIVE') items.push({ label: 'Mở lại', icon: ArrowCounterClockwise, onSelect: () => setDialog('reactivate') });
  const close = () => setDialog(undefined);
  const done = () => { close(); onChanged(); };
  return <>
    <ActionMenu label={`Thao tác với ${ward.name}`} items={items} />
    {dialog === 'rename' && <RenameWardDialog ward={ward} onClose={close} onDone={done} />}
    {dialog === 'stop' && <ConfirmWardDialog ward={ward} onClose={close} onDone={done}
      title="Ngừng nhận hồ sơ mới"
      confirmLabel="Ngừng nhận hồ sơ mới"
      success={`Đã ngừng nhận hồ sơ mới ở ${ward.name}.`}
      action={() => stopAcceptingWard(ward.id)}>
      <p className="text-sm text-slate-700">Công dân sẽ không lập hồ sơ mới ở phường này. Hồ sơ đang xử lý vẫn tiếp tục.</p>
    </ConfirmWardDialog>}
    {dialog === 'deactivate' && <DeactivateWardDialog ward={ward} onClose={close} onDone={done} />}
    {dialog === 'reactivate' && <ConfirmWardDialog ward={ward} onClose={close} onDone={done}
      title="Mở lại phường"
      confirmLabel="Mở lại"
      success={`Đã mở lại ${ward.name}.`}
      action={() => reactivateWard(ward.id)}>
      <p className="text-sm text-slate-700">Công dân lại chọn được phường này khi lập hồ sơ.</p>
    </ConfirmWardDialog>}
  </>;
}

function RenameWardDialog({ ward, onClose, onDone }: { ward: WardDto; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(ward.name);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 255) { setError('Tên phường không được để trống và tối đa 255 ký tự.'); return; }
    if (trimmed === ward.name) { onClose(); return; }
    setBusy(true);
    setError('');
    try {
      // Chỉ gửi tên: mã phường không đổi được.
      await updateWardName(ward.id, trimmed);
      toast.success(`Đã đổi tên thành ${trimmed}.`);
      onDone();
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return <Modal open onOpenChange={(open) => !open && !busy && onClose()} title="Sửa tên phường / xã" description={`Mã ${ward.code} giữ nguyên.`}>
    <form onSubmit={(e) => void save(e)} noValidate className="space-y-4 py-2">
      <label className="block text-xs font-bold text-slate-700">
        Tên phường *
        <input
          type="text"
          autoFocus
          maxLength={255}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'ward-rename-error' : undefined}
          className="mt-1 h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal focus:border-red-600 focus:outline-none focus:ring-4 focus:ring-red-100"
        />
      </label>
      {error && <p id="ward-rename-error" role="alert" className="text-xs font-medium text-red-700">{error}</p>}
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
        <Button variant="outline" size="small" onClick={onClose} disabled={busy}>Hủy</Button>
        <Button type="submit" size="small" loading={busy}>Lưu tên</Button>
      </div>
    </form>
  </Modal>;
}

function ConfirmWardDialog({ ward, title, confirmLabel, success, action, onClose, onDone, children }: {
  ward: WardDto; title: string; confirmLabel: string; success: string;
  action: () => Promise<unknown>; onClose: () => void; onDone: () => void; children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await action();
      toast.success(success);
      onDone();
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return <Modal open onOpenChange={(open) => !open && !busy && onClose()} title={title} description={ward.name}
    footer={<><Button variant="outline" size="small" onClick={onClose} disabled={busy}>Hủy</Button><Button size="small" loading={busy} onClick={() => void confirm()}>{confirmLabel}</Button></>}>
    <div className="grid gap-3">
      {children}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    </div>
  </Modal>;
}

function DeactivateWardDialog({ ward, onClose, onDone }: { ward: WardDto; onClose: () => void; onDone: () => void }) {
  const [check, setCheck] = useState<WardDeactivationCheck>();
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  // Mở hộp thoại là xem trước số hồ sơ / tài khoản còn lại.
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      setCheck(await getWardDeactivationCheck(ward.id));
    } catch (err) {
      setLoadError(authErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [ward.id]);
  useEffect(() => { void load(); }, [load]);

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      const result = await deactivateWard(ward.id);
      const ready = result.documentsReadyCount ?? 0;
      toast.success(ready > 0 ? `Đã ngừng hoạt động ${ward.name}. Còn ${ready} hồ sơ giấy tờ sẵn sàng chưa tiếp nhận.` : `Đã ngừng hoạt động ${ward.name}.`);
      onDone();
    } catch (err) {
      // Số liệu có thể đổi sau khi xem trước: cập nhật lại số từ lỗi 409.
      const counts = wardNotEmptyCounts(err);
      if (counts) setCheck({ status: 'NOT_ACCEPTING', ...counts, canDeactivate: false });
      setError(counts ? 'Số liệu vừa thay đổi, đã cập nhật lại.' : authErrorMessage(err));
      if (iamErrorCode(err) === 'ward.invalid_status') onDone();
    } finally {
      setBusy(false);
    }
  }

  const blocked = !check || !check.canDeactivate;
  // Mỗi điều kiện một dòng: số + việc cần làm. Thứ tự dòng là thứ tự xử lý (hồ sơ trước, tài khoản sau).
  const rows = check ? [
    { key: 'apps', count: check.openApplicationCount, label: 'hồ sơ dở dang', todo: 'Xử lý hoặc đóng hồ sơ trước', block: true },
    { key: 'staff', count: check.activeStaffCount, label: 'tài khoản trong phường', todo: 'Chuyển phường hoặc khóa', block: true },
    { key: 'ready', count: check.documentsReadyCount, label: 'hồ sơ giấy tờ sẵn sàng', todo: 'Không chặn · Sau khi ngừng, sẽ không còn cán bộ tiếp nhận', block: false },
  ] : [];
  return <Modal open onOpenChange={(open) => !open && !busy && onClose()} title="Ngừng hoạt động phường" description={ward.name}
    footer={<><Button variant="outline" size="small" onClick={onClose} disabled={busy}>Hủy</Button><Button variant="danger" size="small" loading={busy} disabled={blocked || loading} onClick={() => void confirm()}>Ngừng hoạt động</Button></>}>
    <div className="grid gap-3 text-sm">
      {loading && <p role="status" className="text-slate-500">Đang kiểm tra…</p>}
      {loadError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 p-3 text-red-800">
        <span>{loadError}</span><Button variant="outline" size="small" onClick={() => void load()}>Thử lại</Button>
      </div>}
      {check && <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {rows.map((row) => {
          const ok = row.count === 0;
          const Icon = ok ? CheckCircle : row.block ? XCircle : WarningCircle;
          const tone = ok ? 'text-emerald-600' : row.block ? 'text-red-600' : 'text-amber-600';
          return <li key={row.key} className="flex items-start gap-3 px-3 py-2.5">
            <Icon size={20} weight="fill" className={`mt-0.5 shrink-0 ${tone}`} aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-slate-900"><strong className="tabular-nums">{row.count}</strong> {row.label}</p>
              {!ok && <p className="text-xs text-slate-500">{row.todo}</p>}
            </div>
          </li>;
        })}
      </ul>}
      {check && <p className="text-xs text-slate-500">{check.canDeactivate
        ? 'Phường sẽ ẩn với công dân và không gán được tài khoản. Có thể mở lại sau.'
        : 'Xử lý các mục màu đỏ để ngừng hoạt động.'}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
    </div>
  </Modal>;
}
