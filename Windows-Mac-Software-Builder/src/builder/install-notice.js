'use strict';

// This isolated window has no preload or Node access. Its close button
// cancels the setup download until the verified native installer takes over.
module.exports = async function showNotice(BrowserWindow, { copy, version, offer, locale, cancel }) {
  const title = 'Windows & Mac Software Builder';
  const notice = new BrowserWindow({
    title, width: 550, height: 370, minWidth: 380, minHeight: 280,
    show: false, autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  const escape = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const list = offer.changes.map(([name, from, to]) =>
    '<div>' + escape(({electron:'Electron', ffmpeg:'FFmpeg'})[name] || name) +
    ' &nbsp; ' + escape(from) + ' → ' + escape(to) + '</div>').join('');
  const html = '<!doctype html><html dir="' + (locale === 'ar' ? 'rtl' : 'ltr') + '">' +
    '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">' +
    '<style>body{font:15px/1.5 system-ui;color:#162945;padding:12px 20px}strong{font-size:18px}' +
    'section{color:#164ca0;background:#f0f6ff;padding:10px 14px;border-radius:8px}p{color:#465872}</style>' +
    '<strong>' + escape(copy[2]) + '</strong><p dir="ltr">Builder ' + escape(version) + ' → ' +
    escape(offer.next) + ' &nbsp; · &nbsp; ' + Math.ceil(offer.installer.size / 1048576) + ' MiB</p>' +
    '<section dir="ltr">' + list + '</section><p>' + escape(copy[9]) + '</p></html>';
  notice.on('close', () => cancel());
  try {
    await notice.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    notice.show();
    return notice;
  } catch (error) {
    if (!notice.isDestroyed()) notice.destroy();
    throw error;
  }
};
