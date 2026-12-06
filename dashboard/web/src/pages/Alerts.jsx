import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing } from 'lucide-react';
import { qs } from '../lib/api';
import { useApi } from '../lib/hooks';
import { Card, Badge, Pager, SkeletonRows, Empty, ErrorNote, PageHead } from '../components/ui';
import EventDrawer from '../components/EventDrawer';
import { CHANNELS, typeLabel, ago, dateTime } from '../lib/format';

export default function Alerts() {
  const [f, setF] = useState({ status: '', channel: '', type: '' });
  const [page, setPage] = useState(1);
  const [eventId, setEventId] = useState(null);
  const { data, error, loading, reload } = useApi(`/alerts${qs({ ...f, page })}`);
  const set = (k, v) => { setF({ ...f, [k]: v }); setPage(1); };
  return (
    <>
      <PageHead title="Notifications" subtitle="Every alert and escalation message the vehicle units sent, and whether it was delivered." />
      <div className="filters">
        <select className="input" value={f.status} onChange={(e) => set('status', e.target.value)}>
          <option value="">Any delivery</option><option value="sent">Delivered</option><option value="pending">Waiting for internet</option><option value="failed">Failed</option>
        </select>
        <select className="input" value={f.channel} onChange={(e) => set('channel', e.target.value)}>
          <option value="">All channels</option>{Object.entries(CHANNELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="input" value={f.type} onChange={(e) => set('type', e.target.value)}>
          <option value="">Alerts and escalations</option><option value="alert">Alerts</option><option value="escalation">Escalations</option>
        </select>
      </div>
      <ErrorNote error={error} onRetry={reload} />
      <Card className="pad0">
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Channel</th><th>Kind</th><th>Event</th><th>Account</th><th>Delivery</th><th>Tries</th><th>When</th></tr></thead>
            {loading && !data ? <SkeletonRows cols={7} /> : (
              <tbody>
                {data?.items.map((a) => (
                  <tr key={a.id} className={a.event ? 'click' : ''} onClick={() => a.event && setEventId(a.event.id)}>
                    <td><b>{CHANNELS[a.channel] || a.channel}</b></td>
                    <td><Badge kind={a.alertType === 'escalation' ? 'b-violet' : 'b-info'}>{a.alertType}</Badge></td>
                    <td className="muted">{a.event ? typeLabel(a.event.eventType) : '—'}</td>
                    <td>{a.owner ? <Link to={`/users/${a.owner.id}`} onClick={(e) => e.stopPropagation()} className="muted">{a.owner.email}</Link> : '—'}</td>
                    <td>
                      <Badge kind={a.deliveryStatus === 'sent' ? 'b-ok' : a.deliveryStatus === 'failed' ? 'b-bad' : 'b-warn'} dot>
                        {a.deliveryStatus === 'pending' ? 'waiting' : a.deliveryStatus}
                      </Badge>
                      {a.error && <div className="small" style={{ color: '#fca5a5', maxWidth: 320, marginTop: 4 }}>{a.error}</div>}
                    </td>
                    <td className="muted">{a.attempts ?? '—'}</td>
                    <td className="muted nowrap" title={dateTime(a.sentAt || a.remoteCreatedAt)}>{ago(a.sentAt || a.remoteCreatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
          {data && !data.items.length && <Empty icon={BellRing} title="No notifications" />}
        </div>
        <Pager data={data} page={page} setPage={setPage} />
      </Card>
      <EventDrawer id={eventId} onClose={() => setEventId(null)} onChanged={reload} />
    </>
  );
}
