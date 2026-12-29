// Checks CI runs on every pull request and deploy:
// 1. every file the app needs exists and is in the service worker's offline list;
// 2. the version is the same in package.json, PROGRESS.md and developer.js, which shows it in the app;
// 3. with BASE set (pull requests), a change to the shipped app carries a higher version.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const errors = [];
const read = (file) => fs.readFileSync(file, 'utf8');

// 1. Files
const manifest = JSON.parse(read('manifest.webmanifest'));
if (!manifest.name || manifest.display !== 'standalone') errors.push('manifest.webmanifest is not valid');
const sw = read('sw.js');
if (!sw.includes("'__BUILD__'")) errors.push('sw.js has lost its __BUILD__ placeholder');
const shell = [...sw.matchAll(/^ {2}'\.\/([^']+)',$/gm)].map((m) => m[1]);
// Every file app.js imports, and what those import
function importsOf(file, found = new Set()) {
  if (!fs.existsSync(file)) return found;
  for (const [, name] of read(file).matchAll(/(?:from |import\()'\.\/([^']+)'/g)) {
    if (!found.has(name)) importsOf(name, found.add(name));
  }
  return found;
}
const needed = [
  'index.html',
  'app.js',
  ...[...read('index.html').matchAll(/(?:href|src)="([^"#:]+)"/g)].map((m) => m[1]),
  ...importsOf('app.js'),
  ...manifest.icons.map((icon) => icon.src),
];
for (const file of new Set(needed)) {
  if (!shell.includes(file)) errors.push(`sw.js does not keep ${file} for offline use`);
}
for (const file of new Set([...needed, ...shell])) {
  if (!fs.existsSync(file)) errors.push(`${file} is missing`);
}

const deployed = read('.github/workflows/pages.yml');
for (const file of new Set(needed)) {
  if (!file.startsWith('icons/') && !deployed.includes(` ${file} `)) errors.push(`pages.yml does not deploy ${file}`);
}

// 2. One version everywhere
const { version } = JSON.parse(read('package.json'));
const progress = read('PROGRESS.md');
const current = progress.match(/^- \*\*Version\*\*: `v([\d.]+)`/m)?.[1];
const newest = progress.split(/^## Changelog/m)[1]?.match(/\(`v([\d.]+)`/)?.[1];
const shown = read('developer.js').match(/VERSION = '([\d.]+)'/)?.[1];
if (shown !== version) errors.push(`developer.js says v${shown}, package.json says v${version}`);
if (current !== version) errors.push(`PROGRESS.md "Current state" says v${current}, package.json says v${version}`);
if (newest !== version) errors.push(`The newest versioned Changelog entry is v${newest}, package.json says v${version}`);

// 3. Shipped changes move the version up
const { BASE } = process.env;
if (BASE) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  const shipped = /^([\w-]+\.(html|css|js|webmanifest)$|icons\/)/;
  const changed = git('diff', '--name-only', `${BASE}...HEAD`).split('\n').filter((f) => shipped.test(f));
  const before = JSON.parse(git('show', `${BASE}:package.json`)).version;
  const [a, b, c] = before.split('.').map(Number);
  const [x, y, z] = version.split('.').map(Number);
  const higher = x - a || y - b || z - c;
  if (changed.length && higher <= 0) {
    errors.push(
      `${changed.join(', ')} changed but the version is still v${version}. ` +
        `Use v${a}.${b}.${c + 1} for a fix or v${a}.${b + 1}.0 for something new to see or do.`
    );
  }
}

if (errors.length) {
  console.error(errors.map((e) => `- ${e}`).join('\n'));
  process.exit(1);
}
console.log(`StandBy v${version}: files, offline list and version all agree.`);
