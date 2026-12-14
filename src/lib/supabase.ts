import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path}`;
}

let supabasePromise: Promise<SupabaseClient> | null = null;
let cachedClient: SupabaseClient | null = null;

async function fetchConfigWithRetry(): Promise<{
  supabaseUrl: string;
  supabaseAnonKey: string;
}> {
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(apiUrl('/api/config'));

      if (
        res.status === 404 &&
        !API_BASE &&
        typeof window !== 'undefined' &&
        window.location.hostname.endsWith('github.io')
      ) {
        throw new Error(
          'Backend server URL is not configured for GitHub Pages yet. Deploy the Node server (for example via AI Studio Publish) and set VITE_API_URL in your GitHub repository variables.',
        );
      }

      const data = (await res.json().catch(() => ({}))) as {
        supabaseUrl?: string;
        supabaseAnonKey?: string;
        error?: string;
      };

      if (!res.ok || !data.supabaseUrl || !data.supabaseAnonKey) {
        throw new Error(
          data.error || 'Could not load CivicConnect configuration.',
        );
      }

      return {
        supabaseUrl: data.supabaseUrl,
        supabaseAnonKey: data.supabaseAnonKey,
      };
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  }

  if (lastError instanceof TypeError) {
    throw new Error(
      'Could not reach the CivicConnect server (/api/config). Please refresh the page and check your connection.',
    );
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Could not load CivicConnect configuration.');
}

export async function getSupabase(): Promise<SupabaseClient> {
  if (cachedClient) return cachedClient;

  if (!supabasePromise) {
    supabasePromise = (async () => {
      const config = await fetchConfigWithRetry();

      cachedClient = createClient(config.supabaseUrl, config.supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });
      return cachedClient;
    })().catch((err) => {
      supabasePromise = null;
      throw err;
    });
  }

  return supabasePromise;
}

export async function getAccessToken(): Promise<string> {
  const supabase = await getSupabase();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Please sign in to continue.');
  }
  return token;
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const token = await getAccessToken();
  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const targetUrl = apiUrl(url);
  let response: Response;
  try {
    response = await fetch(targetUrl, {
      ...options,
      headers,
    });
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error(
        `Could not reach the CivicConnect server (${url}). Check your internet connection or try a smaller photo.`,
      );
    }
    throw err;
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = (await response.json()) as T & { error?: string };
    if (!response.ok) {
      throw new Error(json.error || 'Something went wrong. Please try again.');
    }
    return json;
  }

  if (!response.ok) {
    throw new Error(
      `Server returned status ${response.status} for ${url}. Please try again.`,
    );
  }

  return undefined as T;
}
