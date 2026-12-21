import { create } from "zustand";
import { api } from "./api.ts";
import { wsClient } from "./ws.ts";
import type { User } from "./schemas.ts";
import { safeStorage } from "../lib/safe-storage.ts";

type LoginMfaResponse = {
  mfaRequired: true;
  mfaToken: string;
  userId: string;
};

// ── Auth Store ──────────────────────────────────────────────
interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: User | null;
  isDemo: boolean;
  mfaPending: { mfaToken: string; userId: string } | null;
  login: (email: string, password: string) => Promise<void>;
  googleLogin: (credential: string, firmSlug: string) => Promise<void>;
  demoLogin: () => Promise<void>;
  completeMfa: (code: string) => Promise<void>;
  cancelMfa: () => void;
  logout: () => void;
  restoreSession: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: safeStorage.getItem("access_token"),
  refreshToken: safeStorage.getItem("refresh_token"),
  user: safeStorage.getJSON<User | null>("user", null),
  isDemo: safeStorage.getItem("is_demo") === "true",
  mfaPending: null,

  login: async (email, password) => {
    const data = await api.login(email, password);
    // Check if MFA is required
    if ("mfaRequired" in data && data.mfaRequired) {
      const mfaData = data as unknown as LoginMfaResponse;
      set({
        mfaPending: {
          mfaToken: mfaData.mfaToken,
          userId: mfaData.userId,
        },
      });
      return;
    }
    safeStorage.setItem("access_token", data.accessToken);
    safeStorage.setItem("refresh_token", data.refreshToken);
    safeStorage.setItem("user", JSON.stringify(data.user));
    safeStorage.removeItem("is_demo");
    set({
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      user: data.user,
      isDemo: false,
      mfaPending: null,
    });
    wsClient.connect(data.accessToken);
  },

  googleLogin: async (credential, firmSlug) => {
    const BASE = import.meta.env.VITE_API_URL || "";
    const res = await fetch(`${BASE}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential, firmSlug }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error?.message || "Google login failed");
    const data = json?.data ?? json;
    safeStorage.setItem("access_token", data.accessToken);
    safeStorage.setItem("refresh_token", data.refreshToken);
    safeStorage.setItem("user", JSON.stringify(data.user));
    safeStorage.removeItem("is_demo");
    set({
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      user: data.user,
      isDemo: false,
      mfaPending: null,
    });
    wsClient.connect(data.accessToken);
  },

  demoLogin: async () => {
    // Clear any stale account selection from a previous session
    safeStorage.removeItem("active_account");
    // Force dark mode for demo
    safeStorage.setItem("theme", "dark");
    const data = await api.demoLogin();
    safeStorage.setItem("access_token", data.accessToken);
    safeStorage.setItem("refresh_token", data.refreshToken);
    safeStorage.setItem("user", JSON.stringify(data.user));
    safeStorage.setItem("is_demo", "true");
    set({
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      user: data.user,
      isDemo: true,
      mfaPending: null,
    });
    wsClient.connect(data.accessToken);
  },

  completeMfa: async (code) => {
    const pending = get().mfaPending;
    if (!pending) throw new Error("No MFA pending");
    const data = await api.completeMfaLogin(pending.mfaToken, code);
    safeStorage.setItem("access_token", data.accessToken);
    safeStorage.setItem("refresh_token", data.refreshToken);
    safeStorage.setItem("user", JSON.stringify(data.user));
    set({
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      user: data.user,
      mfaPending: null,
    });
    wsClient.connect(data.accessToken);
  },

  cancelMfa: () => {
    set({ mfaPending: null });
  },

  logout: () => {
    // AUTH-VULN-06/07: Send refresh token to server for proper revocation
    const rt = safeStorage.getItem("refresh_token");
    api.logout(rt || undefined).catch(() => {});
    safeStorage.removeItem("access_token");
    safeStorage.removeItem("refresh_token");
    safeStorage.removeItem("user");
    safeStorage.removeItem("is_demo");
    safeStorage.removeItem("active_account");
    set({ accessToken: null, refreshToken: null, user: null, isDemo: false });
    wsClient.disconnect();
  },

  restoreSession: async () => {
    const token = safeStorage.getItem("access_token");
    if (!token) return;
    const rt = safeStorage.getItem("refresh_token");
    // If the token is expired or within 5 minutes of expiry, refresh immediately
    // rather than waiting for the scheduler (which floors at 60s and won't help
    // a token that's already dead after the phone was locked).
    if (rt && isTokenStale(token)) {
      try {
        const result = await api.refreshToken(rt);
        safeStorage.setItem("access_token", result.accessToken);
        safeStorage.setItem("refresh_token", result.refreshToken);
        set({ accessToken: result.accessToken, refreshToken: result.refreshToken });
        wsClient.connect(result.accessToken);
        startTokenRefresh();
      } catch {
        get().logout();
      }
      return;
    }
    wsClient.connect(token);
    if (rt) startTokenRefresh();
  },
}));

// Silent token refresh - refresh 60s before expiry
let refreshTimer: ReturnType<typeof setTimeout> | null = null;

function isTokenStale(token: string, thresholdMs = 5 * 60 * 1000): boolean {
  try {
    const payload = JSON.parse(atob(token.split(".")[1]!));
    return payload.exp * 1000 - Date.now() < thresholdMs;
  } catch {
    return true;
  }
}

// BUG-63 FIX: Calculate time-to-expiry from the JWT so the first refresh
// fires before the token actually expires, not on a blind 13-min interval.
// Floor is 60s — never refresh more often than once a minute, even if the
// token expiry math returns something tiny (clock skew, short-TTL token).
// Refreshing tighter than that just trips the gateway rate-limiter and
// cascades into a forced logout.
function getTokenExpiresIn(token: string): number {
  try {
    const payload = JSON.parse(atob(token.split(".")[1]!));
    const exp = payload.exp;
    if (typeof exp !== "number") return 13 * 60 * 1000; // fallback
    const msRemaining = exp * 1000 - Date.now();
    // Refresh 60 seconds before expiry, with a hard floor of 60s.
    return Math.max(msRemaining - 60_000, 60_000);
  } catch {
    return 13 * 60 * 1000; // fallback: 13 minutes
  }
}

function startTokenRefresh() {
  stopTokenRefresh();

  let retries = 0;
  const MAX_RETRIES = 3;

  const doRefresh = async () => {
    const rt = safeStorage.getItem("refresh_token");
    if (!rt) return;
    try {
      const result = await api.refreshToken(rt);
      retries = 0; // reset on success
      safeStorage.setItem("access_token", result.accessToken);
      safeStorage.setItem("refresh_token", result.refreshToken);
      useAuthStore.setState({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
      });
      wsClient.reauthenticate(result.accessToken);
      // Schedule next refresh based on new token's expiry
      const nextDelay = getTokenExpiresIn(result.accessToken);
      refreshTimer = setTimeout(doRefresh, nextDelay);
    } catch {
      retries++;
      if (retries <= MAX_RETRIES) {
        // Retry after a short backoff instead of logging out immediately
        const backoff = retries * 5_000; // 5s, 10s, 15s
        refreshTimer = setTimeout(doRefresh, backoff);
      } else {
        // All retries exhausted — force logout
        useAuthStore.getState().logout();
      }
    }
  };

  // Schedule first refresh based on current token's actual expiry
  const currentToken = safeStorage.getItem("access_token");
  const firstDelay = currentToken ? getTokenExpiresIn(currentToken) : 13 * 60 * 1000;
  refreshTimer = setTimeout(doRefresh, firstDelay);
}

function stopTokenRefresh() {
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
}

