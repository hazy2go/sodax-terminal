/** Browser-side transport: everything goes through the same-origin proxy. */

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: unknown,
  ) {
    super(apiMessage(body) ?? `SODAX API error ${status}`);
    this.name = 'ApiError';
  }
}

function apiMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return typeof body === 'string' && body ? body.slice(0, 200) : undefined;
  const o = body as Record<string, unknown>;
  const detail = o.detail as Record<string, unknown> | undefined;
  const m = o.message ?? detail?.message ?? o.error;
  if (Array.isArray(m)) return m.join('; ');
  return typeof m === 'string' ? m : undefined;
}

export async function api<T>(
  path: string,
  init?: { method?: 'GET' | 'POST'; body?: unknown; search?: Record<string, string | number | boolean | undefined>; signal?: AbortSignal },
): Promise<T> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(init?.search ?? {})) if (v !== undefined) params.set(k, String(v));
  const qs = params.size ? `?${params}` : '';
  const res = await fetch(`/api/sodax/${path}${qs}`, {
    method: init?.method ?? 'GET',
    headers: init?.body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: init?.signal,
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* text */
  }
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

/** Retries 429/5xx with backoff. Only for idempotent calls (submit-tx is idempotent on txHash). */
export async function apiRetry<T>(path: string, init: Parameters<typeof api>[1], attempts = 5): Promise<T> {
  let delay = 1000;
  for (let i = 0; ; i++) {
    try {
      return await api<T>(path, init);
    } catch (e) {
      const retryable = e instanceof ApiError ? e.status === 429 || e.status >= 500 : true;
      if (!retryable || i >= attempts - 1) throw e;
      await new Promise(r => setTimeout(r, delay));
      delay = Math.min(delay * 2, 8000);
    }
  }
}

/** `{ success, data }` envelopes (submit-tx/status) and `{ data }` lists unwrap to the row. */
export function unwrap<T>(raw: unknown): T {
  if (raw && typeof raw === 'object' && 'data' in (raw as object) && !Array.isArray(raw)) {
    const d = (raw as { data: unknown }).data;
    if (d && typeof d === 'object') return d as T;
  }
  return raw as T;
}
