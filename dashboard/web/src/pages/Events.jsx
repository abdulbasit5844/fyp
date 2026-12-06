import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Search, Siren, X } from 'lucide-react';
import { qs } from '../lib/api';
import { useApi, useDebounced } from '../lib/hooks';
import { Card, Badge, Pager, SkeletonRows, Empty, ErrorNote, PageHead, StatusBadge } from '../components/ui';
import EventDrawer from '../components/EventDrawer';
import { EVENT_TYPES, STATUS, typeLabel, typeColor, ago, dateTime } from '../lib/format';

export default function Events() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const dq = useDebounced(q, 300);
  const f = Object.fromEntries(['type', 'severity', 'status', 'review', 'escalated', 'user', 'device', 'from', 'to'].map((k) => [k, params.get(k) || '']));
  const page = Number(params.get('page')) || 1;
  const [eventId, setEventId] = useState(null);
  const set = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p, { replace: true });
  };
  useEffect(() => { if ((params.get('q') || '') !== dq) set('q', dq); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const toIso = (d, end) => (d ? new Date(`${d}T${end ? '23:59:59' : '00:00:00'}`).toISOString() : '');
  const { data, error, loading, reload } = useApi(`/events${qs({ ...f, from: toIso(f.from), to: toIso(f.to, true), q: dq.trim(), page })}`);
  const scoped = f.user || f.device || f.escalated;

  return (
    <>
      <PageHead title="Safety events" subtitle="Every alert raised in every car. Open one to see the photo, location and notifications, and to review it." />
      <div className="filters">
        <div className="input-icon"><Search size={16} />
          <input className="input" placeholder="Search by user email or name, driver, details" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input" value={f.type} onChange={(e) => set('type', e.target.value)}>
          <option value="">All types</option>
          {Object.entries(EVENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select className="input" value={f.severity} onChange={(e) => set('severity', e.target.value)}>
          <option value="">Any severity</option><option value="critical">Critical</option><option value="warning">Warning</option>
        </select>
        <select className="input" value={f.status} onChange={(e) => set('status', e.target.value)}>
          <option value="">Any status</option>
          {Object.entries(STATUS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <select className="input" value={f.review} onChange={(e) => set('review', e.target.value)}>
          <option value="">Any review</option><option value="unreviewed">Not reviewed</option><option value="confirmed">Real alert</option><option value="false_alarm">False alarm</option>
        </select>
        <input className="input" type="date" value={f.from} onChange={(e) => set('from', e.target.value)} title="From" />
        <input className="input" type="date" value={f.to} onChange={(e) => set('to', e.target.value)} title="To" />
        {scoped && (
          <button className="btn sm" onClick={() => { const p = new URLSearchParams(params); ['user', 'device', 'escalated'].forEach((k) => p.delete(k)); setParams(p); }}>
            <X size={13} /> {f.user ? 'One user' : f.device ? 'One vehicle' : 'Escalated only'}
          </button>
        )}
      </div>
      <ErrorNote error={error} onRetry={reload} />
      <Card className="pad0">
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Event</th><th>User</th><th>Vehicle</th><th>Driver</th><th>Status</th><th>Review</th><th>When</th></tr></thead>
            {loading && !data ? <SkeletonRows cols={7} /> : (
              <tbody>
                {data?.items.map((e, i) => (
                  <motion.tr key={e.id} className="click" onClick={() => setEventId(e.id)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.015 }}>
                    <td>
                      <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                        <span className="state-dot" style={{ background: typeColor(e.eventType), boxShadow: `0 0 8px ${typeColor(e.eventType)}` }} />
                        <b className="nowrap">{typeLabel(e.eventType)}</b>
                        <Badge kind={e.severity === 'critical' ? 'b-bad' : 'b-warn'}>{e.severity}</Badge>
                      </span>
                    </td>
                    <td>{e.owner ? <Link to={`/users/${e.owner.id}`} onClick={(ev) => ev.stopPropagation()} className="who"><div><b>{e.owner.name}</b><span>{e.owner.email}</span></div></Link> : '—'}</td>
                    <td className="muted">{e.device?.name || '—'}</td>
                    <td className="muted">{e.driverName || '—'}</td>
                    <td><StatusBadge status={e.status} />{e.escalatedAt && e.status !== 'escalated' && <span className="faint small"> · escalated</span>}</td>
                    <td>{e.review?.verdict ? <Badge kind={e.review.verdict === 'false_alarm' ? 'b-dim' : 'b-ok'}>{e.review.verdict === 'false_alarm' ? 'False alarm' : 'Real'}</Badge> : <span className="faint small">—</span>}</td>
                    <td className="muted nowrap" title={dateTime(e.detectedAt)}>{ago(e.detectedAt)}</td>
                  </motion.tr>
                ))}
              </tbody>
            )}
          </table>
          {data && !data.items.length && <Empty icon={Siren} title="No events match these filters" />}
        </div>
        <Pager data={data} page={page} setPage={(p) => set('page', String(p))} />
      </Card>
      <EventDrawer id={eventId} onClose={() => setEventId(null)} onChanged={reload} />
    </>
  );
}
