import { splitQuoted, splitSentences } from './aiReviewText';

/** Tên mục AI trích trong ngoặc được in đậm để dễ nhận ra. */
function Emphasized({ text }: { text: string }) {
  return <>{splitQuoted(text).map((part, index) => part.quoted ? <strong key={index} className="font-semibold text-slate-900">{part.text}</strong> : part.text)}</>;
}

/** Câu trả lời của AI: mỗi ý một dòng có gạch đầu dòng, không viết liền thành đoạn. Giữ nguyên câu chữ của AI. */
export function AiTextList({ text, className = '' }: { text: string; className?: string }) {
  const lines = splitSentences(text);
  if (lines.length <= 1) return <p className={className}><Emphasized text={lines[0] ?? text} /></p>;
  return <ul className={`list-disc space-y-1 pl-5 marker:text-slate-400 ${className}`}>
    {lines.map((line, index) => <li key={index}><Emphasized text={line} /></li>)}
  </ul>;
}
