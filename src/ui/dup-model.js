// 共通化の候補。重複するコードと、重複する更新を求める。
import { areaName } from './areas.js';
import { clones } from './clones.js';
import { areaModel, depModel } from './deps.js';
import { both } from './kinds.js';
import { G } from './model.js';
import { sameUpdates } from './same-updates.js';
import { ctxText, mNode, opNm, opsOf, updatesOf, wtText } from './updates.js';

/** コードの重複の種類。[記号, 名称, 共通化の方法] */
export const CODE_KINDS = [
  ['same', '同じ', '同じ処理です。1つにまとめ、ほかの箇所から呼び出す方法を検討してください。'],
  ['var', '変数名が異なる', '変数名だけが異なる処理です。1つにまとめ、ほかの箇所から呼び出す方法を検討してください。'],
  [
    'val',
    '値・呼び出し先が異なる',
    '構造が同じ処理です。1つにまとめる場合は、異なる値・クラス・呼び出し先を引数にする方法を検討してください。',
  ],
];
export const kindName = (g) => CODE_KINDS.find(([k]) => k === g.kind)[1];
export const kindHint = (g) => CODE_KINDS.find(([k]) => k === g.kind)[2];
export const DIFF_KINDS = { val: '値', ref: 'クラス・関数など', var: '変数' };
export const CAUTION =
  '構造と値の一致から、機械的に検出した候補です。今後、別々に変更する可能性がある処理は、共通化しないことも検討してください。';

/** 要素が属する業務。判定できない場合と、共通部品の場合は空文字。 */
export function areaOf(n) {
  const { names, of } = areaModel();
  const a = names.length ? of.get(depModel().unitOf(n.id)) : null;
  return names.includes(a) ? areaName(a) : '';
}
const areasIn = (l) => [...new Set(l.map(areaOf).filter(Boolean))].sort();

/** 共通化した場合に減る行数の目安。 */
const gainOf = (g) => g.lines * (g.l.length - 1);

function codeList() {
  return clones()
    .map((g) => ({ ...g, areas: areasIn(g.l), gain: gainOf(g) }))
    .sort((a, b) => b.gain - a.gain || b.size - a.size || (a.l[0].n < b.l[0].n ? -1 : 1));
}

/** 更新の違いの説明。 */
export const updateDiff = (g) =>
  [g.values ? null : '値', g.where ? null : '対象の行', g.when ? null : '条件'].filter(Boolean).join('・');
/** 更新するテーブルと操作。 */
export const updateName = (g) => {
  const t = both(G.N.get('t:' + g.t) || { n: g.t });
  return `${t}${/\w$/.test(t) ? ' ' : ''}の${opNm(g.op)}`;
};
export const updateHint = (g) =>
  updateDiff(g)
    ? `同じカラムに、同じ値を設定する処理です。${updateDiff(g)}の一部が異なります。意図した違いか、一方で考慮が漏れていないかを確認してください。`
    : '同じカラムに、同じ値を設定する処理です。更新する処理を1つにまとめる方法を検討してください。';

/** すべての候補。{ code, upd, over } を返す。step は進捗の表示（途中で中止する場合は false を返す）。 */
export async function dupModel(step) {
  if (G.dup) {
    return G.dup;
  }
  const g0 = G;
  const code = codeList();
  const roots = G.r.nodes.filter(
    (n) => (n.k === 'api' || (n.k === 'method' && n.en)) && opsOf(n.id).some((o) => /[CU]/.test(o.op)),
  );
  const rows = [];
  let over = false;
  let t0 = Date.now();
  for (const [i, n] of roots.entries()) {
    if (Date.now() - t0 > 60) {
      if ((await step(i, roots.length)) === false || G !== g0) {
        return null;
      }
      t0 = Date.now();
    }
    const u = updatesOf(n.id);
    over ||= u.over;
    for (const r of u.rows) {
      rows.push({ ...r, wt: wtText(r), ctx: ctxText(r.ctx), by: n.id });
    }
  }
  const upd = sameUpdates(rows)
    .map((g) => ({ ...g, l: g.l.map((p) => ({ ...p, n: mNode(p.m) })) }))
    .filter((g) => g.l.every((p) => p.n))
    .map((g) => ({ ...g, areas: areasIn(g.l.map((p) => p.n)) }));
  return (G.dup = { code, upd, over });
}
