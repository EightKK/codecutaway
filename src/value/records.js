// レコード・エンティティ・jOOQ の文からの値の取得。
import { NEXT } from '../common/next.js';
import { MAX_NEST, PL, TERM, UN, alts, cv, jq, nPar } from './common.js';

/** レコード・エンティティ・jOOQ の文から値を求めるメソッド。 */
export const recordMethods = {
  jooq(o, n, r, a, d, i, fr) {
    const jx = { self: this, o, n, r, a, d, i, fr };
    let handled = jooqQuery(jx);
    if (handled !== NEXT) {
      return handled;
    }
    return jooqRow(jx);
  },

  /** ラムダ式に渡す要素。キーの分かる Map の場合は、1件ずつに分ける。 */
  elems(el, fr, id, na) {
    if (el < 0) {
      return [null];
    }
    const s = this.x[el];
    if (s?.[0] === 'el' && nPar(id) - na === 2) {
      const m = cv(this.E(s[1], fr, 3));
      if (m.k === 'obj' && /^java\/util\/.*Map$/.test(m.o)) {
        const l = this.ents(m).filter((z) => z.key);
        if (l.length > 1 && l.length <= 80) {
          return l.map((z) => ({ ...cv(z.e), key: z.key }));
        }
      }
    }
    return [this.content(this.E(el, fr, 3))];
  },

  /** Map のキー（文字列・Name）で指定したカラム。 */
  keyCol(t, k) {
    let y = cv(k);
    if (y?.k === 'x' && y.n === 'field' && jq(y.o)) {
      y = cv(y.a[0]);
    }
    if (y?.k === 'x' && y.n === 'name') {
      y = cv(y.a[y.a.length - 1]);
    }
    if (y?.k === 'arr') {
      y = cv(y.a[y.a.length - 1]);
    }
    const c = typeof y?.v === 'string' ? y.v.toLowerCase() : null;
    return c && t && this.v.tc?.[t]?.some((x) => x.toLowerCase() === c) ? c : '?';
  },

  row(e) {
    const y = cv(e);
    return y?.k === 'row' ? y : null;
  },

  // ---------- 変更されたレコード・一覧 ----------
  ents(o) {
    const l = this.ents2(o.x, o.fr, 0);
    return o.al ? [...l, ...o.al.flatMap(([x, f]) => this.ents2(x, f, 0))] : l;
  },

  /** 呼び出し先で作成したオブジェクトに、呼び出し元で設定した値を対応付ける（ビルダー・ファクトリーなど）。 */
  alias(v, x, fr) {
    const M = this.v.m[fr.m];
    if (!M) {
      return v;
    }
    this.als ??= new Map();
    let U = this.als.get(fr.m);
    if (!U) {
      this.als.set(
        fr.m,
        (U = new Set([
          ...(M.u || []).map((z) => z[0]),
          ...(M.s || []).filter((z) => !z[6] && z[0].some((i) => this.v.m[i]?.u)).flatMap((z) => [z[2], ...z[1]]),
        ])),
      );
    }
    if (!U.has(x)) {
      return v;
    }
    const go = (e) => {
      const y = cv(e);
      return y.k === 'obj' || ((y.k === 'req' || y.k === 'row' || y.k === 'ses') && !y.leaf)
        ? { ...y, al: [...(y.al || []), [x, fr]].slice(-6) }
        : y.k === 'alt' && y.a.length < 6 && y.a.some((z) => /^(obj|req|row|ses)$/.test(cv(z).k))
          ? { ...y, a: y.a.map(go) }
          : e;
    };
    return go(v);
  },

  ents2(x, fr, d) {
    if (!fr || x < 0 || d > 5) {
      return [];
    }
    const kk = (this.raw ? 'e' : 'E') + x;
    if (fr.memo.has(kk)) {
      return fr.memo.get(kk);
    }
    if (this.nest > MAX_NEST || this.budget < 0) {
      return [];
    }
    fr.memo.set(kk, PL);
    this.nest++;
    try {
      // 呼び出し先をたどるたびに一覧が大きくなるため、要素の件数も評価の量に含める
      const l = this.ents3(x, fr, d, kk);
      this.budget -= 1 + (l.length >> 2);
      return l;
    } finally {
      this.nest--;
    }
  },

  ents3(x, fr, d, kk) {
    const M = this.v.m[fr.m];
    const out = [];
    const mn = this.mn;
    if (!M) {
      return out;
    }
    const late = (l, c) => {
      const u = [
        ...(M.s || []).filter((z) => z[3] > l && (z[2] === x || z[1].includes(x))).map((z) => z[4]),
        ...(M.v || []).filter((z) => z.l > l && z.e === x).map((z) => z.c),
      ];
      return u.length ? u.some((z) => c.some((j) => !z.includes(j))) : d > 0 && c.length > 0;
    };
    // 一覧の要素の属性など、式を通して取り出した一覧への追加
    const N = this.x[x];
    const nw = N?.[0] === 'new' && /^java\/util\//.test(N[1]);
    const near = (r) => {
      const n = this.x[r];
      if (
        !nw ||
        this.nr ||
        !n ||
        !/^[mx]$/.test(n[0]) ||
        n[n[0] === 'm' ? 2 : 3] < 0 ||
        !/^(m|x|f|el)$/.test(this.x[n[n[0] === 'm' ? 2 : 3]]?.[0])
      ) {
        return false;
      }
      const same = (z, k = 0) => {
        z = cv(z);
        return z.k === 'obj'
          ? z.x === x && z.fr?.m === fr.m
          : z.k === 'alt' && k < 3 && z.a.some((y) => same(y, k + 1));
      };
      this.nr = 1;
      try {
        return same(this.E(r, fr, 3));
      } finally {
        this.nr = 0;
      }
    };
    const on = (r) => r === x || (this.x[r]?.[0] === 'alt' && this.x[r][2].includes(x)) || near(r);
    for (const [r, k, t, q, a, c, l] of M.u || []) {
      if (!on(r)) {
        continue;
      }
      this.mn = q;
      const E = (j) => this.E(j, fr, 3);
      const C = this.conds(c, fr, 3);
      const n0 = out.length;
      if (k === 'cia') {
        const key = E(a[0]);
        const f = E(a[q === 'merge' ? 2 : 1]);
        let e =
          q === 'merge' ? E(a[1]) : q === 'replace' ? f : this.apply(f, q === 'computeIfAbsent' ? [key] : [key, UN], 3);
        if (q === 'merge') {
          const z = cv(f);
          if (z.k === 'lam' && /^(add|sum|plus)$/.test(z.n)) {
            e = { k: 'acc', i: { k: 'c', v: 0 }, a: [e] };
          }
        } else {
          const z = cv(e);
          e = z.k === 'obj' ? { ...z, al: [...(z.al || []), [a[3], fr]].slice(-6) } : this.alias(e, a[3], fr);
        }
        out.push({ key, e, c: C, l, m: fr.m });
        continue;
      }
      if (k === 'cp') {
        out.push({ cp: E(a[0]), fl: q || 0, e: UN, c: C, l, m: fr.m });
      } else if (k === 'fld') {
        out.push({ fld: q, e: E(a[0]), c: C, l, m: fr.m });
      } else if (k === 'set') {
        out.push({ t, q, e: E(a[0]), c: C, l, m: fr.m });
      } else if (k === 'put') {
        const f = cv(E(a[0]));
        out.push({ key: f, t: f.k === 'q' ? f.t : 0, q: f.k === 'q' ? f.c : 0, e: E(a[1]), c: C, l, m: fr.m });
      } else if (k === 'all') {
        const v = cv(E(a[0]));
        if (v.k === 'obj') {
          out.push(...this.ents(v));
        } else {
          out.push({ e: this.content(v), c: C, l, m: fr.m });
        }
      } else {
        out.push({ e: E(a[a.length - 1]), c: C, l, m: fr.m });
      }
      if (c.length && out.length > n0 && late(l, c)) {
        for (let j = n0; j < out.length; j++) {
          out[j].opt = 1;
        }
      }
    }
    for (const [ids, a, r, , c, el, fo] of M.s || []) {
      if (fo) {
        continue;
      }
      if (r === x && x >= 0) {
        for (const id of ids) {
          const T = this.v.m[id];
          if (!T || (!T.u && !T.s) || this.stack.filter((z) => z === id).length > 1) {
            continue;
          }
          const f = this.frame(
            id,
            a.map((j) => this.E(j, fr, 3)),
            this.E(r, fr, 3),
            el >= 0 ? this.content(this.E(el, fr, 3)) : null,
          );
          const ti = (this.thi ??= this.x.findIndex((z) => z[0] === 'this'));
          this.stack.push(id);
          if (ti >= 0) {
            out.push(...this.ents2(ti, f, d + 1).map((z) => ({ ...z, c: [...this.conds(c, fr, 3), ...z.c] })));
          }
          this.stack.pop();
        }
      }
      if (!a.includes(x)) {
        continue;
      }
      for (const id of ids) {
        const T = this.v.m[id];
        if (!T || (!T.u && !T.s) || this.stack.filter((z) => z === id).length > 1) {
          continue;
        }
        for (const ev of this.elems(el, fr, id, a.length)) {
          const f = this.frame(
            id,
            a.map((j) => this.E(j, fr, 3)),
            this.E(r, fr, 3),
            ev,
          );
          a.forEach((j, i) => {
            if (j !== x) {
              return;
            }
            const pi = this.pidx(i);
            this.stack.push(id);
            for (const p of pi) {
              out.push(...this.ents2(p, f, d + 1).map((z) => ({ ...z, c: [...this.conds(c, fr, 3), ...z.c] })));
            }
            this.stack.pop();
          });
        }
      }
    }
    this.mn = mn;
    fr.memo.set(kk, out);
    return out;
  },

  pidx(i) {
    if (!this.pi) {
      this.pi = new Map();
      this.x.forEach((n, j) => {
        if (n[0] === 'p') {
          (this.pi.get(n[1]) || this.pi.set(n[1], []).get(n[1])).push(j);
        }
      });
    }
    return this.pi.get(i) || [];
  },

  /** MyBatis-Plus の UpdateWrapper の set・setSql・eq を、カラムごとの値と条件に分ける。該当しない場合は null。 */
  wrapper(e, d = 0) {
    e = cv(e);
    if (d > 40) {
      return null;
    }
    if (e.k === 'alt') {
      const l = e.a.map((x) => this.wrapper(x, d + 1)).filter(Boolean);
      return l.length ? l.sort((a, b) => b.set.length - a.set.length)[0] : null;
    }
    if (e.k === 'm' && e.v) {
      return this.wrapper(e.v, d + 1);
    }
    if (e.k === 'new') {
      return /UpdateWrapper$|UpdateChainWrapper$/.test(e.o) ? { set: [], w: [] } : null;
    }
    if (e.k === 'm') {
      return e.id && /\.(lambdaUpdate|update)\(\)/.test(String(e.id)) ? { set: [], w: [] } : null;
    }
    if (e.k !== 'x') {
      return null;
    }
    const b = e.r ? this.wrapper(e.r, d + 1) : null;
    if (!b) {
      return /^(lambdaUpdate|update)$/.test(e.n) && /baomidou|mybatisplus/.test(e.o) ? { set: [], w: [] } : null;
    }
    const a = e.a;
    const col = (x) => {
      x = x && cv(x);
      return x?.k === 'lam' && x.g
        ? x.g[1]
        : x?.k === 'c' && typeof x.v === 'string' && /^[\w.`"]+$/.test(x.v)
          ? x.v.replace(/^.*\./, '').replace(/[`"]/g, '')
          : null;
    };
    if (/^(set|eq|ne|gt|ge|lt|le|in|isNull|isNotNull)$/.test(e.n)) {
      const i = col(a[0]) !== null ? 0 : 1;
      const c = col(a[i]);
      if (!c) {
        return { ...b, un: e.n === 'set' ? 1 : b.un };
      }
      const cond = i ? [a[0]] : [];
      if (e.n === 'set') {
        return { ...b, set: [...b.set, { c, e: a[i + 1] || UN, cs: cond }] };
      }
      if (e.n === 'eq' && !i && cv(a[0]).g) {
        return { ...b, w: [...b.w, { k: 'cmp', o: '==', a: [{ k: 'q', t: cv(a[0]).g[0], c }, a[1] || UN] }] };
      }
      return b;
    }
    if (e.n === 'setSql') {
      const s = cv(a[a.length - 1]);
      const t = cv(a[0]).k === 'c' && typeof cv(a[0]).v === 'string' ? cv(a[0]).v : s.v;
      const m = /^\s*[`"]?(\w+)[`"]?\s*=\s*([\s\S]+)$/.exec(String(t ?? ''));
      return m ? { ...b, set: [...b.set, { c: m[1], e: this.sqlx(m[1], m[2]), cs: [] }] } : { ...b, un: 1 };
    }
    return b;
  },

  /** setSql に書いた「カラム ± 値」の式。 */
  sqlx(c, t) {
    const m = /^\s*(\w+)\s*([-+*/])\s*(\d+)\s*$/.exec(t);
    return m
      ? {
          k: 'calc',
          n: m[2],
          a: [
            { k: 'q', t: '', c: m[1] },
            { k: 'c', v: +m[3] },
          ],
        }
      : /^\s*-?\d+\s*$/.test(t)
        ? { k: 'c', v: +t }
        : /^\s*'([^']*)'\s*$/.test(t)
          ? { k: 'c', v: t.trim().slice(1, -1) }
          : /^\s*now\(\)\s*$/i.test(t)
            ? { k: 'now' }
            : { k: 'c', v: t.trim() };
  },

  // ---------- 起点からの追跡 ----------
  /** 登録・更新を行う関数（ラムダ式）か。 */
  lamUp(e, d = 0) {
    e = cv(e);
    return !!e && (e.k === 'lam' ? this.up.has(e.id) : e.k === 'alt' && d < 4 && e.a.some((z) => this.lamUp(z, d + 1)));
  },
};

/** 検索の組み立てと、式の作成を扱う。 */
function jooqQuery(jx) {
  const { o, n, r, a, d, i, fr, self } = jx;

  const flat = (l) =>
    l.flatMap((x) => {
      const y = cv(x);
      return y.k === 'arr' ? flat(y.a) : [x];
    });
  const tab = (x) => {
    const y = cv(x);
    return y.k === 'T' ? y.t : null;
  };
  if (r?.k === 'alt' && r.a.some((x) => ['row', 'obj'].includes(cv(x).k))) {
    return alts(
      r.a.map((x) => self.jooq(o, n, cv(x), a, d, i, fr) || (cv(x).k === 'c' ? cv(x) : UN)).filter((x) => x.k !== '?'),
    );
  }
  if (n === 'nextval' && !r) {
    return { k: 'gen', n: '番号' };
  }
  if (n === 'excluded' && a[0]) {
    const q = cv(a[0]);
    const h = q.k === 'q' && fr && (self.v.m[fr.m]?.v || []).find((z) => /C/.test(z.op) && z.t === q.t && z.q === q.c);
    return h ? self.E(h.e, fr, d + 1) : { k: 'x', o: 'sql', n: `登録しようとした値（${self.tx(q)}）`, r: null, a: [] };
  }
  if (n === 'as' && r) {
    return r.k === 'T' || r.k === 'row' ? r : { ...r };
  }
  if (n === 'newRecord') {
    return { k: 'obj', x: i, fr, o: 'rec', t: tab(a[0]), b: a.length > 1 ? null : null };
  }
  if (/^(cast|coerce)$/.test(n) && r && a.length === 1 && /SQLDataType$|DataType$/.test(cv(a[0])?.o || '')) {
    return r;
  }
  if (n === 'copy' && r) {
    return { k: 'obj', x: i, fr, o: 'rec', b: r, copy: 1 };
  }
  if (/^(inline|val|value|cast|coerce|noCondition)$/.test(n) && (a[0] || r)) {
    return a[0] && cv(a[0]).k !== 'cls' ? a[0] : r || a[0];
  }
  if (n === 'mapping' && a.length === 1) {
    return { k: 'lam', map: a[0], cap: [] };
  }
  if (/^select/.test(n) && !/^(selectCount|selectOne|selectZero|selectFrom)$/.test(n)) {
    return { k: 'row', sel: flat(a), tb: [], w: [] };
  }
  if (n === 'selectCount') {
    return { k: 'row', sel: [{ k: 'x', o, n: 'count', r: null, a: [] }], tb: [], w: [] };
  }
  if (n === 'selectOne') {
    return { k: 'row', sel: [{ k: 'c', v: 1 }], tb: [], w: [] };
  }
  if (n === 'selectFrom') {
    return { k: 'row', all: tab(a[0]), tb: [tab(a[0])], w: [] };
  }
  if (n === 'insertInto') {
    return { k: 'row', ins: tab(a[0]), all: tab(a[0]), tb: [], w: [] };
  }
  if (n === 'update' && !r?.sel) {
    const t = tab(a[0]);
    if (t) {
      return { k: 'row', all: t, tb: [t], w: [], up: 1 };
    }
  }
  if (/^delete(From)?$/.test(n) && a[0] && tab(a[0])) {
    const t = tab(a[0]);
    return { k: 'row', all: t, tb: [t], w: [], dl: 1 };
  }
  if (n === 'fetchValue' && a[0]) {
    const q = self.row(a[0]);
    return q ? self.pick(q, q.sel?.[0] || UN) : a[0];
  }
  if (r?.k !== 'row' && TERM.test(n) && a[0] && tab(a[0])) {
    const t = tab(a[0]);
    return { k: 'row', all: t, tb: [t], w: a.slice(1) };
  }
  if (r?.k === 'obj' && /^(get|getValue)$/.test(n)) {
    const q = cv(a[0]);
    return q?.k === 'q' ? self.col(r, q.t, q.c) : UN;
  }
  if (r?.k === 'alt' && r.a.some((x) => ['row', 'obj'].includes(cv(x).k))) {
    return alts(
      r.a.map((x) => self.jooq(o, n, cv(x), a, d, i, fr) || (cv(x).k === 'c' ? cv(x) : UN)).filter((x) => x.k !== '?'),
    );
  }
  Object.assign(jx, { flat, tab });
  return NEXT;
}

/** 取得した行からの値の取り出しを扱う。 */
function jooqRow(jx) {
  const { o, n, r, a, d, flat, tab, self } = jx;

  if (r?.k === 'row') {
    const p = (e) => self.pick(r, e || UN);
    const byCol = (x) => {
      const q = cv(x);
      if (q.k === 'q') {
        const h = r.sel?.find((z) => {
          const y = cv(z);
          return y.k === 'q' && y.c === q.c && y.t === q.t;
        });
        return p(h || x);
      }
      if (q.k === 'c' && typeof q.v === 'number') {
        return r.sel ? p(r.sel[q.v]) : null;
      }
      if (q.k === 'c' && typeof q.v === 'string') {
        const h = r.sel?.find((z) => cv(z).c === q.v.toLowerCase());
        return h
          ? p(h)
          : {
              k: 'q',
              t: (r.tb.length > 1 && r.tb.find((t) => self.v.tc?.[t]?.includes(q.v.toLowerCase()))) || r.tb[0] || r.all,
              c: q.v.toLowerCase(),
              w: r.w,
            };
      }
      return p(x);
    };
    const m = /^(?:value|component)(\d+)$/.exec(n);
    if (m) {
      return r.sel ? p(r.sel[m[1] - 1]) : UN;
    }
    if (/^(get|getValue)$/.test(n) && a[0]) {
      return byCol(a[0]) || UN;
    }
    if (n === 'into') {
      return r;
    }
    if (
      n === 'field' &&
      a[0] &&
      typeof cv(a[0]).v === 'string' &&
      (r.sel?.some((z) => cv(z).c === cv(a[0]).v.toLowerCase()) ||
        r.tb.some((t) => self.v.tc?.[t]?.includes(cv(a[0]).v.toLowerCase())))
    ) {
      return byCol(a[0]);
    }
    if (/^(from|join|innerJoin|leftJoin|leftOuterJoin|rightJoin|crossJoin|fullJoin)$/.test(n)) {
      const q = self.row(a[0]);
      const ts = a.map(tab).filter(Boolean);
      return {
        ...r,
        tb: [...r.tb, ...ts, ...(q ? q.tb : [])],
        all: r.all || (!r.sel?.length ? ts[0] : null),
        w: q ? [...r.w, ...q.w] : r.w,
        ...(n === 'from'
          ? { fr2: [...ts, ...(q ? q.tb : [])] }
          : { st: 'on', jn: [...(r.jn || []), { t: ts[0] || (q ? q.tb.join('・') : ''), ty: n, on: [] }] }),
      };
    }
    if (n === 'on' || (r.st === 'on' && /^(and|or)$/.test(n))) {
      const l = (r.jn || []).slice();
      const z = l.pop();
      if (z) {
        l.push({
          ...z,
          on:
            n === 'or'
              ? [{ k: 'or', a: [z.on.length > 1 ? { k: 'and', a: z.on } : z.on[0], ...flat(a)] }]
              : [...z.on, ...flat(a)],
        });
      }
      return { ...r, jn: l, st: 'on', w: n === 'and' ? [...r.w, ...flat(a)] : r.w };
    }
    if (/^(where|and)$/.test(n)) {
      return { ...r, w: [...r.w, ...flat(a)], st: 'where', wq: [...(r.wq || []), ...flat(a)] };
    }
    if (n === 'or' && r.wq?.length) {
      return { ...r, wq: [{ k: 'or', a: [r.wq.length > 1 ? { k: 'and', a: r.wq } : r.wq[0], ...flat(a)] }] };
    }
    if (/^(andExists|andNotExists|whereExists|whereNotExists)$/.test(n)) {
      const x = {
        k: 'x',
        o: 'org/jooq/DSLContext',
        n: 'fetchExists',
        r: null,
        a: [],
        tb: self.row(a[0])?.tb || [],
        w: self.row(a[0])?.w,
      };
      return { ...r, st: 'where', wq: [...(r.wq || []), /Not/.test(n) ? { k: 'not', a: x } : x] };
    }
    if (/^for(NoKey)?(Update|Share)$|^forKeyShare$/.test(n)) {
      return { ...r, lk: { n, of: null, o: '' } };
    }
    if (r.lk && n === 'of') {
      return { ...r, lk: { ...r.lk, of: a.map(tab).filter(Boolean) } };
    }
    if (r.lk && /^(skipLocked|noWait)$/.test(n)) {
      return { ...r, lk: { ...r.lk, o: n } };
    }
    if (/^(groupBy|orderBy|having|limit)$/.test(n)) {
      return { ...r, st: n, ...(n === 'orderBy' ? { ob: flat(a) } : {}) };
    }
    if (/^returning/.test(n)) {
      return { ...r, sel: a.length ? flat(a) : r.sel, w: r.ins ? [] : r.w };
    }
    if (/^fetch(Map|Groups)$/.test(n)) {
      const v = a[1] ?? null;
      const kq = a[0] && cv(a[0]);
      const K = (z) => (z && kq?.k === 'q' ? { ...cv(z), key: byCol(a[0]) } : z);
      if (!v) {
        return K(r);
      }
      const q = cv(v);
      return K(q.k === 'lam' ? self.apply(v, [r], d) : q.k === 'cls' ? r : byCol(v) || r);
    }
    if (TERM.test(n) || n === 'map') {
      if (!a.length) {
        return r.sel?.length === 1 && n === 'fetchValue' ? p(r.sel[0]) : r;
      }
      const q = cv(a[0]);
      if (q.k === 'lam') {
        return self.apply(a[0], [r], d);
      }
      if (q.k === 'cls') {
        return r.sel?.length === 1 && /^java\//.test(q.o) ? p(r.sel[0]) : r;
      }
      if (q.k === 'c' || q.k === 'q') {
        return byCol(a[0]) || UN;
      }
      return q.k === 'x' || q.k === 'alt' ? p(a[0]) : r;
    }
    if (/^(fetchExists|fetchCount|execute|executeInsert)$/.test(n)) {
      return { k: 'x', o, n, r: null, a: [], w: r.w, tb: r.tb };
    }
    if (
      /^(intoOptional|on|orderBy|groupBy|having|limit|offset|forUpdate|forShare|forNoKeyUpdate|of|skipLocked|noWait|wait|asTable|with\w*|union|unionAll|set|setNull|values|columns|onConflict\w*|doNothing|doUpdate|or|onKey|using|seek|coerce|fetchSize|window|partitionBy|unique|excluded|asMultiset|orElseThrow|get|stream|iterator|first|toList|next)$/.test(
        n,
      )
    ) {
      return r;
    }
    if (n === 'asField') {
      return r.sel?.length ? p(r.sel[0]) : UN;
    }
    return null;
  }
  if (/^(fetchExists|fetchCount)$/.test(n)) {
    const q = a[0] && (self.row(a[0]) || (tab(a[0]) && { tb: [tab(a[0])], w: a.slice(1) }));
    return { k: 'x', o, n, r: null, a: [], w: q?.w, tb: q?.tb };
  }
  if (n === 'multiset' || n === 'field') {
    const q = a[0] && self.row(a[0]);
    if (q?.sel?.length === 1) {
      return self.pick(q, q.sel[0]);
    }
  }
  return null;
}
