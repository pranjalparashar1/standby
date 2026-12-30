// node dev/build.mjs [folder] [build]: the site as it goes online. What ships is found by looking, not kept in a list:
// every module, page and style in the main folder, and the folders app.mjs names. `build` is stamped where __BUILD__
// stands, which is how installed copies learn of a new version.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function build(from, to, stamp, folders) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  const files = fs.readdirSync(from).filter((f) => /\.(js|css|html|webmanifest)$/.test(f));
  for (const name of [...files, ...folders]) fs.cpSync(path.join(from, name), path.join(to, name), { recursive: true });
  let stamped = 0;
  for (const name of files) {
    const file = path.join(to, name), text = fs.readFileSync(file, 'utf8');
    if (!text.includes('__BUILD__')) continue;
    fs.writeFileSync(file, text.replaceAll('__BUILD__', stamp));
    stamped += 1;
  }
  if (!fs.readFileSync(path.join(to, 'sw.js'), 'utf8').includes(stamp)) throw new Error('sw.js has lost its __BUILD__ placeholder');
  return { files: files.length, stamped };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { app } = await import('./app.mjs');
  const [to = '_site', stamp = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })] = process.argv.slice(2);
  const { files, stamped } = build('.', to, stamp.trim().slice(0, app.stamp), app.folders);
  console.log(`${to}: ${files} files and ${app.folders.join(', ')}, ${stamped} of them stamped ${stamp.slice(0, app.stamp)}`);
}
