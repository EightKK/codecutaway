// 画面の式の中の、項目を表す部分の読み取り。

/** 式の中の、項目を表す部分（lot.lotNo など）。 */
export function pathIn(e) {
  const s = e
    .replace(/#?\w+[:.]\w+\(/g, '(')
    .replace(/\b(empty|not|and|or|eq|ne|lt|gt|le|ge|null|true|false|new)\b/g, ' ')
    .replace(/'[^']*'|"[^"]*"/g, ' ');
  const l = [...s.matchAll(/[A-Za-z_][\w]*(?:\??\.[A-Za-z_]\w*|\[[^\]]*\])*/g)].map((m) => m[0]);
  const x = l.find((y) => /[.[]/.test(y)) || l[0];
  return x ? x.replace(/\[(\w+)\]|\[[^\]]*\]/g, (z, k) => (k && !/^\d+$/.test(k) ? '.' + k : '')).split(/\??\./) : [];
}
