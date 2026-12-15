import { useState } from 'react';
import { Button, EmptyState, Modal, RefreshButton } from '@/components/ui';
import { useSystemAdministration } from '@/hooks/useSystemAdministration';
import { emptyAuditFilters, systemAdministrationApi as api, type AuditFilters, type SystemAudit } from '@/lib/api/systemAdministration';
import { ActorName, AuditFilterForm, AuditMetadata, AuditPagination, AuditTechnical, auditTime, SystemRequestStatus } from './SystemAuditShared';
import { formatSettingValue } from './systemSettingFields';

export function SystemAuditLogsView() {
  const [filters, setFilters] = useState<AuditFilters>({ ...emptyAuditFilters });
  const [page, setPage] = useState(1);
  const [pageSize, setSize] = useState(20);
  const [id, setId] = useState('');
  const query = { ...filters, page, pageSize };
  const list = useSystemAdministration('audits', query, signal => api.audits(query, signal));
  const detail = useSystemAdministration('audit', id, signal => api.audit(id, signal), !!id);
  // Danh mục cấu hình chỉ để lấy tên và đơn vị; tải không được thì hiện mã cấu hình và số gốc.
  const settings = useSystemAdministration('settings', null, signal => api.settings(signal));
  const selected = !detail.isError ? detail.data : undefined;
  const setting = (key: string) => settings.data?.find(item => item.key === key);
  const name = (row: SystemAudit) => setting(row.entityKey)?.label || row.entityKey;
  const valueText = (key: string, value: number | null) => value == null ? 'Chưa có' : formatSettingValue({ key, unit: setting(key)?.unit }, value);
  const change = (row: SystemAudit) => <>{valueText(row.entityKey, row.previousValue)} → <strong className="whitespace-nowrap font-semibold text-slate-950">{valueText(row.entityKey, row.newValue)}</strong>{row.action === 'system.setting.reset' && ' (về mặc định)'}</>;

  return <section aria-label="Nhật ký cấu hình" className="admin-card min-w-0 space-y-5 p-4 sm:p-6">
    <AuditFilterForm onApply={value => { setFilters(value); setPage(1); }} actions={<RefreshButton loading={list.isFetching} onClick={() => void list.refetch()} />} />
    <SystemRequestStatus pending={list.isPending} error={list.error} retry={() => void list.refetch()} />
    {!list.isError && list.data && <><div className="admin-table-wrap"><table><thead><tr><th>Thời điểm</th><th>Cấu hình</th><th>Thay đổi</th><th>Người thực hiện</th><th>Lý do</th><th>Thao tác</th></tr></thead>
      <tbody>{list.data.items.map(row => <tr key={row.id}>
        <td className="whitespace-nowrap">{auditTime(row.occurredAtUtc)}</td>
        <td>{name(row)}</td>
        <td>{change(row)}</td>
        <td><ActorName id={row.actorId} /></td>
        <td className="whitespace-pre-wrap break-words">{row.reason}</td>
        <td><Button variant="outline" size="small" className="whitespace-nowrap" aria-label={`Chi tiết nhật ký ${row.id}`} onClick={() => setId(row.id)}>Chi tiết</Button></td>
      </tr>)}</tbody></table></div>
      {list.data.items.length === 0 && <EmptyState title="Không có nhật ký cấu hình phù hợp với bộ lọc." />}
      <AuditPagination page={page} pageSize={pageSize} total={list.data.totalCount} busy={list.isFetching} onPage={setPage} onSize={value => { setSize(value); setPage(1); }} /></>}
    <Modal open={!!id} onOpenChange={open => { if (!open) setId(''); }} title={selected ? name(selected) : 'Chi tiết thay đổi'}>
      <SystemRequestStatus pending={detail.isPending} error={detail.error} retry={() => void detail.refetch()} />
      {selected && <div className="space-y-5">
        <AuditMetadata>
          <div><dt>Thay đổi</dt><dd>{change(selected)}</dd></div>
          <div><dt>Lý do</dt><dd className="whitespace-pre-wrap">{selected.reason}</dd></div>
          <div><dt>Thời điểm</dt><dd>{auditTime(selected.occurredAtUtc)}</dd></div>
          <div><dt>Người thực hiện</dt><dd><ActorName id={selected.actorId} /></dd></div>
        </AuditMetadata>
        <AuditTechnical><AuditMetadata>
          <div><dt>Mã nhật ký</dt><dd>{selected.id}</dd></div>
          <div><dt>Mã cấu hình</dt><dd>{selected.entityKey} (phiên bản {selected.version})</dd></div>
          <div><dt>Mã người thực hiện</dt><dd>{selected.actorId}</dd></div>
          <div><dt>Địa chỉ IP</dt><dd>{selected.clientIp ?? '—'}</dd></div>
          <div><dt>Mã tra cứu</dt><dd>{selected.traceId || '—'}</dd></div>
        </AuditMetadata></AuditTechnical>
      </div>}
    </Modal>
  </section>;
}
