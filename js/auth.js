import { createAuthClient } from "./vendor/neon-auth.js";

// Route auth through this site's own origin (see rewrite in vercel.json) so the
// session cookie is first-party. Safari/iOS blocks it when set by neon.tech.
export const authClient = createAuthClient(`${window.location.origin}/neon-auth`);

export async function signIn(email, password) {
  return await authClient.signIn.email({ email, password });
}

export async function signUp(name, email, password) {
  return await authClient.signUp.email({ name, email, password });
}

export async function getSession() {
  return await authClient.getSession();
}

export async function getCurrentUser() {
  const result = await getSession();
  return result?.data?.user ?? result?.user ?? null;
}

// Calls made at the same moment share one session request.
let pendingSession = null;
export async function getJWT() {
  pendingSession ||= authClient.getSession().finally(() => { pendingSession = null; });
  const result = await pendingSession;

  return result?.data?.session?.token ?? null;
}

export async function signOut() {
  return await authClient.signOut();
}
