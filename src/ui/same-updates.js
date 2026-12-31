// 重複する更新の検出。別々のメソッドで、同じカラムに同じ値を設定している箇所を求める。

/** 登録日時・更新者などの、多くの更新に共通するカラム。これだけが一致する場合は、重複とみなさない。 */
const AUDIT =
  /^(created?|updated?|modified|inserted?|registered|regist|entry|ins|upd|reg|touroku|toroku|koushin|kousin|koshin)_?(at|on|by|date|datetime|dt|time|timestamp|ts|user|user_?id|id|nm|name|sha|nichiji|bi|pgm?(_?id)?)$|^(version|ver|lock_?version|row_?version)$/i;
/** 設定する値と更新するカラムが、この割合以上で一致する場合に、重複とみなす。 */
const RATE = 0.6;

/** 値の比較に使用する形式。リクエストの項目の名前は、API ごとに異なる場合があるため区別しない。 */
const valueKey = (x) => x.replace(/リクエストの[^\s（）()「」×÷+\-*/、]+/g, 'リクエスト');

/** 更新の行を、メソッド・テーブル・操作ごとにまとめる。by は起点（API など）の一覧。 */
export function placesOf(rows) {
  const m = new Map();
  for (const r of rows) {
    if (r.q === '?' || r.q === '*' || !r.m) {
      continue;
    }
    const k = [r.m, r.t, r.op].join('\n');
    const p =
      m.get(k) || m.set(k, { m: r.m, l: r.l, t: r.t, op: r.op, cols: new Map(), wt: [], ctx: [], by: [] }).get(k);
    p.l = Math.min(p.l, r.l);
    const put = (l, x) => l.includes(x) || l.push(x);
    put(p.cols.get(r.q) || p.cols.set(r.q, []).get(r.q), r.txt);
    r.wt.forEach((x) => put(p.wt, x));
    r.ctx.forEach((x) => put(p.ctx, x));
    put(p.by, r.by);
  }
  return [...m.values()];
}

/** 同じ値を設定するカラムと、一致する割合。 */
function matchOf(a, b) {
  const cols = [...new Set([...a.cols.keys(), ...b.cols.keys()])].filter((c) => !AUDIT.test(c));
  const same = cols.filter((c) => {
    const [x, y] = [a.cols.get(c), b.cols.get(c)];
    const keys = x && new Set(x.map(valueKey));
    return !!y && y.some((v) => keys?.has(valueKey(v)));
  });
  return cols.length ? same.length / cols.length : 0;
}

const sameSet = (l) => new Set(l.map((x) => [...new Set(x.map(valueKey))].sort().join('\n'))).size < 2;

/** 重複する更新の一覧。{ t, op, l, cols, where, when, values }[]。where・when・values は、対象の行・条件・値がすべて同じ場合に真。 */
export function sameUpdates(rows) {
  const groups = new Map();
  for (const p of placesOf(rows)) {
    const k = p.t + '\n' + p.op;
    (groups.get(k) || groups.set(k, []).get(k)).push(p);
  }
  const out = [];
  for (const l of groups.values()) {
    // 先頭の箇所と一致するものをまとめる。順につなぐと、似ていない箇所まで1つになるため、先頭とだけ比較する
    const rest = l.slice().sort((a, b) => b.cols.size - a.cols.size || (a.m < b.m ? -1 : 1));
    while (rest.length) {
      const top = rest.shift();
      const hit = rest.filter((p) => matchOf(top, p) >= RATE);
      if (!hit.length) {
        continue;
      }
      hit.forEach((p) => rest.splice(rest.indexOf(p), 1));
      const g = [top, ...hit].sort((a, b) => (a.m < b.m ? -1 : 1));
      const cols = [...new Set(g.flatMap((p) => [...p.cols.keys()]))];
      out.push({
        t: top.t,
        op: top.op,
        l: g,
        cols,
        values: cols.every((c) => sameSet(g.map((p) => p.cols.get(c) || []))),
        where: sameSet(g.map((p) => p.wt)),
        when: sameSet(g.map((p) => p.ctx)),
      });
    }
  }
  return out.sort((a, b) => b.l.length * b.cols.length - a.l.length * a.cols.length || (a.t < b.t ? -1 : 1));
}
