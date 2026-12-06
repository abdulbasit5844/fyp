import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import {
  ArrowLeft, Ban, CheckCircle2, KeyRound, Trash2, Car, UserRound, Phone, Users as UsersIcon, Clock, ShieldAlert,
  Siren, Megaphone, ThumbsDown, Hourglass, Server,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth, canEdit } from '../lib/auth';
import {
  Card, Badge, Avatar, RiskMeter, Empty, Skeleton, ErrorNote, Confirm, Modal, CopyBox, useToast, StatusBadge, ChartTip, AnimatedNumber,
} from '../components/ui';
import EventDrawer from '../components/EventDrawer';
import { ago, dateOnly, dateTime, typeLabel, typeColor, pct, STATE_COLOR } from '../lib/format';

export function VehicleCard({ d, i = 0 }) {
  return (
    <Card i={i} hover>
      <Link to={`/devices/${d.id}`} className="vehicle">
        <div className="top">
          <div className="car"><Car size={22} color="#a5b4fc" /></div>
          <div className="who grow"><div><b>{d.name || d.deviceId}</b><span className="mono">{d.deviceId}</span></div></div>
          <Badge kind={d.online ? 'b-ok' : 'b-dim'} dot>{d.online ? 'Online' : 'Offline'}</Badge>
        </div>
        <div className="row small muted" style={{ gap: 14 }}>
          <span className="row" style={{ gap: 6 }}><span className="state-dot" style={{ background: STATE_COLOR[d.currentState] || '#64748b' }} />{d.currentState || '—'}</span>
          <span>Detection {d.detectionEnabled ? <b style={{ color: '#6ee7b7' }}>on</b> : 'off'}</span>
          {d.activeDriverName && <span><UserRound size={12} /> {d.activeDriverName}</span>}
        </div>
        <div className="faint small">Last seen {ago(d.lastSeenAt)}{d.site?.siteId ? ` · unit ${d.site.siteId}` : ''}</div>
      </Link>
    </Card>
  );
}

function MiniStat({ icon: Icon, label, value, color, format }) {
  return (
    <div className="row" style={{ gap: 12 }}>
      <div className="stat" style={{ flexDirection: 'row' }}><div className="icon" style={{ background: `${color}22`, color }}><Icon size={18} /></div></div>
      <div><div className="muted small">{label}</div><div style={{ fontSize: 20, fontWeight: 700 }}>{typeof value === 'number' ? <AnimatedNumber value={value} format={format} /> : value}</div></div>
    </div>
  );
}

export default function UserDetail() {
  const { id } = useParams();
  const { admin } = useAuth();
  const edit = canEdit(admin);
  const toast = useToast();
  const nav = useNavigate();
  const { data: u, error, reload } = useApi(`/users/${id}`);
  const [dialog, setDialog] = useState(null);
  const [reason, setReason] = useState('');
  const [tempPassword, setTempPassword] = useState(null);
  const [eventId, setEventId] = useState(null);

  if (error) return <ErrorNote error={error} onRetry={error.status === 404 ? undefined : reload} />;
  if (!u) return <div className="grid"><Skeleton h={150} /><Skeleton h={300} /></div>;

  const s = u.stats;
  const ackRate = s.total ? s.acknowledged / s.total : null;
  const status = u.pendingDelete ? ['Being deleted', 'b-bad'] : u.suspended ? ['Suspended', 'b-bad'] : ['Active', 'b-ok'];

  const run = async (fn, msg) => {
    await fn();
    toast(msg);
    reload();
  };

  return (
    <>
      <button className="btn ghost sm" onClick={() => nav(-1)} style={{ marginBottom: 12 }}><ArrowLeft size={14} /> Back</button>

      <Card>
        <div className="row" style={{ gap: 18, alignItems: 'flex-start' }}>
          <motion.div initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}>
            <Avatar name={u.name} email={u.email} size="lg" />
          </motion.div>
          <div className="grow" style={{ minWidth: 240 }}>
            <div className="row">
              <h2 style={{ margin: 0, fontSize: 22 }}>{u.name}</h2>
              <Badge kind={status[1]} dot>{status[0]}</Badge>
              <Badge kind={u.role === 'owner' ? 'b-info' : 'b-violet'}>{u.role}</Badge>
            </div>
            <div className="muted" style={{ marginTop: 4 }}>{u.email}</div>
            <div className="row small muted" style={{ marginTop: 10, gap: 16 }}>
              <span><Clock size={12} /> Joined {dateOnly(u.joinedAt)}</span>
              <span>Last sign-in {ago(u.lastLoginAt)}</span>
              {u.vehiclesVia && <span>Family of <Link className="gradient-text" to={`/users/${u.owner?.id || ''}`}>{u.vehiclesVia.name}</Link></span>}
            </div>
            {u.suspended && u.suspendReason && <div className="small" style={{ marginTop: 8, color: '#fca5a5' }}>Reason: {u.suspendReason}</div>}
            <div className="row" style={{ marginTop: 10 }}>
              {u.links.map((l) => (
                <Badge key={l.site?.id} kind="b-dim" title={`Registered there ${dateOnly(l.createdAt)}`}>
                  <Server size={11} /> {l.site?.name || l.site?.siteId} {l.suspended && '· suspended'} {l.isActive === false && '· off in app'}
                </Badge>
              ))}
            </div>
          </div>
          {edit && !u.pendingDelete && (
            <div className="row">
              {u.suspended
                ? <button className="btn ok" onClick={() => setDialog('unsuspend')}><CheckCircle2 size={15} /> Re-enable</button>
                : <button className="btn" onClick={() => { setReason(''); setDialog('suspend'); }}><Ban size={15} /> Suspend</button>}
              <button className="btn" onClick={() => setDialog('reset')}><KeyRound size={15} /> Reset password</button>
              <button className="btn danger" onClick={() => setDialog('delete')}><Trash2 size={15} /> Delete</button>
            </div>
          )}
        </div>
        {u.pendingCommands?.length > 0 && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="row small"
            style={{ marginTop: 16, padding: '10px 12px', borderRadius: 12, background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.25)', color: '#fcd34d' }}>
            <Hourglass size={14} /> Waiting for the vehicle unit to sync: {u.pendingCommands.map((c) => c.summary).join(' · ')}
          </motion.div>
        )}
      </Card>

      <div className="grid g4 mt">
        <Card i={1}><MiniStat icon={Siren} label="Safety events" value={s.total} color="#f87171" /></Card>
        <Card i={2}><MiniStat icon={Megaphone} label="Escalated" value={s.escalated} color="#a78bfa" /></Card>
        <Card i={3}><MiniStat icon={CheckCircle2} label="Acknowledged" value={pct(ackRate)} color="#34d399" /></Card>
        <Card i={4}>
          <div className="muted small" style={{ marginBottom: 8 }}><ShieldAlert size={13} /> Risk (30 days)</div>
          <RiskMeter risk={s.risk} />
          <div className="faint small" style={{ marginTop: 8 }}><ThumbsDown size={11} /> {s.falseAlarms} marked false alarm</div>
        </Card>
      </div>

      <h3 style={{ margin: '24px 0 12px', fontSize: 15 }}><Car size={16} /> Vehicles {u.vehiclesVia && <span className="muted small">(through {u.vehiclesVia.name})</span>}</h3>
      {u.devices.length ? (
        <div className="grid g3">{u.devices.map((d, i) => <VehicleCard key={d.id} d={d} i={i} />)}</div>
      ) : <Card><Empty icon={Car} title="No vehicle paired" /></Card>}

      <div className="grid g-2-1 mt">
        <Card i={5}>
          <h3><Siren size={16} color="#818cf8" /> Events, last 30 days</h3>
          {s.daily.length ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={s.daily} margin={{ left: -24, right: 4 }}>
                <defs><linearGradient id="ub" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#818cf8" /><stop offset="100%" stopColor="#22d3ee" stopOpacity={0.6} /></linearGradient></defs>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="day" tickFormatter={(d) => d.slice(5)} tick={{ fill: '#66708f', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#66708f', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                <Bar dataKey="n" name="Events" fill="url(#ub)" radius={[6, 6, 0, 0]} animationDuration={900} />
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty title="No events in the last 30 days" />}
        </Card>
        <Card i={6}>
          <h3>By type</h3>
          {s.byType.length ? (
            <div className="list">
              {s.byType.map((t) => {
                const max = s.byType[0].n;
                return (
                  <div key={t.type} style={{ padding: '6px 0' }}>
                    <div className="row small between" style={{ marginBottom: 6 }}><span className="muted">{typeLabel(t.type)}</span><b>{t.n}</b></div>
                    <div className="meter"><motion.div initial={{ width: 0 }} animate={{ width: `${(t.n / max) * 100}%` }} transition={{ duration: 0.8 }} style={{ background: typeColor(t.type) }} /></div>
                  </div>
                );
              })}
            </div>
          ) : <Empty title="Nothing yet" />}
        </Card>
      </div>

      <div className="grid g3 mt">
        <Card i={7}>
          <h3><UserRound size={16} /> Drivers</h3>
          {u.drivers.length ? (
            <div className="list">
              {u.drivers.map((d) => (
                <div key={d.id} className="list-item" style={{ padding: '8px 4px' }}>
                  {d.photo ? <img src={`data:image/jpeg;base64,${d.photo}`} alt="" style={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover' }} /> : <Avatar name={d.displayName} />}
                  <div className="who grow"><div><b>{d.displayName}</b><span>{d.enrolled ? 'Face enrolled' : 'Face not enrolled'}{d.lastVerifiedAt ? ` · seen ${ago(d.lastVerifiedAt)}` : ''}</span></div></div>
                  {d.isPrimary && <Badge kind="b-info">Primary</Badge>}
                  {d.isAuthorized === false && <Badge kind="b-bad">Blocked</Badge>}
                </div>
              ))}
            </div>
          ) : <Empty title="No drivers" />}
        </Card>
        <Card i={8}>
          <h3><Phone size={16} /> Emergency contacts</h3>
          {u.contacts.length ? (
            <div className="list">
              {u.contacts.map((c) => (
                <div key={c.id} className="list-item" style={{ padding: '8px 4px' }}>
                  <Badge kind="b-dim">{c.priority}</Badge>
                  <div className="who grow"><div><b>{c.name}</b><span>{c.phone}{c.relationship ? ` · ${c.relationship}` : ''}</span></div></div>
                </div>
              ))}
            </div>
          ) : <Empty title="No emergency contacts" />}
        </Card>
        <Card i={9}>
          <h3><UsersIcon size={16} /> Family & guests</h3>
          {u.family.length ? (
            <div className="list">
              {u.family.map((f) => (
                <Link key={f.id} to={`/users/${f.id}`} className="list-item" style={{ padding: '8px 4px' }}>
                  <Avatar name={f.name} email={f.email} />
                  <div className="who grow"><div><b>{f.name}</b><span>{f.email}</span></div></div>
                  <Badge kind="b-violet">{f.role}</Badge>
                </Link>
              ))}
            </div>
          ) : <Empty title={u.role === 'owner' ? 'None added' : 'Not an owner'} />}
        </Card>
      </div>

      <Card className="pad0 mt" i={10}>
        <div className="row between" style={{ padding: '16px 20px 4px' }}>
          <h3 style={{ margin: 0 }}><Siren size={16} /> Recent events</h3>
          <Link to={`/events?user=${u.vehiclesVia?.id || u.id}`} className="gradient-text small">All events</Link>
        </div>
        {u.recentEvents.length ? (
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Event</th><th>Vehicle</th><th>Driver</th><th>Status</th><th>When</th></tr></thead>
              <tbody>
                {u.recentEvents.map((e) => (
                  <tr key={e.id} className="click" onClick={() => setEventId(e.id)}>
                    <td><span className="row" style={{ gap: 8 }}><span className="state-dot" style={{ background: typeColor(e.eventType) }} /><b>{typeLabel(e.eventType)}</b>
                      <Badge kind={e.severity === 'critical' ? 'b-bad' : 'b-warn'}>{e.severity}</Badge></span></td>
                    <td className="muted">{e.device?.name || '—'}</td>
                    <td className="muted">{e.driverName || '—'}</td>
                    <td><StatusBadge status={e.status} /></td>
                    <td className="muted nowrap" title={dateTime(e.detectedAt)}>{ago(e.detectedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty title="No events" />}
      </Card>

      <Confirm open={dialog === 'suspend'} onClose={() => setDialog(null)} title={`Suspend ${u.name}?`} confirmLabel="Suspend" danger
        message="They are signed out of the app at once and cannot sign in again until you re-enable the account. Detection in their cars keeps running."
        onConfirm={() => run(() => api(`/users/${id}/suspend`, { method: 'POST', body: { reason } }), 'Account suspended')}>
        <div className="field" style={{ marginBottom: 16 }}>
          <label>Reason (shown on the dashboard only)</label>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Optional" />
        </div>
      </Confirm>
      <Confirm open={dialog === 'unsuspend'} onClose={() => setDialog(null)} title={`Re-enable ${u.name}?`} confirmLabel="Re-enable"
        message="They can sign in to the app again."
        onConfirm={() => run(() => api(`/users/${id}/unsuspend`, { method: 'POST' }), 'Account re-enabled')} />
      <Confirm open={dialog === 'reset'} onClose={() => setDialog(null)} title="Reset the password?" confirmLabel="Reset password"
        message="A new password is made for this account. They are signed out everywhere; give them the new password to sign in."
        onConfirm={async () => { const r = await api(`/users/${id}/reset-password`, { method: 'POST' }); setTempPassword(r.temporaryPassword); reload(); }} />
      <Confirm open={dialog === 'delete'} onClose={() => setDialog(null)} title={`Delete ${u.name}?`} confirmLabel="Delete account" danger typeToConfirm={u.email}
        message={u.role === 'owner'
          ? 'This removes the account from every vehicle unit, with its cars, drivers, contacts, events and video clips, and its family members. It cannot be undone.'
          : 'This removes the account from every vehicle unit. It cannot be undone.'}
        onConfirm={async (text) => { await api(`/users/${id}`, { method: 'DELETE', body: { confirm: text } }); toast('The account will be deleted at the next sync'); reload(); }} />
      <Modal open={Boolean(tempPassword)} onClose={() => setTempPassword(null)}>
        <h2>New password</h2>
        <p>Give this to {u.name}. It works as soon as the vehicle unit syncs (within about 30 seconds while it is online). It is not shown again.</p>
        <CopyBox value={tempPassword || ''} />
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 18 }}><button className="btn primary" onClick={() => setTempPassword(null)}>Done</button></div>
      </Modal>
      <EventDrawer id={eventId} onClose={() => setEventId(null)} onChanged={reload} />
    </>
  );
}
