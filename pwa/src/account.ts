// The Google account signed in on the PC, as the server last described it. Kept in
// localStorage so the app knows (Premium, the library) before the server answers, or
// with no connection.

import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";
import type { Account } from "./types";

const KEY = "ytml.account";

function load(): Account | null {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) ?? "null") as Account | null;
    return a && typeof a.signed_in === "boolean" ? a : null;
  } catch {
    return null;
  }
}

class Store {
  private value: Account | null = load();
  private listeners = new Set<() => void>();
  private asking: Promise<Account | null> | null = null;

  snapshot = (): Account | null => this.value;

  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  };

  set(a: Account) {
    this.value = a;
    // Only what the app needs offline; the error is for now.
    localStorage.setItem(KEY, JSON.stringify({ ...a, error: null }));
    for (const f of this.listeners) f();
  }

  /** Ask the server again (once at a time). Offline: what was known stays. */
  refresh(): Promise<Account | null> {
    if (!this.asking) {
      this.asking = api.account().then(
        (a) => { this.set(a); return a; },
        () => this.value,
      ).finally(() => { this.asking = null; });
    }
    return this.asking;
  }

  async login() {
    this.set(await api.login());
  }

  async logout() {
    this.set(await api.logout());
  }
}

export const account = new Store();

/** The account, refreshed when the app opens; every 2 s while the sign-in window is open on the PC. */
export function useAccount(): Account | null {
  const a = useSyncExternalStore(account.subscribe, account.snapshot);
  const waiting = a?.login === "waiting";
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void account.refresh(), 2000);
    return () => clearInterval(t);
  }, [waiting]);
  return a;
}

let started = false;
/** Once per app start. */
export function refreshOnStart() {
  if (started) return;
  started = true;
  void account.refresh();
}
