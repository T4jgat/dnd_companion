export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

const BASE_URL = '/api';

export async function apiRequest<T = unknown>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (typeof document !== 'undefined' && !['GET', 'HEAD'].includes((options.method || 'GET').toUpperCase())) {
    const csrfToken = document.cookie
      .split('; ')
      .find((entry) => entry.startsWith('csrf_token='))
      ?.split('=')[1];
    if (csrfToken) headers['x-csrf-token'] = decodeURIComponent(csrfToken);
  }

  const res = await fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new ApiError(data.code || 'API_ERROR', data.message || `Ошибка запроса (${res.status})`, res.status);
  }

  return data as T;
}
