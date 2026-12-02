const PASSCODE_STORAGE_KEY = "lemon_check_internal_passcode_v1";
const SESSION_UNLOCK_KEY = "lemon_check_internal_unlocked_v1";
const USER_STATE_STORAGE_KEY = "lemon_check_user_state_v1";

async function hashPasscode(code: string): Promise<string> {
  const normalized = code.trim();
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const encoded = new TextEncoder().encode(`lemon-check::${normalized}`);
    const buffer = await crypto.subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(buffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  let hash = 5381;
  const input = `lemon-check::${normalized}`;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 33) ^ input.charCodeAt(i);
  }
  return `fb_${(hash >>> 0).toString(16)}`;
}

export function hasStoredPasscode(): boolean {
  try {
    return Boolean(window.localStorage.getItem(PASSCODE_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function isSessionUnlocked(): boolean {
  try {
    return window.sessionStorage.getItem(SESSION_UNLOCK_KEY) === "1";
  } catch {
    return false;
  }
}

export function markSessionUnlocked(): void {
  try {
    window.sessionStorage.setItem(SESSION_UNLOCK_KEY, "1");
  } catch {
    // Ignore storage quota/restriction errors
  }
}

export function lockSession(): void {
  try {
    window.sessionStorage.removeItem(SESSION_UNLOCK_KEY);
  } catch {
    // Ignore
  }
}

export async function saveNewPasscode(code: string): Promise<void> {
  const hashed = await hashPasscode(code);
  window.localStorage.setItem(PASSCODE_STORAGE_KEY, hashed);
  markSessionUnlocked();
}

export async function verifyPasscode(code: string): Promise<boolean> {
  try {
    const stored = window.localStorage.getItem(PASSCODE_STORAGE_KEY);
    if (!stored) return false;
    const candidate = await hashPasscode(code);
    if (candidate === stored) {
      markSessionUnlocked();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getSavedUserState(): string {
  try {
    return (window.localStorage.getItem(USER_STATE_STORAGE_KEY) || "").toUpperCase();
  } catch {
    return "";
  }
}

export function saveUserState(stateCode: string): void {
  try {
    const normalized = stateCode.trim().toUpperCase();
    if (normalized) {
      window.localStorage.setItem(USER_STATE_STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(USER_STATE_STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
}

export function clearAllBrowserData(options?: { keepPasscode?: boolean }): void {
  try {
    const savedPasscode = options?.keepPasscode
      ? window.localStorage.getItem(PASSCODE_STORAGE_KEY)
      : null;

    window.localStorage.clear();
    window.sessionStorage.clear();

    if (savedPasscode) {
      window.localStorage.setItem(PASSCODE_STORAGE_KEY, savedPasscode);
      window.sessionStorage.setItem(SESSION_UNLOCK_KEY, "1");
    }
  } catch {
    // Ignore storage errors
  }
}
