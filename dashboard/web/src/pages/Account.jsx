import { useState } from 'react';
import { KeyRound, LifeBuoy, Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Card, PageHead, useToast, Avatar, CopyBox } from '../components/ui';
import { ago } from '../lib/format';

function RecoveryCode() {
  const { admin, setAdmin } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [code, setCode] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const has = Boolean(admin.recoveryCreatedAt);
  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const r = await api('/auth/recovery-code', { method: 'POST', body: { currentPassword } });
      setCode(r.code);
      setAdmin(r.admin);
      setCurrentPassword('');
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  return (
    <Card i={2}>
      <h3><LifeBuoy size={16} /> Recovery code</h3>
      <p className="muted" style={{ marginTop: 0 }}>Lets you set a new password from the sign-in page if you forget yours. It works once.</p>
      {code ? (
        <>
          <CopyBox value={code} />
          <p className="small" style={{ marginBottom: 12 }}>Write it down or save it somewhere safe now. It is not shown again.</p>
          <button className="btn" onClick={() => setCode(null)}>I have saved it</button>
        </>
      ) : (
        <form onSubmit={submit}>
          <p className="small">{has ? `You have a recovery code, created ${ago(admin.recoveryCreatedAt)}. A new one replaces it.` : 'You have no recovery code yet.'}</p>
          <div className="field" style={{ marginBottom: 12 }}><label htmlFor="rc-pw">Your password</label>
            <input id="rc-pw" className="input" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required /></div>
          {err && <div className="err" role="alert" style={{ marginBottom: 12 }}>{err}</div>}
          <button className="btn primary" disabled={busy}>{busy && <Loader2 size={14} className="spin" />} {has ? 'Create a new code' : 'Create recovery code'}</button>
        </form>
      )}
    </Card>
  );
}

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
      toast('Password changed. Other devices are signed out.');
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
              <div key={k} className="field" style={{ marginBottom: 12 }}><label htmlFor={k}>{label}</label>
                <input id={k} className="input" type="password" autoComplete={ac} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} required minLength={k === 'currentPassword' ? 1 : 10} /></div>
            ))}
            {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
            <button className="btn primary" disabled={busy}>{busy && <Loader2 size={14} className="spin" />} Change password</button>
          </form>
        </Card>
        <RecoveryCode />
      </div>
    </>
  );
}
