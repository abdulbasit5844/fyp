import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, animate, useInView } from 'framer-motion';
import { CheckCircle2, AlertCircle, Inbox, ChevronLeft, ChevronRight, Loader2, Copy, Check, X } from 'lucide-react';
import { initials, riskColor, STATUS } from '../lib/format';

export const fadeUp = {
  hidden: { opacity: 0, y: 14 },
  show: (i = 0) => ({ opacity: 1, y: 0, transition: { delay: i * 0.05, duration: 0.45, ease: [0.22, 1, 0.36, 1] } }),
};

export function Card({ children, className = '', i = 0, hover = false, ...rest }) {
  return (
    <motion.div className={`card ${hover ? 'hover' : ''} ${className}`} variants={fadeUp} initial="hidden" animate="show" custom={i} {...rest}>
      {children}
    </motion.div>
  );
}

// Counts up to the value when it first shows, then follows changes.
export function AnimatedNumber({ value, format = (v) => Math.round(v).toLocaleString('en') }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true });
  const prev = useRef(0);
  useEffect(() => {
    if (!inView || value == null || Number.isNaN(Number(value))) return undefined;
    const controls = animate(prev.current, Number(value), {
      duration: 1.1,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => { if (ref.current) ref.current.textContent = format(v); },
    });
    prev.current = Number(value);
    return () => controls.stop();
  }, [value, inView, format]);
  return <span ref={ref}>{value == null ? '—' : format(0)}</span>;
}

export function Stat({ icon: Icon, label, value, sub, color = '#818cf8', i = 0, format, onClick }) {
  return (
    <Card i={i} hover className="stat" onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined}>
      <div className="glow" style={{ background: color }} />
      <div className="row between">
        <span className="label">{label}</span>
        <div className="icon" style={{ background: `${color}22`, color }}><Icon size={19} /></div>
      </div>
      <div className="value"><AnimatedNumber value={value} format={format} /></div>
      {sub && <div className="sub">{sub}</div>}
    </Card>
  );
}

export const Badge = ({ kind = 'b-dim', dot, children, title }) => (
  <span className={`badge ${kind}`} title={title}>{dot && <i />}{children}</span>
);

export function StatusBadge({ status }) {
  const [label, kind] = STATUS[status] || [status || '—', 'b-dim'];
  return <Badge kind={kind} dot>{label}</Badge>;
}

export function Avatar({ name, email, size }) {
  return <div className={`avatar ${size === 'lg' ? 'lg' : ''}`}>{initials(name, email)}</div>;
}

export function RiskMeter({ risk }) {
  if (!risk) return <span className="faint">—</span>;
  const c = riskColor(risk.level);
  return (
    <div className="risk" title={`Risk ${risk.score}/100 (${risk.level})`}>
      <div className="meter grow">
        <motion.div initial={{ width: 0 }} animate={{ width: `${Math.max(3, risk.score)}%` }} transition={{ duration: 0.9, ease: 'easeOut' }}
          style={{ background: `linear-gradient(90deg, ${c}99, ${c})` }} />
      </div>
      <b style={{ color: c }}>{risk.score}</b>
    </div>
  );
}

export function Empty({ icon: Icon = Inbox, title = 'Nothing here yet', children }) {
  return (
    <div className="empty">
      <Icon size={34} />
      <div style={{ fontWeight: 600, color: 'var(--text)' }}>{title}</div>
      {children && <div className="small" style={{ marginTop: 4 }}>{children}</div>}
    </div>
  );
}

export const Skeleton = ({ h = 16, w = '100%', style }) => <div className="skel" style={{ height: h, width: w, ...style }} />;

export function SkeletonRows({ rows = 6, cols = 5 }) {
  return (
    <tbody>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r}>{Array.from({ length: cols }, (__, c) => <td key={c}><Skeleton h={14} w={c === 0 ? '80%' : '60%'} /></td>)}</tr>
      ))}
    </tbody>
  );
}

export function Pager({ data, page, setPage }) {
  if (!data) return null;
  const from = data.total ? (data.page - 1) * data.limit + 1 : 0;
  const to = Math.min(data.total, data.page * data.limit);
  return (
    <div className="pager">
      <span>{from}–{to} of {data.total.toLocaleString('en')}</span>
      <div className="row">
        <button className="btn sm" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={14} /> Previous</button>
        <span>Page {data.page} / {data.pages}</span>
        <button className="btn sm" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next <ChevronRight size={14} /></button>
      </div>
    </div>
  );
}

export function Modal({ open, onClose, children, width }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
          <motion.div className="modal" style={width ? { width: `min(${width}px, 100%)` } : undefined}
            initial={{ opacity: 0, scale: 0.94, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Drawer({ open, onClose, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="drawer-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside className="drawer" initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', stiffness: 320, damping: 34 }}>
            <button className="btn ghost icon" style={{ position: 'absolute', right: 16, top: 16 }} onClick={onClose} aria-label="Close"><X size={18} /></button>
            {children}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

// Confirmation with an optional typed check ("type the email to delete").
export function Confirm({ open, onClose, title, message, confirmLabel = 'Confirm', danger, typeToConfirm, onConfirm, children }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { if (open) { setText(''); setError(null); setBusy(false); } }, [open]);
  const ok = !typeToConfirm || text.trim().toLowerCase() === typeToConfirm.toLowerCase();
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm(text);
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={busy ? undefined : onClose}>
      <h2>{title}</h2>
      <p>{message}</p>
      {children}
      {typeToConfirm && (
        <div className="field" style={{ marginBottom: 16 }}>
          <label>Type <b style={{ color: 'var(--text)' }}>{typeToConfirm}</b> to confirm</label>
          <input className="input" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </div>
      )}
      {error && <div className="err" style={{ marginBottom: 14 }}>{error}</div>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className={`btn ${danger ? 'danger' : 'primary'}`} disabled={!ok || busy} onClick={go}>
          {busy && <Loader2 size={14} className="spin" />}{confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

// navigator.clipboard only exists over HTTPS or on localhost; the dashboard on
// the Pi is plain HTTP, so fall back to copying a selection.
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    el.remove();
    return ok;
  }
}

export function CopyBox({ value }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="secret">
      <span>{value}</span>
      <button className="btn sm" type="button" onClick={async () => { if (await copyText(value)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } }}>
        {copied ? <Check size={14} /> : <Copy size={14} />}{copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

export function Switch({ on, onChange, disabled, title }) {
  return <button type="button" className={`switch ${on ? 'on' : ''}`} onClick={() => !disabled && onChange(!on)} disabled={disabled} title={title} aria-pressed={on} />;
}

export function Tabs({ value, onChange, options, id = 'tabs' }) {
  return (
    <div className="tabs">
      {options.map(([v, label]) => (
        <button key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {value === v && <motion.div layoutId={id} className="tab-bg" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}

// --- Toasts ---
const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, kind = 'ok') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div key={t.id} className={`toast ${t.kind}`} layout initial={{ opacity: 0, y: 20, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 40 }}>
              {t.kind === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
              <span>{t.message}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function ErrorNote({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="err row between">
      <span>{error.message}</span>
      {onRetry && <button className="btn sm" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function PageHead({ title, subtitle, children }) {
  return (
    <motion.div className="page-head" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
      <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
      {children && <div className="row">{children}</div>}
    </motion.div>
  );
}

export function ChartTip({ active, payload, label, labelFormat }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tip">
      {label != null && <div style={{ marginBottom: 6, color: 'var(--muted)' }}>{labelFormat ? labelFormat(label) : label}</div>}
      {payload.map((p) => (
        <div key={p.dataKey || p.name} className="row" style={{ gap: 8 }}>
          <i style={{ width: 8, height: 8, borderRadius: 2, background: p.color || p.payload?.fill, display: 'inline-block' }} />
          <span className="muted">{p.name}</span><b style={{ marginLeft: 'auto' }}>{p.value}</b>
        </div>
      ))}
    </div>
  );
}
