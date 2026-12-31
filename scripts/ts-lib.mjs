// TypeScript の標準ライブラリーの型定義を、1つの文字列にまとめる。
import fs from 'node:fs';

const DIR = new URL('../node_modules/typescript/lib/', import.meta.url);

/** ES2023 の型定義。参照先のファイルを展開し、コメントを除いて容量を減らす。 */
export function libText() {
  const seen = new Set();
  const read = (file) => {
    if (seen.has(file)) {
      return '';
    }
    seen.add(file);
    return fs
      .readFileSync(new URL(file, DIR), 'utf8')
      .replace(/\/\/\/ <reference lib="([^"]+)" \/>/g, (_, name) => read(`lib.${name}.d.ts`))
      .replace(/\/\/\/ <reference.*\n/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');
  };
  return read('lib.es2023.d.ts').replace(/\n\s*\n+/g, '\n');
}
