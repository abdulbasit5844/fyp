import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell, BarChart, Bar,
} from 'recharts';
import { Users, Car, Siren, Megaphone, TrendingUp, TrendingDown, Server, Flame, Activity, Send } from 'lucide-react';
import { useApi } from '../lib/hooks';
import { Card, Stat, Tabs, Skeleton, Empty, RiskMeter, Avatar, ChartTip, ErrorNote, StatusBadge } from '../components/ui';
import EventDrawer from '../components/EventDrawer';
import { typeLabel, typeColor, pct, ago, CHANNELS } from '../lib/format';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const shortDay = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function Heatmap({ cells }) {
  const max = Math.max(1, ...cells.map((c) => c.n));
  const at = (dow, hour) => cells.find((c) => c.dow === dow && c.hour === hour)?.n || 0;
  return (
    <div className="heat">
      <span />
      {Array.from({ length: 24 }, (_, h) => <span key={h} style={{ textAlign: 'center' }}>{h % 3 === 0 ? h : ''}</span>)}
      {DOW.map((d, dow) => (
        <FragmentRow key={d} label={d}>
          {Array.from({ length: 24 }, (_, h) => {
            const n = at(dow, h);
            const a = n ? 0.18 + 0.82 * (n / max) : 0;
            return (
              <motion.div key={h} className="cell" title={`${d} ${String(h).padStart(2, '0')}:00 · ${n} event${n === 1 ? '' : 's'}`}
                initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: (dow * 24 + h) * 0.002 }}
                style={n ? { background: `rgba(248, 113, 113, ${a})`, boxShadow: a > 0.7 ? '0 0 12px rgba(248,113,113,0.5)' : undefined } : undefined} />
            );
          })}
        </FragmentRow>
      ))}
    </div>
  );
}
const FragmentRow = ({ label, children }) => (<><span style={{ alignSelf: 'center' }}>{label}</span>{children}</>);

export default function Overview() {
  const [days, setDays] = useState('14');
  const { data, error, reload } = useApi(`/stats/overview?days=${days}`);
  const [eventId, setEventId] = useState(null);
  const nav = useNavigate();
  const t = data?.totals;
  const ev = data?.events;
  const change = ev && ev.previous ? (ev.total - ev.previous) / ev.previous : null;

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Fleet overview</h2>
          <p>Every account, vehicle and safety event across all vehicle units.</p>
        </div>
        <Tabs id="days" value={days} onChange={setDays} options={[['7', '7 days'], ['14', '14 days'], ['30', '30 days'], ['90', '90 days']]} />
      </div>
      <ErrorNote error={error} onRetry={reload} />

      <div className="grid g4">
        <Stat i={0} icon={Users} label="App accounts" value={t?.accounts} color="#818cf8" onClick={() => nav('/users')}
          sub={t && <>{t.owners} owners{t.suspended ? <> · <span style={{ color: '#fca5a5' }}>{t.suspended} suspended</span></> : ''}</>} />
        <Stat i={1} icon={Car} label="Vehicles online" value={t?.devicesOnline} color="#22d3ee" onClick={() => nav('/devices?status=online')}
          sub={t && <>of {t.devices} vehicle{t.devices === 1 ? '' : 's'} · {t.sitesOnline}/{t.sites} units syncing</>} />
        <Stat i={2} icon={Siren} label={`Safety events · ${days} days`} value={ev?.total} color="#f87171" onClick={() => nav('/events')}
          sub={ev && (change == null ? <>{ev.critical} critical</> : (
            <><span className={change > 0 ? 'trend-up' : 'trend-down'} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {change > 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}{Math.abs(Math.round(change * 100))}%</span> vs previous · {ev.critical} critical</>
          ))} />
        <Stat i={3} icon={Megaphone} label="Escalations" value={ev?.escalated} color="#a78bfa" onClick={() => nav('/events?escalated=true')}
          sub={ev && <>{pct(ev.ackRate)} acknowledged{ev.avgAckSec != null ? ` · avg ${ev.avgAckSec}s` : ''}</>} />
      </div>

      <div className="grid g-2-1 mt">
        <Card i={4}>
          <h3><Activity size={16} color="#818cf8" /> Safety events per day<small><span className="legend"><span><i style={{ background: '#fbbf24' }} />Warning</span><span><i style={{ background: '#f87171' }} />Critical</span></span></small></h3>
          {!data ? <Skeleton h={260} /> : (
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={data.daily} margin={{ left: -20, right: 6, top: 6 }}>
                <defs>
                  <linearGradient id="gW" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#fbbf24" stopOpacity={0.5} /><stop offset="100%" stopColor="#fbbf24" stopOpacity={0} /></linearGradient>
                  <linearGradient id="gC" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#f87171" stopOpacity={0.6} /><stop offset="100%" stopColor="#f87171" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="day" tickFormatter={shortDay} tick={{ fill: '#66708f', fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={18} />
                <YAxis allowDecimals={false} tick={{ fill: '#66708f', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTip labelFormat={shortDay} />} cursor={{ stroke: 'rgba(255,255,255,0.2)' }} />
                <Area type="monotone" dataKey="warning" name="Warning" stackId="1" stroke="#fbbf24" strokeWidth={2} fill="url(#gW)" animationDuration={1200} />
                <Area type="monotone" dataKey="critical" name="Critical" stackId="1" stroke="#f87171" strokeWidth={2} fill="url(#gC)" animationDuration={1200} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </Card>
        <Card i={5}>
          <h3><Siren size={16} color="#f87171" /> By type</h3>
          {!data ? <Skeleton h={260} /> : !data.byType.length ? <Empty title="No events in this period" /> : (
            <>
              <ResponsiveContainer width="100%" height={170}>
                <PieChart>
                  <Pie data={data.byType} dataKey="n" nameKey="type" innerRadius={52} outerRadius={78} paddingAngle={3} stroke="none" animationDuration={1000}>
                    {data.byType.map((x) => <Cell key={x.type} fill={typeColor(x.type)} />)}
                  </Pie>
                  <Tooltip content={({ active, payload }) => active && payload?.length ? (
                    <div className="chart-tip">{typeLabel(payload[0].payload.type)}: <b>{payload[0].value}</b></div>) : null} />
                </PieChart>
              </ResponsiveContainer>
              <div className="list" style={{ marginTop: 6 }}>
                {data.byType.slice(0, 5).map((x) => (
                  <Link key={x.type} to={`/events?type=${x.type}`} className="row small" style={{ padding: '3px 0' }}>
                    <i style={{ width: 9, height: 9, borderRadius: 3, background: typeColor(x.type) }} />
                    <span className="grow muted">{typeLabel(x.type)}</span><b>{x.n}</b>
                  </Link>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>

      <div className="grid g-2-1 mt">
        <Card i={6}>
          <h3><Flame size={16} color="#fb923c" /> When events happen<small>day × hour</small></h3>
          {!data ? <Skeleton h={200} /> : <Heatmap cells={data.heatmap} />}
        </Card>
        <Card i={7}>
          <h3><TrendingUp size={16} color="#f87171" /> Highest risk drivers</h3>
          {!data ? <Skeleton h={200} /> : !data.topRisk.length ? <Empty title="No risky driving yet" /> : (
            <div className="list">
              {data.topRisk.map((r, i) => (
                <motion.div key={r.id} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.06 }}>
                  <Link to={`/users/${r.id}`} className="list-item">
                    <Avatar name={r.name} email={r.email} />
                    <div className="who grow"><div><b>{r.name || r.email}</b><span>{r.events} events</span></div></div>
                    <div style={{ width: 110 }}><RiskMeter risk={r.risk} /></div>
                  </Link>
                </motion.div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid g3 mt">
        <Card i={8}>
          <h3><Send size={16} color="#22d3ee" /> Notification delivery<small>{data && pct(data.delivery.rate)} delivered</small></h3>
          {!data ? <Skeleton h={180} /> : !data.channels.length ? <Empty title="No notifications sent" /> : (
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={data.channels.map((c) => ({ ...c, name: CHANNELS[c.channel] || c.channel }))} margin={{ left: -20, right: 6 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#66708f', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#66708f', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                <Bar dataKey="sent" name="Sent" stackId="a" fill="#34d399" radius={[0, 0, 0, 0]} />
                <Bar dataKey="pending" name="Waiting" stackId="a" fill="#fbbf24" />
                <Bar dataKey="failed" name="Failed" stackId="a" fill="#f87171" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>
        <Card i={9} className="span2" style={{ gridColumn: 'span 2' }}>
          <h3><Siren size={16} color="#818cf8" /> Latest events<small><Link to="/events" className="gradient-text">View all</Link></small></h3>
          {!data ? <Skeleton h={180} /> : !data.recent.length ? <Empty title="No events yet" /> : (
            <div className="list">
              {data.recent.slice(0, 6).map((e) => (
                <div key={e.id} className="list-item" style={{ cursor: 'pointer' }} onClick={() => setEventId(e.id)}>
                  <span className="state-dot" style={{ background: typeColor(e.eventType), boxShadow: `0 0 10px ${typeColor(e.eventType)}` }} />
                  <div className="who grow"><div><b>{typeLabel(e.eventType)}</b><span>{e.owner?.name || 'Unknown'} · {e.device?.name || e.device?.deviceId || '—'}</span></div></div>
                  <StatusBadge status={e.status} />
                  <span className="faint small nowrap" style={{ width: 90, textAlign: 'right' }}>{ago(e.detectedAt)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {t && t.sites === 0 && (
        <Card i={10} className="mt">
          <Empty icon={Server} title="No vehicle unit is syncing yet">
            Add one under <Link to="/units" className="gradient-text">Vehicle units</Link> and put its key in the unit's backend/.env.
          </Empty>
        </Card>
      )}
      <EventDrawer id={eventId} onClose={() => setEventId(null)} onChanged={reload} />
    </>
  );
}
