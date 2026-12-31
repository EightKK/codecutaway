// 画面イメージのテストで共通して使用する処理。

/** 要素の木を、1行ずつの文字列にする。値は ＜取得元の項目＞ で表す。 */
export function outline(sc) {
  const out = [];
  const val = (v) =>
    v?.x ? v.x.map(val).join('') : v?.o ? v.o.map((i) => `＜${sc.o[i].p.join('.') || sc.o[i].t}＞`).join('') : `${v}`;
  const cond = ([g, i, not]) => ` [${sc.w[g].c[i]}${not ? '以外' : ''}${(sc.w[g].d === i) === !not ? '' : '：非表示'}]`;
  const walk = (l, d) => {
    for (const n of l || []) {
      if (typeof n === 'string' || !n.n) {
        out.push(' '.repeat(d) + (typeof n === 'string' ? n.trim() : val(n)));
        continue;
      }
      const w = (n.w || []).map(cond).join('');
      const v = n.a?.modelValue ?? n.a?.value;
      const shown = v === undefined || v === '' || v === null ? '' : ` =${val(v)}`;
      out.push(`${' '.repeat(d)}${n.n}${n.i ? ` 「${n.i.t}」` : ''}${shown}${w}`);
      walk(n.k, d + 1);
      Object.values(n.sl || {}).forEach((s) => walk(s, d + 1));
    }
  };
  walk(sc.k, 0);
  return out.filter((x) => x.trim());
}
/** ファイル名またはクラス名の末尾が一致する画面。 */
export const screen = (r, end) => Object.entries(r.screens.list).find(([k]) => k.endsWith(end))[1];
/** 要素の木の、すべての要素。 */
export const elements = (sc) => {
  const go = (l) => (l || []).flatMap((n) => (n.n ? [n, ...go(n.k)] : []));
  return go(sc.k);
};
