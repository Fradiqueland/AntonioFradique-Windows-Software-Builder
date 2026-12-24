'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pipeline } = require('node:stream/promises');
const { createHash } = require('node:crypto');

const repo = 'Fradiqueland/AntonioFradique-Windows-Software-Builder';
const endpoint = 'https://api.github.com/repos/' + repo + '/releases?per_page=10';
const downloadBase = 'https://github.com/' + repo + '/releases/download/v';
const origins = new Set(['https://github.com', 'https://release-assets.githubusercontent.com', 'https://objects.githubusercontent.com']);
const valid = v => typeof v === 'string' && /^(?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){2}$/.test(v);
function compare(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
function validAsset(asset, version, name) {
  return asset?.name === name && asset.browser_download_url === downloadBase + version + '/' + name &&
    asset.state === 'uploaded' && Number.isSafeInteger(asset.size) && asset.size > 0 && asset.size < 2147483648 &&
    typeof asset.digest === 'string' && /^sha256:[a-f0-9]{64}$/.test(asset.digest);
}
function candidate(release, version, current, platform) {
  const target = platform === 'win32' ? 'Windows' : platform === 'darwin' ? 'macOS' : null;
  const next = typeof release?.tag_name === 'string' ? release.tag_name.slice(1) : null;
  if (!target || release?.draft !== false || !valid(next) || !valid(version) || release.tag_name !== 'v' + next ||
      compare(next, version) <= 0 || !Array.isArray(release.assets)) return;
  const marker = /<!-- WSMB-components-v1 (\{[^\n]{1,2048}\}) -->/.exec(release.body);
  if (!marker) return;
  let components;
  try { components = JSON.parse(marker[1]); } catch { return; }
  const changes = [];
  for (const [name, installed] of Object.entries(current)) {
    if (!valid(installed) || !valid(components[name]) || compare(components[name], installed) < 0) return;
    if (components[name] !== installed) changes.push([name, installed, components[name]]);
  }
  // An application fix is installable even when the runtime versions did not change.
  const suffix = platform === 'win32' ? 'windows-x64-setup.exe' : 'mac-universal.pkg';
  function asset(name) {
    const matches = release.assets.filter(a => a?.name === name);
    if (matches.length === 1 && validAsset(matches[0], next, name)) return matches[0];
  }
  const installer = asset('Windows-Mac-Software-Builder-' + next + '-' + suffix);
  const proof = asset(target + '-build-proof.json');
  const startup = asset(target + '-build-builder-startup.json');
  if (installer && proof && startup && proof.size <= 262144 && startup.size <= 262144) {
    return { next, changes, installer, proof, startup, target };
  }
}

async function assetResponse(asset, signal, request) {
  let link = new URL(asset.browser_download_url);
  for (let i = 0; i < 4; i++) {
    signal.throwIfAborted();
    if (!origins.has(link.origin) || link.username || link.password) break;
    const r = await request(link.href, { signal, redirect: 'manual' });
    if (r.status === 200) return r;
    await r.body?.cancel();
    if (![301, 302, 303, 307, 308].includes(r.status) || !r.headers.get('location')) break;
    link = new URL(r.headers.get('location'), link);
  }
  throw Error('Asset unavailable');
}
async function *verifiedBytes(asset, response, progress) {
  const hash = createHash('sha256');
  let size = 0;
  let lastPercent = -1;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > asset.size) throw Error('Oversize asset');
    hash.update(chunk);
    // Keep progress IPC bounded on large downloads. Reserve 100% until the
    // whole stream and checksum have been verified and written to disk.
    const percent = Math.floor(size * 100 / asset.size);
    if (percent > lastPercent && percent < 100) {
      progress?.(percent / 100);
      lastPercent = percent;
    }
    yield chunk;
  }
  if (size !== asset.size || 'sha256:' + hash.digest('hex') !== asset.digest) throw Error('Integrity check failed');
}
async function metadata(url, signal, request, limit) {
  const r = await request(url, { signal, redirect: 'error', headers: { 'Cache-Control': 'no-cache' } });
  if (!r.ok) {
    await r.body?.cancel();
    throw Error('Metadata unavailable');
  }
  let bytes = 0;
  const chunks = [];
  for await (const chunk of r.body) {
    if ((bytes += chunk.length) > limit) throw Error('Metadata too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// Upstream metadata is advisory. Never install registry packages into a running
// Electron bundle, or use these responses to choose a download URL.
async function upstream(name, signal, request) {
  if (name === 'ffmpeg') {
    const page = await metadata('https://ffmpeg.org/download.html', signal, request, 512 * 1024);
    const versions = Array.from(page.matchAll(/ffmpeg-(\d+\.\d+(?:\.\d+)?)\.tar\.xz\b/g),
      ([, v]) => v.split('.').length === 2 ? v + '.0' : v);
    return versions.filter(valid).sort(compare).at(-1);
  }
  const url = 'https://registry.npmjs.org/' + encodeURIComponent(name) + '/latest';
  return JSON.parse(await metadata(url, signal, request, 512 * 1024)).version;
}

async function assetJson(asset, signal, request) {
  const chunks = [];
  for await (const chunk of verifiedBytes(asset, await assetResponse(asset, signal, request))) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function verifyOffer(offer, platform, signal, request) {
  const [proof, report] = await Promise.all([offer.proof, offer.startup].map(a => assetJson(a, signal, request)));
  function matches(file, name) {
    const found = proof.files.filter(f => f.name === name);
    return found.length === 1 && found[0].size === file.size && 'sha256:' + found[0].sha256 === file.digest;
  }
  if (proof.schemaVersion !== 1 || proof.repository !== repo || proof.version !== offer.next ||
      proof.platform !== offer.target || !Array.isArray(proof.files) ||
      !matches(offer.installer, offer.installer.name) || !matches(offer.startup, 'build-builder-startup.json')) throw Error('Invalid build proof');
  if (report.status !== 'passed' || report.platform !== platform || (report.appVersion || report.version) !== offer.next ||
      !Array.isArray(report.checks) || !report.checks.length || report.installer?.name !== offer.installer.name ||
      'sha256:' + report.installer.sha256 !== offer.installer.digest) throw Error('Invalid startup report');
}

async function check({ version, current, platform, request = fetch }) {
  const signal = AbortSignal.timeout(12000);
  const registrySignal = AbortSignal.timeout(5000);
  const registry = Promise.allSettled(Object.entries(current).map(async ([name, installed]) => {
    const latest = await upstream(name, registrySignal, request);
    if (!valid(latest) || !valid(installed)) throw Error('Invalid component version');
    return [name, installed, latest];
  }));
  const releases = JSON.parse(await metadata(endpoint, signal, request, 8 * 1024 * 1024));
  if (!Array.isArray(releases)) throw Error('Invalid feed');
  const offer = releases.map(r => candidate(r, version, current, platform)).filter(Boolean)
    .sort((a, b) => compare(b.next, a.next))[0];
  if (offer) await verifyOffer(offer, platform, signal, request);
  const results = await registry;
  const bundled = new Map(offer?.changes.map(([name, , to]) => [name, to]));
  const pending = results.filter(r => r.status === 'fulfilled').map(r => r.value)
    .filter(([name, installed, latest]) => compare(latest, bundled.get(name) || installed) > 0);
  return { offer, pending, partial: results.some(r => r.status === 'rejected') };
}

async function install(asset, open, progress, request = fetch, cancelSignal) {
  const version = /^Windows-Mac-Software-Builder-([\d.]+)-(?:windows-x64-setup\.exe|mac-universal\.pkg)$/.exec(asset?.name)?.[1];
  if (!valid(version) || !validAsset(asset, version, asset.name)) throw Error('Invalid installer');
  const timeout = AbortSignal.timeout(1800000);
  const signal = cancelSignal ? AbortSignal.any([timeout, cancelSignal]) : timeout;
  signal.throwIfAborted();
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'wsmb-update-'));
  const file = path.join(folder, asset.name);
  try {
    const response = await assetResponse(asset, signal, request);
    const handle = await fs.open(file, 'wx', 0o600);
    await pipeline(verifiedBytes(asset, response, progress), handle.createWriteStream(), { signal });
    progress?.(1);
    signal.throwIfAborted();
    if (await open(file)) throw Error('Could not launch installer');
  } catch (error) {
    await fs.rm(folder, { force: true, recursive: true });
    throw error;
  }
}
module.exports = { check, install, candidate };
