/**
 * What is known about the sign-up verification email. The verify screen appears as soon as the
 * account exists, possibly before the mail provider has answered.
 */
const CHANGED = 'classsync:verification-delivery';
const key = (email: string) => `classsync.verification-delivery:${email.toLowerCase()}`;

/** `null` clears the record: the provider accepted the message. */
export function recordVerificationDelivery(email: string, value: 'sending' | { failed: string } | null) {
  if (typeof window === 'undefined') return;
  if (value === null) sessionStorage.removeItem(key(email));
  else sessionStorage.setItem(key(email), value === 'sending' ? value : `failed:${value.failed}`);
  window.dispatchEvent(new Event(CHANGED));
}

export const readVerificationDelivery = (email: string) => sessionStorage.getItem(key(email)) ?? '';

export function watchVerificationDelivery(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}
