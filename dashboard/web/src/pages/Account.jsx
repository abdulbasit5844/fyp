import { useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Card, PageHead, useToast, Avatar } from '../components/ui';

export default function Account() {
  const { admin } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ currentPassword: '', newPassword: '', again: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    if (f.newPassword !== f.again) return setErr('The new passwords do not match');
    setBusy(true);
    try {
      await api('/auth/password', { method: 'POST', body: { currentPassword: f.currentPassword, newPassword: f.newPassword } });
      toast('Password changed');
      setF({ currentPassword: '', newPassword: '', again: '' });
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  return (
    <>
      <PageHead title="My account" />
      <div className="grid g2">
        <Card>
          <div className="row" style={{ gap: 16 }}>
            <Avatar name={admin.name} email={admin.email} size="lg" />
            <div><h2 style={{ margin: 0 }}>{admin.name}</h2><div className="muted">{admin.email}</div><div className="faint small">{admin.role === 'admin' ? 'Administrator' : 'Viewer'}</div></div>
          </div>
        </Card>
        <Card i={1}>
          <h3><KeyRound size={16} /> Change password</h3>
          <form onSubmit={submit}>
            {[['currentPassword', 'Current password', 'current-password'], ['newPassword', 'New password (10+ characters)', 'new-password'], ['again', 'New password again', 'new-password']].map(([k, label, ac]) => (
              <div key={k} className="field" style={{ marginBottom: 12 }}><label>{label}</label>
                <input className="input" type="password" autoComplete={ac} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} required minLength={k === 'currentPassword' ? 1 : 10} /></div>
            ))}
            {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
            <button className="btn primary" disabled={busy}>{busy && <Loader2 size={14} className="spin" />} Change password</button>
          </form>
        </Card>
      </div>
    </>
  );
}
