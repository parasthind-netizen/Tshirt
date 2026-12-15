'use server';
import { endSession, redeemAdminLink, registrationHints, requestLoginCode, requestRegistrationCode, signInWithSetupCode, verifyCode } from '@/server/auth';
import { clearSessionCookie, clientIp, run, sessionToken, setSessionCookie, str } from '@/server/session';

export async function sendLoginCode(email: string) {
  return run(async () => requestLoginCode(str(email), await clientIp()));
}
export async function sendRegistrationCode(input: { fullName: string; email: string; teamName: string }) {
  return run(async () => requestRegistrationCode({ fullName: str(input?.fullName), email: str(input?.email), teamName: str(input?.teamName) }, await clientIp()));
}
export async function getRegistrationHints(email: string) {
  return run(async () => registrationHints(str(email), await clientIp()));
}
export async function verifyOtp(email: string, code: string) {
  return run(async () => {
    const session = await verifyCode(str(email), str(code), await clientIp());
    await setSessionCookie(session);
    return { next: session.role === 'ADMIN' ? '/admin' : '/portal' };
  });
}
export async function openAdminLink(token: string) {
  return run(async () => setSessionCookie(await redeemAdminLink(str(token), await clientIp())));
}
export async function setupCodeSignIn(email: string, code: string) {
  return run(async () => setSessionCookie(await signInWithSetupCode(str(email), str(code), await clientIp())));
}
export async function signOut() {
  return run(async () => {
    const token = await sessionToken();
    if (token) await endSession(token);
    await clearSessionCookie();
  });
}
