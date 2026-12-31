// API ごとの更新内容と、状態の遷移の取得。
import { bothRange, cv, fixed } from './common.js';

/** API ごとの、状態の遷移と更新内容を求めるメソッド。 */
export const moveMethods = {
  /** 起点から実行する更新による、状態の変更（変更前の状態の範囲と、変更後の状態）。sel は対象のカラムを選ぶ関数。 */
  moves(mid, args, th, sel) {
    const o = [];
    const seen = new Set();
    const wr = [];
    const none = (r) => !r || (r.n && !r.s.size);
    this.fl = 1;
    try {
      this.run(mid, args, {
        th,
        only: 1,
        tr: ({ t, q, op, e, cs, w, l, m, path, g }) => {
          if (!t || !q || q === '?' || q === '*' || !sel(t, q)) {
            return;
          }
          const st = this.stack;
          this.stack = st.slice();
          const gc = op === 'C' ? [] : this.guards(g);
          this.uni = null;
          this.tg = this.target(w, t);
          const done = [];
          for (const z of this.leaves(e)) {
            const v = cv(z.e);
            if (z.cs.some((c) => fixed(c) === false)) {
              continue;
            }
            if (v?.k === 'q' && v.t === t && v.c === q) {
              continue;
            }
            const con =
              v?.k === 's' && v.j !== undefined
                ? { o: v.o, n: v.n }
                : v?.k === 'c' && typeof v.v !== 'boolean'
                  ? { n: v.v === null ? 'NULL' : String(v.v) }
                  : null;
            if (v?.k === 'c' && v.v === null && v.mb) {
              continue;
            }
            let from = null;
            let how = '';
            let side = null;
            if (op !== 'C') {
              // 更新する行の条件、更新を囲む条件、更新前のチェックの順に優先する。両立しない条件は、別の行の条件として除く
              const R = (l) =>
                l.reduce((p, c) => {
                  const y = this.range(c, t, q);
                  if (none(y)) {
                    return p;
                  }
                  const x = bothRange(p, y);
                  return x.n || x.s.size ? x : p;
                }, null);
              const put = (r, k) => {
                if (none(r)) {
                  return;
                }
                const x = bothRange(from, r);
                if (!x.n && !x.s.size) {
                  return;
                }
                from = x;
                how ||= k;
              };
              put(R(w), 'w');
              const own = !none(from);
              // 同じ処理の中で、同じ行に直前に設定した状態
              if (!own) {
                const all = [...cs, ...gc];
                let ks = null;
                const has = (c) => all.includes(c) || (ks ??= new Set(all.map((z) => this.key(z)))).has(this.key(c));
                for (let i = wr.length - 1; i >= 0 && !how; i--) {
                  const p = wr[i];
                  if (
                    p.t === t &&
                    p.q === q &&
                    (p.m !== m || p.l !== l) &&
                    [...p.ids].some((x) => this.tg.ids.has(x)) &&
                    p.cs.every(has)
                  ) {
                    from = { n: 0, s: new Set(p.to) };
                    how = 'p';
                    this.uni ||= p.uni;
                  }
                }
              }
              if (how !== 'p') {
                put(this.taken(w, t, q), 'w');
                put(R([...cs, ...z.cs]), 'g');
                put(R(gc), 'g');
              }
              if (none(from)) {
                from = null;
                how = '';
                side = this.sides([...w, ...cs, ...z.cs, ...gc], t, q);
              }
            }
            if (con) {
              done.push(con);
            }
            const ct = [...new Set([...cs, ...z.cs].filter((c) => fixed(c) === null).map((c) => this.tx(c)))].filter(
              Boolean,
            );
            const r = {
              t,
              q,
              op,
              to: con,
              tx: con ? '' : this.tx(v),
              uni: con?.o || this.uni,
              from: from ? [from.n, [...from.s].sort()] : null,
              how,
              cs: ct,
              l,
              m,
              path: path.map((p) => p.m),
              ...(side ? { men: side.men, side: side.l } : {}),
            };
            Object.defineProperty(r, 'ce', { value: [...cs, ...z.cs].filter((c) => fixed(c) === null) });
            const k = JSON.stringify([t, q, op, r.to || r.tx, r.from, l, m]);
            if (seen.has(k)) {
              continue;
            }
            seen.add(k);
            o.push(r);
          }
          if (op === 'U' && done.length && this.tg.ids.size) {
            wr.push({
              t,
              q,
              m,
              l,
              ids: this.tg.ids,
              to: [...new Set(done.map((x) => x.n))],
              uni: done[0].o,
              cs: cs.slice(),
            });
          }
          this.stack = st;
        },
      });
    } finally {
      this.fl = 0;
      this.tg = null;
    }
    return o;
  },

  /** 状態を確認する条件の有無（men）と、ほかの区分値を確認する条件（l＝[テーブル, カラム, 指定以外か, 値]）。 */
  sides(cs, t, q) {
    const F = new Map();
    const seen = new Set();
    const ms = new Set();
    let men = 0;
    const go = (e, d) => {
      if (!e || typeof e !== 'object' || d > 9 || seen.has(e)) {
        return;
      }
      seen.add(e);
      if (Array.isArray(e)) {
        for (const z of e) {
          go(z, d);
        }
        return;
      }
      if (e.k === 'new') {
        return;
      }
      if (e.k === 'q') {
        if (e.t === t && e.c === q) {
          men = 1;
        } else {
          F.set(e.t + '.' + e.c, [e.t, e.c]);
        }
        return;
      }
      for (const k of ['a', 'r', 'v', 'c', 'e']) {
        if (e[k] && typeof e[k] === 'object') {
          go(e[k], d + 1);
        }
      }
      // 呼び出したメソッドの中の条件
      if (e.k === 'm' && !men && ms.size < 60) {
        const id = Array.isArray(e.id) ? e.id[0] : e.id;
        if (!ms.has(id)) {
          ms.add(id);
          const n = F.size;
          const l = this.rets(e);
          for (const z of l || []) {
            for (const c of z.cs) {
              go(c, d + 1);
            }
            if (/^(m|cmp|and|or|not|alt|case|x)$/.test(cv(z.e)?.k)) {
              go(z.e, d + 1);
            }
          }
          if (F.size > n) {
            for (const k of [...F.keys()].slice(n)) {
              F.delete(k);
            }
          }
        }
      }
    };
    for (const c of cs) {
      go(c, 0);
    }
    const l = [];
    const u0 = this.uni;
    for (const [a, b] of [...F.values()].slice(0, 40)) {
      this.uni = null;
      let r = null;
      for (const c of cs) {
        const y = this.range(c, a, b);
        if (!y || (y.n && !y.s.size)) {
          continue;
        }
        const x = bothRange(r, y);
        if (x.n || x.s.size) {
          r = x;
        }
      }
      if (r && this.uni && !r.s.has('NULL') && r.s.size) {
        l.push([a, b, r.n, [...r.s].sort(), this.uni]);
      }
    }
    this.uni = u0;
    return { men, l };
  },

  apiMoves(id, sel) {
    const a = this.v.api[id];
    return a
      ? this.moves(
          a[0],
          a[1].map((x) => (x ? { k: 'req', s: x[0], p: x[1] ? [x[1]] : [] } : { k: 'par', n: '' })),
          a[2] ? { k: 'req', s: 'query', p: [], th: 1 } : undefined,
          sel,
        )
      : [];
  },

  apiQueries(id) {
    const a = this.v.api[id];
    return a
      ? this.queries(
          a[0],
          a[1].map((x) => (x ? { k: 'req', s: x[0], p: x[1] ? [x[1]] : [] } : { k: 'par', n: '' })),
          a[2] ? { k: 'req', s: 'query', p: [], th: 1 } : undefined,
        )
      : [];
  },

  apiReach(id, cut) {
    const a = this.v.api[id];
    return a
      ? this.reach(
          a[0],
          a[1].map((x) => (x ? { k: 'req', s: x[0], p: x[1] ? [x[1]] : [] } : { k: 'par', n: '' })),
          a[2] ? { k: 'req', s: 'query', p: [], th: 1 } : undefined,
          cut,
        )
      : null;
  },

  api(id, opt) {
    const a = this.v.api[id];
    if (!a) {
      return [];
    }
    return this.run(
      a[0],
      a[1].map((x) => (x ? { k: 'req', s: x[0], p: x[1] ? [x[1]] : [] } : { k: 'par', n: '' })),
      a[2] ? { ...opt, th: { k: 'req', s: 'query', p: [], th: 1 } } : opt,
    );
  },
};

/** 分岐を記録したテーブルの操作。キーは「メソッド|テーブル」、値は「行・操作」の集合。 */
export function dbRec(val) {
  const rec = new Map();
  for (const m of Object.values(val.m)) {
    for (const [l, op, , ts, nid] of m.db || []) {
      for (const t of ts) {
        const k = nid + '|' + t;
        (rec.get(k) || rec.set(k, new Set()).get(k)).add(l + op);
      }
    }
  }
  return rec;
}

/** 起点（API・メソッド）から届くテーブルの操作のうち、実行されないものと、対象に確定するものを求める。k：実行される操作（空は実行されない）、s：確定。 */
export function reachDiff(V, rec, id, api, near) {
  const R = api ? V.apiReach(id) : V.v.m[id.slice(2)] ? V.reach(id.slice(2), []) : null;
  if (!R) {
    return null;
  }
  const k = [];
  const s = [];
  for (const e of near) {
    const key = e.s + '|' + e.t;
    const w = rec.get(key);
    if (!w || !(e.ls || []).length || !e.ls.every(([l, op]) => w.has(l + op))) {
      continue;
    }
    const h = R.get(key);
    const op = [...e.op].filter((x) => h?.op.includes(x)).join('');
    if (op.length < e.op.length) {
      k.push([key, op]);
    }
    if (op && e.c && h.one) {
      s.push(key);
    }
  }
  const l = [...(R.lk || [])];
  return k.length || s.length || l.length ? { k, s, l } : null;
}
