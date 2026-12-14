// The artifact host can't serve .glb, so each model ships as base64 text and
// is decoded back to binary GLB in the browser before GLTFLoader parses it.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const src = new URL('../models/', import.meta.url), dst = new URL('../public/assets/', import.meta.url);
mkdirSync(dst, { recursive: true });
for (const f of readdirSync(src)) {
  if (!f.endsWith('.glb')) continue;
  writeFileSync(new URL(f.replace(/\.glb$/, '.glb.txt'), dst), readFileSync(new URL(f, src)).toString('base64'));
}
console.log('packed models');
