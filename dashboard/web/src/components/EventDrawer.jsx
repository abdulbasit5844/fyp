import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, CheckCircle2, Loader2, ThumbsUp, ThumbsDown, Film, ExternalLink } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth, canEdit } from '../lib/auth';
import { Drawer, StatusBadge, Badge, Skeleton, useToast, ErrorNote } from './ui';
import { typeLabel, typeColor, dateTime, mapsUrl, CHANNELS, bytes } from '../lib/format';

const SIGNALS = {
  ear: ['Eye openness (EAR)', (v) => v.toFixed(3)],
  perclos: ['Eyes closed (last minute)', (v) => `${Math.round(v * 100)}%`],
  yaw: ['Head turn', (v) => `${Math.round(v)}°`],
  pitch: ['Head tilt', (v) => `${Math.round(v)}°`],
  sustainedMs: ['Lasted', (v) => `${(v / 1000).toFixed(1)} s`],
  blinkRate: ['Blinks / min', (v) => Math.round(v)],
  yawns: ['Yawns (5 min)', (v) => v],
  emotion: ['Emotion', (v) => v],
};

export default function EventDrawer({ id, onClose, onChanged }) {
  const { admin } = useAuth();
  const toast = useToast();
  const { data: e, error, loading, reload } = useApi(id ? `/events/${id}` : null, { keep: false });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(null);
  useEffect(() => setNote(e?.review?.note || ''), [e?.id, e?.review?.note]);
  const edit = canEdit(admin);

  const act = async (what, fn) => {
    setBusy(what);
    try {
      await fn();
      toast(what === 'resolve' ? 'Event resolved; the vehicle unit is told at its next sync' : 'Review saved');
      reload();
      onChanged?.();
    } catch (err) {
      toast(err.message, 'err');
    }
    setBusy(null);
  };
  const review = (verdict) => act('review', () => api(`/events/${id}/review`, { method: 'PATCH', body: { verdict, note } }));

  return (
    <Drawer open={Boolean(id)} onClose={onClose}>
      {loading && !e && <><Skeleton h={28} w="60%" /><Skeleton h={200} style={{ marginTop: 20 }} /></>}
      <ErrorNote error={error} onRetry={reload} />
      {e && (
        <>
          <div className="row" style={{ marginBottom: 6, paddingRight: 40 }}>
            <span className="state-dot" style={{ background: typeColor(e.eventType) }} />
            <h2 style={{ margin: 0, fontSize: 20 }}>{typeLabel(e.eventType)}</h2>
          </div>
          <div className="row" style={{ marginBottom: 20 }}>
            <Badge kind={e.severity === 'critical' ? 'b-bad' : 'b-warn'}>{e.severity}</Badge>
            <StatusBadge status={e.status} />
            {e.review?.verdict && <Badge kind={e.review.verdict === 'false_alarm' ? 'b-dim' : 'b-ok'}>{e.review.verdict === 'false_alarm' ? 'False alarm' : 'Confirmed'}</Badge>}
          </div>
          {e.photo && <img className="photo" src={`data:image/jpeg;base64,${e.photo}`} alt="Person in the driver's seat" style={{ marginBottom: 18 }} />}
          <dl className="kv">
            <dt>Detected</dt><dd>{dateTime(e.detectedAt)}</dd>
            <dt>Account</dt><dd>{e.owner ? <Link to={`/users/${e.owner.id}`} className="gradient-text">{e.owner.name} · {e.owner.email}</Link> : '—'}</dd>
            <dt>Vehicle</dt><dd>{e.device ? <Link to={`/devices/${e.device.id}`}>{e.device.name} <span className="faint mono">({e.device.deviceId})</span></Link> : '—'}</dd>
            <dt>Driver</dt><dd>{e.driverName || <span className="faint">Not identified</span>}</dd>
            {e.description && <><dt>Details</dt><dd>{e.description}</dd></>}
            {e.acknowledgedAt && <><dt>Acknowledged</dt><dd>{dateTime(e.acknowledgedAt)} {e.acknowledgedVia === 'edge_button' ? '(button in the car)' : '(phone app)'}</dd></>}
            {e.escalatedAt && <><dt>Escalated</dt><dd>{dateTime(e.escalatedAt)}</dd></>}
            {e.resolvedAt && <><dt>Resolved</dt><dd>{dateTime(e.resolvedAt)}</dd></>}
            <dt>Location</dt>
            <dd>{e.location?.lat != null ? (
              <a href={mapsUrl(e.location)} target="_blank" rel="noreferrer" className="row" style={{ gap: 6, display: 'inline-flex' }}>
                <MapPin size={14} /> {e.location.area || `${e.location.lat.toFixed(4)}, ${e.location.lng.toFixed(4)}`}
                <span className="faint">({e.location.source === 'ip' ? 'area from IP' : e.location.source === 'wifi' ? `Wi-Fi ±${Math.round(e.location.accuracyM || 0)} m` : 'GPS'})</span>
                <ExternalLink size={12} />
              </a>
            ) : <span className="faint">Not available</span>}</dd>
            <dt>Video clip</dt>
            <dd>{e.clip ? <span className="row" style={{ gap: 6, display: 'inline-flex' }}><Film size={14} /> {e.clip.status === 'available' ? `${e.clip.durationSec}s · ${bytes(e.clip.sizeBytes)} (on the vehicle unit)` : e.clip.status}</span> : <span className="faint">None</span>}</dd>
          </dl>

          {e.signals && Object.keys(e.signals).some((k) => SIGNALS[k] && e.signals[k] != null) && (
            <>
              <div className="divider" />
              <h3 style={{ fontSize: 13, margin: '0 0 10px' }}>Signals at detection</h3>
              <dl className="kv">
                {Object.entries(SIGNALS).filter(([k]) => e.signals[k] != null).map(([k, [label, f]]) => (
                  <Fragment key={k}><dt>{label}</dt><dd>{f(e.signals[k])}</dd></Fragment>
                ))}
              </dl>
            </>
          )}

          <div className="divider" />
          <h3 style={{ fontSize: 13, margin: '0 0 10px' }}>Notifications sent</h3>
          {e.alerts?.length ? (
            <div className="list">
              {e.alerts.map((a) => (
                <div key={a.id} className="list-item" style={{ padding: '8px 0' }}>
                  <Badge kind={a.deliveryStatus === 'sent' ? 'b-ok' : a.deliveryStatus === 'failed' ? 'b-bad' : 'b-warn'} dot>{a.deliveryStatus}</Badge>
                  <div className="grow"><b>{CHANNELS[a.channel] || a.channel}</b> <span className="muted small">· {a.alertType}</span>
                    {a.error && <div className="small" style={{ color: '#fca5a5' }}>{a.error}</div>}</div>
                  <span className="faint small nowrap">{dateTime(a.sentAt || a.remoteCreatedAt)}</span>
                </div>
              ))}
            </div>
          ) : <div className="faint small">No notifications for this event.</div>}

          <div className="divider" />
          <h3 style={{ fontSize: 13, margin: '0 0 10px' }}>Admin review</h3>
          <textarea className="input" rows={3} placeholder="Add a note (e.g. what really happened)" value={note} onChange={(ev) => setNote(ev.target.value)} disabled={!edit} maxLength={1000} />
          {e.review?.byName && <div className="faint small" style={{ marginTop: 6 }}>Last reviewed by {e.review.byName}, {dateTime(e.review.at)}</div>}
          {edit && (
            <div className="row" style={{ marginTop: 12 }}>
              <button className="btn ok" disabled={busy} onClick={() => review('confirmed')}><ThumbsUp size={14} /> Real alert</button>
              <button className="btn" disabled={busy} onClick={() => review('false_alarm')}><ThumbsDown size={14} /> False alarm</button>
              <button className="btn ghost" disabled={busy} onClick={() => review(e.review?.verdict ?? null)}>Save note</button>
              <div className="grow" />
              {e.status !== 'resolved' && (
                <button className="btn primary" disabled={busy} onClick={() => act('resolve', () => api(`/events/${id}/resolve`, { method: 'POST' }))}>
                  {busy === 'resolve' ? <Loader2 size={14} className="spin" /> : <CheckCircle2 size={14} />} Resolve
                </button>
              )}
            </div>
          )}
        </>
      )}
    </Drawer>
  );
}
