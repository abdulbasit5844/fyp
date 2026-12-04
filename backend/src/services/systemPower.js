const { execFile } = require('child_process');

// Safe shutdown / restart of the vehicle unit (the Pi this backend runs on),
// so it is never switched off by pulling the plug while writing to its disk.
// deploy/power-safety.sh lets this user run exactly these two commands as root.

const ACTIONS = { poweroff: 'poweroff', reboot: 'reboot' };

const run = (args) => new Promise((resolve, reject) => {
  execFile('sudo', ['-n', ...args], { timeout: 10000 }, (err, stdout, stderr) => (
    err ? reject(new Error((stderr || err.message).trim())) : resolve(stdout)
  ));
});

const defaultRunner = {
  // Asks sudo whether the command is allowed, without running it.
  allowed: (action) => run(['-l', '/usr/bin/systemctl', ACTIONS[action]]).then(() => true, () => false),
  exec: (action) => run(['/usr/bin/systemctl', ACTIONS[action]]),
};
let runner = defaultRunner;

// Tests replace the runner so nothing is switched off.
function setRunner(r) { runner = r || defaultRunner; }

function isAction(a) { return Object.prototype.hasOwnProperty.call(ACTIONS, a); }

// Checks first, so the app hears about a missing permission instead of
// "shutting down" while nothing happens; then acts a moment after the reply.
async function request(action, delayMs = 1500) {
  if (!(await runner.allowed(action))) {
    return { ok: false, error: 'The vehicle unit is not set up for this yet: run deploy/power-safety.sh on the Pi once' };
  }
  setTimeout(() => {
    runner.exec(action).catch((e) => console.error(`[power] ${action} failed:`, e.message));
  }, delayMs).unref?.();
  console.log(`[power] ${action} requested`);
  return { ok: true };
}

module.exports = { request, isAction, setRunner };
