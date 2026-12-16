import { copyFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const htmlPath = path.join(dist, 'index.html');
let html = await readFile(htmlPath, 'utf8');

const scriptTag = html.match(/<script\b[^>]*src="([^"]+\.js)"[^>]*><\/script>/i);
const styleTag = html.match(/<link\b[^>]*href="([^"]+\.css)"[^>]*>/i);

if (!scriptTag || !styleTag) {
  throw new Error('Impossible de trouver les fichiers JavaScript et CSS dans dist/index.html');
}

const bundlePath = (assetUrl) => path.join(dist, 'assets', path.basename(new URL(assetUrl, 'https://local.invalid').pathname));
const [javascript, stylesheet] = await Promise.all([
  readFile(bundlePath(scriptTag[1]), 'utf8'),
  readFile(bundlePath(styleTag[1]), 'utf8'),
]);

function replaceLast(source, search, replacement) {
  const index = source.lastIndexOf(search);
  if (index < 0) throw new Error(`Balise introuvable dans dist/index.html : ${search}`);
  return source.slice(0, index) + replacement + source.slice(index + search.length);
}

html = replaceLast(html, scriptTag[0], `<script type="module">\n${javascript.replace(/<\/script/gi, '<\\/script')}\n</script>`);
html = replaceLast(html, styleTag[0], `<style>\n${stylesheet.replace(/<\/style/gi, '<\\/style')}\n</style>`);

await writeFile(path.join(root, 'KarcherQuest.html'), html);
console.log('Version autonome créée : KarcherQuest.html');
