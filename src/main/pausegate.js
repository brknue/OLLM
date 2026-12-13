'use strict';
// One switch every model call and workflow step passes through: while OLLM is paused, new work
// waits here instead of starting (work already running is frozen by suspending its process).

let paused = false;
let waiters = [];

function wait(signal) {
  if (!paused) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const w = { resolve, reject };
    waiters.push(w);
    if (signal) signal.addEventListener('abort', () => { waiters = waiters.filter((x) => x !== w); reject(new Error('Stopped')); }, { once: true });
  });
}
function pause() { paused = true; }
function resume() { paused = false; const w = waiters; waiters = []; for (const x of w) x.resolve(); }
function isPaused() { return paused; }

module.exports = { wait, pause, resume, isPaused };
