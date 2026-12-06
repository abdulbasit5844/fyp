import { useState } from 'react';
import { ScrollText } from 'lucide-react';
import { qs } from '../lib/api';
import { useApi } from '../lib/hooks';
import { Card, Pager, SkeletonRows, Empty, ErrorNote, PageHead, Badge } from '../components/ui';
import { ago, dateTime } from '../lib/format';

export default function Audit() {
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi(`/admin/audit${qs({ page })}`);
  return (
    <>
      <PageHead title="Audit log" subtitle="Everything admins did on this dashboard." />
      <ErrorNote error={error} onRetry={reload} />
      <Card className="pad0">
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>What</th><th>Who</th><th>Action</th><th>From</th><th>When</th></tr></thead>
            {loading && !data ? <SkeletonRows cols={5} /> : (
              <tbody>
                {data?.items.map((a) => (
                  <tr key={a.id}>
                    <td>{a.summary}</td>
                    <td className="muted">{a.adminName || '—'}</td>
                    <td><Badge kind="b-dim"><span className="mono">{a.action}</span></Badge></td>
                    <td className="mono small faint">{a.ip}</td>
                    <td className="muted nowrap" title={dateTime(a.createdAt)}>{ago(a.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
          {data && !data.items.length && <Empty icon={ScrollText} title="Nothing logged yet" />}
        </div>
        <Pager data={data} page={page} setPage={setPage} />
      </Card>
    </>
  );
}
