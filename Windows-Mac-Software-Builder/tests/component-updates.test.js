'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { check, install, candidate } = require('../src/builder/updates');
const { createChecker } = require('../src/builder/update-dialog');
const current = {electron:'44.0.0', 'hls.js':'1.7.4', 'mpegts.js':'1.8.2'};
const newer = {...current, electron:'45.0.0'};
const version = '2.6.9';
const repo = 'Fradiqueland/AntonioFradique-Windows-Software-Builder';
const digest = s => crypto.createHash('sha256').update(s).digest('hex');
function fixture(mac = false, reportChanges = {}) {
  const platform = mac ? 'macOS' : 'Windows';
  const base = 'https://github.com/' + repo + '/releases/download/v2.6.10/';
  const asset = (name, value) => ({ name, state:'uploaded', size:value.length,
    digest:'sha256:' + digest(value), browser_download_url:base + name });
  const installer = asset('Windows-Mac-Software-Builder-2.6.10-' + (mac?'mac-universal.pkg':'windows-x64-setup.exe'), 'abc');
  const report = JSON.stringify({status:'passed', platform:mac?'darwin':'win32', appVersion:'2.6.10',
    checks:['open'], installer:{name:installer.name,sha256:digest('abc')},...reportChanges});
  const startup = asset(platform + '-build-builder-startup.json', report);
  const proof = JSON.stringify({schemaVersion:1, repository:repo, platform, version:'2.6.10', files:[
    {name:installer.name, size:3, sha256:digest('abc')},
    {name:'build-builder-startup.json', size:report.length, sha256:digest(report)}
  ]});
  const release = {tag_name:'v2.6.10', draft:false, prerelease:true, assets:[installer, startup, asset(platform + '-build-proof.json', proof)],
    body:'<!-- WSMB-components-v1 ' + JSON.stringify(newer) + ' -->'};
  const request = async url => url.startsWith(base) ? new Response(url.endsWith(startup.name) ? report : proof) :
    url.includes('registry.npmjs.org') ? Response.json({version:'1.0.0'}) : Response.json([release]);
  return {release, installer, request};
}
for (const platform of ['win32', 'darwin']) test('Checks tested native package for ' + platform, async () => {
  const {request} = fixture(platform === 'darwin');
  const {offer} = await check({version, current, platform, request});
  assert.deepEqual(offer.changes, [['electron','44.0.0','45.0.0']]);
  assert.equal(offer.next,'2.6.10');
});
test('A Builder-only release is offered even when no dependency changed', async () => {
  const {request} = fixture();
  const {offer, pending, partial} = await check({version, current:newer, platform:'win32', request});
  assert.equal(offer.next, '2.6.10');
  assert.deepEqual(offer.changes, []);
  assert.deepEqual(pending, []);
  assert.equal(partial, false);
});
test('Requires a successful native startup test tied to the exact installer', async () => {
  for (const change of [{status:'failed'},{platform:'darwin'},{appVersion:'2.6.11'},{checks:[]},
    {installer:{name:fixture().installer.name,sha256:digest('xyz')}}]) {
    await assert.rejects(check({version, current, platform:'win32', request:fixture(false, change).request}), /startup/);
  }
});
test('Checks all bundled components and reports only upstream versions outside the offer', async () => {
  const {release,request} = fixture();
  const installed = {...current, resedit:'1.7.2', ffmpeg:'8.1.3'};
  release.body = '<!-- WSMB-components-v1 ' + JSON.stringify({...installed, ...newer}) + ' -->';
  const result = await check({version, current:installed, platform:'win32', request:async url=>{
    if(url.includes('ffmpeg.org')) return new Response('ffmpeg-7.9.9.tar.xz ffmpeg-8.2.tar.xz ffmpeg-9.0-beta.tar.xz');
    if(url.includes('resedit')) return Response.json({version:'1.8.0'});
    if(url.includes('electron')) return Response.json({version:'45.0.0'});
    return request(url);
  }});
  assert.deepEqual(result.offer.changes, [['electron','44.0.0','45.0.0']]);
  assert.equal(result.partial,false);
  assert.deepEqual(result.pending,[['resedit','1.7.2','1.8.0'],['ffmpeg','8.1.3','8.2.0']]);
});
test('Rejects stale, mismatched and untrusted releases', () => {
  const {release} = fixture();
  assert.equal(candidate(null,version,current,'win32'), undefined);
  for (const change of [{draft:true},{tag_name:'v2.6.8'},{tag_name:'downloads'},{tag_name:5},{body:''},
    {assets:release.assets.slice(0,2)},{assets:[...release.assets,release.assets[0]]},
    {body:release.body.replace('45.0.0','43.0.0')},{body:release.body.replace('45.0.0','45.0.0-beta.1')}])
    assert.equal(candidate({...release,...change},version,current,'win32'), undefined);
  release.assets[0].browser_download_url='https://example.org/setup.exe';
  assert.equal(candidate(release,version,current,'win32'),undefined);
});
test('A malformed upstream response cannot block a valid Builder update', async () => {
  const {request} = fixture();
  const result = await check({version, current, platform:'win32', request:async url =>
    url.includes('registry.npmjs.org') ? new Response('unavailable') : request(url)});
  assert.equal(result.offer.next,'2.6.10');
  assert.equal(result.partial,true);
  assert.deepEqual(result.pending,[]);
});
test('Missing release metadata never returns a false all-current result', async () => {
  await assert.rejects(check({version, current, platform:'win32', request:async url =>
    url.includes('api.github.com') ? new Response(null,{status:403}) : Response.json({version:'1.0.0'})}),
    /Metadata unavailable/);
});
test('No handoff on cancellation, tampering or invalid installer paths', async () => {
  const {installer} = fixture();
  let opened = 0;
  const open = async () => { opened++; };
  const progress = [];
  await assert.rejects(install(installer,open,n=>progress.push(n),async()=>new Response('abd')), /Integrity/);
  assert.equal(progress.includes(1), false);
  await assert.rejects(install({...installer,name:'../unsafe.exe'},open,null,async()=>new Response('abc')), /Invalid installer/);
  const controller = new AbortController();
  await assert.rejects(install(installer,open,()=>controller.abort(),async()=>new Response('abc'),controller.signal),
    { name:'AbortError' });
  assert.equal(opened,0);
});
test('Accepted release redirects retain the exact bytes and unsuccessful launches clean up', async () => {
  const {installer} = fixture();
  const progress = [];
  let location;
  const request = async url => url === installer.browser_download_url
    ? Response.redirect('https://release-assets.githubusercontent.com/installer')
    : new Response('abc');
  await assert.rejects(install(installer, async file=>{location=file; return 'failed';},n=>progress.push(n),request), /launch/);
  assert.equal(progress.at(-1), 1);
  await assert.rejects(fs.stat(path.dirname(location)),{code:'ENOENT'});
});
test('Registry alone never enables installation and offline results are distinct', async () => {
  const result = await check({version, current, platform:'win32', request:async url => {
    if (url.includes('github')) return Response.json([]);
    if (url.includes('electron')) return Response.json({version:'46.0.0'});
    throw Error('offline');
  }});
  assert.equal(result.partial,true);
  assert.equal(result.offer,undefined);
  assert.deepEqual(result.pending,[['electron','44.0.0','46.0.0']]);
});
test('Installer opens only with matching length, checksum and HTTPS origin', async () => {
  const {installer} = fixture();
  let called = 0, location;
  const open = async file => { called++; location = file; return ''; };
  for (const response of [new Response('ab'), new Response('abcd'), new Response('abd'), Response.redirect('https://example.org/a')])
    await assert.rejects(install(installer,open,null,async()=>response));
  assert.equal(called,0);
  await install(installer, open, null, async()=>new Response('abc'));
  assert.equal(called,1);
  assert.equal(await fs.readFile(location,'utf8'),'abc');
  await fs.unlink(location);
  await fs.rmdir(path.dirname(location));
});
function checker(t, {install, checkResult, launch, ready = true} = {}) {
  const dir = require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'wsmb-checker-'));
  t.after(() => fs.rm(dir, {recursive:true,force:true}));
  const reports = [], notices = [], opened = [], errors = [];
  let quits = 0, checks = 0;
  const window = {isDestroyed:()=>false, setProgressBar() {}, webContents:{
    isDestroyed:()=>false, send(channel, value) { assert.equal(channel, 'updates:state'); reports.push(value); }
  }};
  const run = createChecker({
    app:{getPath:()=>dir,quit:()=>quits++}, current, version, getWindow:()=>window, language:()=>'pt-PT',
    dialog:{showMessageBox:async options=>errors.push(options)}, canInstall:()=>ready,
    installationNotice: async options=>{notices.push(options); return {...window, setTitle(){}, destroy(){}};},
    launch: launch || (async (file, options)=>opened.push([file,options.version])),
    service:{
      check:async()=>{checks++;return checkResult ? checkResult() : check({version,current,request:fixture().request,platform:'win32'});},
      install:install || (async (asset, open, progress)=>{progress(0.52);await open('tested.exe');})
    }
  });
  return {run,reports,notices,opened,errors,get quits(){return quits;},get checks(){return checks;}};
}
test('Startup, manual and periodic checks share work and only the exact offered version can start the download', async t=>{
  const c = checker(t);
  const [state] = await Promise.all([c.run('startup'),c.run('manual')]);
  assert.equal(c.checks,1);
  assert.equal(state.manual,true);
  assert.equal(state.status,'available');
  assert.equal(state.next,'2.6.10');
  assert.ok(!JSON.stringify(state).includes('github.com'));
  await c.run('periodic');
  for(const param of ['2.6.11',{},'file:///tmp/other.exe']) await c.run.install(param);
  assert.equal(c.opened.length,0);
  assert.equal(c.notices.length,0);
  await Promise.all([c.run.install(state.next), c.run.install(state.next)]);
  assert.deepEqual(c.opened,[['tested.exe',state.next]]);
  assert.ok(c.reports.some(s=>s.percent===52));
  assert.equal(c.quits,1);
});
test('Setup announces a tested component update before automatic download, with no second launch',async t=>{
  const c=checker(t);
  assert.equal((await c.run('install')).status,'installing');
  assert.equal(c.notices.length,1);
  assert.match(c.notices[0].copy[2],/vai atualizar/);
  assert.equal(c.notices[0].offer.changes[0][0],'electron');
  assert.equal(c.opened.length,1);
  assert.equal(c.quits,0); // Main owns the setup process lifetime.
  await c.run('startup');
  assert.equal(c.checks,1);
});
test('No setup auto-install for app-only updates, and no installation during exports',async t=>{
  const c=checker(t,{ready:false,checkResult:async()=>({offer:{next:'2.6.10',changes:[],installer:{size:1024}}})});
  const result=await c.run('install');
  assert.equal(result.status,'available');
  await c.run.install(result.next);
  assert.equal(c.notices.length,0);
  assert.equal(c.opened.length,0);
});
test('Offline does not launch anything, manual checks provide feedback and pending notices are deduplicated',async t=>{
  const c=checker(t,{checkResult:()=>{throw Error('offline');}});
  assert.deepEqual(await c.run('startup'),{status:'offline',manual:false});
  assert.deepEqual(await c.run('manual'),{status:'offline',manual:true});
  assert.equal(c.opened.length+c.errors.length,0);
  const d=checker(t,{checkResult:()=>({pending:[['electron','44.0.0','45.0.0']]})});
  assert.equal((await d.run()).status,'waiting');
  assert.equal(d.run.awaitingRelease(),true);
  assert.equal((await d.run()).status,'idle');
  assert.equal((await d.run('manual')).status,'waiting');
});
test('Cancel returns to the available banner. A failed launch leaves the editor running',async t=>{
  const c=checker(t,{install:async (_asset,open,_progress,_request,signal)=>{
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
    await open('unexpected.exe');
  }});
  const {next}=await c.run();
  const task=c.run.install(next);
  assert.equal(c.run.getState().status,'downloading');
  await c.run.cancel();
  assert.equal((await task).status,'available');
  assert.equal(c.opened.length+c.quits,0);
  const b=checker(t,{launch:async()=>{throw Error('refused');}});
  await b.run();
  assert.equal((await b.run.install(next)).status,'error');
  assert.equal(b.quits,0);
  assert.equal((await b.run('manual')).status,'available');
});

test('A pending component unlocks the one-click update only when its verified build arrives',async t=>{
  let released = false;
  const c=checker(t,{checkResult:async()=>released ?
    check({version,current,request:fixture().request,platform:'win32'}) :
    {pending:[['electron','44.0.0','45.0.0']]}});
  assert.equal((await c.run()).status,'waiting');
  assert.equal((await c.run('periodic')).status,'idle');
  assert.equal(c.run.awaitingRelease(),true);
  assert.equal(c.opened.length,0);
  released = true;
  const available = await c.run('periodic');
  assert.equal(available.status,'available');
  assert.equal(c.run.awaitingRelease(),false);
  assert.equal(c.opened.length,0);
  await c.run.install(available.next);
  assert.equal(c.opened.length,1);
});
