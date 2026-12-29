import assert from "node:assert/strict";
import { mock, test, type TestContext } from "node:test";
import { createInterval, createTimeout } from "./timer.ts";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- createTimeout Tests ---

test("createTimeout() - executes callback after delay (number)", async () => {
  const startedAt = Date.now();
  const spyCallback = mock.fn(() => {
    // Check if it ran approximately after 100ms (allow 20ms buffer)
    assert.ok(Math.abs(Date.now() - startedAt - 100) < 20);
  });

  const timer = createTimeout(spyCallback, 100);
  assert.equal(timer.state(), "waiting");
  assert.equal(spyCallback.mock.callCount(), 0);

  await sleep(150);

  assert.equal(timer.state(), "completed");
  assert.equal(spyCallback.mock.callCount(), 1);
});

test("createTimeout() - executes callback after delay (Date)", async () => {
  const startedAt = Date.now();
  const spyCallback = mock.fn(() => {
    assert.ok(Math.abs(Date.now() - startedAt - 100) < 20);
  });

  const timer = createTimeout(spyCallback, new Date(Date.now() + 100));
  assert.equal(timer.state(), "waiting");
  assert.equal(spyCallback.mock.callCount(), 0);

  await sleep(150);

  assert.equal(timer.state(), "completed");
  assert.equal(spyCallback.mock.callCount(), 1);
});

test("createTimeout() - can be paused and restarted", async () => {
  const spyCallback = mock.fn(() => {});
  // Start with 100ms delay, but pause immediately
  const timer = createTimeout(spyCallback, 100).pause();
  assert.equal(timer.state(), "paused");

  // Wait longer than the delay
  await sleep(150);
  assert.equal(spyCallback.mock.callCount(), 0);

  // Restart
  timer.resume();
  assert.equal(timer.state(), "waiting");

  // Wait for the remaining time
  await sleep(150);

  assert.equal(timer.state(), "completed");
  assert.equal(spyCallback.mock.callCount(), 1);
});

test("createTimeout() - can be cleared", async () => {
  const spyCallback = mock.fn(() => {});
  const timer = createTimeout(spyCallback, 100);

  // Clear immediately
  timer.clear();
  assert.equal(timer.state(), "completed");

  // Wait longer than the delay
  await sleep(150);

  // Should never be called
  assert.equal(spyCallback.mock.callCount(), 0);
});

// --- createInterval Tests ---

test("createInterval() - executes callback repeatedly", async (t) => {
  const spyCallback = mock.fn(() => {});
  // Run every 50ms
  const timer = createInterval(spyCallback, 50);
  t.after(() => timer.clear());

  // Wait 225ms (approx 4 calls: 50, 100, 150, 200)
  await sleep(225);

  timer.clear();

  // Check call count (expecting at least 4)
  const calls = spyCallback.mock.callCount();
  assert.ok(calls >= 4, `Expected >= 4 calls, got ${calls}`);
  assert.equal(timer.state(), "completed");
});

test("createInterval() - executes with initial delay", async (t) => {
  const spyCallback = mock.fn(() => {});
  // Delay 100ms, then run every 50ms
  const timer = createInterval(spyCallback, 50, 100);
  t.after(() => timer.clear());

  // Wait 80ms (still in delay)
  await sleep(80);
  assert.equal(spyCallback.mock.callCount(), 0);

  // Wait another 80ms (total 160ms -> delay passed, 1st interval passed)
  await sleep(80);

  const calls = spyCallback.mock.callCount();
  assert.ok(calls >= 1, `Expected >= 1 calls, got ${calls}`);

  timer.clear();
});

test("createInterval() - can be paused and restarted", async (t) => {
  const spyCallback = mock.fn(() => {});
  const timer = createInterval(spyCallback, 50);
  t.after(() => timer.clear());

  // Allow 2 calls (~100ms)
  await sleep(120);
  const callsBeforePause = spyCallback.mock.callCount();
  assert.ok(callsBeforePause >= 2);

  // Pause
  timer.pause();
  assert.equal(timer.state(), "paused");

  // Wait 200ms (should be no new calls)
  await sleep(200);
  assert.equal(spyCallback.mock.callCount(), callsBeforePause);

  // Restart
  timer.resume();

  // Wait another 100ms (expect more calls)
  await sleep(120);

  const callsAfterRestart = spyCallback.mock.callCount();
  assert.ok(callsAfterRestart > callsBeforePause);

  timer.clear();
});

test("createInterval() - can be cleared", async (t) => {
  const spyCallback = mock.fn(() => {});
  const timer = createInterval(spyCallback, 50);
  t.after(() => timer.clear());

  // Wait for 1 call
  await sleep(60);
  assert.equal(spyCallback.mock.callCount(), 1);

  // Clear
  timer.clear();
  assert.equal(timer.state(), "completed");

  // Wait long enough for next interval
  await sleep(100);

  // Should still be 1 call
  assert.equal(spyCallback.mock.callCount(), 1);
});

// --- Regression Tests (mocked clock) ---

const MAX_WAIT = 60_000;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

for (const days of [30, 60]) {
  test(`createTimeout() - waits ${days} days without overflowing setTimeout`, (t) => {
    const clock = mockClock(t);
    const spyCallback = mock.fn(() => {});
    const timer = createTimeout(spyCallback, days * DAY);
    t.after(() => timer.clear());

    assert.equal(clock.lastDelay(), MAX_WAIT);
    clock.runUntil(() => spyCallback.mock.callCount() === 1);

    assert.equal(clock.elapsed(), days * DAY);
    assert.equal(timer.state(), "completed");
  });

  test(`createInterval() - waits ${days} days without overflowing setTimeout`, (t) => {
    const clock = mockClock(t);
    const spyCallback = mock.fn(() => {});
    const timer = createInterval(spyCallback, days * DAY);
    t.after(() => timer.clear());

    assert.equal(clock.lastDelay(), MAX_WAIT);
    clock.runUntil(() => spyCallback.mock.callCount() === 1);
    assert.equal(clock.elapsed(), days * DAY);

    clock.runUntil(() => spyCallback.mock.callCount() === 2);
    assert.equal(clock.elapsed(), 2 * days * DAY);
  });
}

test("createTimeout() - resume() while waiting does not run callback twice", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createTimeout(spyCallback, 50);
  t.after(() => timer.clear());

  timer.resume().resume();
  clock.advance(200);

  assert.equal(spyCallback.mock.callCount(), 1);
});

test("createTimeout() - clear() after resume() while waiting cancels callback", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createTimeout(spyCallback, 50);
  t.after(() => timer.clear());

  timer.resume();
  timer.clear();
  clock.advance(200);

  assert.equal(spyCallback.mock.callCount(), 0);
});

test("createTimeout() - pause() does not postpone a Date", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createTimeout(spyCallback, new Date(Date.now() + 100));
  t.after(() => timer.clear());

  clock.advance(30);
  timer.pause();
  clock.advance(40);
  timer.resume();

  clock.advance(29);
  assert.equal(spyCallback.mock.callCount(), 0);
  clock.advance(1);
  assert.equal(clock.elapsed(), 100);
  assert.equal(spyCallback.mock.callCount(), 1);
});

test("createTimeout() - runs on resume() when the Date passed while paused", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createTimeout(spyCallback, new Date(Date.now() + 100));
  t.after(() => timer.clear());

  timer.pause();
  clock.advance(200);
  assert.equal(spyCallback.mock.callCount(), 0);
  assert.equal(timer.state(), "paused");

  timer.resume();
  assert.equal(clock.lastDelay(), 0);
  clock.advance(1);
  assert.equal(spyCallback.mock.callCount(), 1);
  assert.equal(timer.state(), "completed");
});

test("createTimeout() - does not run early when the timer fires early", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createTimeout(spyCallback, 50);
  t.after(() => timer.clear());

  // setTimeout can fire while Date.now() is still 1ms before the deadline
  const now = Date.now;
  t.mock.method(Date, "now", () => now() - 1);

  clock.advance(50);
  assert.equal(clock.elapsed(), 49);
  assert.equal(spyCallback.mock.callCount(), 0);
  assert.equal(timer.state(), "waiting");

  clock.advance(1);
  assert.equal(clock.elapsed(), 50);
  assert.equal(spyCallback.mock.callCount(), 1);
  assert.equal(timer.state(), "completed");
});

test("createInterval() - resume() while waiting does not duplicate the interval", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createInterval(spyCallback, 50);
  t.after(() => timer.clear());

  timer.resume().resume();
  clock.advance(200);
  assert.equal(spyCallback.mock.callCount(), 4);

  timer.resume();
  timer.clear();
  clock.advance(200);
  assert.equal(spyCallback.mock.callCount(), 4);
});

test("createInterval() - pause() inside callback keeps the timer paused", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {
    timer.pause();
  });
  const timer = createInterval(spyCallback, 50);
  t.after(() => timer.clear());

  clock.advance(300);
  assert.equal(spyCallback.mock.callCount(), 1);
  assert.equal(timer.state(), "paused");

  // A full interval passes after resuming
  timer.resume();
  clock.advance(49);
  assert.equal(spyCallback.mock.callCount(), 1);
  clock.advance(1);
  assert.equal(spyCallback.mock.callCount(), 2);
});

test("createInterval() - pause() at the end of a slow callback keeps the schedule", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {
    clock.block(120);
    timer.pause();
  });
  const timer = createInterval(spyCallback, 50);
  t.after(() => timer.clear());

  // Runs at 50, returns at 170, so the next slot is 200
  clock.advance(50);
  assert.equal(timer.state(), "paused");

  timer.resume();
  clock.advance(29);
  assert.equal(spyCallback.mock.callCount(), 1);
  clock.advance(1);
  assert.equal(spyCallback.mock.callCount(), 2);
});

test("createInterval() - pause() and resume() inside callback keeps the interval", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {
    timer.pause().resume();
  });
  const timer = createInterval(spyCallback, 50);
  t.after(() => timer.clear());

  clock.advance(200);
  assert.equal(spyCallback.mock.callCount(), 4);
  assert.equal(timer.state(), "waiting");
});

test("createInterval() - clear() inside callback stops the interval", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {
    timer.clear();
  });
  const timer = createInterval(spyCallback, 50);
  t.after(() => timer.clear());

  clock.advance(200);
  assert.equal(spyCallback.mock.callCount(), 1);
  assert.equal(timer.state(), "completed");
});

test("createInterval() - keeps running when the callback throws", (t) => {
  const clock = mockClock(t);
  const errors = catchTimerErrors(t);
  const spyCallback = mock.fn(() => {
    throw new Error("callback failed");
  });
  const timer = createInterval(spyCallback, 50);
  t.after(() => timer.clear());

  clock.advance(150);
  assert.equal(spyCallback.mock.callCount(), 3);
  assert.equal(errors.length, 3);
  assert.equal(timer.state(), "waiting");
});

for (const [method, state] of [
  ["pause", "paused"],
  ["clear", "completed"],
] as const) {
  test(`createInterval() - stays ${state} when the callback throws after ${method}()`, (t) => {
    const clock = mockClock(t);
    const errors = catchTimerErrors(t);
    const spyCallback = mock.fn(() => {
      timer[method]();
      throw new Error("callback failed");
    });
    const timer = createInterval(spyCallback, 50);
    t.after(() => timer.clear());

    clock.advance(200);
    assert.equal(spyCallback.mock.callCount(), 1);
    assert.equal(errors.length, 1);
    assert.equal(timer.state(), state);
  });
}

test("createInterval() - skips runs missed during a slow callback", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {
    clock.block(120);
  });
  const timer = createInterval(spyCallback, 50);
  t.after(() => timer.clear());

  // Runs at 50, returns at 170, so 100 and 150 are skipped
  clock.advance(50);
  clock.advance(29);
  assert.equal(spyCallback.mock.callCount(), 1);
  clock.advance(1);
  assert.equal(spyCallback.mock.callCount(), 2);
});

test("createInterval() - runs once and on time when the timer fires early", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createInterval(spyCallback, 50);
  t.after(() => timer.clear());

  // setTimeout can fire while Date.now() is still 1ms before the schedule
  const now = Date.now;
  t.mock.method(Date, "now", () => now() - 1);

  for (const [runs, time] of [
    [1, 50],
    [2, 100],
  ]) {
    while (clock.elapsed() < time - 1) clock.advance(1);
    assert.equal(spyCallback.mock.callCount(), runs - 1);
    clock.advance(1);
    assert.equal(clock.elapsed(), time);
    assert.equal(spyCallback.mock.callCount(), runs);
  }
});

test("createInterval() - starts immediately from a date in the distant past", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});

  const startedAt = process.hrtime.bigint();
  const timer = createInterval(spyCallback, 1, new Date(Date.now() - 1e10));
  t.after(() => timer.clear());
  const blockedFor = Number(process.hrtime.bigint() - startedAt) / 1e6;

  assert.ok(blockedFor < 1000, `Expected no blocking, got ${blockedFor}ms`);
  assert.equal(clock.lastDelay(), 1);
  clock.advance(3);
  assert.equal(spyCallback.mock.callCount(), 3);
});

test("createTimeout() - does not wait longer when the system clock is set back", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createTimeout(spyCallback, 1000);
  t.after(() => timer.clear());

  clock.advance(20);
  clock.changeSystemTime(-HOUR);
  clock.advance(979);
  assert.equal(spyCallback.mock.callCount(), 0);
  clock.advance(1);
  assert.equal(spyCallback.mock.callCount(), 1);
});

test("createTimeout() - runs sooner when the system clock is set forward", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createTimeout(spyCallback, HOUR);
  t.after(() => timer.clear());

  clock.runUntil(() => clock.elapsed() >= HOUR / 6);
  clock.changeSystemTime(HOUR / 2);
  clock.runUntil(() => spyCallback.mock.callCount() === 1);
  assert.equal(clock.elapsed(), HOUR);
});

test("createTimeout() - notices within a minute that a Date passed during sleep", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createTimeout(spyCallback, new Date(Date.now() + 8 * HOUR));
  t.after(() => timer.clear());

  clock.advance(20);
  clock.changeSystemTime(9 * HOUR);
  clock.advance(MAX_WAIT);
  assert.equal(spyCallback.mock.callCount(), 1);
});

test("createInterval() - stays on the hour when the system clock is set forward", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createInterval(spyCallback, HOUR);
  t.after(() => timer.clear());

  clock.runUntil(() => clock.elapsed() >= HOUR / 6);
  clock.changeSystemTime(HOUR / 2);
  for (const count of [1, 2]) {
    clock.runUntil(() => spyCallback.mock.callCount() === count);
    assert.equal(clock.elapsed(), count * HOUR);
  }
});

test("createInterval() - moves to the nearest hour when the system clock is set back", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createInterval(spyCallback, HOUR);
  t.after(() => timer.clear());

  // 01:20 -> 22:20 on the previous day
  clock.runUntil(() => clock.elapsed() >= HOUR + HOUR / 3);
  assert.equal(spyCallback.mock.callCount(), 1);
  clock.changeSystemTime(-3 * HOUR);
  clock.runUntil(() => spyCallback.mock.callCount() === 2);
  assert.equal(clock.elapsed(), -HOUR);
  clock.runUntil(() => spyCallback.mock.callCount() === 3);
  assert.equal(clock.elapsed(), 0);
});

test("createInterval() - does not run before a Date when the system clock is set back", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createInterval(spyCallback, 50, new Date(Date.now() + 1000));
  t.after(() => timer.clear());

  clock.advance(20);
  clock.changeSystemTime(-3000);
  clock.advance(3979);
  assert.equal(spyCallback.mock.callCount(), 0);
  clock.advance(1);
  assert.equal(spyCallback.mock.callCount(), 1);
});

test("createTimeout() - follows the system clock for a Date", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {});
  const timer = createTimeout(spyCallback, new Date(Date.now() + 1000));
  t.after(() => timer.clear());

  clock.advance(20);
  clock.changeSystemTime(-3000);
  clock.advance(3979);
  assert.equal(spyCallback.mock.callCount(), 0);
  clock.advance(1);
  assert.equal(spyCallback.mock.callCount(), 1);
});

test("createInterval() - throws when the interval is NaN", () => {
  assert.throws(() => createInterval(() => {}, NaN), RangeError);
});

test("createInterval() - treats a negative interval as 0", (t) => {
  const clock = mockClock(t);
  const spyCallback = mock.fn(() => {
    if (spyCallback.mock.callCount() === 2) timer.clear();
  });
  const timer = createInterval(spyCallback, -50);
  t.after(() => timer.clear());

  assert.equal(clock.lastDelay(), 0);
  clock.advance(10);
  assert.equal(spyCallback.mock.callCount(), 3);
});

for (const [name, delay] of [
  ["NaN", NaN],
  ["an invalid Date", new Date(NaN)],
] as const) {
  test(`createTimeout() - treats ${name} as no delay`, (t) => {
    const clock = mockClock(t);
    const spyCallback = mock.fn(() => {});
    const timer = createTimeout(spyCallback, delay as number);
    t.after(() => timer.clear());

    assert.equal(clock.lastDelay(), 0);
    clock.advance(10);
    assert.equal(spyCallback.mock.callCount(), 1);
  });

  test(`createInterval() - treats ${name} as no delay`, (t) => {
    const clock = mockClock(t);
    const spyCallback = mock.fn(() => {});
    const timer = createInterval(spyCallback, 50, delay as number);
    t.after(() => timer.clear());

    clock.advance(49);
    assert.equal(spyCallback.mock.callCount(), 0);
    clock.advance(151);
    assert.equal(spyCallback.mock.callCount(), 4);
  });
}

function mockClock(t: TestContext) {
  const startedAt = 1_800_000_000_000;
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: startedAt });
  t.mock.method(performance, "now", () => Date.now() - startedAt);
  let lastDelay = NaN;
  const setTimeout = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (cb: () => void, ms: number) => {
    lastDelay = ms;
    return setTimeout(cb, ms);
  });

  return {
    lastDelay: () => lastDelay,
    elapsed: () => Date.now() - startedAt,
    // tick() moves Date to its end before running timers, so step 1ms at a time
    advance(ms: number) {
      for (let i = 0; i < ms; i++) t.mock.timers.tick(1);
    },
    // Changes the system clock only, as a user or NTP would
    changeSystemTime(ms: number) {
      const now = Date.now;
      t.mock.method(performance, "now", () => now() - startedAt);
      t.mock.method(Date, "now", () => now() + ms);
    },
    // Moves the clock forward while a callback is running
    block(ms: number) {
      t.mock.timers.setTime(Date.now() + ms);
    },
    runUntil(done: () => boolean) {
      for (let i = 0; i < 200_000 && !done(); i++) t.mock.timers.tick(lastDelay);
      assert.ok(done(), "Expected the timer to run within 200,000 wakeups");
    },
  };
}

// Collects errors thrown out of timers, which would otherwise be uncaught exceptions
function catchTimerErrors(t: TestContext) {
  const errors: unknown[] = [];
  const setTimeout = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (cb: () => void, ms: number) =>
    setTimeout(() => {
      try {
        cb();
      } catch (e) {
        errors.push(e);
      }
    }, ms),
  );
  return errors;
}
