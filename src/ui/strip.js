// ソースコードを含めずに保存する場合の、解析結果からの SQL とコメントの除外。

/** SQL の文、または連結して使用する SQL の一部。 */
const SQL =
  /\bselect\s[\s\S]*\sfrom\s|\binsert\s+into\s|\bupdate\s+\S+\s+(\S+\s+)?set\s|\bdelete\s+from\s|\bmerge\s+into\s|\bwith\s+\S+\s+as\s*\(|^\s*(select|from|where|and|or|having|union|set|values|on|((inner|cross|(left|right|full)(\s+outer)?)\s+)?join|(order|group)\s+by)[\s(]/i;
const MASK = '（SQL）';
/** 識別子と接続の両端。ほかの要素から参照するため、変更しない。 */
const KEEP = new Set(['id', 's', 't']);

function mask(x) {
  if (typeof x === 'string') {
    return SQL.test(x) ? MASK : x;
  }
  if (Array.isArray(x)) {
    return x.map(mask);
  }
  if (x && typeof x === 'object') {
    return Object.fromEntries(
      Object.entries(x).map(([k, v]) => [k, KEEP.has(k) && typeof v === 'string' ? v : mask(v)]),
    );
  }
  return x;
}

/** 「SQL の一部が実行時に決まります: select …」のような文から、SQL だけを除く。 */
const message = (x) => (SQL.test(x.m.replace(/^[^:]*: /, '')) ? { ...x, m: x.m.split(': ')[0] } : x);

/** アノテーション。SQL を含む場合は、名前だけを残す。 */
export const annotation = (a) => (SQL.test(a.replace(/^@[^(]*\(/, '')) ? a.split('(')[0] : a);

/** 要素の説明。テーブルとカラムの論理名は残し、ソースのコメントから取得した説明を除く。 */
const node = (n) => ({
  ...mask({ ...n, a: null, d: null }),
  d: n.k === 'table' || n.k === 'view' || !n.f ? n.d : '',
  ...(n.a ? { a: n.a.map(annotation) } : {}),
});

/** ソースコード、SQL、コメントを除いた解析結果。元の解析結果は変更しない。 */
export function withoutSource(r) {
  const { nodes, issues, cls, val, diag, screens, ...rest } = { ...r, files: {} };
  const methods = val && Object.fromEntries(Object.entries(val.m).map(([k, { sy, ...m }]) => [k, m]));
  return {
    ...mask(rest),
    nosrc: 1,
    ...(screens ? { screens } : {}),
    nodes: nodes.map(node),
    issues: issues.map(message),
    cls: cls && Object.fromEntries(Object.entries(cls).map(([k, c]) => [k, { ...c, d: '' }])),
    val: val && mask({ ...val, m: methods }),
    diag: diag && { ...diag, c: diag.c.map((c) => (c.rows ? { ...c, rows: c.rows.map(message) } : c)) },
  };
}
