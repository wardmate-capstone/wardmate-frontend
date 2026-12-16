/** Tên dễ hiểu cho từng chức năng AI mà backend ghi nhận; dùng chung cho mọi bảng ở trang Lượt dùng AI. */
const OPERATION_LABELS: Record<string, string> = {
  CHAT: 'Hỏi đáp với trợ lý AI',
  CHAT_RAG: 'Hỏi đáp dựa trên tài liệu đã nạp',
  CCCD_EXTRACT: 'Đọc thông tin từ ảnh CCCD',
  DOCUMENT_VERIFY: 'Kiểm tra giấy tờ',
  DOSSIER_ASSIST: 'Cán bộ nhờ AI xem hồ sơ',
  CITIZEN_ASSIST: 'Người dân nhờ AI xem hồ sơ',
  FORM_LINE_ASSIST: 'AI hướng dẫn điền tờ khai',
  EMBED_QUERY: 'Chuẩn bị câu hỏi để tìm tài liệu',
  EMBED_DOCUMENTS: 'Nạp tài liệu cho AI',
};

/** Chức năng mới chưa có trong bảng thì dùng tên backend gửi kèm. */
export const aiOperationLabel = (operation: string, fallback = operation) => OPERATION_LABELS[operation] ?? fallback;
