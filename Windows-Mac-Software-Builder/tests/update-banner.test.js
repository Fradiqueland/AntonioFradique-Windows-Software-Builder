'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const builder = path.join(__dirname, '../src/builder');
const source = fs.readFileSync(path.join(builder, 'renderer.js'), 'utf8');
const code = source.slice(source.indexOf('function bindUpdateBanner('), source.indexOf('/* -------- Language dropdown'));
const offer = { status: 'available', next: '2.6.13', changes: [], size: 2 * 1048576 };

function screen(getUpdateState) {
  const elements = {};
  const app = {};
  const ctx = {
    I18N: { ready: true }, locale: 'en', editorRevision: 0, savedEditorRevision: 0, contentMutation: null,
    exportInProgress: false, projectTransition: null, portableOperation: null, pendingSettings: new Set(),
    settingsWrites: new Set(), projectNewName: { value: '' }, projectsListEl: { querySelector: () => null },
    dyn: { iptv: { load: { disabled: false } } },
    contentForm: { classList: { contains: () => false } }, moduleTitle: { focus() {} },
    goToTab: tab => { ctx.tab = tab; }, flushPendingSettings: async () => true,
    t: key => key.split('.').reduce((value, k) => value[k], require('../locales/' + ctx.locale + '.json')),
    document: {
      querySelector: () => app,
      getElementById: id => elements[id] ||= {
        dataset: {}, addEventListener(event, fn) { this[event] = fn; }, setAttribute() {}, focus() {}
      }
    }
  };
  const api = { onUpdateState(fn) { this.emit = fn; }, getUpdateState };
  vm.runInNewContext(code, ctx);
  const render = ctx.bindUpdateBanner(api);
  return { ctx, render, api, app, panel: elements['update-banner'], msg: elements['update-message'],
    detail: elements['update-detail'], install: elements['update-install'], dismiss: elements['update-dismiss'],
    check: elements['check-updates'], progress: elements['update-progress'] };
}

test('Update banner offers app-only versions, survives locale changes and can be reopened', async () => {
  const ui = screen();
  ui.api.emit(offer);
  for (const locale of ['en', 'pt', 'es', 'fr', 'hi', 'ar', 'zh', 'bn', 'ru', 'id']) {
    ui.ctx.locale = locale;
    ui.render();
    assert.match(ui.msg.textContent, /2\.6\.13/);
    assert.ok(ui.install.textContent);
    assert.equal(ui.install.hidden, false);
    assert.equal(ui.detail.textContent, '2 MiB');
  }
  await ui.dismiss.click();
  assert.equal(ui.panel.hidden, true);
  ui.api.checkUpdates = async () => ({ ...offer, changes: [['electron','45.7.0','46.0.0']] });
  await ui.check.click();
  assert.equal(ui.panel.hidden, false);
  assert.match(ui.detail.textContent, /Electron 45\.7\.0 → 46\.0\.0/);
});

test('Startup is quiet when offline, pending components can be checked again, and manual checks allow retry', async () => {
  const ui = screen();
  for (const status of ['offline', 'current', 'checking']) {
    ui.api.emit({ status });
    assert.equal(ui.panel.hidden, true);
  }
  ui.api.emit({ status: 'waiting', pending: [['hls.js','1.0.0','1.0.1']] });
  assert.equal(ui.install.hidden, false);
  assert.equal(ui.install.textContent, require('../locales/en.json').app.check_updates);
  assert.match(ui.detail.textContent, /hls.js/);
  ui.api.checkUpdates = async () => ({ ...offer, changes:[['ffmpeg','8.1.3','9.1.0']] });
  await ui.install.click();
  for (const lang of ['en','pt','es','fr','hi','ar','zh','bn','ru','id']) {
    ui.ctx.locale = lang;
    ui.render();
    assert.equal(ui.install.textContent, require('../locales/'+lang+'.json').updates.update_components);
    assert.match(ui.msg.textContent, /2\.6\.13/);
    assert.match(ui.detail.textContent, /FFmpeg 8\.1\.3 → 9\.1\.0/);
  }
  ui.ctx.locale='en';
  ui.api.checkUpdates = async () => ({ status: 'offline', manual: true });
  await ui.check.click();
  assert.equal(ui.panel.hidden, false);
  assert.equal(ui.install.textContent, 'Retry');
  ui.api.checkUpdates = async () => ({ status: 'current', manual: true });
  await ui.install.click();
  assert.equal(ui.msg.textContent, 'Builder is up to date.');
});

test('Unsaved module, project, export, settings failure and project switches prevent installer handoff', async () => {
  const ui = screen();
  ui.api.emit(offer);
  let installs = 0;
  ui.api.installUpdate = async () => { installs++; return offer; };
  for (const key of ['projectTransition', 'exportInProgress', 'contentMutation', 'portableOperation']) {
    ui.ctx[key] = true;
    await ui.install.click();
    ui.ctx[key] = false;
  }
  ui.ctx.dyn.iptv.load.disabled = true;
  await ui.install.click();
  ui.ctx.dyn.iptv.load.disabled = false;
  ui.ctx.projectNewName.value = 'draft';
  await ui.install.click();
  assert.equal(ui.ctx.tab, 'projetos');
  ui.ctx.projectNewName.value = '';
  ui.ctx.editorRevision++;
  await ui.install.click();
  assert.equal(ui.ctx.tab, 'content');
  ui.ctx.savedEditorRevision = ui.ctx.editorRevision;
  ui.ctx.flushPendingSettings = async () => false;
  await ui.install.click();
  assert.match(ui.msg.textContent, /settings/);
  ui.ctx.flushPendingSettings = async () => { ui.ctx.contentMutation = {}; return true; };
  await ui.install.click();
  assert.equal(installs, 0);
  assert.equal(ui.app.inert, false);
});

test('A stale snapshot cannot hide a new release. Handoff is exclusive and cancellation restores the editor', async () => {
  let snapshot, complete, clicks = 0;
  const ui = screen(() => new Promise(resolve => { snapshot = resolve; }));
  ui.api.emit(offer);
  snapshot({ status: 'idle' });
  await Promise.resolve();
  assert.equal(ui.panel.hidden, false);
  ui.api.installUpdate = next => {
    assert.equal(next, offer.next);
    clicks++;
    ui.api.emit({ status: 'downloading', next, percent: 43.8 });
    return new Promise(resolve => { complete = resolve; });
  };
  ui.api.cancelUpdate = async () => { complete(offer); return offer; };
  const started = ui.install.click();
  await ui.install.click();
  assert.equal(clicks, 1);
  assert.equal(ui.app.inert, true);
  assert.equal(ui.progress.value, 43);
  assert.equal(ui.dismiss.textContent, 'Cancel');
  await ui.dismiss.click();
  await started;
  assert.equal(ui.app.inert, false);
  assert.equal(ui.install.hidden, false);
  ui.api.installUpdate = async () => { throw Error('download failed'); };
  await ui.install.click();
  assert.equal(ui.app.inert, false);
  assert.equal(ui.install.textContent, 'Retry');
});
