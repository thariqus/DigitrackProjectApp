import { useEffect, useSyncExternalStore } from "react";

// The goal year in use, shared by Yearly Goals, Q1-Q4, Goal Approvals and the sidebar.
// Kept per login for the browser session; until one is picked the server gives the year worked on last.
const listeners = new Set<() => void>();
let memory: Record<string, string> = {};

const key = () => `jh-goal-year:${document.cookie.match(/(?:^|; )user_id=([^;]*)/)?.[1] ?? ""}`;

function read() {
  try {
    return sessionStorage.getItem(key()) ?? memory[key()];
  } catch {
    return memory[key()];
  }
}

export function setGoalYear(year: string) {
  memory = { ...memory, [key()]: year };
  try {
    sessionStorage.setItem(key(), year);
  } catch {
    // Storage is blocked: the year lasts until the page reloads.
  }
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}


export function useGoalYear() {
  return useSyncExternalStore(subscribe, read);
}

// Keeps the year the server answered with, so a default year stays put while working.
export function useKeepGoalYear(loaded?: string) {
  useEffect(() => {
    if (loaded && loaded !== read()) setGoalYear(loaded);
  }, [loaded]);
}
