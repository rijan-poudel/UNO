// Device-local persistence for the lightweight first-run quick-start guide.
const ONBOARDING_DISMISSED_KEY = 'uno.onboarding.dismissed';
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function getOnboardingDismissed(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(ONBOARDING_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function getServerOnboardingDismissed(): boolean {
  return true;
}

export function dismissOnboarding(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ONBOARDING_DISMISSED_KEY, '1');
  } catch {}
  notify();
}

export function subscribeOnboarding(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
