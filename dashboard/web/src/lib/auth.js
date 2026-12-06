import { createContext, useContext } from 'react';

export const AuthContext = createContext({ admin: null, setAdmin: () => {} });
export const useAuth = () => useContext(AuthContext);
export const canEdit = (admin) => admin?.role === 'admin';
