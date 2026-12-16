import { createContext, useCallback, useEffect, useState } from 'react';
import { setStoredCompanyId } from '../api/companySession';
import { API_MODE } from '../api/config';
import { authService } from '../api/services/authService';
import { supabase } from '../api/supabaseClient';

export const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('bshar_token'));
  const [memberships, setMemberships] = useState([]);
  const [allCompanyMemberships, setAllCompanyMemberships] = useState([]);
  const [activeCompany, setActiveCompany] = useState(null);
  const [activeMembership, setActiveMembership] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const applySessionPayload = useCallback((payload, sessionToken) => {
    setUser(payload.user || null);
    setMemberships(payload.memberships || []);
    setAllCompanyMemberships(payload.allCompanyMemberships || payload.memberships || []);
    setActiveCompany(payload.activeCompany || null);
    setActiveMembership(payload.activeMembership || null);
    if (sessionToken) {
      setToken(sessionToken);
    }
    setIsAuthenticated(Boolean(payload.user));
  }, []);

  const clearSessionState = useCallback(() => {
    localStorage.removeItem('bshar_token');
    setStoredCompanyId(null);
    setToken(null);
    setUser(null);
    setMemberships([]);
    setAllCompanyMemberships([]);
    setActiveCompany(null);
    setActiveMembership(null);
    setIsAuthenticated(false);
  }, []);

  const refreshProfile = useCallback(async () => {
    const profile = await authService.getProfile();
    applySessionPayload(profile, token || 'supabase-session');
    return profile;
  }, [applySessionPayload, token]);

  useEffect(() => {
    let cancelled = false;

    const initAuth = async () => {
      try {
        if (API_MODE === 'mock') {
          const savedToken = localStorage.getItem('bshar_token');
          if (savedToken) {
            const profile = await authService.getProfile();
            if (!cancelled) applySessionPayload(profile, savedToken);
          } else if (!cancelled) {
            setIsAuthenticated(false);
          }
        } else if (supabase) {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session) {
            const profile = await authService.getProfile();
            if (!cancelled) applySessionPayload(profile, session.access_token);
          } else if (!cancelled) {
            setIsAuthenticated(false);
          }
        }
      } catch {
        if (!cancelled) clearSessionState();
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    initAuth();

    let authListener = null;
    if (API_MODE === 'supabase' && supabase) {
      const { data } = supabase.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          clearSessionState();
        }
      });
      authListener = data?.subscription || null;
    }

    return () => {
      cancelled = true;
      authListener?.unsubscribe?.();
    };
  }, [applySessionPayload, clearSessionState]);

  const login = async (credentials) => {
    const response = await authService.login(credentials);
    if (response.token) {
      localStorage.setItem('bshar_token', response.token);
    }
    applySessionPayload(response, response.token);
    return {
      success: true,
      hasCompany: Boolean(response.activeCompany),
      isPlatformAdmin: Boolean(response.user?.isPlatformAdmin),
    };
  };

  const register = async (payload) => {
    const response = await authService.register(payload);
    if (response.requiresEmailConfirmation) {
      return { success: true, requiresEmailConfirmation: true, email: response.email };
    }
    if (response.token) {
      localStorage.setItem('bshar_token', response.token);
    }
    applySessionPayload(response, response.token);
    return {
      success: true,
      requiresEmailConfirmation: false,
      hasCompany: Boolean(response.activeCompany),
      isPlatformAdmin: Boolean(response.user?.isPlatformAdmin),
    };
  };

  const logout = async () => {
    try {
      await authService.logout();
    } finally {
      clearSessionState();
    }
  };

  const switchCompany = (companyId) => {
    const next = memberships.find((m) => m.companyId === companyId);
    if (!next) return;
    setStoredCompanyId(companyId);
    setActiveCompany(next.company);
    setActiveMembership(next);
    setUser((prev) =>
      prev
        ? {
            ...prev,
            role: next.role,
            company: next.company?.name || prev.company,
          }
        : prev
    );
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        memberships,
        allCompanyMemberships,
        activeCompany,
        activeMembership,
        hasCompany: Boolean(activeCompany),
        isPlatformAdmin: Boolean(user?.isPlatformAdmin),
        isAuthenticated,
        isLoading,
        login,
        register,
        logout,
        refreshProfile,
        switchCompany,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
