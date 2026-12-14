import { auth } from './firebase';
import { reportSecurityIncident } from './securityGuard';

/**
 * Authenticated fetch wrapper for internal /api/* endpoints.
 * Automatically attaches the signed-in user's Firebase ID token as a Bearer header
 * and triggers security warnings if the server flags an intrusion or auth violation.
 */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'SLP-Billing-Client');

  try {
    const currentUser = auth.currentUser;
    if (currentUser) {
      const idToken = await currentUser.getIdToken();
      if (idToken) {
        headers.set('Authorization', `Bearer ${idToken}`);
      }
    }
  } catch {
    // Allow graceful fallback if token refresh fails offline
  }

  let response = await fetch(input, {
    ...init,
    headers,
  });

  // If the cached ID token just expired, force-refresh once and retry seamlessly
  if (response.status === 401 && auth.currentUser) {
    try {
      const freshToken = await auth.currentUser.getIdToken(true);
      if (freshToken) {
        const retryHeaders = new Headers(headers);
        retryHeaders.set('Authorization', `Bearer ${freshToken}`);
        response = await fetch(input, {
          ...init,
          headers: retryHeaders,
        });
      }
    } catch {
      // Keep original 401 response
    }
  }

  if (response.status === 403 || response.status === 429) {
    try {
      const cloned = response.clone();
      const body = (await cloned.json()) as { securityWarning?: boolean; error?: string };
      if (body?.securityWarning) {
        reportSecurityIncident(
          response.status === 429 ? 'rate_limit_abuse' : 'injection_attempt',
          body.error,
          { sendToServer: false }
        );
      }
    } catch {
      // ignore non-JSON body
    }
  } else if (response.status === 401) {
    reportSecurityIncident(
      'unauthorized_api',
      'Session authentication required for protected endpoint.',
      { sendToServer: false }
    );
  }

  return response;
}
