// 変更前後のファイルから、git diff の出力を作成する。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** before・after は、パスと内容の対応。ない場合は null にする。args は、git diff に追加する引数。 */
export function gitDiff(before, after, ...args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codecutaway-git-'));
  const git = (...a) =>
    execFileSync('git', ['-c', 'core.autocrlf=false', ...a], {
      cwd: dir,
      env: { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' },
    });
  const write = (files) => {
    for (const [name, text] of Object.entries(files)) {
      const file = path.join(dir, name);
      if (text === null) {
        fs.rmSync(file, { force: true });
      } else {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
      }
    }
    git('add', '-A');
  };
  try {
    git('init', '-q');
    write(before);
    git('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-q', '--allow-empty', '-m', 'before');
    write(after);
    return git('diff', '--cached', ...args);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
