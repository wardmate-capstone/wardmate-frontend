import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Question } from '@phosphor-icons/react';

const WIDTH = 280;

/**
 * Dấu hỏi giải thích cạnh một nhãn: rê chuột, focus hoặc chạm để xem.
 * Vẽ ra ngoài body để không bị khung `overflow-hidden` của thẻ/bảng cắt mất.
 */
export function HelpTip({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const open = () => {
    const box = buttonRef.current?.getBoundingClientRect();
    if (!box) return;
    const left = Math.max(12, Math.min(box.left + box.width / 2 - WIDTH / 2, window.innerWidth - WIDTH - 12));
    // Ưu tiên hiện phía trên để không che con số nằm ngay dưới nhãn; sát mép trên thì hiện phía dưới.
    setPlace(box.top > 220 ? { left, bottom: window.innerHeight - box.top + 4 } : { left, top: box.bottom + 4 });
  };
  const close = () => setPlace(null);
  const visible = place !== null;
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setPlace(null); };
    const onPointerDown = (e: PointerEvent) => { if (!buttonRef.current?.contains(e.target as Node)) setPlace(null); };
    const onMove = () => setPlace(null);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [visible]);

  return (
    <>
      <button ref={buttonRef} type="button" aria-label={`Giải thích: ${label}`} aria-describedby={visible ? id : undefined}
        onPointerEnter={e => { if (e.pointerType === 'mouse') open(); }} onPointerLeave={e => { if (e.pointerType === 'mouse') close(); }}
        onFocus={open} onBlur={close} onClick={open}
        className="-my-1.5 inline-grid size-7 shrink-0 place-items-center rounded-full align-middle text-slate-400 hover:text-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800">
        <Question size={15} aria-hidden="true" />
      </button>
      {place && createPortal(
        <div id={id} role="tooltip" style={{ ...place, width: WIDTH }} className="pointer-events-none fixed z-50 space-y-1.5 rounded-lg border border-slate-200 bg-white p-3 text-xs leading-5 text-slate-700 shadow-lg">
          {children}
        </div>, document.body)}
    </>
  );
}
