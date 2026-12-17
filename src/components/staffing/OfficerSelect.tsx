import { useId, useMemo, type ReactNode } from 'react';
import { LIST_SEARCH_THRESHOLD, ListSelect, type ListSelectOption } from '@/components/ui';

export type OfficerOption = { id: string; label: string; username?: string };

/** Tên hiển thị của cán bộ trong danh bạ: họ tên, thiếu thì dùng tên đăng nhập. */
export const officerOption = (o: { id: string; fullName?: string | null; username: string }): OfficerOption =>
  ({ id: o.id, label: o.fullName?.trim() || o.username, username: o.username });

/**
 * Ô chọn cán bộ dùng chung: xếp theo tên, danh sách cuộn trong khung cố định và có ô tìm (không cần gõ dấu)
 * khi quá 7 người. Người trùng tên được ghi kèm tên đăng nhập.
 */
export function OfficerSelect({ label, officers, value, onChange, onBlur, allLabel, placeholder = 'Chọn cán bộ', disabled, invalid, className, children }: {
  label: string; officers: readonly OfficerOption[]; value: string; onChange: (id: string) => void; onBlur?: () => void;
  /** Có giá trị thì thêm lựa chọn bỏ lọc ở đầu danh sách, ví dụ "Tất cả cán bộ". */
  allLabel?: string; placeholder?: string; disabled?: boolean; invalid?: boolean; className?: string; children?: ReactNode;
}) {
  const id = useId();
  const options = useMemo<ListSelectOption[]>(() => {
    const count = new Map<string, number>();
    for (const o of officers) count.set(o.label, (count.get(o.label) ?? 0) + 1);
    const people = [...officers].sort((a, b) => a.label.localeCompare(b.label, 'vi')).map(o => ({
      value: o.id, label: o.label, description: count.get(o.label)! > 1 && o.username !== o.label ? o.username : undefined,
    }));
    return allLabel ? [{ value: '', label: allLabel }, ...people] : people;
  }, [officers, allLabel]);
  // Không bọc trong <label>: label chuyển cú bấm về nút làm danh sách mở lại khi chọn.
  return <div className={`staff-field ${className ?? ''}`}>
    <label htmlFor={id}>{label}</label>
    <ListSelect id={id} value={value} onChange={onChange} onBlur={onBlur} options={options} placeholder={placeholder} disabled={disabled} invalid={invalid}
      floating searchable={officers.length > LIST_SEARCH_THRESHOLD} searchPlaceholder="Tìm theo tên cán bộ…" className="px-4 text-base" />
    {children}
  </div>;
}
