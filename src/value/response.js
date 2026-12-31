// API の応答の項目に設定する値の取得。

/** 応答を返す処理をたどり、項目に設定する値の式を求めるメソッド。 */
export const responseMethods = {
  /** id は API、path は項目の経路（一覧の要素は、一覧の項目に続けて指定する）。求められない場合は null。 */
  response(id, path) {
    const a = this.v.api[id];
    if (!a?.[0]) {
      return null;
    }
    // 応答の全体の式は、API ごとに1回だけ求める
    this.roots ??= new Map();
    this.budget = 4e5;
    this.stack = [];
    this.map = null;
    let e = this.roots.get(id);
    if (e === undefined) {
      const args = a[1].map((x) => (x ? { k: 'req', s: x[0], p: x[1] ? [x[1]] : [] } : { k: 'par', n: '' }));
      const th = a[2] ? { k: 'req', s: 'query', p: [], th: 1 } : undefined;
      e = this.call([a[0]], th, args, 0) || null;
      this.roots.set(id, e);
    }
    this.budget = 6e4;
    for (const p of e ? path : []) {
      e = this.field(this.content(e), p, '');
      // 応答の型に含まれない項目
      if (e?.k === 'f' && e.n === p && e.r.k === 'new' && this.v.recs[e.r.o]?.includes(p) === false) {
        return null;
      }
    }
    return e;
  },
};
