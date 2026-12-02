const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'http://localhost:8787';

let isRefreshing = false;
let refreshPromise: Promise<boolean> | null = null;

function getCsrfToken(): string | null {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : null;
}

async function refreshAccessToken(): Promise<boolean> {
  if (isRefreshing && refreshPromise) return refreshPromise;

  isRefreshing = true;
  refreshPromise = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
      });

      if (res.ok) return true;
      
      // Si le refresh échoue, on nettoie et on redirige
      if (typeof window !== 'undefined') {
        window.location.href = '/login';
      }
      return false;
    } catch (err) {
      console.error('Refresh failed:', err);
      if (typeof window !== 'undefined') {
        window.location.href = '/login';
      }
      return false;
    } finally {
      isRefreshing = false;
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function fetchWithCredentials(url: string, options: RequestInit = {}): Promise<Response> {
  const csrfToken = getCsrfToken();
  const headers = new Headers(options.headers);

  if (csrfToken && options.method && ['POST', 'PUT', 'DELETE', 'PATCH'].includes(options.method.toUpperCase())) {
    headers.set('X-CSRF-Token', csrfToken);
  }

  const res = await fetch(url, { ...options, headers, credentials: 'include' });

  // 🛡️ CORRECTION CRUCIALE : Ne jamais tenter de refresh sur /auth/login ou /auth/refresh
  const isAuthEndpoint = url.includes('/auth/login') || url.includes('/auth/refresh');
  
  if (res.status === 401 && !isAuthEndpoint) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      const newCsrfToken = getCsrfToken();
      const retryHeaders = new Headers(options.headers);
      if (newCsrfToken && options.method && ['POST', 'PUT', 'DELETE', 'PATCH'].includes(options.method.toUpperCase())) {
        retryHeaders.set('X-CSRF-Token', newCsrfToken);
      }
      return fetch(url, { ...options, headers: retryHeaders, credentials: 'include' });
    }
  }

  return res;
}

export async function login(email: string, password: string) {
  const res = await fetchWithCredentials(`${API_BASE}/ops/auth/login`, {
    method: 'POST', 
    headers: { 'Content-Type': 'application/json' }, 
    body: JSON.stringify({ email, password }),
  });
  
  // On retourne la réponse telle quelle. Le composant de login gérera le 401 (mauvais mot de passe)
  // sans déclencher de boucle de refresh.
  return res;
}

export async function logout() {
  await fetchWithCredentials(`${API_BASE}/ops/auth/logout`, { method: 'POST' });
}

export async function fetchSignups() {
  const res = await fetchWithCredentials(`${API_BASE}/ops/signups`);
  if (!res.ok) throw new Error('Failed to fetch signups');
  return res.json();
}

export async function fetchPendingRecoveries() {
  const res = await fetchWithCredentials(`${API_BASE}/ops/recovery/pending`);
  if (!res.ok) throw new Error('Failed to fetch recoveries');
  return res.json();
}

export async function approveRecovery(recoveryId: string) {
  const res = await fetchWithCredentials(`${API_BASE}/ops/recovery/${recoveryId}/approve`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to approve recovery');
  return res.json();
}
