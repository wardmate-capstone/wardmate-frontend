import { useState } from 'react';
import { Badge, Button, Modal, RefreshButton, EmptyState } from '@/components/ui';
import { useSystemAdministration } from '@/hooks/useSystemAdministration';
import { auditSources, emptyAuditFilters, systemAdministrationApi as api, type AuditFilters, type BusinessAudit } from '@/lib/api/systemAdministration';
import { auditChanges, entityLabel } from './auditLabels';
import { ActorName, AuditFilterForm, AuditMetadata, AuditPagination, AuditTechnical, auditTime, copyAudit, JsonAuditBlock, SystemRequestStatus } from './SystemAuditShared';

const actions: Record<string, string> = { INSERT: 'Thêm mới', UPDATE: 'Cập nhật', DELETE: 'Xóa' };

/** Mã tài khoản hiện bằng tên đăng nhập; giá trị khác giữ nguyên dạng chữ. */
function AuditValue({ text, personId }: { text: string; personId?: string }) {
  return personId ? <ActorName id={personId} /> : <>{text}</>;
}

function EventDetail({ event }: { event: BusinessAudit }) {
  const { rows, hidden } = auditChanges(event.entity, event.before, event.after);
  return <div className="space-y-5">
    <AuditMetadata>
      <div><dt>Thời điểm</dt><dd>{auditTime(event.occurredAtUtc)}</dd></div>
      <div><dt>Người thực hiện</dt><dd><ActorName id={event.actorId} /></dd></div>
    </AuditMetadata>
    {rows.length > 0 && <ul aria-label="Nội dung thay đổi" className="divide-y divide-slate-200 border-y border-slate-200 text-sm">{rows.map(row => <li key={row.key} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
      <span className="text-slate-600">{row.label}</span>
      <span className="min-w-0 break-all">{event.action === 'UPDATE' ? <><AuditValue text={row.before} personId={row.beforePersonId} /> → <strong className="font-semibold text-slate-950"><AuditValue text={row.after} personId={row.afterPersonId} /></strong></> : event.action === 'DELETE' ? <AuditValue text={row.before} personId={row.beforePersonId} /> : <AuditValue text={row.after} personId={row.afterPersonId} />}</span>
    </li>)}</ul>}
    {hidden > 0 && <p className="text-sm text-slate-600">{hidden} nội dung được ẩn để bảo mật.</p>}
    <AuditTechnical>
      <AuditMetadata>
        <div><dt>Mã sự kiện</dt><dd>{event.eventId}</dd></div>
        <div><dt>Nguồn</dt><dd>{auditSources[event.source as keyof typeof auditSources] ?? event.source} ({event.schema}.{event.entity})</dd></div>
        <div><dt>Mã người thực hiện</dt><dd>{event.actorId ?? '—'}</dd></div>
        <div><dt>Địa chỉ IP</dt><dd>{event.clientIp ?? '—'}</dd></div>
        <div><dt>Mã tra cứu</dt><dd>{event.traceId ?? '—'}</dd></div>
      </AuditMetadata>
      <JsonAuditBlock title="Dữ liệu gốc" value={event} />
      <Button variant="outline" size="small" onClick={() => void copyAudit(event)}>Sao chép</Button>
    </AuditTechnical>
  </div>;
}

export function BusinessAuditEventsView() {
  const [filters, setFilters] = useState<AuditFilters>({ ...emptyAuditFilters });
  const [page, setPage] = useState(1);
  const [pageSize, setSize] = useState(20);
  const [id, setId] = useState('');
  const query = { ...filters, page, pageSize };
  const list = useSystemAdministration('events', query, signal => api.events(query, signal));
  const detail = useSystemAdministration('event', id, signal => api.event(id, signal), !!id);
  const selected = !detail.isError ? detail.data : undefined;
  return <section aria-label="Nhật ký nghiệp vụ" className="admin-card min-w-0 space-y-5 p-4 sm:p-6">
    <AuditFilterForm business onApply={value => { setFilters(value); setPage(1); }} actions={<RefreshButton loading={list.isFetching} onClick={() => void list.refetch()} />} />
    <SystemRequestStatus pending={list.isPending} error={list.error} retry={() => void list.refetch()} />
    {!list.isError && list.data && <><div className="admin-table-wrap"><table><thead><tr><th>Thời điểm</th><th>Hành động</th><th>Dữ liệu</th><th>Người thực hiện</th><th>Thao tác</th></tr></thead>
      <tbody>{list.data.items.map(row => <tr key={row.eventId}>
        <td className="whitespace-nowrap">{auditTime(row.occurredAtUtc)}</td>
        <td><Badge variant={row.action === 'DELETE' ? 'danger' : row.action === 'INSERT' ? 'success' : 'info'}>{actions[row.action] ?? row.action}</Badge></td>
        <td>{entityLabel(row.source, row.entity)}</td>
        <td><ActorName id={row.actorId} /></td>
        <td><Button variant="outline" size="small" className="whitespace-nowrap" aria-label={`Chi tiết sự kiện ${row.eventId}`} onClick={() => setId(row.eventId)}>Chi tiết</Button></td>
      </tr>)}</tbody></table></div>
      {list.data.items.length === 0 && <EmptyState title="Không có sự kiện phù hợp với bộ lọc." />}
      <AuditPagination page={page} pageSize={pageSize} total={list.data.totalCount} busy={list.isFetching} onPage={setPage} onSize={value => { setSize(value); setPage(1); }} /></>}
    <Modal open={!!id} onOpenChange={open => { if (!open) setId(''); }} title={selected ? `${actions[selected.action] ?? selected.action}: ${entityLabel(selected.source, selected.entity)}` : 'Chi tiết sự kiện'}>
      <SystemRequestStatus pending={detail.isPending} error={detail.error} retry={() => void detail.refetch()} />
      {selected && <EventDetail key={selected.eventId} event={selected} />}
    </Modal>
  </section>;
}
