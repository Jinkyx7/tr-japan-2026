import { cp, mkdir, rm, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { siteConfig, supabaseModule } from './site-config.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = new URL('../dist/', import.meta.url);
const localPreview = process.env.ITINERARY_PREVIEW === '1' && !process.env.VERCEL && !process.env.SUPABASE_URL?.trim();
const config = siteConfig({ localPreview });
const vendor = await supabaseModule();
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
const publicFiles = ['index.html', 'styles.css', 'app.js', 'itinerary.js', 'editor.js', 'pwa.js', 'manifest.webmanifest', 'assets'];
if (localPreview) publicFiles.push('data.js');
for (const name of publicFiles) {
  await cp(`${root}${name}`, new URL(name, output), { recursive: true });
}
await mkdir(new URL('vendor/', output));
await writeFile(new URL('vendor/supabase.js', output), vendor);
await writeFile(new URL('site-config.js', output), config);
// Keep old cached page references and Safari's conventional discovery URLs valid.
// Every alias serves the approved tower artwork, never a letter/monogram.
const iconAliases = {
  'apple-touch-icon.png': 'assets/icons/apple-touch-tokyo-tower.png',
  'apple-touch-icon-precomposed.png': 'assets/icons/apple-touch-tokyo-tower.png',
  'apple-touch-icon-180x180.png': 'assets/icons/apple-touch-tokyo-tower.png',
  'apple-touch-icon-180x180-precomposed.png': 'assets/icons/apple-touch-tokyo-tower.png',
  'assets/icons/apple-touch-icon.png': 'assets/icons/apple-touch-tokyo-tower.png',
  'assets/icons/icon-192.png': 'assets/icons/tokyo-tower-192.png',
  'assets/icons/icon-512.png': 'assets/icons/tokyo-tower-512.png',
  'assets/icons/icon-maskable-512.png': 'assets/icons/tokyo-tower-maskable-512.png',
};
for (const [alias, source] of Object.entries(iconAliases)) {
  await cp(new URL(source, output), new URL(alias, output));
}
const pwaPath = new URL('pwa.js', output);
await writeFile(pwaPath, (await readFile(pwaPath, 'utf8'))
  .replace('const OFFLINE_ENABLED = false;', 'const OFFLINE_ENABLED = true;'));
// Every source/asset change creates a new offline cache version automatically.
async function fingerprint(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
    if (entry.isDirectory()) await fingerprint(path);
    else { hash.update(path.pathname.replace(output.pathname, '')); hash.update(await readFile(path)); }
  }
}
const hash = createHash('sha256');
await fingerprint(output);
const worker = (await readFile(new URL('../sw.js', import.meta.url), 'utf8'))
  .replace('// __PREVIEW_FILES__', localPreview ? "'/data.js'," : '');
hash.update(worker);
await writeFile(new URL('sw.js', output), worker.replace('__BUILD_VERSION__', hash.digest('hex').slice(0, 16)));
console.log('Built static site → dist/');
