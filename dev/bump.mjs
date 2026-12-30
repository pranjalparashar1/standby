// npm run bump -- fix "Title." "What changed, in full sentences."      (or: new, for something new to see or do)
//   --check "what the owner should try on the iPhone"      adds it to "Next steps"
// Takes the next version after the one on main, writes it everywhere it stands, and adds the Changelog entry. Keeps
// PROGRESS.md short: what the new lines push out moves, word for word, to docs/. Run again before merging, it only
// moves the number on if main has taken it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { app } from './app.mjs';

const args = process.argv.slice(2), at = args.indexOf('--check'), check = at < 0 ? null : args.splice(at, 2)[1];
const [kind, title, text] = args;
const stop = (why) => { console.error(why); process.exit(1); };
if (!['fix', 'new'].includes(kind)) stop('Say fix or new: npm run bump -- fix "Title." "What changed."');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
git('fetch', '-q', 'origin', 'main');
const [major, middle, last] = JSON.parse(git('show', 'origin/main:package.json')).version.split('.').map(Number);
const next = kind === 'new' ? `${major}.${middle + 1}.0` : `${major}.${middle}.${last + 1}`;
const now = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;

let progress = fs.readFileSync('PROGRESS.md', 'utf8');
const isWritten = now !== `${major}.${middle}.${last}` && progress.includes(`(\`v${now}\`)`);
if (!isWritten && !(title && text)) stop('Give a title and what changed: npm run bump -- fix "Title." "What changed."');
for (const [file, before, after] of app.versions) {
  const old = file === 'PROGRESS.md' ? progress : fs.readFileSync(file, 'utf8'), changed = old.replace(`${before}${now}${after}`, `${before}${next}${after}`);
  if (changed === old && now !== next) stop(`${file} doesn't say ${before}${now}${after}`);
  if (file === 'PROGRESS.md') progress = changed; else fs.writeFileSync(file, changed);
}

// Puts a line at the top of a list and moves what is over the limit to the top of the list in another file
function push(heading, line, isOne, limit, file) {
  const start = progress.indexOf(`\n## ${heading}\n`) + 1, stopAt = progress.indexOf('\n## ', start + 1);
  const lines = progress.slice(start, stopAt < 0 ? undefined : stopAt).split('\n');
  const first = lines.findIndex(isOne);
  if (line) lines.splice(first < 0 ? lines.length - 1 : first, 0, line);
  const out = lines.filter(isOne).slice(limit);
  const kept = lines.filter((l) => !out.includes(l)).join('\n');
  progress = progress.slice(0, start) + kept + (stopAt < 0 ? '' : progress.slice(stopAt));
  if (!out.length || !file) return;
  const older = fs.readFileSync(file, 'utf8'), top = older.search(/^- /m);
  fs.writeFileSync(file, `${older.slice(0, top)}${out.join('\n')}\n${older.slice(top)}`);
}
if (isWritten) progress = progress.replaceAll(`(\`v${now}\`)`, `(\`v${next}\`)`);
else {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Calcutta' }).format(new Date());
  push('Changelog', `- **${today} (\`v${next}\`)**: **${title}** ${text}`, (l) => /^- \*\*\d{4}-/.test(l), 12, 'docs/Changelog.md');
}
if (check) push('Next steps', `- **Owner:** ${check} (v${next})`, (l) => l.startsWith('- **Owner:**'), app.checksKept ?? Infinity, 'docs/To-check-on-the-iPhone.md');
fs.writeFileSync('PROGRESS.md', progress);
console.log(`v${now} -> v${next}. "Current state" in PROGRESS.md still needs your words if what it describes has changed.`);
