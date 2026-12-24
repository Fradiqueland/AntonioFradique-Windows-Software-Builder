'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const versionPattern = /^\d{1,8}\.\d{1,8}\.\d{1,8}$/;
const receiptPattern = /^\.(wsmb-update-[a-zA-Z0-9]{6})-(win32|darwin)-(\d{1,8}\.\d{1,8}\.\d{1,8})\.receipt$/;
const restartPattern = /^\.wsmb-restart-(\d{1,8}\.\d{1,8}\.\d{1,8})$/;
const hour = 3600000;

function installerName(platform, version) {
  const suffix = platform === 'win32' ? 'windows-x64-setup.exe' : 'mac-universal.pkg';
  return 'Windows-Mac-Software-Builder-' + version + '-' + suffix;
}

// Only the matching postinstall process should reopen the editor. Cancelling
// Apple's Installer must not turn a future unrelated install into a restart.
async function consumeMacRestart(app, version) {
  if (!app.isPackaged || !versionPattern.test(version)) return false;
  const marker = path.join(app.getPath('userData'), '.wsmb-restart-' + version);
  try {
    const stat = await fs.lstat(marker);
    await fs.unlink(marker);
    const age = Date.now() - stat.mtimeMs;
    return stat.isFile() && age >= 0 && age < hour;
  } catch { return false; }
}

function identity(stat) {
  return [stat.dev, stat.ino, stat.size, stat.birthtimeMs].join(':');
}

// 'file' is provided by updates.install only after it verifies the complete
// payload. Never accept a command, installer path or arguments via the renderer.
async function launchInstaller(file, { app, shell, version, reopen = true, platform = process.platform, spawnProcess = spawn }) {
  const folder = path.dirname(file);
  const key = path.basename(folder);
  if (!app.isPackaged || !['win32', 'darwin'].includes(platform) || !versionPattern.test(version) ||
      !/^wsmb-update-[a-zA-Z0-9]{6}$/.test(key) ||
      file !== path.join(os.tmpdir(), key, installerName(platform, version)) ||
      !(await fs.lstat(folder)).isDirectory()) throw Error('Unexpected Builder installer path');
  const stat = await fs.lstat(file, { bigint: true });
  if (!stat.isFile() || !stat.size) throw Error('Unexpected Builder installer file');
  const user = app.getPath('userData');
  const receipt = path.join(user, '.' + key + '-' + platform + '-' + version + '.receipt');
  const marker = path.join(user, '.wsmb-restart-' + version);
  await fs.mkdir(user, { recursive: true });
  await fs.writeFile(receipt, identity(stat), { flag: 'wx', mode: 0o600 });
  try {
    if (platform === 'darwin') {
      await fs.rm(marker, { force: true });
      if (reopen) await fs.writeFile(marker, '', { flag: 'wx', mode: 0o600 });
      // The system package installer handles user approval and authentication.
      if (await shell.openPath(file)) throw Error('Could not open the macOS installer');
      return;
    }

    // The assisted NSIS template reuses the registered directory and install
    // scope, requests UAC if required, and relaunches only after installation.
    await new Promise((resolve, reject) => {
      const args = ['/S', '--updated'];
      if (reopen) args.push('--force-run');
      const child = spawnProcess(file, args, {
        cwd: folder, detached: true, shell: false, stdio: 'ignore', windowsHide: true
      });
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    });
  } catch (error) {
    await fs.unlink(receipt).catch(() => {});
    if (platform === 'darwin') await fs.unlink(marker).catch(() => {});
    throw error;
  }
}

function hasApplied(current, target) {
  const wanted = target.split('.').map(Number);
  const delta = current.split('.').map((n, i) => Number(n) - wanted[i]);
  return (delta[0] || delta[1] || delta[2]) >= 0;
}

// A receipt is private to this Builder profile. Never sweep the temp directory,
// follow links, recurse, or delete a different file which reused a temp name.
async function cleanupUpdates(app, version, retry = true) {
  if (!app.isPackaged || !versionPattern.test(version)) return;
  const user = app.getPath('userData');
  const names = await fs.readdir(user).catch(() => []);
  let busy = false;
  for (const name of names) {
    const match = receiptPattern.exec(name);
    if (!match && !restartPattern.test(name)) continue;
    const receipt = path.join(user, name);
    try {
      const stat = await fs.lstat(receipt);
      if (!stat.isFile() || stat.size > 256) continue;
      const age = Date.now() - stat.mtimeMs;
      if (!match) {
        if (age >= hour) await fs.unlink(receipt);
        continue;
      }
      const [, key, platform, target] = match;
      if (!hasApplied(version, target) && age < 24 * hour) continue;
      const folder = path.join(os.tmpdir(), key);
      const file = path.join(folder, installerName(platform, target));
      const dir = await fs.lstat(folder).catch(e => { if (e.code !== 'ENOENT') throw e; });
      if (dir?.isDirectory()) {
        const info = await fs.lstat(file, { bigint: true }).catch(e => { if (e.code !== 'ENOENT') throw e; });
        if (info?.isFile() && identity(info) === await fs.readFile(receipt, 'utf8')) {
          await fs.unlink(file);
          await fs.rmdir(folder).catch(() => {});
        }
      }
      await fs.unlink(receipt);
    } catch (error) {
      if (['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) busy = true;
    }
  }
  // Windows may still hold the installer open briefly during --force-run.
  if (busy && retry) setTimeout(() => cleanupUpdates(app, version, false).catch(() => {}), 15000).unref();
}

module.exports = { launchInstaller, consumeMacRestart, cleanupUpdates };
