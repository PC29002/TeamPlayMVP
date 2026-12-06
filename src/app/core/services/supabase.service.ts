import { inject, Injectable, InjectionToken } from '@angular/core';
import {
  AuthChangeEvent,
  createClient,
  Session,
  Subscription,
  SupabaseClient,
  User,
} from '@supabase/supabase-js';
import { environment } from '../../environments/environment';

export interface SupabaseConfig {
  url: string;
  publishableKey: string;
}

export interface NormalizedSupabaseConfig {
  supabaseUrl: string;
  supabaseKey: string;
}

export const SUPABASE_CONFIG = new InjectionToken<SupabaseConfig>('SUPABASE_CONFIG', {
  providedIn: 'root',
  factory: () => ({
    url: environment.SUPABASE_URL ?? '',
    publishableKey: environment.SUPABASE_PUBLISHABLE_KEY ?? '',
  }),
});

/**
 * Normalizes and validates Supabase URL and publishable key.
 */
export function normalizeSupabaseConfig(config: SupabaseConfig): NormalizedSupabaseConfig {
  const supabaseUrl = (config.url || '')
    .trim()
    .replace(/\/rest\/v1\/?$/, '')
    .replace(/\/+$/, '');

  const supabaseKey = (config.publishableKey || '').trim();

  if (!supabaseUrl) {
    throw new Error('[SupabaseService] SUPABASE_URL is not defined.');
  }
  if (!supabaseKey) {
    throw new Error('[SupabaseService] SUPABASE_PUBLISHABLE_KEY is not defined.');
  }

  return { supabaseUrl, supabaseKey };
}

/**
 * Creates a configured Supabase client from validated configuration.
 */
export function createSupabaseClient(config: SupabaseConfig): SupabaseClient {
  const { supabaseUrl, supabaseKey } = normalizeSupabaseConfig(config);

  return createClient(supabaseUrl, supabaseKey, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
}

export const SUPABASE_CLIENT = new InjectionToken<SupabaseClient>('SUPABASE_CLIENT', {
  providedIn: 'root',
  factory: () => createSupabaseClient(inject(SUPABASE_CONFIG)),
});

@Injectable({
  providedIn: 'root',
})
export class SupabaseService {
  private readonly supabase = inject(SUPABASE_CLIENT);
  private readonly config = normalizeSupabaseConfig(inject(SUPABASE_CONFIG));

  get client(): SupabaseClient {
    return this.supabase;
  }

  async getSession(): Promise<Session | null> {
    const { data, error } = await this.supabase.auth.getSession();
    if (error) throw error;
    return data.session;
  }

  async getAuthenticatedUser(): Promise<User | null> {
    const session = await this.getSession();
    if (!session) return null;

    const { data, error } = await this.supabase.auth.getUser();
    if (error) throw error;
    return data.user;
  }

  async ensureAuthenticatedUser(): Promise<User> {
    const existingUser = await this.getAuthenticatedUser();
    if (existingUser) return existingUser;

    const { data, error } = await this.supabase.auth.signInAnonymously();
    if (error) throw error;
    if (!data.user) throw new Error('Supabase did not return an authenticated user.');
    return data.user;
  }

  async signOut(): Promise<void> {
    const { error } = await this.supabase.auth.signOut();
    if (error) throw error;
  }

  /**
   * Propagates the active Supabase Auth access token to the Realtime client
   * before subscribing to private channels.
   */
  async ensureRealtimeAuth(): Promise<void> {
    const session = await this.getSession();
    if (!session?.access_token) {
      throw new Error('Supabase Auth session is missing or expired.');
    }
    await this.supabase.realtime.setAuth(session.access_token);
  }

  onAuthStateChange(
    callback: (event: AuthChangeEvent, session: Session | null) => void,
  ): Subscription {
    const { data } = this.supabase.auth.onAuthStateChange(callback);
    return data.subscription;
  }

  /**
   * Sends a `keepalive: true` POST request to a Supabase PostgREST RPC endpoint.
   * Intended as a low-level transport primitive; returns `true` on HTTP 2xx.
   */
  async rpcKeepalive(
    fnName: string,
    body: Record<string, unknown>,
  ): Promise<boolean> {
    const trimmedFnName = (fnName || '').trim();
    if (!trimmedFnName || typeof fetch !== 'function') {
      return false;
    }

    try {
      const session = await this.getSession();
      const headers: Record<string, string> = {
        apikey: this.config.supabaseKey,
        'Content-Type': 'application/json',
      };

      if (session?.access_token) {
        headers['Authorization'] = `Bearer ${session.access_token}`;
      }

      const response = await fetch(
        `${this.config.supabaseUrl}/rest/v1/rpc/${encodeURIComponent(trimmedFnName)}`,
        {
          method: 'POST',
          keepalive: true,
          headers,
          body: JSON.stringify(body ?? {}),
        },
      );

      return response.ok;
    } catch {
      return false;
    }
  }
}
