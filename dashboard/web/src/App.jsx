import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { api, setUnauthorizedHandler } from './lib/api';
import { AuthContext } from './lib/auth';
import { LiveContext, useLiveConnection } from './lib/hooks';
import { ToastProvider } from './components/ui';
import Layout from './components/Layout';
import Login from './pages/Login';
import Overview from './pages/Overview';
import Users from './pages/Users';
import UserDetail from './pages/UserDetail';
import Devices from './pages/Devices';
import DeviceDetail from './pages/DeviceDetail';
import Events from './pages/Events';
import Alerts from './pages/Alerts';
import Units from './pages/Units';
import Commands from './pages/Commands';
import Admins from './pages/Admins';
import Audit from './pages/Audit';
import Account from './pages/Account';

function Background() {
  return (
    <>
      <div className="orbs"><div className="orb a" /><div className="orb b" /><div className="orb c" /></div>
      <div className="grain" />
    </>
  );
}

export default function App() {
  const [admin, setAdmin] = useState(undefined); // undefined: checking the session
  const live = useLiveConnection(Boolean(admin));

  useEffect(() => {
    setUnauthorizedHandler(() => setAdmin(null));
    api('/auth/me').then((r) => setAdmin(r.admin)).catch(() => setAdmin(null));
  }, []);

  if (admin === undefined) {
    return <><Background /><div className="login-wrap"><Loader2 className="spin" size={28} color="#818cf8" /></div></>;
  }

  return (
    <AuthContext.Provider value={{ admin, setAdmin }}>
      <LiveContext.Provider value={live}>
        <ToastProvider>
          <Background />
          {!admin ? (
            <Routes><Route path="*" element={<Login />} /></Routes>
          ) : (
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<Overview />} />
                <Route path="users" element={<Users />} />
                <Route path="users/:id" element={<UserDetail />} />
                <Route path="devices" element={<Devices />} />
                <Route path="devices/:id" element={<DeviceDetail />} />
                <Route path="events" element={<Events />} />
                <Route path="alerts" element={<Alerts />} />
                <Route path="units" element={<Units />} />
                <Route path="commands" element={<Commands />} />
                <Route path="admins" element={<Admins />} />
                <Route path="audit" element={<Audit />} />
                <Route path="account" element={<Account />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          )}
        </ToastProvider>
      </LiveContext.Provider>
    </AuthContext.Provider>
  );
}
