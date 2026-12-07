// Cloudflare Turnstile: proof that a person, not a script, sent the question. The /ask page gets a
// single-use token from the widget; the Worker checks it here before anything is spent.
export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** True only when Cloudflare confirms the token. No secret, a network error or a bad token all mean no. */
export async function verifyTurnstile(token: string, secret: string | undefined, fetchFn: typeof fetch = fetch): Promise<boolean> {
  if (!secret || !token || token.length > 2048) return false;
  try {
    const res = await fetchFn(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret, response: token }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    return ((await res.json()) as { success?: unknown }).success === true;
  } catch {
    return false;
  }
}
