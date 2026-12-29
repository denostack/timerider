const MAX_DELAY = 2147483647; // 2 ** 31 - 1
const ACCURACY = 250;

export interface Timer {
  state(): "waiting" | "paused" | "completed";
  pause(): Timer;
  resume(): Timer;
  clear(): void;
}

export function createTimeout(cb: (...args: any[]) => void): Timer;
export function createTimeout(cb: (...args: any[]) => void, ms: number): Timer;
export function createTimeout(cb: (...args: any[]) => void, date: Date): Timer;
export function createTimeout(cb: (...args: any[]) => void, delay?: number | Date): Timer {
  let waitUntil = parseDelay(delay ?? 0);
  let cancel: (() => void) | null = null;
  let pauseRemains: number | null = null;
  let isCompleted = false;

  const timeoutInstance = {} as Timer;
  function pause() {
    if (isCompleted) return timeoutInstance;
    cancel?.();
    pauseRemains = pauseRemains ?? waitUntil - Date.now();
    return timeoutInstance;
  }
  function resume() {
    if (isCompleted) return timeoutInstance;
    if (typeof pauseRemains === "number") {
      // a Date is an absolute deadline, so pausing must not postpone it
      if (!(delay instanceof Date)) waitUntil = Date.now() + pauseRemains;
      pauseRemains = null;
    }
    cancel?.();
    cancel = setAccurateTimeout(() => {
      isCompleted = true;
      cb();
    }, waitUntil);
    return timeoutInstance;
  }
  function clear() {
    cancel?.();
    isCompleted = true;
  }
  function state() {
    if (isCompleted) return "completed";
    if (typeof pauseRemains === "number") return "paused";
    return "waiting";
  }

  timeoutInstance.state = state;
  timeoutInstance.pause = pause;
  timeoutInstance.resume = resume;
  timeoutInstance.clear = clear;

  resume();

  return timeoutInstance;
}

export function createInterval(cb: (...args: any[]) => void): Timer;
export function createInterval(cb: (...args: any[]) => void, interval: number): Timer;
export function createInterval(cb: (...args: any[]) => void, interval: number, delayMs: number): Timer;
export function createInterval(cb: (...args: any[]) => void, interval: number, delayDate: Date): Timer;
export function createInterval(cb: (...args: any[]) => void, interval?: number, delay?: number | Date): Timer {
  if (Number.isNaN(interval)) throw new RangeError("interval must not be NaN");

  let waitUntil = parseInterval(parseDelay(delay ?? 0), interval ?? 0);
  let cancel: (() => void) | null = null;
  let pauseRemains: number | null = null;
  let isCompleted = false;

  const intervalInstance = {} as Timer;
  function pause() {
    if (isCompleted) return intervalInstance;
    if (cancel) {
      cancel();
    } else {
      // called inside the callback, which may have run past the next schedule
      waitUntil = parseInterval(waitUntil, interval || 0);
    }
    pauseRemains = pauseRemains ?? waitUntil - Date.now();
    return intervalInstance;
  }
  function resume() {
    if (isCompleted) return intervalInstance;
    if (typeof pauseRemains === "number") {
      waitUntil = Date.now() + pauseRemains;
      pauseRemains = null;
    }
    cancel?.();
    cancel = setAccurateTimeout(() => {
      cancel = null;
      try {
        cb();
      } finally {
        if (pauseRemains === null) {
          // skip the runs missed while the callback was running
          waitUntil = parseInterval(waitUntil, interval || 0);
          resume();
        }
      }
    }, waitUntil);
    return intervalInstance;
  }
  function clear() {
    cancel?.();
    isCompleted = true;
  }
  function state() {
    if (isCompleted) return "completed";
    if (typeof pauseRemains === "number") return "paused";
    return "waiting";
  }

  intervalInstance.pause = pause;
  intervalInstance.resume = resume;
  intervalInstance.clear = clear;
  intervalInstance.state = state;

  resume();

  return intervalInstance;
}

function parseDelay(delay: number | Date): number {
  const time = delay instanceof Date ? delay.getTime() : Date.now() + delay;
  return Number.isNaN(time) ? Date.now() : time;
}

function parseInterval(from: number, interval: number) {
  if (interval <= 0) {
    return from;
  }
  const now = Date.now();
  if (now < from) {
    return from;
  }
  return from + (Math.floor((now - from) / interval) + 1) * interval;
}

function setAccurateTimeout(cb: () => void, until: number): () => void {
  let timer: ReturnType<typeof setTimeout>;
  function wait() {
    const remains = Math.max(0, until - Date.now());
    timer = setTimeout(
      () => {
        // setTimeout can fire about 1ms early, so check the clock again
        if (Date.now() < until) wait();
        else cb();
      },
      // approach a distant time in halves to correct the drift
      remains <= ACCURACY ? remains : Math.min(Math.floor(remains / 2), MAX_DELAY),
    );
  }
  wait();
  return () => clearTimeout(timer);
}
