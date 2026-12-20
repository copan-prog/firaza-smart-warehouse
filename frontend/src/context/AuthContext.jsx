import { useCallback, useEffect, useState } from 'react';
import {
  login as loginRequest,
  logout as logoutRequest,
  verifySession,
} from '../services/authService';
import { AuthContext } from './authContextValue';

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [isInitializing, setIsInitializing] = useState(true);

  useEffect(() => {
    let active = true;

    verifySession()
      .then((verifiedSession) => {
        if (active) {
          setSession(verifiedSession);
        }
      })
      .finally(() => {
        if (active) {
          setIsInitializing(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (credentials) => {
    const nextSession = await loginRequest(credentials);
    setSession(nextSession);
    return nextSession;
  }, []);

  const logout = useCallback(async () => {
    await logoutRequest();
    setSession(null);
  }, []);

  const value = {
    user: session?.user ?? null,
    isAuthenticated: Boolean(session?.user),
    isInitializing,
    login,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

