// The history switch (Block 10): off until turned on, kept on this phone.
import { useSyncExternalStore } from "react";
import { account } from "./account";
import { api } from "./api";
import { Reporter } from "./playscore";

const KEY = "ytml.reportPlays";
const listeners = new Set<() => void>();
let on = localStorage.getItem(KEY) === "1";

const reporter = new Reporter({ start: api.playStarted, time: api.playHeard });

export const plays = {
  begin(key: unknown, song: string, pos: number) {
    if (on && navigator.onLine && account.snapshot()?.signed_in) reporter.begin(key, song, pos);
  },
  tick: (pos: number) => reporter.tick(pos),
  end: () => reporter.end(),
};

export function setReportPlays(want: boolean) {
  on = want;
  localStorage.setItem(KEY, want ? "1" : "0");
  if (!want) reporter.end();
  for (const f of listeners) f();
}

export function useReportPlays(): boolean {
  return useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => on);
}
