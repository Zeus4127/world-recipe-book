// Refreshes the offline version stamp in sw.js after a plain edit, so past visitors get the change.
//   node .github/release-check/stamp.mjs          (run from anywhere; it works on the copy it sits in)
// It changes only the VERSION line. New or removed files, and anything about a recipe itself, need the full rebuild tool.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), at = f => path.join(ROOT, f);
const sw = fs.readFileSync(at('sw.js'), 'utf8'), list = /const FILES = (\[[^\]]*\]);/.exec(sw), old = /const VERSION = '([0-9a-f]{12})';/.exec(sw);
if (!list || !old) throw new Error('sw.js does not look as expected. Nothing was changed.');
const h = crypto.createHash('sha256');
for (const name of JSON.parse(list[1])) {
  const f = name === './' ? 'index.html' : name, body = fs.readFileSync(at(f)); // a missing file stops here, before anything is written
  if (/\.(?:html|css|js|svg|webmanifest)$/.test(f) && body.includes('\r\n')) throw new Error(f + ' has Windows line endings, which GitHub would not match. Use a clone made with core.autocrlf=false. Nothing was changed.');
  h.update(f).update(body);
}
const now = h.digest('hex').slice(0, 12);
if (now === old[1]) console.log('Already up to date: ' + now);
else { fs.writeFileSync(at('sw.js'), sw.replace(old[0], () => `const VERSION = '${now}';`)); console.log(`Offline version ${old[1]} -> ${now}`); }
