import {
  IMPERSONATION_COOKIE,
  IMPERSONATION_STORAGE_KEY,
  decodeJwtPayload,
  isImpersonationTokenExpired,
  tokenClaimsBlockWrites,
} from "./impersonationPolicy";

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) return decodeURIComponent(trimmed.slice(prefix.length));
  }
  return null;
}

export function peekImpersonationToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(IMPERSONATION_STORAGE_KEY) || readCookie(IMPERSONATION_COOKIE);
  } catch {
    return readCookie(IMPERSONATION_COOKIE);
  }
}

export function clearImpersonationSession(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(IMPERSONATION_STORAGE_KEY);
  } catch {
    // sessionStorage can throw in private-mode fixtures
  }
  document.cookie = `${IMPERSONATION_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

/** A still-valid view-as staff JWT, or null. An expired cookie is cleared. */
export function readActiveImpersonationToken(now = Date.now()): string | null {
  const token = peekImpersonationToken();
  if (!token) return null;
  const payload = decodeJwtPayload(token);
  if (!payload || !tokenClaimsBlockWrites(payload) || isImpersonationTokenExpired(payload, now)) {
    clearImpersonationSession();
    return null;
  }
  return token;
}

export function persistImpersonationSession(token: string, expiresAt: string): void {
  const maxAge = Math.max(1, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000));
  try {
    window.sessionStorage.setItem(IMPERSONATION_STORAGE_KEY, token);
  } catch {
    // The cookie is what middleware and the next full page load read.
  }
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${IMPERSONATION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}
