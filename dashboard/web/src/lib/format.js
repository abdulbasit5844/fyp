export const EVENT_TYPES = {
  drowsiness: { label: 'Drowsiness', color: '#f87171' },
  fatigue: { label: 'Fatigue', color: '#fb923c' },
  yawning: { label: 'Yawning', color: '#fbbf24' },
  inattention: { label: 'Not watching the road', color: '#60a5fa' },
  looking_down: { label: 'Distracted by phone', color: '#a78bfa' },
  emotional_distress: { label: 'Emotional distress', color: '#f472b6' },
  unverified_driver: { label: 'Unknown driver', color: '#22d3ee' },
  unauthorized_occupant: { label: 'Unauthorized occupant', color: '#34d399' },
  key_left_inside: { label: 'Key left inside', color: '#94a3b8' },
};
export const typeLabel = (t) => EVENT_TYPES[t]?.label || t || 'Unknown';
export const typeColor = (t) => EVENT_TYPES[t]?.color || '#94a3b8';

export const STATUS = {
  active: ['Active', 'b-bad'],
  detected: ['Detected', 'b-warn'],
  acknowledged: ['Acknowledged', 'b-ok'],
  escalated: ['Escalated', 'b-violet'],
  resolved: ['Resolved', 'b-dim'],
};

export const CHANNELS = { push: 'Push', phone: 'Phone (ntfy)', sms: 'SMS', email: 'Email', whatsapp: 'WhatsApp' };

export function initials(name = '', email = '') {
  const parts = String(name || email).trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase();
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function ago(d) {
  if (!d) return 'never';
  const s = (new Date(d).getTime() - Date.now()) / 1000;
  const a = Math.abs(s);
  if (a < 45) return 'just now';
  if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (a < 86400 * 30) return rtf.format(Math.round(s / 86400), 'day');
  return dateOnly(d);
}
export const dateTime = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const dateOnly = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
export const num = (v) => (v == null ? '—' : new Intl.NumberFormat('en').format(v));
export const bytes = (b) => (b == null ? '—' : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} KB`);
export const riskColor = (level) => (level === 'high' ? '#f87171' : level === 'medium' ? '#fbbf24' : '#34d399');
export const mapsUrl = (l) => (l?.lat != null ? `https://www.google.com/maps?q=${l.lat},${l.lng}` : null);
export const STATE_COLOR = { safe: '#34d399', warning: '#fbbf24', critical: '#f87171' };
