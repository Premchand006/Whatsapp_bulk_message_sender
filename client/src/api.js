import axios from 'axios';

// Empty base URL = same origin. In development Vite proxies /api and /socket.io
// to the backend; in Docker nginx does; in production the backend serves the client.
export const API_URL = import.meta.env.VITE_API_URL || '';

export const api = axios.create({ baseURL: API_URL });

export function errorMessage(error, fallback = 'Something went wrong') {
  return error?.response?.data?.message || error?.response?.data?.error || error?.message || fallback;
}

const PLACEHOLDER_RE = /\{\{\s*([^{}]*?)\s*\}\}/g;
const SUPPORTED = ['name', 'number'];

/** Same rendering rules as the server template engine */
export function renderTemplate(template, data) {
  return (template || '').replace(PLACEHOLDER_RE, (match, key) =>
    SUPPORTED.includes(key) ? String(data?.[key] ?? '').trim() : match
  );
}

export function templateErrors(template) {
  if (!template || !template.trim()) return ['Template cannot be empty'];
  const errors = [];
  for (const m of template.matchAll(PLACEHOLDER_RE)) {
    if (!SUPPORTED.includes(m[1])) errors.push(`Unknown placeholder ${m[0]} - only {{name}} and {{number}} are supported`);
  }
  return errors;
}
