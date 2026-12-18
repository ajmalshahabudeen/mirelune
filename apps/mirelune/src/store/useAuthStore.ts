import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import {
  getMobileAuthClient,
  normalizeAdminServerUrl,
  probeAdminHealth,
  resolveAdminServer,
  type MobileAuthSession,
  type MobileAuthUser,
} from '@/services/admin-auth';
import {
  notifyUserAuthenticated,
  notifyUserSignedOut,
} from '@/services/library-sync-bridge';
import { useConnectionStore } from '@/store/useConnectionStore';
import { useSettingsStore } from '@/store/useSettingsStore';

export type AuthStatus = 'idle' | 'checking' | 'authenticated' | 'unauthenticated';

export type AuthActionResult =
  | { ok: true; twoFactorRequired?: boolean }
  | { ok: false; error: string };

function createGuestSeed(): string {
  const suffix = Math.random().toString(36).slice(2, 10);
  return `mirelune-guest-${suffix}`;
}

export interface AuthState {
  hasHydrated: boolean;
  user: MobileAuthUser | null;
  session: MobileAuthSession | null;
  adminUrl: string | null;
  googleOAuthEnabled: boolean | null;
  status: AuthStatus;
  discoveringAdmin: boolean;
  guestSeed: string;
  lastError: string | null;

  setHasHydrated: (hydrated: boolean) => void;
  clearError: () => void;
  randomizeGuestSeed: () => void;
  discoverAdminServer: (opts?: { customUrl?: string; saveUrl?: boolean }) => Promise<string | null>;
  refreshSession: () => Promise<MobileAuthUser | null>;
  signInWithPassword: (identifier: string, password: string) => Promise<AuthActionResult>;
  verifyTwoFactor: (code: string) => Promise<AuthActionResult>;
  sendTwoFactorEmailOtp: () => Promise<{ ok: boolean; error?: string }>;
  registerNormalUser: (input: {
    name: string;
    username: string;
    email: string;
    password: string;
  }) => Promise<AuthActionResult>;
  signInWithGoogle: () => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
}

async function ensureAdminEndpoint(get: () => AuthState): Promise<string | null> {
  const existing = get().adminUrl;
  if (existing) {
    const health = await probeAdminHealth(existing, 2000);
    if (health) {
      useAuthStore.setState({ googleOAuthEnabled: health.googleOAuthEnabled });
      return existing;
    }
  }
  return get().discoverAdminServer();
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      hasHydrated: false,
      user: null,
      session: null,
      adminUrl: null,
      googleOAuthEnabled: null,
      status: 'idle',
      discoveringAdmin: false,
      guestSeed: createGuestSeed(),
      lastError: null,

      setHasHydrated: (hasHydrated) => set({ hasHydrated }),
      clearError: () => set({ lastError: null }),
      randomizeGuestSeed: () => set({ guestSeed: createGuestSeed() }),

      discoverAdminServer: async (opts) => {
        set({ discoveringAdmin: true });
        try {
          const settings = useSettingsStore.getState();
          const activeFastApiUrl = useConnectionStore.getState().activeUrl;

          if (opts?.customUrl !== undefined) {
            const trimmed = opts.customUrl.trim();
            if (!trimmed) {
              if (opts.saveUrl) settings.setAdminServerUrl('');
              set({ adminUrl: null, googleOAuthEnabled: null });
              return null;
            }
            const normalized = normalizeAdminServerUrl(trimmed, settings.adminPort);
            const health = await probeAdminHealth(normalized, 3000);
            if (opts.saveUrl) {
              settings.setAdminServerUrl(normalized);
            }
            if (health) {
              set({
                adminUrl: normalized,
                googleOAuthEnabled: health.googleOAuthEnabled,
                lastError: null,
              });
              return normalized;
            }
            set({
              adminUrl: null,
              googleOAuthEnabled: null,
              lastError: `Could not reach Mirelune server at ${normalized}`,
            });
            return null;
          }

          const resolved = await resolveAdminServer({
            savedAdminUrl: settings.adminServerUrl,
            activeFastApiUrl,
            privateServerUrl: settings.privateServerUrl,
            publicServerUrl: settings.publicServerUrl,
            adminPort: settings.adminPort,
          });

          if (resolved) {
            set({
              adminUrl: resolved.url,
              googleOAuthEnabled: resolved.health.googleOAuthEnabled,
            });
            return resolved.url;
          }

          set({ adminUrl: null, googleOAuthEnabled: null });
          return null;
        } catch {
          set({
            adminUrl: null,
            googleOAuthEnabled: null,
            lastError: 'Could not connect to the Mirelune server. Check the server address.',
          });
          return null;
        } finally {
          set({ discoveringAdmin: false });
        }
      },

      refreshSession: async () => {
        set((state) => ({
          status: state.user ? 'authenticated' : 'checking',
        }));

        const resolvedUrl = await ensureAdminEndpoint(get);
        if (!resolvedUrl) {
          set((state) => ({
            status: state.user ? 'authenticated' : 'unauthenticated',
          }));
          return get().user;
        }

        try {
          const client = getMobileAuthClient(resolvedUrl);
          const res = await client.getSession();
          if (res.error) {
            // Keep cached user if the error looks like a transient network issue.
            set((state) => ({
              status: state.user ? 'authenticated' : 'unauthenticated',
            }));
            return get().user;
          }
          const data = res.data as { user?: MobileAuthUser; session?: MobileAuthSession } | null;
          if (data?.user && data?.session) {
            set({
              user: data.user,
              session: data.session,
              status: 'authenticated',
              lastError: null,
            });
            notifyUserAuthenticated(data.user.id);
            return data.user;
          }
          set({
            user: null,
            session: null,
            status: 'unauthenticated',
          });
          return null;
        } catch {
          set((state) => ({
            status: state.user ? 'authenticated' : 'unauthenticated',
          }));
          return get().user;
        }
      },

      signInWithPassword: async (identifier, password) => {
        set({ lastError: null });
        const adminUrl = await ensureAdminEndpoint(get);
        if (!adminUrl) {
          const msg =
            'Mirelune server was not found. Connect to your server or set the Server URL above.';
          set({ lastError: msg });
          return { ok: false, error: msg };
        }

        try {
          const client = getMobileAuthClient(adminUrl);
          const clean = identifier.trim();
          const isEmail = clean.includes('@');
          const res = isEmail
            ? await client.signIn.email({ email: clean.toLowerCase(), password })
            : await client.signIn.username({ username: clean, password });

          if (res.error) {
            const msg = res.error.message || 'Unable to sign in.';
            set({ lastError: msg });
            return { ok: false, error: msg };
          }

          const data = res.data as {
            twoFactorRedirect?: boolean;
            user?: MobileAuthUser;
            session?: MobileAuthSession;
          } | null;

          if (data?.twoFactorRedirect) {
            return { ok: true, twoFactorRequired: true };
          }

          await get().refreshSession();
          if (get().user) {
            return { ok: true };
          }
          if (data?.user) {
            set({
              user: data.user,
              session: data.session ?? { id: data.user.id },
              status: 'authenticated',
            });
            notifyUserAuthenticated(data.user.id);
            return { ok: true };
          }
          const fallbackErr = 'Sign-in did not establish an active session.';
          set({ lastError: fallbackErr });
          return { ok: false, error: fallbackErr };
        } catch (error) {
          const msg = error instanceof Error ? error.message : 'Sign-in failed.';
          set({ lastError: msg });
          return { ok: false, error: msg };
        }
      },

      verifyTwoFactor: async (code) => {
        set({ lastError: null });
        const adminUrl = await ensureAdminEndpoint(get);
        if (!adminUrl) {
          const msg = 'Mirelune server is unreachable.';
          set({ lastError: msg });
          return { ok: false, error: msg };
        }

        try {
          const client = getMobileAuthClient(adminUrl);
          const cleanCode = code.trim();
          const totpRes = await client.twoFactor.verifyTotp({ code: cleanCode });
          if (totpRes.error) {
            const otpRes = await client.twoFactor.verifyOtp({ code: cleanCode });
            if (otpRes.error) {
              const msg =
                otpRes.error.message || totpRes.error.message || 'Invalid 2FA verification code.';
              set({ lastError: msg });
              return { ok: false, error: msg };
            }
          }
          await get().refreshSession();
          return { ok: true };
        } catch (error) {
          const msg = error instanceof Error ? error.message : '2FA verification failed.';
          set({ lastError: msg });
          return { ok: false, error: msg };
        }
      },

      sendTwoFactorEmailOtp: async () => {
        const adminUrl = await ensureAdminEndpoint(get);
        if (!adminUrl) {
          return { ok: false, error: 'Mirelune server is unreachable.' };
        }
        try {
          const client = getMobileAuthClient(adminUrl);
          const res = await client.twoFactor.sendOtp();
          if (res.error) {
            return { ok: false, error: res.error.message || 'Could not send 2FA email OTP.' };
          }
          return { ok: true };
        } catch (error) {
          return {
            ok: false,
            error: error instanceof Error ? error.message : 'Could not send 2FA email OTP.',
          };
        }
      },

      registerNormalUser: async ({ name, username, email, password }) => {
        set({ lastError: null });
        const adminUrl = await ensureAdminEndpoint(get);
        if (!adminUrl) {
          const msg =
            'Mirelune server was not found. Connect to your server or set the Server URL above.';
          set({ lastError: msg });
          return { ok: false, error: msg };
        }

        try {
          const client = getMobileAuthClient(adminUrl);
          const cleanName = name.trim();
          const cleanUsername = username.trim();
          const cleanEmail = email.trim().toLowerCase();

          const signUpRes = await client.signUp.email({
            name: cleanName,
            email: cleanEmail,
            password,
            username: cleanUsername,
          });

          if (signUpRes.error) {
            const msg = signUpRes.error.message || 'Registration failed.';
            set({ lastError: msg });
            return { ok: false, error: msg };
          }

          const signInRes = await client.signIn.email({
            email: cleanEmail,
            password,
          });

          if (signInRes.error) {
            const msg = signInRes.error.message || 'Account created, but sign-in failed.';
            set({ lastError: msg });
            return { ok: false, error: msg };
          }

          await get().refreshSession();
          if (!get().user) {
            const created = (signUpRes.data as { user?: MobileAuthUser } | null)?.user;
            if (created) {
              set({
                user: created,
                session: { id: created.id },
                status: 'authenticated',
              });
              notifyUserAuthenticated(created.id);
            }
          }
          return { ok: true };
        } catch (error) {
          const msg = error instanceof Error ? error.message : 'Registration failed.';
          set({ lastError: msg });
          return { ok: false, error: msg };
        }
      },

      signInWithGoogle: async () => {
        set({ lastError: null });
        const adminUrl = await ensureAdminEndpoint(get);
        if (!adminUrl) {
          const msg =
            'Mirelune server was not found. Connect to your server or set the Server URL above.';
          set({ lastError: msg });
          return { ok: false, error: msg };
        }

        if (get().googleOAuthEnabled === false) {
          const msg =
            'Google OAuth is not configured on this server. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Admin settings.';
          set({ lastError: msg });
          return { ok: false, error: msg };
        }

        try {
          const client = getMobileAuthClient(adminUrl);
          const callbackURL = Platform.OS === 'web' ? window.location.origin : '/settings';
          const res = await client.signIn.social({
            provider: 'google',
            callbackURL,
          });

          if (res.error) {
            const msg = res.error.message || 'Google sign-in failed.';
            set({ lastError: msg });
            return { ok: false, error: msg };
          }

          if (Platform.OS === 'web') {
            return { ok: true };
          }

          const refreshed = await get().refreshSession();
          if (!refreshed) {
            const msg = 'Google sign-in was cancelled or could not be completed.';
            set({ lastError: msg });
            return { ok: false, error: msg };
          }
          return { ok: true };
        } catch (error) {
          const msg = error instanceof Error ? error.message : 'Google sign-in failed.';
          set({ lastError: msg });
          return { ok: false, error: msg };
        }
      },

      signOut: async () => {
        const adminUrl = get().adminUrl;
        try {
          if (adminUrl) {
            const client = getMobileAuthClient(adminUrl);
            await client.signOut();
          }
        } catch {
          // Always clear local auth session even if server is offline.
        } finally {
          set({
            user: null,
            session: null,
            status: 'unauthenticated',
            guestSeed: createGuestSeed(),
            lastError: null,
          });
          notifyUserSignedOut();
        }
      },
    }),
    {
      name: 'mirelune-auth-v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        user: state.user,
        session: state.session,
        adminUrl: state.adminUrl,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.setHasHydrated(true);
          if (state.user) {
            useAuthStore.setState({ status: 'authenticated' });
          } else {
            useAuthStore.setState({ status: 'unauthenticated' });
          }
        }
      },
    },
  ),
);
