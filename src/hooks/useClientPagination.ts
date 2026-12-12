import { useState } from 'react';

/**
 * Phân trang phía client cho danh sách mà API trả về đầy đủ (không có page/pageSize).
 * `resetKey`: đổi bộ lọc/tìm kiếm thì quay về trang 1. Trang hiện tại tự kẹp lại khi danh sách ngắn đi.
 */
export function useClientPagination<T>(items: readonly T[], pageSize = 10, resetKey = '') {
  const [state, setState] = useState({ page: 1, key: resetKey });
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.min(state.key === resetKey ? state.page : 1, pageCount);
  return {
    page,
    pageSize,
    total: items.length,
    /** Có hơn một trang: chỉ khi đó mới cần hiện thanh phân trang. */
    paged: items.length > pageSize,
    offset: (page - 1) * pageSize,
    pageItems: items.slice((page - 1) * pageSize, page * pageSize),
    setPage: (next: number) => setState({ page: next, key: resetKey }),
  };
}
