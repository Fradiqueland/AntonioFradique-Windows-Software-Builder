'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const updates = require('./updates');
const { launchInstaller } = require('./update-launcher');

// Only the main process retains download URLs, proofs and installer paths.
function createChecker({ app, shell, dialog, getWindow, language, current, version,
  service = updates, launch = launchInstaller, installationNotice, canInstall = () => true }) {
  let state = { status: 'idle' };
  let active, manual, offer, transfer, controller, pendingRelease = false;
  const alive = win => win && !win.isDestroyed();
  function publish(value) {
    state = value;
    const win = getWindow();
    if (alive(win) && !win.webContents.isDestroyed()) win.webContents.send('updates:state', state);
    return state;
  }

  async function firstNotice(rows) {
    // Don't nag every time the editor starts about a new upstream library
    // which has yet to ship in a compatible Builder release.
    try {
      const file = path.join(app.getPath('userData'), 'pending-components.json');
      const key = JSON.stringify([version, ...rows]);
      if (await fs.readFile(file, 'utf8').catch(() => '') === key) return false;
      await fs.writeFile(file, key, { mode: 0o600 });
    } catch { /* a read-only profile must still get the notice */ }
    return true;
  }

  async function discover(mode) {
    const installing = mode === 'install';
    const previous = state;
    if (mode !== 'periodic') publish({ status: 'checking', manual });
    let result;
    try {
      result = await service.check({ version, current, platform: process.platform });
    } catch {
      if (!manual && previous.status === 'available') return publish(previous);
      return publish({ status: 'offline', manual });
    }
    const { pending = [], partial } = result;
    offer = result.offer;
    pendingRelease = !offer && pending.length > 0;
    if (!offer) {
      if (pending.length && (manual || installing || await firstNotice(pending))) {
        return publish({ status: 'waiting', manual, pending });
      }
      return publish({ status: pending.length ? 'idle' : partial ? 'offline' : 'current', manual });
    }
    const available = { status: 'available', manual, next: offer.next, changes: offer.changes,
      size: offer.installer.size, pending };
    if (mode === 'periodic' && !manual && previous.status === 'available' && previous.next === offer.next) return state;
    publish(available);
    if (!installing || !offer.changes.length) return state;
    // The setup hook runs in a separate, editor-free session. Only this
    // session can start an update automatically, after showing a cancel UI.
    const strings = require('./update-text.json');
    const locale = String(language() || 'en').toLowerCase().split(/[-_]/)[0];
    const copy = Object.hasOwn(strings, locale) ? strings[locale] : strings.en;
    let notice;
    try {
      notice = await installationNotice({ copy, version, offer, locale, cancel: () => run.cancel() });
      if (!alive(notice)) return state;
      await start(available, notice);
      if (state.status === 'error') await dialog.showMessageBox({ type: 'error', title: copy[0], message: copy[8] });
    } finally {
      if (alive(notice)) notice.destroy();
    }
    return state;
  }

  function run(mode = 'startup') {
    if (transfer || state.status === 'installing') return Promise.resolve(state);
    if (active) {
      if (mode === 'manual') manual = true;
      return active;
    }
    manual = mode === 'manual';
    active = discover(mode).finally(() => { active = null; });
    return active;
  }

  function start(available, notice) {
    const win = notice || getWindow();
    const selected = offer;
    const ctrl = controller = new AbortController();
    const report = fraction => {
      if (ctrl.signal.aborted) return;
      const percent = Math.floor(fraction * 100);
      if (percent === state.percent && state.status === 'downloading') return;
      publish({ status: 'downloading', next: selected.next, percent });
      if (alive(win)) {
        win.setProgressBar(fraction);
        if (notice) notice.setTitle('Builder ' + selected.next + '  ·  ' + percent + '%');
      }
    };
    report(0);
    transfer = (async () => {
      try {
        await service.install(selected.installer, async file => {
          ctrl.signal.throwIfAborted();
          if (!alive(win) || !canInstall()) throw Error('Builder is no longer ready to update');
          publish({ status: 'installing', next: selected.next });
          await launch(file, { app, shell, version: selected.next });
        }, report, undefined, ctrl.signal);
        if (state.status !== 'installing') throw Error('Missing installer handoff');
        if (!notice) app.quit();
      } catch {
        publish(ctrl.signal.aborted ? available : { status: 'error', manual: true });
      } finally {
        if (alive(win)) win.setProgressBar(-1);
        controller = null;
      }
      return state;
    })().finally(() => { transfer = null; });
    return transfer;
  }
  run.getState = () => state;
  run.awaitingRelease = () => pendingRelease;
  run.install = next => {
    if (transfer) return transfer;
    if (active || !offer || state.status !== 'available' || next !== offer.next ||
        !alive(getWindow()) || !canInstall()) return Promise.resolve(state);
    return start(state);
  };
  run.cancel = () => {
    if (state.status === 'downloading') controller?.abort();
    return transfer || Promise.resolve(state);
  };
  return run;
}
module.exports = { createChecker };
