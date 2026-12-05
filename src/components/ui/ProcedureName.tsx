import type { ElementType } from 'react';
import { cn } from '@/lib/utils';
import { PROCEDURE_NAME_MAX, shortProcedureName } from '@/lib/procedureName';

const clamp = { 1: 'line-clamp-1', 2: 'line-clamp-2', 3: 'line-clamp-3' } as const;

/**
 * Tên thủ tục ở danh sách/thẻ/bảng: rút gọn theo từ + giới hạn số dòng, rê chuột thấy tên đầy đủ.
 * Không dùng cho tiêu đề trang chi tiết (ở đó cần đọc đủ tên).
 */
export function ProcedureName({ name, fallback = 'Thủ tục hành chính', max = PROCEDURE_NAME_MAX.list, lines = 2, as: Tag = 'span', className }: {
  name?: string | null; fallback?: string; max?: number; lines?: 1 | 2 | 3; as?: ElementType; className?: string;
}) {
  const full = (name ?? '').replace(/\s+/g, ' ').trim() || fallback;
  const short = shortProcedureName(full, max);
  return <Tag className={cn(clamp[lines], 'break-words', className)} title={short !== full ? full : undefined}>{short}</Tag>;
}
