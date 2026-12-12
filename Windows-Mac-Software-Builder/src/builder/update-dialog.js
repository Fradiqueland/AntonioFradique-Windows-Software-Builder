'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const updates = require('./updates');

function createChecker({ app, shell, dialog, getWindow, language, current, version, service = updates }) {
  let active;
  let interactive;
  function run(mode = 'startup') {
    if (mode === 'manual') interactive = true;
    if (active) return active;
    active = perform(mode).finally(() => { active = null; interactive = false; });
    return active;
  }
  async function perform(mode) {
    const installing = mode === 'install';
    const window = getWindow();
    const alive = () => window && !window.isDestroyed();
    const locale = String(language() || 'en').split(/[-_]/)[0];
    const strings = require('./update-text.json');
    const [title, ready, during, accept, later, none, waiting, unavailable, failure, instruction] =
      Object.hasOwn(strings, locale) ? strings[locale] : strings.en;
    const show = options => {
      if (!installing && !alive()) return { response: 1 };
      const args = { title, type: 'info', ...options };
      return alive() ? dialog.showMessageBox(window, args) : dialog.showMessageBox(args);
    };
    const list = rows => rows.map(([name, from, to]) =>
      ({ electron: 'Electron', ffmpeg: 'FFmpeg' }[name] || name) + '  ' + from + ' → ' + to).join('\n');
    let result;
    try { result = await service.check({ version, current, platform: process.platform }); }
    catch {
      if (interactive) await show({ message: unavailable });
      return;
    }
    const { offer, pending, partial } = result;
    if (!offer) {
      if (interactive) await show({ message: pending.length ? waiting : partial ? unavailable : none,
        detail: [list(pending), partial && pending.length ? unavailable : ''].filter(Boolean).join('\n') });
      return;
    }
    if (!installing && !alive()) return;
    // The installer and the first launch can run concurrently in separate processes.
    if (!interactive) {
      const file = path.join(app.getPath('userData'), 'notice-' + offer.next);
      try {
        const previous = await fs.stat(file).catch(() => null);
        if (previous && Date.now() - previous.mtimeMs < 60000) return;
        if (previous) await fs.unlink(file);
        await fs.writeFile(file, '', { flag: 'wx' });
      } catch (e) { if (e.code === 'EEXIST') return; }
    }
    const { response } = await show({
      message: installing ? during : ready,
      detail: 'Builder ' + version + ' → ' + offer.next + '  (' + Math.ceil(offer.installer.size / 1048576) + ' MiB)\n' +
        list(offer.changes) + '\n\n' + instruction,
      buttons: [accept, later], defaultId: 0, cancelId: 1
    });
    if (response !== 0) return;
    const progress = n => { if (alive()) window.setProgressBar(n); };
    try {
      progress(2);
      await service.install(offer.installer, file => shell.openPath(file), progress);
    } catch { await show({ type: 'error', message: failure }); }
    finally { progress(-1); }
  }
  return run;
}
module.exports = { createChecker };
