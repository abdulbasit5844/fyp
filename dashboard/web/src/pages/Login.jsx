import { useState } from 'react';
import { motion } from 'framer-motion';
import { Car, Loader2, LogIn } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

export default function Login() {
  const { setAdmin } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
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
      <motion.form className="card login" onSubmit={submit}
        initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
        <motion.div className="brand-logo" style={{ width: 52, height: 52, borderRadius: 16 }}
          initial={{ rotate: -20, scale: 0.6 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 16, delay: 0.15 }}>
          <Car size={26} color="#0a1022" />
        </motion.div>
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
        {error && <motion.div className="err" style={{ marginBottom: 14 }} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: [0, -6, 6, -3, 0] }}>{error}</motion.div>}
        <button className="btn primary" style={{ width: '100%', padding: 12 }} disabled={busy}>
          {busy ? <Loader2 size={16} className="spin" /> : <LogIn size={16} />} Sign in
        </button>
      </motion.form>
    </div>
  );
}
