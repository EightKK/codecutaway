// AI 向けの出力で使用する、Markdown の作成。
import { jp } from './kinds.js';
import { srcText } from './source.js';

const LANG = [
  [/\.java$/, 'java'],
  [/\.py$/, 'python'],
  [/\.vue$/, 'vue'],
  [/\.tsx?$/, 'ts'],
  [/\.jsx?$/, 'js'],
  [/\.sql$/, 'sql'],
  [/\.xml$/, 'xml'],
];

const cell = (s) =>
  String(s ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\n+/g, '<br>');
export const row = (r) => `| ${r.map(cell).join(' | ')} |`;
export const tableHead = (H) => `${row(H)}\n|${H.map(() => '---').join('|')}|`;
export const table = (H, R) => [tableHead(H), ...R.map(row)].join('\n');

/** 要素のソースコード。ソースコードを含まない解析結果の場合は、空文字を返す。 */
export function sourceBlock(n) {
  const t = srcText(n);
  if (!t) {
    return '';
  }
  // ソースに ``` を含む場合は、区切りを長くする
  const mark = '`'.repeat(Math.max(3, ...(t.match(/`{3,}/g) || []).map((x) => x.length + 1)));
  return `### ${n.n}\n\n${jp(n) ? jp(n) + '\n\n' : ''}\`${n.f}:${n.l}\`\n\n${mark}${LANG.find(([re]) => re.test(n.f))?.[1] || ''}\n${t}\n${mark}\n`;
}
