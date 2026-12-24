'use strict';

// Identical corresponding-source archives accompany every pinned FFmpeg/x264
// runtime. Builder templates may reference this common copy, but exported apps
// always regain the full archives with these exact bytes.
const FFMPEG_SOURCE_LOCK = Object.freeze([
  Object.freeze({
    file: 'ffmpeg-9.1.tar.xz',
    sha256: '1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433',
    size: 12557532
  }),
  Object.freeze({
    file: 'x264-b35605ace3ddf7c1a5d67a2eb553f034aef41d55.tar.bz2',
    sha256: '6eeb82934e69fd51e043bd8c5b0d152839638d1ce7aa4eea65a3fedcf83ff224',
    size: 848719
  })
]);

module.exports = { FFMPEG_SOURCE_LOCK };
