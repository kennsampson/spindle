#!/usr/bin/env node
/* Builds a server-less copy of the interface in ./dist (demo crate, browser storage).
   Three.js and GSAP load from a CDN instead of node_modules. */
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'public');
const out = process.argv[2] && !process.argv[2].startsWith('--') ? path.resolve(process.argv[2]) : path.join(__dirname, '..', 'dist');
const map = process.env.SPINDLE_IMPORTMAP || JSON.stringify({
  imports: {
    three: 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js',
    'three/addons/': 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/',
    gsap: 'https://cdn.jsdelivr.net/npm/gsap@3.12.5/index.js',
  },
});
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true });
const file = path.join(out, 'index.html');
let html = fs.readFileSync(file, 'utf8').replace(/<!--importmap-->[\s\S]*?<!--\/importmap-->/, `<script type="importmap">${map}</script>`);
// --embed: wrap the .glb models as base64 JS modules, for hosts that only serve text files
if (process.argv.includes('--embed')) {
  const dir = path.join(out, 'models');
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.glb'))) {
    fs.writeFileSync(path.join(dir, f + '.js'), `export default "${fs.readFileSync(path.join(dir, f)).toString('base64')}";\n`);
    fs.rmSync(path.join(dir, f));
  }
  html = html.replace('<script type="importmap">', '<script>window.SPINDLE_EMBED_MODELS = true;</script>\n<script type="importmap">');
}
fs.writeFileSync(file, html);
console.log('static build →', out);
