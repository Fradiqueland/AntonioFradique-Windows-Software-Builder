'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pipeline } = require('node:stream/promises');
const { createHash } = require('node:crypto');

const repo = 'Fradiqueland/AntonioFradique-Windows-Software-Builder';
const endpoint = 'https://api.github.com/repos/' + repo + '/releases?per_page=10';
const valid = v => typeof v === 'string' && /^(?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){2}$/.test(v);
function compare(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
function candidate(release, version, current, platform) {
  const target = { win32: 'Windows', darwin: 'macOS' }[platform];
  const next = release?.tag_name?.slice(1);
  if (!target || release.draft !== false || !valid(next) || !valid(version) || release.tag_name !== 'v' + next ||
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
  if (!changes.length) return;
  const suffix = platform === 'win32' ? 'windows-x64-setup.exe' : 'mac-universal.pkg';
  const base = 'https://github.com/' + repo + '/releases/download/v' + next + '/';
  function asset(name) {
    return release.assets.find(a => a.name === name && a.browser_download_url === base + name &&
      a.state === 'uploaded' && Number.isSafeInteger(a.size) && a.size > 0 && a.size < 2147483648 &&
      /^sha256:[a-f0-9]{64}$/.test(a.digest));
  }
  const installer = asset('Windows-Mac-Software-Builder-' + next + '-' + suffix);
  const proof = asset(target + '-build-proof.json');
  const startup = asset(target + '-build-builder-startup.json');
  if (installer && proof && startup && proof.size <= 262144) return { next, changes, installer, proof, startup, target };
}

async function assetResponse(asset, signal, request) {
  let link = new URL(asset.browser_download_url);
  for (let i = 0; i < 4; i++) {
    if (!['https://github.com', 'https://release-assets.githubusercontent.com', 'https://objects.githubusercontent.com'].includes(link.origin)) break;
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
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > asset.size) throw Error('Oversize asset');
    hash.update(chunk);
    progress?.(size / asset.size);
    yield chunk;
  }
  if (size !== asset.size || 'sha256:' + hash.digest('hex') !== asset.digest) throw Error('Integrity check failed');
}
async function check({ version, current, platform, request = fetch }) {
  const signal = AbortSignal.timeout(12000);
  async function json(url) {
    const r = await request(url, { signal, redirect: 'error', headers: { 'Cache-Control': 'no-cache' } });
    if (!r.ok) throw Error('Metadata unavailable');
    return r.json();
  }
  const pending = [];
  const registry = Promise.allSettled(['electron', 'hls.js', 'mpegts.js'].map(async name => {
    const v = (await json('https://registry.npmjs.org/' + name + '/latest')).version;
    if (!valid(v)) throw Error('Invalid version');
    if (compare(v, current[name]) > 0) pending.push([name, current[name], v]);
  }));
  const releases = await json(endpoint);
  if (!Array.isArray(releases)) throw Error('Invalid feed');
  const offer = releases.map(r => candidate(r, version, current, platform)).filter(Boolean)
    .sort((a, b) => compare(b.next, a.next))[0];
  if (!offer) return { partial: (await registry).some(r => r.status === 'rejected'), pending };
  const chunks = [];
  for await (const chunk of verifiedBytes(offer.proof, await assetResponse(offer.proof, signal, request))) chunks.push(chunk);
  const proof = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const matches = (file, name) => proof.files.some(f => f.name === name && f.size === file.size && 'sha256:' + f.sha256 === file.digest);
  if (proof.repository !== repo || proof.version !== offer.next || proof.platform !== offer.target ||
      !matches(offer.installer, offer.installer.name) || !matches(offer.startup, 'build-builder-startup.json')) throw Error('Invalid build proof');
  return { offer };
}

async function install(asset, open, progress, request = fetch) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'wsmb-update-'));
  const file = path.join(folder, asset.name);
  try {
    const response = await assetResponse(asset, AbortSignal.timeout(1800000), request);
    const handle = await fs.open(file, 'wx', 0o600);
    await pipeline(verifiedBytes(asset, response, progress), handle.createWriteStream());
    if (await open(file)) throw Error('Could not launch installer');
  } catch (error) {
    await fs.rm(folder, { force: true, recursive: true });
    throw error;
  }
}
module.exports = { check, install, candidate };
