import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Car, KeyRound, Loader2, LogIn } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

// "Forgot password?": the one-time recovery code from My account.
function ResetForm({ email, setEmail, onBack, onDone }) {
  const [f, setF] = useState({ code: '', newPassword: '', again: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (f.newPassword !== f.again) return setError('The new passwords do not match');
    setBusy(true);
    try {
      await api('/auth/reset-password', { method: 'POST', body: { email, code: f.code, newPassword: f.newPassword } });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <h1>Reset your password</h1>
      <p className="muted" style={{ marginTop: 0, marginBottom: 20 }}>Use the recovery code you saved from <b>My account</b>. It works once.</p>
      <div className="field" style={{ marginBottom: 14 }}>
        <label htmlFor="r-email">Email</label>
        <input id="r-email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus={!email} />
      </div>
      <div className="field" style={{ marginBottom: 14 }}>
        <label htmlFor="r-code">Recovery code</label>
        <input id="r-code" className="input" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" value={f.code} onChange={set('code')} required autoFocus={Boolean(email)} />
      </div>
      <div className="field" style={{ marginBottom: 14 }}>
        <label htmlFor="r-pw">New password (10+ characters)</label>
        <input id="r-pw" className="input" type="password" autoComplete="new-password" value={f.newPassword} onChange={set('newPassword')} required minLength={10} />
      </div>
      <div className="field" style={{ marginBottom: 18 }}>
        <label htmlFor="r-again">New password again</label>
        <input id="r-again" className="input" type="password" autoComplete="new-password" value={f.again} onChange={set('again')} required minLength={10} />
      </div>
      {error && <div className="err" role="alert" style={{ marginBottom: 14 }}>{error}</div>}
      <button className="btn primary" style={{ width: '100%', padding: 12 }} disabled={busy}>
        {busy ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />} Set new password
      </button>
      <p className="faint small" style={{ margin: '16px 0 10px' }}>No recovery code? Another administrator can reset your password on the Admins page.</p>
      <button type="button" className="btn sm ghost" onClick={onBack}><ArrowLeft size={13} /> Back to sign in</button>
    </form>
  );
}

export default function Login() {
  const { setAdmin } = useAuth();
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await api('/auth/login', { method: 'POST', body: { email, password } });
      setAdmin(r.admin);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <motion.div className="card login"
        initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
        <motion.div className="brand-logo" style={{ width: 52, height: 52, borderRadius: 16 }}
          initial={{ rotate: -20, scale: 0.6 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 16, delay: 0.15 }}>
          <Car size={26} color="#0a1022" />
        </motion.div>
        {resetting ? (
          <ResetForm email={email} setEmail={setEmail} onBack={() => setResetting(false)}
            onDone={() => { setResetting(false); setPassword(''); setNotice('Password changed. Sign in with your new password.'); }} />
        ) : (
        <form onSubmit={submit}>
        <h1>Welcome back</h1>
        <p className="muted" style={{ marginTop: 0, marginBottom: 24 }}>Sign in to the <span className="gradient-text" style={{ fontWeight: 600 }}>Driver Monitoring</span> admin dashboard.</p>
        <div className="field" style={{ marginBottom: 14 }}>
          <label htmlFor="email">Email</label>
          <input id="email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </div>
        <div className="field" style={{ marginBottom: 18 }}>
          <label htmlFor="pw">Password</label>
          <input id="pw" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {notice && <div className="ok-note" role="status" style={{ marginBottom: 14 }}>{notice}</div>}
        {error && <motion.div className="err" style={{ marginBottom: 14 }} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: [0, -6, 6, -3, 0] }}>{error}</motion.div>}
        <button className="btn primary" style={{ width: '100%', padding: 12 }} disabled={busy}>
          {busy ? <Loader2 size={16} className="spin" /> : <LogIn size={16} />} Sign in
        </button>
        <button type="button" className="btn ghost" style={{ width: '100%', marginTop: 10 }}
          onClick={() => { setError(null); setNotice(null); setResetting(true); }}>Forgot password?</button>
        </form>
        )}
      </motion.div>
    </div>
  );
}
