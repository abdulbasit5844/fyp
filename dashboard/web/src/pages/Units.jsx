import { useState } from 'react';
import { Server, Plus, RefreshCw, Power, Car, Users as UsersIcon, ListChecks } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth, canEdit } from '../lib/auth';
import { Card, Badge, Empty, ErrorNote, PageHead, Modal, CopyBox, Confirm, Skeleton, useToast } from '../components/ui';
import { ago, dateTime } from '../lib/format';

function KeyModal({ result, onClose }) {
  return (
    <Modal open={Boolean(result)} onClose={onClose} width={600}>
      <h2>Sync key for {result?.site.siteId}</h2>
      <p>Put these two lines in <span className="mono">~/dms/backend/.env</span> on the unit and restart its backend
        (<span className="mono">systemctl --user restart dms-backend</span>). The key is shown only now.</p>
      <CopyBox value={`DASHBOARD_URL=${window.location.origin}\nDASHBOARD_SYNC_KEY=${result?.key || ''}`} />
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 18 }}><button className="btn primary" onClick={onClose}>Done</button></div>
    </Modal>
  );
}

export default function Units() {
  const { admin } = useAuth();
  const edit = canEdit(admin);
  const toast = useToast();
  const { data, error, reload } = useApi('/admin/sites');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ siteId: '', name: '' });
  const [formError, setFormError] = useState(null);
  const [keyResult, setKeyResult] = useState(null);
  const [rotate, setRotate] = useState(null);

  const create = async (e) => {
    e.preventDefault();
    setFormError(null);
    try {
      const r = await api('/admin/sites', { method: 'POST', body: form });
      setAdding(false);
      setForm({ siteId: '', name: '' });
      setKeyResult(r);
      reload();
    } catch (err) { setFormError(err.message); }
  };
  const toggle = async (s) => {
    try {
      await api(`/admin/sites/${s.id}`, { method: 'PATCH', body: { enabled: !s.enabled } });
      toast(s.enabled ? 'Unit disabled: its syncs are refused' : 'Unit enabled');
      reload();
    } catch (err) { toast(err.message, 'err'); }
  };

  return (
    <>
      <PageHead title="Vehicle units" subtitle="Each Raspberry Pi backend that syncs here, with its own key. A unit syncs every 30 s while it has internet.">
        {edit && <button className="btn primary" onClick={() => { setFormError(null); setAdding(true); }}><Plus size={15} /> Add unit</button>}
      </PageHead>
      <ErrorNote error={error} onRetry={reload} />
      {!data ? <div className="grid g2"><Skeleton h={180} /><Skeleton h={180} /></div> : !data.length ? (
        <Card><Empty icon={Server} title="No vehicle units yet">Add one to get its sync key.</Empty></Card>
      ) : (
        <div className="grid g2">
          {data.map((s, i) => (
            <Card key={s.id} i={i} hover>
              <div className="row">
                <div className="car" style={{ width: 44, height: 44, borderRadius: 14, display: 'grid', placeItems: 'center', background: 'rgba(34,211,238,0.12)', border: '1px solid rgba(34,211,238,0.3)' }}><Server size={20} color="#67e8f9" /></div>
                <div className="who grow"><div><b>{s.name || s.siteId}</b><span className="mono">{s.siteId} · key …{s.keyHint}</span></div></div>
                {!s.enabled ? <Badge kind="b-bad" dot>Disabled</Badge> : <Badge kind={s.online ? 'b-ok' : 'b-dim'} dot>{s.online ? 'Syncing' : 'Offline'}</Badge>}
              </div>
              <div className="row small muted" style={{ marginTop: 14, gap: 18 }}>
                <span><Car size={13} /> {s.devices} vehicles</span>
                <span><UsersIcon size={13} /> {s.accounts} accounts</span>
                <span><ListChecks size={13} /> {s.pendingCommands} commands waiting</span>
              </div>
              <dl className="kv small" style={{ marginTop: 14, gridTemplateColumns: '120px 1fr' }}>
                <dt>Last sync</dt><dd title={dateTime(s.lastSyncAt)}>{ago(s.lastSyncAt)}</dd>
                <dt>Full check</dt><dd>{ago(s.lastFullSyncAt)}</dd>
                <dt>Address</dt><dd className="mono">{s.lastIp || '—'}</dd>
                <dt>Backend</dt><dd>{s.version ? `v${s.version}` : '—'} · {s.syncCount} syncs</dd>
              </dl>
              {edit && (
                <div className="row" style={{ marginTop: 14 }}>
                  <button className="btn sm" onClick={() => setRotate(s)}><RefreshCw size={13} /> New key</button>
                  <button className={`btn sm ${s.enabled ? 'danger' : 'ok'}`} onClick={() => toggle(s)}><Power size={13} /> {s.enabled ? 'Disable' : 'Enable'}</button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
      <Modal open={adding} onClose={() => setAdding(false)}>
        <h2>Add a vehicle unit</h2>
        <p>Use the unit's id, e.g. <span className="mono">pi-vision-01</span>. You get a key to put on the unit.</p>
        <form onSubmit={create}>
          <div className="field" style={{ marginBottom: 12 }}><label>Unit id</label>
            <input className="input mono" value={form.siteId} onChange={(e) => setForm({ ...form, siteId: e.target.value })} required pattern="[A-Za-z0-9][A-Za-z0-9._\-]{1,62}" autoFocus /></div>
          <div className="field" style={{ marginBottom: 16 }}><label>Name (optional)</label>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={100} placeholder="e.g. Muneeb's Corolla" /></div>
          {formError && <div className="err" style={{ marginBottom: 12 }}>{formError}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn ghost" onClick={() => setAdding(false)}>Cancel</button>
            <button className="btn primary">Create key</button>
          </div>
        </form>
      </Modal>
      <Confirm open={Boolean(rotate)} onClose={() => setRotate(null)} title={`New key for ${rotate?.siteId}?`} confirmLabel="Make new key" danger
        message="The old key stops working at once: the unit cannot sync until its .env has the new key."
        onConfirm={async () => { const r = await api(`/admin/sites/${rotate.id}/rotate-key`, { method: 'POST' }); setKeyResult(r); reload(); }} />
      <KeyModal result={keyResult} onClose={() => setKeyResult(null)} />
    </>
  );
}
