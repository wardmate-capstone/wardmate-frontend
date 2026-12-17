import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { DotsThree, type Icon } from '@phosphor-icons/react';

export type ActionMenuItem = { label: string; icon: Icon; onSelect: () => void; disabled?: boolean };

const WIDTH = 216;
const ITEM_HEIGHT = 44;

/**
 * Nút "⋯" gom các thao tác phụ của một dòng. Vẽ ra ngoài body để không bị khung cuộn của bảng cắt mất.
 * Bàn phím: mũi tên lên/xuống để chọn, Esc để đóng và trả focus về nút.
 */
export function ActionMenu({ label, items }: { label: string; items: ActionMenuItem[] }) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const visible = place !== null;

  const open = () => {
    const box = buttonRef.current?.getBoundingClientRect();
    if (!box) return;
    const height = items.length * ITEM_HEIGHT + 10;
    setPlace({
      left: Math.max(8, Math.min(box.right - WIDTH, window.innerWidth - WIDTH - 8)),
      top: box.bottom + height + 8 > window.innerHeight ? Math.max(8, box.top - height - 4) : box.bottom + 4,
    });
  };

  useEffect(() => {
    if (!visible) return;
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const close = () => setPlace(null);
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!buttonRef.current?.contains(target) && !menuRef.current?.contains(target)) close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [visible]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      setPlace(null);
      buttonRef.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const options = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const current = options.indexOf(document.activeElement as HTMLButtonElement);
    options[(current + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length]?.focus();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={visible}
        aria-controls={visible ? id : undefined}
        title="Thao tác khác"
        onClick={() => (visible ? setPlace(null) : open())}
        className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800 focus-visible:ring-offset-2"
      >
        <DotsThree size={22} weight="bold" aria-hidden />
      </button>
      {place && createPortal(
        <div
          ref={menuRef}
          id={id}
          role="menu"
          aria-label={label}
          onKeyDown={onKeyDown}
          style={{ ...place, width: WIDTH }}
          className="fixed z-50 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
        >
          {items.map(({ label: text, icon: ItemIcon, onSelect, disabled }) => (
            <button
              key={text}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={disabled}
              onClick={() => {
                setPlace(null);
                // Trả focus về nút trước khi mở hộp thoại, để đóng hộp thoại thì focus quay lại đúng dòng
                buttonRef.current?.focus();
                onSelect();
              }}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none disabled:opacity-50"
            >
              <ItemIcon size={17} className="shrink-0 text-slate-500" aria-hidden />
              {text}
            </button>
          ))}
        </div>, document.body)}
    </>
  );
}
