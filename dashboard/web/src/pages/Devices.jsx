import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Car, UserRound } from 'lucide-react';
import { qs } from '../lib/api';
import { useApi, useDebounced } from '../lib/hooks';
import { Card, Badge, Pager, Empty, ErrorNote, PageHead, Skeleton, Tabs } from '../components/ui';
import { ago, STATE_COLOR } from '../lib/format';

export default function Devices() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const dq = useDebounced(q, 300);
  const status = params.get('status') || '';
  const state = params.get('state') || '';
  const page = Number(params.get('page')) || 1;
  const set = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p, { replace: true });
  };
  useEffect(() => { if ((params.get('q') || '') !== dq) set('q', dq); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, error, reload } = useApi(`/devices${qs({ q: dq.trim(), status, state, page })}`);

  return (
    <>
      <PageHead title="Vehicles" subtitle="Every car with a monitoring unit. An account can have several.">
        <Tabs id="dev-status" value={status} onChange={(v) => set('status', v)} options={[['', 'All'], ['online', 'Online'], ['offline', 'Offline']]} />
      </PageHead>
      <div className="filters">
        <div className="input-icon"><Search size={16} />
          <input className="input" placeholder="Search by car name, unit id, or owner email / name" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input" value={state} onChange={(e) => set('state', e.target.value)}>
          <option value="">Any driver state</option><option value="safe">Safe</option><option value="warning">Warning</option><option value="critical">Critical</option>
        </select>
      </div>
      <ErrorNote error={error} onRetry={reload} />
      {!data ? (
        <div className="grid g3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={170} style={{ borderRadius: 18 }} />)}</div>
      ) : !data.items.length ? (
        <Card><Empty icon={Car} title="No vehicles match">{dq ? 'Try another name or email.' : 'Vehicles appear once a unit syncs.'}</Empty></Card>
      ) : (
        <div className="grid g3">
          {data.items.map((d, i) => (
            <Card key={d.id} i={i} hover>
              <Link to={`/devices/${d.id}`} className="vehicle">
                <div className="top">
                  <div className="car"><Car size={22} color="#a5b4fc" /></div>
                  <div className="who grow"><div><b>{d.name || d.deviceId}</b><span className="mono">{d.deviceId}</span></div></div>
                  <Badge kind={d.online ? 'b-ok' : 'b-dim'} dot>{d.online ? 'Online' : 'Offline'}</Badge>
                </div>
                <div className="row small" style={{ gap: 8 }}>
                  <UserRound size={13} className="muted" />
                  <span className="muted">{d.owner ? `${d.owner.name} · ${d.owner.email}` : 'No owner'}</span>
                  {d.owner?.suspended && <Badge kind="b-bad">Suspended</Badge>}
                </div>
                <div className="row small muted" style={{ gap: 14 }}>
                  <span className="row" style={{ gap: 6 }}><span className="state-dot" style={{ background: STATE_COLOR[d.currentState] || '#64748b' }} />{d.currentState}</span>
                  <span>Detection {d.detectionEnabled ? <b style={{ color: '#6ee7b7' }}>on</b> : 'off'}</span>
                  <span>{d.events7d} events / 7 d</span>
                </div>
                <div className="faint small">Last seen {ago(d.lastSeenAt)} · unit {d.site?.siteId}</div>
              </Link>
            </Card>
          ))}
        </div>
      )}
      {data && data.total > data.limit && <Card className="pad0 mt"><Pager data={data} page={page} setPage={(p) => set('page', String(p))} /></Card>}
    </>
  );
}
