import { useState } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound, ShieldCheck, UserPlus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth, canEdit } from '../lib/auth';
import { Card, Badge, Avatar, ErrorNote, PageHead, Modal, CopyBox, Confirm, Skeleton, useToast } from '../components/ui';
import { ago } from '../lib/format';

export default function Admins() {
  const { admin } = useAuth();
  const edit = canEdit(admin);
  const toast = useToast();
  const { data, error, reload } = useApi('/admin/admins', { live: false });
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', role: 'admin' });
  const [formError, setFormError] = useState(null);
  const [created, setCreated] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [resetting, setResetting] = useState(null);

  const create = async (e) => {
    e.preventDefault();
    setFormError(null);
    try {
      const r = await api('/admin/admins', { method: 'POST', body: form });
      setAdding(false);
      setCreated(r);
      setForm({ name: '', email: '', role: 'admin' });
      reload();
    } catch (err) { setFormError(err.message); }
  };

  return (
    <>
      <PageHead title="Admins" subtitle="People who can sign in to this dashboard. Viewers can look but not change anything.">
        {edit && <button className="btn primary" onClick={() => { setFormError(null); setAdding(true); }}><UserPlus size={15} /> Add admin</button>}
      </PageHead>
      <ErrorNote error={error} onRetry={reload} />
      <Card className="pad0">
        {!data ? <div style={{ padding: 20 }}><Skeleton h={120} /></div> : (
          <table className="t">
            <thead><tr><th>Name</th><th>Role</th><th>Last sign-in</th><th /></tr></thead>
            <tbody>
              {data.map((a) => (
                <tr key={a.id}>
                  <td><div className="who"><Avatar name={a.name} email={a.email} /><div><b>{a.name} {a.id === admin.id && <span className="faint">(you)</span>}</b><span>{a.email}</span></div></div></td>
                  <td><Badge kind={a.role === 'admin' ? 'b-info' : 'b-dim'}><ShieldCheck size={11} /> {a.role === 'admin' ? 'Administrator' : 'Viewer'}</Badge></td>
                  <td className="muted">{ago(a.lastLoginAt)}</td>
                  <td className="right">
                    {a.id === admin.id && <Link className="btn sm ghost" to="/account"><KeyRound size={13} /> Change password</Link>}
                    {edit && a.id !== admin.id && (
                      <>
                        <button className="btn sm ghost" onClick={() => setResetting(a)}><KeyRound size={13} /> Reset password</button>
                        <button className="btn sm ghost" onClick={() => setRemoving(a)}><Trash2 size={13} /> Remove</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Modal open={adding} onClose={() => setAdding(false)}>
        <h2>Add an admin</h2>
        <p>They get a generated password to change after signing in.</p>
        <form onSubmit={create}>
          <div className="field" style={{ marginBottom: 12 }}><label>Name</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={100} autoFocus /></div>
          <div className="field" style={{ marginBottom: 12 }}><label>Email</label><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div>
          <div className="field" style={{ marginBottom: 16 }}><label>Role</label>
            <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}><option value="admin">Administrator</option><option value="viewer">Viewer (read only)</option></select></div>
          {formError && <div className="err" style={{ marginBottom: 12 }}>{formError}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn ghost" onClick={() => setAdding(false)}>Cancel</button><button className="btn primary">Add</button></div>
        </form>
      </Modal>
      <Modal open={Boolean(created)} onClose={() => setCreated(null)}>
        <h2>Password for {created?.admin.name}</h2>
        <p>Give them this password for <b>{created?.admin.email}</b>. It is not shown again. They can change it under My account.</p>
        <CopyBox value={created?.password || ''} />
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 18 }}><button className="btn primary" onClick={() => setCreated(null)}>Done</button></div>
      </Modal>
      <Confirm open={Boolean(resetting)} onClose={() => setResetting(null)} title={`Reset ${resetting?.name}'s password?`} confirmLabel="Reset password"
        message="They get a new generated password. Their old password and recovery code stop working, and they are signed out everywhere."
        onConfirm={async () => { setCreated(await api(`/admin/admins/${resetting.id}/reset-password`, { method: 'POST' })); reload(); }} />
      <Confirm open={Boolean(removing)} onClose={() => setRemoving(null)} title={`Remove ${removing?.name}?`} danger confirmLabel="Remove"
        message="They can no longer sign in to the dashboard."
        onConfirm={async () => { await api(`/admin/admins/${removing.id}`, { method: 'DELETE' }); toast('Removed'); reload(); }} />
    </>
  );
}
