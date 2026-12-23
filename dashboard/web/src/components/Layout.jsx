import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  LayoutDashboard, Users, Car, Siren, BellRing, Server, ListChecks, ShieldCheck, ScrollText,
  Search, LogOut, Menu, KeyRound, Loader2,
} from 'lucide-react';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useApi, useDebounced, useLive } from '../lib/hooks';
import { Avatar, Badge } from './ui';
import { ago } from '../lib/format';

const NAV = [
  ['Monitor', [
    ['/', 'Overview', LayoutDashboard],
    ['/users', 'Users', Users],
    ['/devices', 'Vehicles', Car],
    ['/events', 'Safety events', Siren],
    ['/alerts', 'Notifications', BellRing],
  ]],
  ['Manage', [
    ['/units', 'Vehicle units', Server],
    ['/commands', 'Command queue', ListChecks],
    ['/admins', 'Admins', ShieldCheck],
    ['/audit', 'Audit log', ScrollText],
    ['/account', 'My account', KeyRound],
  ]],
];

const COUNT_TITLES = {
  '/commands': 'Admin actions waiting for a vehicle unit',
  '/events': 'Critical events not reviewed yet',
};

const TITLES = {
  '/': 'Overview', '/users': 'Users', '/devices': 'Vehicles', '/events': 'Safety events', '/alerts': 'Notifications',
  '/units': 'Vehicle units', '/commands': 'Command queue', '/admins': 'Admins', '/audit': 'Audit log', '/account': 'My account',
};

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const dq = useDebounced(q, 220);
  const { data, loading } = useApi(dq.trim() ? `/search${qs({ q: dq.trim() })}` : null, { live: false, keep: false });
  const nav = useNavigate();
  const input = useRef(null);
  const items = [
    ...(data?.users || []).map((u) => ({ to: `/users/${u.id}`, title: u.name, sub: u.email, kind: 'user', u })),
    ...(data?.devices || []).map((d) => ({ to: `/devices/${d.id}`, title: d.name || d.deviceId, sub: `${d.deviceId}${d.owner ? ` · ${d.owner.email}` : ''}`, kind: 'device' })),
  ];
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) { e.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => setSel(0), [dq]);
  const go = (it) => { setOpen(false); setQ(''); input.current?.blur(); nav(it.to); };
  return (
    <div className="search">
      <Search size={16} />
      <input ref={input} placeholder="Search users by email or name, or a vehicle…" value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
          if (e.key === 'Enter') {
            if (items[sel]) go(items[sel]);
            else if (q.trim()) { setOpen(false); nav(`/users?q=${encodeURIComponent(q.trim())}`); }
          }
          if (e.key === 'Escape') { setOpen(false); e.target.blur(); }
        }} />
      {!q && <kbd>/</kbd>}
      <AnimatePresence>
        {open && q.trim() && (
          <motion.div className="search-pop" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
            {loading && !data && <div className="row muted small" style={{ padding: 10 }}><Loader2 size={14} className="spin" /> Searching…</div>}
            {data && !items.length && <div className="muted small" style={{ padding: 10 }}>No user or vehicle matches “{q}”.</div>}
            {data?.users?.length > 0 && <div className="grp">Users</div>}
            {items.map((it, i) => (
              <div key={it.to}>
                {it.kind === 'device' && i === (data.users?.length || 0) && <div className="grp">Vehicles</div>}
                <a className={i === sel ? 'sel' : ''} onMouseDown={(e) => { e.preventDefault(); go(it); }} onMouseEnter={() => setSel(i)}>
                  {it.kind === 'user' ? <Avatar name={it.title} email={it.sub} /> : <div className="avatar" style={{ background: 'rgba(129,140,248,0.2)', color: 'var(--text)' }}><Car size={16} /></div>}
                  <div className="who"><div><b>{it.title}</b><span>{it.sub}</span></div></div>
                  {it.u?.suspended && <Badge kind="b-bad">Suspended</Badge>}
                </a>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function Layout() {
  const { admin, setAdmin } = useAuth();
  const live = useLive();
  const loc = useLocation();
  const [menu, setMenu] = useState(false);
  const { data: overview } = useApi('/stats/overview?days=7');
  useEffect(() => setMenu(false), [loc.pathname]);
  const base = `/${loc.pathname.split('/')[1] || ''}`;
  const title = TITLES[base] || 'Dashboard';
  const counts = { '/commands': overview?.totals?.pendingCommands, '/events': overview?.totals?.unreviewedCritical };

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setAdmin(null);
  };

  return (
    <div className="shell">
      <aside className={`sidebar ${menu ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-logo"><Car size={20} color="#0a1022" /></div>
          <div><b>DMS Admin</b><span>Driver Monitoring System</span></div>
        </div>
        {NAV.map(([group, links]) => (
          <nav className="nav" key={group}>
            <div className="nav-label">{group}</div>
            {links.map(([to, label, Icon]) => (
              <NavLink key={to} to={to} end={to === '/'}>
                {({ isActive }) => (
                  <>
                    {isActive && <motion.div layoutId="nav-pill" className="pill-bg" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
                    <Icon size={18} /> {label}
                    {counts[to] > 0 && <span className="count" title={COUNT_TITLES[to]}>{counts[to]}</span>}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        ))}
        <div className="sidebar-foot">
          <Avatar name={admin.name} email={admin.email} />
          <div className="who grow"><div><b>{admin.name}</b><span>{admin.role === 'admin' ? 'Administrator' : 'Viewer'}</span></div></div>
          <NavLink to="/account" className="btn ghost icon" title="My account and password"><KeyRound size={16} /></NavLink>
          <button className="btn ghost icon" onClick={logout} title="Sign out"><LogOut size={16} /></button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <button className="btn ghost icon menu-btn" aria-label="Menu" title="Menu" onClick={() => setMenu((m) => !m)}><Menu size={18} /></button>
          <div>
            <h1>{title}</h1>
            <div className={`live-dot ${live.connected ? '' : 'off'}`} title="Updates appear here as vehicle units sync">
              <i />{live.connected ? `Live${live.lastSync ? ` · unit synced ${ago(live.lastSync)}` : ''}` : 'Reconnecting…'}
            </div>
          </div>
          <GlobalSearch />
        </header>
        {/* A CSS fade-in per page. No exit animation: waiting for the old page to
            animate out could leave the new one invisible. */}
        <div key={loc.pathname} className="page-in">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
