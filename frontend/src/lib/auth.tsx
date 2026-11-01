import {
  createContext, useContext, useEffect, useMemo, useState,
  type ReactNode,
} from "react";
import {
  clearSession, getStoredUser, saveSession, type AuthUser,
} from "./api";
import { DEMO_MODE } from "./demo/config";
import { demoLogin } from "./demo/router";

interface AuthContextValue {
  user: AuthUser | null;
  login: (email: string, password: string, remember?: boolean) => Promise<AuthUser>;
  // No register: student self-registration is disabled. Accounts are
  // created by the admin; password reset still exists for those accounts.
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => getStoredUser());

  useEffect(() => {
    setUser(getStoredUser());
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    user,
    async login(email: string, password: string, remember = true) {
      let data: { user_id: number; full_name: string; role: string; access_token: string };
      if (DEMO_MODE) {
        // No network in Demo Mode: validate against the local demo store.
        data = demoLogin(email, password);
      } else {
        const form = new URLSearchParams();
        form.set("username", email);
        form.set("password", password);
        const res = await fetch(`${(import.meta.env.VITE_API_URL as string) || "http://localhost:8000"}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: form.toString(),
        });
        if (!res.ok) {
          let detail = "Login failed";
          try {
            const parsed = await res.json();
            if (typeof parsed?.detail === "string") detail = parsed.detail;
          } catch { /* keep default */ }
          throw new Error(detail);
        }
        data = await res.json();
      }
      const session: AuthUser = {
        user_id: data.user_id,
        full_name: data.full_name,
        role: data.role as AuthUser["role"],
        token: data.access_token,
      };
      saveSession(session, remember);
      setUser(session);
      return session;
    },
    logout() {
      clearSession();
      setUser(null);
    },
  }), [user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

export function homeForRole(role: string): string {
  switch (role) {
    case "admin": return "/admin";
    case "coordinator": return "/coordinator";
    case "teacher": return "/mentor";
    default: return "/student";
  }
}
