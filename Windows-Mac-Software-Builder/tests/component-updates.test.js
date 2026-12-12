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
function fixture(mac = false) {
  const platform = mac ? 'macOS' : 'Windows';
  const base = 'https://github.com/' + repo + '/releases/download/v2.6.10/';
  const asset = (name, value) => ({ name, state:'uploaded', size:value.length,
    digest:'sha256:' + digest(value), browser_download_url:base + name });
  const installer = asset('Windows-Mac-Software-Builder-2.6.10-' + (mac?'mac-universal.pkg':'windows-x64-setup.exe'), 'abc');
  const startup = asset(platform + '-build-builder-startup.json', '{}');
  const proof = JSON.stringify({repository:repo, platform, version:'2.6.10', files:[
    {name:installer.name, size:3, sha256:digest('abc')},
    {name:'build-builder-startup.json', size:2, sha256:digest('{}')}
  ]});
  const release = {tag_name:'v2.6.10', draft:false, prerelease:true, assets:[installer, startup, asset(platform + '-build-proof.json', proof)],
    body:'<!-- WSMB-components-v1 ' + JSON.stringify(newer) + ' -->'};
  const request = async url => url.startsWith(base) ? new Response(proof) :
    url.includes('registry.npmjs.org') ? Response.json({version:'1.0.0'}) : Response.json([release]);
  return {release, installer, request};
}
for (const platform of ['win32', 'darwin']) test('Checks tested native package for ' + platform, async () => {
  const {request} = fixture(platform === 'darwin');
  const {offer} = await check({version, current, platform, request});
  assert.deepEqual(offer.changes, [['electron','44.0.0','45.0.0']]);
  assert.equal(offer.next,'2.6.10');
});
test('Rejects stale, mismatched and untrusted releases', () => {
  const {release} = fixture();
  for (const change of [{draft:true},{tag_name:'v2.6.8'},{body:''},{assets:release.assets.slice(0,2)},
    {body:release.body.replace('45.0.0','43.0.0')},{body:release.body.replace('45.0.0','45.0.0-beta.1')}])
    assert.equal(candidate({...release,...change},version,current,'win32'), undefined);
  release.assets[0].browser_download_url='https://example.org/setup.exe';
  assert.equal(candidate(release,version,current,'win32'),undefined);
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
test('Only explicit confirmation opens the installer, even with concurrent checks', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'wsmb-notice-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  let calls=0, clicked=1, runs=0;
  const dialog={showMessageBox:async (...args)=>{
    const options=args.at(-1);
    assert.equal(options.buttons[0],'Atualizar agora');
    assert.match(options.detail,/Electron  44.0.0 → 45.0.0/);
    calls++;
    return { response:clicked };
  }};
  const run=createChecker({app:{getPath:()=>dir},dialog,current,version,language:()=>'pt-PT',
    getWindow:()=>({isDestroyed:()=>false,setProgressBar:()=>{}}),
    service:{ check:()=>check({version,current,request:fixture().request,platform:'win32'}), install:async()=>{runs++;}}});
  await Promise.all([run('startup'),run('startup')]);
  await run('install');
  assert.equal(calls,1);
  assert.equal(runs,0);
  clicked=0;
  await run('manual');
  assert.equal(runs,1);
});
test('No popup when offline at boot, manual checks provide feedback', async () => {
  let calls=0;
  const run=createChecker({app:{},current,version,language:()=>'pt',getWindow:()=>({isDestroyed:()=>false}),
    dialog:{showMessageBox:async()=>{calls++;}},service:{check:async()=>{throw Error('offline');}}});
  await run('startup'); await run('install');
  assert.equal(calls,0);
  await run('manual');
  assert.equal(calls,1);
});
