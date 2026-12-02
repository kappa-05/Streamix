const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');

// Kept only as a development fallback. Production builds must set
// EXPO_PUBLIC_API_URL to the independent backend service URL.
export const API_BASE_URL = configuredApiUrl || 'http://localhost:8080';

export function backendUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}
