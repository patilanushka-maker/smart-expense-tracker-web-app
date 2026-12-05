import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../services/apiClient';
import {
  getCurrentUser,
  loginUser,
  logoutUser,
  registerUser,
} from '../services/authService';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // User profile is kept in React memory only — never in localStorage or sessionStorage.
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    const controller = new AbortController();

    async function bootstrapSession() {
      try {
        const currentUser = await getCurrentUser({ signal: controller.signal });
        if (!controller.signal.aborted && isMountedRef.current) {
          setUser(currentUser);
        }
      } catch (err) {
        if (controller.signal.aborted || err?.name === 'AbortError') {
          return;
        }
        // 401 is the expected state for an unauthenticated visitor
        if (err instanceof ApiError && err.status === 401) {
          if (isMountedRef.current) {
            setUser(null);
          }
        } else if (isMountedRef.current) {
          setUser(null);
        }
      } finally {
        if (!controller.signal.aborted && isMountedRef.current) {
          setIsLoading(false);
        }
      }
    }

    bootstrapSession();

    return () => {
      isMountedRef.current = false;
      controller.abort();
    };
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const currentUser = await getCurrentUser();
      if (isMountedRef.current) {
        setUser(currentUser);
      }
      return currentUser;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        if (isMountedRef.current) {
          setUser(null);
        }
        return null;
      }
      throw err;
    }
  }, []);

  const login = useCallback(async (credentials) => {
    const loggedInUser = await loginUser(credentials);
    if (isMountedRef.current) {
      setUser(loggedInUser);
    }
    return loggedInUser;
  }, []);

  const register = useCallback(async (registrationInput) => {
    const registeredUser = await registerUser(registrationInput);
    if (isMountedRef.current) {
      setUser(registeredUser);
    }
    return registeredUser;
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutUser();
      if (isMountedRef.current) {
        setUser(null);
      }
    } catch (err) {
      // If the session already expired on the server (401), clear client state cleanly.
      // For network/5xx errors, preserve state so the UI can display the error instead
      // of falsely redirecting while the HttpOnly cookie may still be active.
      if (err instanceof ApiError && err.status === 401) {
        if (isMountedRef.current) {
          setUser(null);
        }
        return;
      }
      throw err;
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isLoading,
      login,
      register,
      logout,
      refreshUser,
    }),
    [user, isLoading, login, register, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
