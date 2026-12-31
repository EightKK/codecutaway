// package.json のバージョンを GitHub の Releases に登録する。登録済みのバージョンの場合は、何もしない。
// GitHub Actions（main への変更時）と、手元の npm run release の両方から使用する。GitHub CLI（gh）が必要。
//   node scripts/release.mjs --dry-run    登録せずに、登録する内容を表示する
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));

const HTML = 'dist/codecutaway.html';
const FILES = [HTML, 'THIRD-PARTY-NOTICES.txt'];
const dryRun = process.argv.includes('--dry-run');
const output = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' }).trim();

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** 変更履歴から、指定したバージョンの節の本文を取り出す。 */
function notesOf(version) {
  const sections = fs.readFileSync('CHANGELOG.md', 'utf8').split(/^## /m).slice(1);
  const section = sections.find((s) => s.split(/\r?\n/, 1)[0].trim() === version);
  return section?.replace(/^.*\r?\n/, '').trim();
}

/** バージョンが Releases に登録済みかを確認する。通信や認証のエラーは、未登録と区別する。 */
function isReleased(tag) {
  const result = spawnSync('gh', ['release', 'view', tag], { encoding: 'utf8' });
  if (result.status === 0) {
    return true;
  }
  if (/release not found/i.test(result.stderr || '')) {
    return false;
  }
  return fail(
    `Releases を確認できません。gh のインストールとログインを確認してください。\n${result.stderr || result.error}`,
  );
}

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const tag = `v${version}`;

if (!dryRun && isReleased(tag)) {
  console.log(`${tag} は登録済みです。`);
  process.exit(0);
}

const notes = notesOf(version);
if (!notes) {
  fail(`CHANGELOG.md に「## ${version}」の節を追加してください。`);
}
if (!fs.existsSync(HTML) || !fs.readFileSync(HTML, 'utf8').includes(`content="CodeCutaway ${version}"`)) {
  fail(`${HTML} がないか、バージョンが異なります。npm run build を実行してください。`);
}

if (dryRun) {
  console.log(`${tag}\n${FILES.join('\n')}\n\n${notes}`);
  process.exit(0);
}

if (output('git', 'status', '--porcelain')) {
  fail('コミットしていない変更があります。');
}
const commit = output('git', 'rev-parse', 'HEAD');
if (!output('git', 'branch', '--remotes', '--contains', commit)) {
  fail('現在のコミットが GitHub にありません。git push を実行してください。');
}

console.log(output('gh', 'release', 'create', tag, ...FILES, '--title', tag, '--notes', notes, '--target', commit));
