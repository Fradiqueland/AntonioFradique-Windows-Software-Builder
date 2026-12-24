'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { launchInstaller, consumeMacRestart, cleanupUpdates } = require('../src/builder/update-launcher');

const version = '2.6.13';
async function fixture(t, platform = 'win32') {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wsmb-update-'));
  const user = await fs.mkdtemp(path.join(os.tmpdir(), 'wsmb-profile-'));
  t.after(async () => {
    for (const dir of [tmp, user]) await fs.rm(dir, { recursive: true, force: true });
  });
  const suffix = platform === 'win32' ? 'windows-x64-setup.exe' : 'mac-universal.pkg';
  const file = path.join(tmp, 'Windows-Mac-Software-Builder-' + version + '-' + suffix);
  await fs.writeFile(file, 'fixture');
  const app = { isPackaged: true, getPath(name) { assert.equal(name, 'userData'); return user; } };
  const launches = [];
  const options = {
    version, platform, app,
    shell: { openPath: async location => { launches.push(location); return ''; } },
    spawnProcess(command, args, settings) {
      const process = new EventEmitter();
      const call = { command, args, settings, unref: false };
      launches.push(call);
      process.unref = () => { call.unref = true; };
      queueMicrotask(() => process.emit('spawn'));
      return process;
    }
  };
  return { file, tmp, user, app, options, launches };
}

test('NSIS update uses the existing installation and detaches only on successful spawn', async t => {
  const { file, tmp, app, options, launches, user } = await fixture(t);
  assert.equal(await launchInstaller(file, options), undefined);
  assert.deepEqual(launches, [{
    command: file, args: ['/S', '--updated', '--force-run'], unref: true,
    settings: { cwd: tmp, detached: true, shell: false, stdio: 'ignore', windowsHide: true }
  }]);
  await cleanupUpdates(app, '2.6.9');
  assert.equal(await fs.readFile(file, 'utf8'), 'fixture');
  await cleanupUpdates(app, version);
  await assert.rejects(fs.stat(tmp), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(user), []);
});

test('A setup-only component update respects the choice to leave the editor closed', async t => {
  const win = await fixture(t);
  await launchInstaller(win.file, { ...win.options, reopen: false });
  assert.deepEqual(win.launches[0].args, ['/S', '--updated']);
  const mac = await fixture(t, 'darwin');
  await launchInstaller(mac.file, { ...mac.options, reopen: false });
  assert.deepEqual(mac.launches, [mac.file]);
  assert.equal(await consumeMacRestart(mac.app, version), false);
});

test('Wrong package, version, path or unpackaged process cannot start an installer', async t => {
  const { file, user, options, launches } = await fixture(t);
  for (const override of [{ platform: 'linux' }, { platform: 'darwin' }, { version: '2.6.12' },
    { version: '../bad' }, { app: { isPackaged: false } }]) {
    await assert.rejects(launchInstaller(file, { ...options, ...override }));
  }
  const other = path.join(user, path.basename(file));
  await fs.copyFile(file, other);
  await assert.rejects(launchInstaller(other, options));
  assert.deepEqual(launches, []);
});

test('A blocked NSIS launch propagates to the UI without marking the update applied', async t => {
  const { file, options, user } = await fixture(t);
  options.spawnProcess = () => {
    const child = new EventEmitter();
    queueMicrotask(() => child.emit('error', Error('blocked')));
    return child;
  };
  await assert.rejects(launchInstaller(file, options), /blocked/);
  assert.deepEqual(await fs.readdir(user), []);
});

test('macOS uses the system installer and reopens only the matching version once', async t => {
  const { file, app, options, launches } = await fixture(t, 'darwin');
  await launchInstaller(file, options);
  assert.deepEqual(launches, [file]);
  assert.equal(await consumeMacRestart(app, '2.6.12'), false);
  await cleanupUpdates(app, version);
  assert.equal(await consumeMacRestart(app, version), true);
  assert.equal(await consumeMacRestart(app, version), false);
});

test('A failed macOS launch does not queue a restart', async t => {
  const { file, options, user } = await fixture(t, 'darwin');
  options.shell.openPath = async () => 'could not open';
  await assert.rejects(launchInstaller(file, options), /macOS/);
  assert.deepEqual(await fs.readdir(user), []);
});

test('Cancelled updates expire and cleanup leaves unrelated files intact', async t => {
  const { file, tmp, app, options, user } = await fixture(t, 'darwin');
  await launchInstaller(file, options);
  const unrelated = path.join(tmp, 'keep');
  await fs.writeFile(unrelated, 'unrelated');
  const old = new Date(Date.now() - 25 * 3600000);
  for (const name of await fs.readdir(user)) await fs.utimes(path.join(user, name), old, old);
  assert.equal(await consumeMacRestart(app, version), false);
  await cleanupUpdates(app, '2.6.12');
  assert.equal(await fs.readFile(unrelated, 'utf8'), 'unrelated');
  await assert.rejects(fs.stat(file), { code: 'ENOENT' });
});

test('Cleanup never deletes a replaced installer or untracked file', async t => {
  const { file, app, options } = await fixture(t);
  await cleanupUpdates(app, version);
  await launchInstaller(file, options);
  await fs.writeFile(file, 'new contents');
  await cleanupUpdates(app, '2.7.0');
  assert.equal(await fs.readFile(file, 'utf8'), 'new contents');
});
