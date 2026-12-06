import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Search, Users as UsersIcon } from 'lucide-react';
import { qs } from '../lib/api';
import { useApi, useDebounced } from '../lib/hooks';
import { Card, Badge, Avatar, RiskMeter, Pager, SkeletonRows, Empty, ErrorNote, PageHead } from '../components/ui';
import { ago } from '../lib/format';

export default function Users() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const dq = useDebounced(q, 300);
  const role = params.get('role') || '';
  const status = params.get('status') || '';
  const sort = params.get('sort') || '';
  const page = Number(params.get('page')) || 1;
  const nav = useNavigate();

  const set = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p, { replace: true });
  };
  useEffect(() => { if ((params.get('q') || '') !== dq) set('q', dq); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setQ(params.get('q') || ''); }, [params.get('q')]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data, error, loading, reload } = useApi(`/users${qs({ q: dq.trim(), role, status, sort, page })}`);

  return (
    <>
      <PageHead title="Users" subtitle="Every app account. One person with cars on several vehicle units is one account." />
      <div className="filters">
        <div className="input-icon"><Search size={16} />
          <input className="input" placeholder="Search by email or name" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        </div>
        <select className="input" value={role} onChange={(e) => set('role', e.target.value)}>
          <option value="">All roles</option><option value="owner">Owners</option><option value="family">Family</option><option value="guest">Guests</option>
        </select>
        <select className="input" value={status} onChange={(e) => set('status', e.target.value)}>
          <option value="">Any status</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="deleting">Being deleted</option>
        </select>
        <select className="input" value={sort} onChange={(e) => set('sort', e.target.value)}>
          <option value="">Newest first</option><option value="name">Name</option><option value="email">Email</option><option value="login">Last sign-in</option>
        </select>
      </div>
      <ErrorNote error={error} onRetry={reload} />
      <Card className="pad0">
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>User</th><th>Role</th><th>Vehicles</th><th>Events (30 d)</th><th>Risk</th><th>Last sign-in</th><th>Status</th></tr></thead>
            {loading && !data ? <SkeletonRows cols={7} /> : (
              <tbody>
                {data?.items.map((u, i) => (
                  <motion.tr key={u.id} className="click" onClick={() => nav(`/users/${u.id}`)}
                    initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.025 }}>
                    <td><div className="who"><Avatar name={u.name} email={u.email} /><div style={{ minWidth: 0 }}><b>{u.name}</b><span>{u.email}</span></div></div></td>
                    <td>
                      <Badge kind={u.role === 'owner' ? 'b-info' : 'b-violet'}>{u.role}</Badge>
                      {u.owner && <div className="faint small" style={{ marginTop: 4 }}>of {u.owner.name}</div>}
                    </td>
                    <td className="nowrap">
                      <b>{u.devices}</b> <span className="muted small">({u.devicesOnline} online)</span>
                      {u.units > 1 && <div className="faint small">{u.units} units</div>}
                    </td>
                    <td><b>{u.events30d}</b>{u.critical30d > 0 && <span className="small" style={{ color: '#fca5a5' }}> · {u.critical30d} critical</span>}</td>
                    <td style={{ width: 150 }}><RiskMeter risk={u.risk} /></td>
                    <td className="muted nowrap">{ago(u.lastLoginAt)}</td>
                    <td>
                      {u.pendingDelete ? <Badge kind="b-bad" dot>Deleting</Badge>
                        : u.suspended ? <Badge kind="b-bad" dot>Suspended</Badge>
                          : u.appDisabled ? <Badge kind="b-warn" dot title="Switched off by the owner in the app">Off in app</Badge>
                            : <Badge kind="b-ok" dot>Active</Badge>}
                    </td>
                  </motion.tr>
                ))}
              </tbody>
            )}
          </table>
          {data && !data.items.length && <Empty icon={UsersIcon} title={dq ? `No user matches “${dq}”` : 'No users yet'}>{dq ? 'Try part of the email or name.' : 'Accounts appear here once a vehicle unit syncs.'}</Empty>}
        </div>
        <Pager data={data} page={page} setPage={(p) => set('page', String(p))} />
      </Card>
    </>
  );
}
