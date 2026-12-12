'use strict';
const pkg = require('../package.json');
const lock = require('../package-lock.json');
const names = ['electron', 'hls.js', 'mpegts.js', ...Object.keys(pkg.dependencies)];
module.exports = Object.fromEntries(names.map(name => [name, lock.packages['node_modules/' + name].version]));
module.exports.ffmpeg = require('./ffmpeg-sources.json').sources.find(s => s.name === 'ffmpeg').version;
