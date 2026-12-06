import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { ArrowLeft, Car, Pencil, Unlink, MapPin, SlidersHorizontal, Hourglass, Save, Siren, UserRound, Loader2, ExternalLink } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth, canEdit } from '../lib/auth';
import { Card, Badge, Skeleton, ErrorNote, Confirm, Modal, Switch, Empty, useToast, StatusBadge, ChartTip, Avatar } from '../components/ui';
import EventDrawer from '../components/EventDrawer';
import { ago, dateTime, mapsUrl, typeLabel, typeColor, STATE_COLOR } from '../lib/format';

// The same limits the units enforce.
const SLIDERS = [
  ['earThreshold', 'Eyes-closed threshold (EAR)', 0.2, 0.3, 0.01, (v) => v.toFixed(2), 'Lower means the eyes must close more before it counts'],
  ['earSustainSec', 'Eyes closed for', 1, 10, 1, (v) => `${v} s`],
  ['headPoseThresholdDeg', 'Head turned left / right', 20, 45, 1, (v) => `${v}°`],
  ['headPitchThresholdDeg', 'Head tilted up / down', 20, 45, 1, (v) => `${v}°`],
  ['headPoseSustainSec', 'Head away for', 1, 10, 1, (v) => `${v} s`],
  ['ackWindowSec', 'Time to acknowledge before escalation', 5, 30, 1, (v) => `${v} s`],
  ['alertSensitivity', 'Alert sensitivity', 1, 5, 1, (v) => `${v} / 5`],
];
const NOTIFY = [
  ['push', 'Alerts on phones'], ['escalationPush', 'Escalations on phones'], ['whatsapp', 'WhatsApp to contacts'], ['sound', 'Sound'], ['smsFallback', 'SMS fallback'],
];

function SettingsEditor({ device, edit, onSaved }) {
  const toast = useToast();
  const initial = device.settings?.values || {};
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(device.settings?.values || {}), [device.settings?.revision]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = {};
  for (const [k] of SLIDERS) if (v[k] !== initial[k] && v[k] !== undefined) changed[k] = v[k];
  if (v.videoRecordingEnabled !== initial.videoRecordingEnabled) changed.videoRecordingEnabled = v.videoRecordingEnabled;
  const n = {};
  for (const [k] of NOTIFY) if (v.notifications?.[k] !== initial.notifications?.[k]) n[k] = v.notifications?.[k];
  if (Object.keys(n).length) changed.notifications = n;
  const dirty = Object.keys(changed).length > 0;

  const save = async () => {
    setBusy(true);
    try {
      await api(`/devices/${device.id}/settings`, { method: 'PATCH', body: { values: changed } });
      toast('Settings sent to the vehicle unit');
      onSaved();
    } catch (e) {
      toast(e.message, 'err');
    }
    setBusy(false);
  };

  if (!device.settings) return <Empty icon={SlidersHorizontal} title="Settings not synced yet" />;
  return (
    <>
      <div className="grid g2" style={{ gap: '16px 28px' }}>
        {SLIDERS.map(([k, label, min, max, step, fmt, hint]) => (
          <div key={k} className="field" title={hint}>
            <div className="row between"><label>{label}</label><b className="small">{v[k] != null ? fmt(Number(v[k])) : '—'}</b></div>
            <input type="range" min={min} max={max} step={step} value={v[k] ?? min} disabled={!edit}
              onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })} style={{ accentColor: '#818cf8', width: '100%' }} />
          </div>
        ))}
      </div>
      <div className="divider" />
      <div className="grid g3" style={{ gap: 12 }}>
        {NOTIFY.map(([k, label]) => (
          <label key={k} className="row small" style={{ gap: 10 }}>
            <Switch on={Boolean(v.notifications?.[k])} disabled={!edit} onChange={(on) => setV({ ...v, notifications: { ...v.notifications, [k]: on } })} /> {label}
          </label>
        ))}
        <label className="row small" style={{ gap: 10 }}>
          <Switch on={Boolean(v.videoRecordingEnabled)} disabled={!edit} onChange={(on) => setV({ ...v, videoRecordingEnabled: on })} /> Record video clips
        </label>
      </div>
      {edit && (
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          {dirty && <button className="btn ghost" onClick={() => setV(initial)}>Undo changes</button>}
          <button className="btn primary" disabled={!dirty || busy} onClick={save}>{busy ? <Loader2 size={14} className="spin" /> : <Save size={14} />} Save settings</button>
        </div>
      )}
    </>
  );
}

export default function DeviceDetail() {
  const { id } = useParams();
  const { admin } = useAuth();
  const edit = canEdit(admin);
  const toast = useToast();
  const nav = useNavigate();
  const { data: d, error, reload } = useApi(`/devices/${id}`);
  const [dialog, setDialog] = useState(null);
  const [name, setName] = useState('');
  const [eventId, setEventId] = useState(null);

  if (error) return <ErrorNote error={error} onRetry={error.status === 404 ? undefined : reload} />;
  if (!d) return <div className="grid"><Skeleton h={150} /><Skeleton h={300} /></div>;

  const detection = async (enabled) => {
    try {
      await api(`/devices/${id}/detection`, { method: 'POST', body: { enabled } });
      toast(`${enabled ? 'Start' : 'Stop'} sent to the vehicle unit`);
      reload();
    } catch (e) { toast(e.message, 'err'); }
  };

  return (
    <>
      <button className="btn ghost sm" onClick={() => nav(-1)} style={{ marginBottom: 12 }}><ArrowLeft size={14} /> Back</button>
      <Card>
        <div className="row" style={{ gap: 18, alignItems: 'flex-start' }}>
          <motion.div className="vehicle"><div className="car" style={{ width: 64, height: 64, borderRadius: 20 }}><Car size={30} color="#a5b4fc" /></div></motion.div>
          <div className="grow" style={{ minWidth: 240 }}>
            <div className="row">
              <h2 style={{ margin: 0, fontSize: 22 }}>{d.name || d.deviceId}</h2>
              <Badge kind={d.online ? 'b-ok' : 'b-dim'} dot>{d.online ? 'Online' : 'Offline'}</Badge>
              <Badge kind="b-dim"><span className="state-dot" style={{ background: STATE_COLOR[d.currentState] || '#64748b' }} /> Driver {d.currentState}</Badge>
            </div>
            <div className="muted mono" style={{ marginTop: 4 }}>{d.deviceId} · unit {d.site?.siteId}</div>
            {d.owner && (
              <Link to={`/users/${d.owner.id}`} className="row small" style={{ marginTop: 10, gap: 8, display: 'inline-flex' }}>
                <Avatar name={d.owner.name} email={d.owner.email} /> <span><b>{d.owner.name}</b> <span className="muted">· {d.owner.email}</span></span>
                {d.owner.suspended && <Badge kind="b-bad">Suspended</Badge>}
              </Link>
            )}
          </div>
          {edit && (
            <div className="row">
              <label className="row small" style={{ gap: 10, padding: '0 8px' }} title={d.online ? '' : 'The unit is offline'}>
                <Switch on={Boolean(d.detectionEnabled)} disabled={!d.online && !d.detectionEnabled} onChange={detection} /> Detection
              </label>
              <button className="btn" onClick={() => { setName(d.name || ''); setDialog('rename'); }}><Pencil size={15} /> Rename</button>
              <button className="btn danger" onClick={() => setDialog('unlink')}><Unlink size={15} /> Unlink</button>
            </div>
          )}
        </div>
        {d.pendingCommands?.length > 0 && (
          <div className="row small" style={{ marginTop: 16, padding: '10px 12px', borderRadius: 12, background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.25)', color: '#fcd34d' }}>
            <Hourglass size={14} /> Waiting for the vehicle unit: {d.pendingCommands.map((c) => c.summary).join(' · ')}
          </div>
        )}
      </Card>

      <div className="grid g-1-2 mt">
        <Card i={1}>
          <h3>Status</h3>
          <dl className="kv">
            <dt>Last seen</dt><dd>{dateTime(d.lastSeenAt)} <span className="faint">({ago(d.lastSeenAt)})</span></dd>
            <dt>Unit last synced</dt><dd>{ago(d.lastContactAt)}</dd>
            <dt>Monitoring</dt><dd>{d.monitoring ? 'Yes' : 'No'}</dd>
            <dt>Driver identity</dt><dd>{d.identity || '—'}</dd>
            <dt>Driver now</dt><dd>{d.activeDriverName || <span className="faint">—</span>}</dd>
            <dt>Driver in seat</dt><dd>{d.driverPresent === false ? 'Nobody' : 'Yes'}</dd>
            <dt>Location</dt><dd>{d.lastLocation?.lat != null
              ? <a href={mapsUrl(d.lastLocation)} target="_blank" rel="noreferrer" className="gradient-text"><MapPin size={12} /> {d.lastLocation.lat.toFixed(4)}, {d.lastLocation.lng.toFixed(4)} <ExternalLink size={11} /></a>
              : <span className="faint">Unknown</span>}</dd>
            <dt>Software</dt><dd>{d.pipelineVersion || '—'}</dd>
            <dt>Paired</dt><dd>{dateTime(d.remoteCreatedAt)}</dd>
          </dl>
          <div className="divider" />
          <h3><UserRound size={15} /> Drivers</h3>
          {d.drivers.length ? d.drivers.map((x) => (
            <div key={x.id} className="row small" style={{ padding: '5px 0' }}>
              <Avatar name={x.displayName} /><span className="grow">{x.displayName}</span>
              {x.isPrimary && <Badge kind="b-info">Primary</Badge>}{!x.enrolled && <Badge kind="b-warn">No face</Badge>}
            </div>
          )) : <div className="faint small">No drivers</div>}
        </Card>
        <Card i={2}>
          <h3><SlidersHorizontal size={16} color="#818cf8" /> Alert settings<small>apply to all of the owner's cars on this unit</small></h3>
          <SettingsEditor device={d} edit={edit} onSaved={reload} />
        </Card>
      </div>

      <div className="grid g-2-1 mt">
        <Card i={3}>
          <h3><Siren size={16} /> Events, last 30 days</h3>
          {d.stats.daily.length ? (
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={d.stats.daily} margin={{ left: -24, right: 4 }}>
                <defs><linearGradient id="dg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#22d3ee" stopOpacity={0.5} /><stop offset="100%" stopColor="#22d3ee" stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="day" tickFormatter={(x) => x.slice(5)} tick={{ fill: '#66708f', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#66708f', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTip />} />
                <Area dataKey="n" name="Events" type="monotone" stroke="#22d3ee" strokeWidth={2} fill="url(#dg)" />
              </AreaChart>
            </ResponsiveContainer>
          ) : <Empty title="No events in the last 30 days" />}
        </Card>
        <Card i={4}>
          <h3>Latest</h3>
          {d.recentEvents.length ? (
            <div className="list">
              {d.recentEvents.slice(0, 7).map((e) => (
                <div key={e.id} className="list-item" style={{ cursor: 'pointer', padding: '8px 6px' }} onClick={() => setEventId(e.id)}>
                  <span className="state-dot" style={{ background: typeColor(e.eventType) }} />
                  <span className="grow small">{typeLabel(e.eventType)}</span>
                  <StatusBadge status={e.status} />
                  <span className="faint small nowrap">{ago(e.detectedAt)}</span>
                </div>
              ))}
            </div>
          ) : <Empty title="No events" />}
        </Card>
      </div>

      <Modal open={dialog === 'rename'} onClose={() => setDialog(null)}>
        <h2>Rename vehicle</h2>
        <p>The owner sees the new name in the app after the next sync.</p>
        <form onSubmit={async (e) => {
          e.preventDefault();
          try { await api(`/devices/${id}`, { method: 'PATCH', body: { name } }); toast('Renamed'); setDialog(null); reload(); } catch (err) { toast(err.message, 'err'); }
        }}>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button type="button" className="btn ghost" onClick={() => setDialog(null)}>Cancel</button>
            <button className="btn primary" disabled={!name.trim()}>Save</button>
          </div>
        </form>
      </Modal>
      <Confirm open={dialog === 'unlink'} onClose={() => setDialog(null)} title="Unlink this vehicle unit?" danger confirmLabel="Unlink"
        message={`${d.name || d.deviceId} is removed from ${d.owner?.name || 'its owner'}'s account. Its past events stay. The unit can then be paired again from the app.`}
        onConfirm={async () => { await api(`/devices/${id}`, { method: 'DELETE' }); toast('The unit will be unlinked at its next sync'); reload(); }} />
      <EventDrawer id={eventId} onClose={() => setEventId(null)} onChanged={reload} />
    </>
  );
}
