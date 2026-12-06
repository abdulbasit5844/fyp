import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ListChecks, XCircle } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth, canEdit } from '../lib/auth';
import { Card, Badge, Pager, SkeletonRows, Empty, ErrorNote, PageHead, Tabs, useToast } from '../components/ui';
import { ago, dateTime } from '../lib/format';

const KIND = { pending: 'b-warn', sent: 'b-info', done: 'b-ok', failed: 'b-bad', cancelled: 'b-dim' };
const LABEL = { pending: 'Waiting', sent: 'Sent to unit', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' };

export default function Commands() {
  const { admin } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState('open');
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi(`/admin/commands${qs({ status, page })}`);
  const cancel = async (c) => {
    try { await api(`/admin/commands/${c.id}/cancel`, { method: 'POST' }); toast('Cancelled'); reload(); } catch (e) { toast(e.message, 'err'); }
  };
  return (
    <>
      <PageHead title="Command queue" subtitle="Admin actions on their way to the vehicle units. A unit picks them up at its next sync and reports back.">
        <Tabs id="cmd" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={[['open', 'Open'], ['done', 'Done'], ['failed', 'Failed'], ['', 'All']]} />
      </PageHead>
      <ErrorNote error={error} onRetry={reload} />
      <Card className="pad0">
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Action</th><th>Unit</th><th>By</th><th>Status</th><th>Created</th><th /></tr></thead>
            {loading && !data ? <SkeletonRows cols={6} /> : (
              <tbody>
                {data?.items.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <b>{c.summary || c.type}</b>
                      <div className="faint small mono">{c.type}{c.account && <> · <Link to={`/users/${c.account}`} className="gradient-text">user</Link></>}{c.device && <> · <Link to={`/devices/${c.device}`} className="gradient-text">vehicle</Link></>}</div>
                      {c.error && <div className="small" style={{ color: c.status === 'failed' ? '#fca5a5' : 'var(--muted)' }}>{c.error}</div>}
                    </td>
                    <td className="mono small">{c.site?.siteId}</td>
                    <td className="muted">{c.createdByName || '—'}</td>
                    <td><Badge kind={KIND[c.status]} dot>{LABEL[c.status]}</Badge>{c.attempts > 1 && <div className="faint small">{c.attempts} tries</div>}</td>
                    <td className="muted nowrap" title={dateTime(c.createdAt)}>{ago(c.createdAt)}{c.doneAt && <div className="faint small">finished {ago(c.doneAt)}</div>}</td>
                    <td className="right">{canEdit(admin) && c.status === 'pending' && <button className="btn sm ghost" onClick={() => cancel(c)}><XCircle size={13} /> Cancel</button>}</td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
          {data && !data.items.length && <Empty icon={ListChecks} title={status === 'open' ? 'Nothing waiting' : 'No commands'}>{status === 'open' ? 'Every unit is up to date.' : ''}</Empty>}
        </div>
        <Pager data={data} page={page} setPage={setPage} />
      </Card>
    </>
  );
}
