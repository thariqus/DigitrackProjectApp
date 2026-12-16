import { useSyncExternalStore } from "react";

// The goal year in use, shared by Yearly Goals, Q1-Q4, Goal Approvals and the sidebar.
// A year picked from the Year list stays while moving between these screens; it is kept in
// memory only, so a page refresh goes back to the server's default, the Goal Plan Open Year.
const listeners = new Set<() => void>();
let memory: Record<string, string> = {};

const key = () => `jh-goal-year:${document.cookie.match(/(?:^|; )user_id=([^;]*)/)?.[1] ?? ""}`;

function read() {
  return memory[key()];
}

export function setGoalYear(year: string) {
  memory = { ...memory, [key()]: year };
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export function useGoalYear() {
  return useSyncExternalStore(subscribe, read);
}
