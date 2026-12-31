// 条件から、値の範囲を求める。
import { NEXT } from '../common/next.js';
import { bothRange, cv, fixed, unionRange } from './common.js';

/** 条件から、値の範囲と更新の対象の行を求めるメソッド。 */
export const rangeMethods = {
  /** 固定値（区分値・文字列・数値）の候補。固定値だけで構成されない場合は null。 */
  consts(e, d = 0) {
    e = cv(e);
    if (!e || d > 6) {
      return null;
    }
    const all = (l) => {
      const o = [];
      for (const z of l) {
        const r = this.consts(z, d + 1);
        if (!r) {
          return null;
        }
        o.push(...r);
      }
      return o;
    };
    if (e.k === 's') {
      return e.j !== undefined ? [e] : null;
    }
    if (e.k === 'c') {
      return e.v === null || typeof e.v === 'boolean' ? (e.v === null ? [] : null) : [e];
    }
    if (e.k === 'alt' || e.k === 'arr') {
      return all(e.a);
    }
    if (
      e.k === 'x' &&
      /^(of|asList|copyOf|unmodifiableSet|unmodifiableList|toList|stream|toArray|inline|val|value|toString|name|getValue|getCode)$/.test(
        e.n,
      )
    ) {
      return all([...(e.r && !(cv(e.r).k === '?') ? [e.r] : []), ...e.a]);
    }
    if (e.k === 'obj') {
      const l = this.ents(e);
      return l.length ? all(l.map((z) => z.e)) : null;
    }
    return null;
  },

  /** 式が同じ値を表すかを比べるための文字列。値が決まらない式は、比べても一致しない文字列にする。 */
  key(e, d = 0) {
    e = cv(e);
    const no = () => '?' + (this.kno = (this.kno || 0) + 1);
    const K = (z) => this.key(z, d + 1);
    if (!e || d > 8) {
      return no();
    }
    const W = (l) => (l || []).map(K).sort().join('&');
    if (e.k === 'q') {
      return `q:${e.t}.${e.c}{${W(e.w)}}`;
    }
    if (e.k === 'c') {
      return 'c:' + String(e.v);
    }
    if (e.k === 's') {
      return `s:${e.o}.${e.n}`;
    }
    if (e.k === 'req') {
      return `r:${e.s}.${(e.p || []).join('.')}`;
    }
    if (e.k === 'x') {
      return `x:${e.n}(${e.r ? K(e.r) : ''};${(e.a || []).map(K)})`;
    }
    if (e.k === 'm') {
      return `m:${e.id}(${e.r ? K(e.r) : ''};${(e.a || []).map(K)})`;
    }
    if (e.k === 'alt' && !e.phi) {
      return `a:${(e.a || []).map(K).sort()}`;
    }
    if (/^(and|or|cmp)$/.test(e.k)) {
      return `${e.k}${e.o || ''}(${e.a.map(K)})`;
    }
    if (e.k === 'not') {
      return `!${K(e.a)}`;
    }
    if (e.k === 'row') {
      return `w:${e.t || e.all}{${W(e.w)}}`;
    }
    if (e.k === 'arr') {
      return `[${e.a.map(K)}]`;
    }
    return no();
  },

  /** 更新する行を特定する条件。ids は「カラム＝値」、src は値を取得した行の条件。 */
  target(w, t) {
    const ids = new Set();
    const src = new Set();
    for (const c of this.flat(w)) {
      if (c?.k !== 'x' || !/^(eq|in|equal)$/.test(c.n) || cv(c.r)?.k !== 'q' || cv(c.r).t !== t || !c.a?.length) {
        continue;
      }
      const k = cv(c.r).c;
      const go = (e, d = 0) => {
        e = cv(e);
        if (!e || d > 4) {
          return;
        }
        if (e.k === 'alt' || e.k === 'arr') {
          e.a.forEach((z) => go(z, d + 1));
          return;
        }
        if (e.k === 'obj') {
          const y = this.content(e);
          if (cv(y).k !== 'obj') {
            go(y, d + 1);
          }
          return;
        }
        if (!(e.k === 'q' && !e.w?.length)) {
          ids.add(k + '=' + this.key(e));
        }
        if (e.k === 'q' && e.t === t && e.c === k && e.w?.length) {
          src.add(this.key({ k: 'row', t, w: e.w }));
        }
      };
      c.a.forEach((z) => go(z));
    }
    return { ids, src };
  },

  /** 取得した行が、更新する行と同じかを判定する。 */
  /** and で結合した条件を、個々の条件に分ける。 */
  flat(w, d = 0) {
    return w.flatMap((c) => {
      c = cv(c);
      return c?.k === 'x' && c.n === 'and' && d < 8 ? this.flat([c.r, ...(c.a || [])].filter(Boolean), d + 1) : [c];
    });
  },

  same(w, t) {
    const g = this.tg;
    if (!g || !w?.length) {
      return false;
    }
    if (g.src.size && g.src.has(this.key({ k: 'row', t, w }))) {
      return true;
    }
    for (const c of this.flat(w)) {
      if (
        c?.k === 'x' &&
        /^(eq|equal)$/.test(c.n) &&
        cv(c.r)?.k === 'q' &&
        cv(c.r).t === t &&
        c.a?.length === 1 &&
        g.ids.has(cv(c.r).c + '=' + this.key(c.a[0]))
      ) {
        return true;
      }
    }
    return false;
  },

  /** 行が取得できたことから決まる状態の範囲（更新する行と同じ行の場合だけ）。 */
  found(e, t, q, d) {
    e = cv(e);
    if (!e || d > 14) {
      return null;
    }
    if (e.k === 'alt') {
      const l = e.a.filter((z) => !(cv(z)?.k === 'c' && cv(z).v === null));
      let r = { n: 0, s: new Set() };
      if (!l.length) {
        return null;
      }
      for (const z of l) {
        const y = this.found(z, t, q, d + 1);
        if (!y) {
          return null;
        }
        r = unionRange(r, y);
      }
      return r;
    }
    let w = null;
    let fw = e.fw || [];
    if (e.k === 'row' || (e.k === 'q' && e.t === t)) {
      w = e.w;
    } else if (e.k === 'new') {
      for (const z of e.a || []) {
        const y = cv(z);
        if (y?.k === 'q' && y.t === t && y.w?.length) {
          w = y.w;
          fw = [...fw, ...(y.fw || [])];
          break;
        }
      }
    }
    if (!w || !this.same(w, t)) {
      return null;
    }
    return bothRange(
      [...w, ...fw].reduce((p, c) => bothRange(p, this.range(c, t, q, d + 1)), null),
      this.taken(w, t, q, 1),
    );
  },

  /** メソッドの戻り値と、その値を返す条件。 */
  rets(e) {
    const M = e?.k === 'm' && this.v.m[Array.isArray(e.id) ? e.id[0] : e.id];
    if (!M?.r || this.stack.includes(e.id) || (this.rn || 0) > 4) {
      return null;
    }
    this.stack.push(e.id);
    this.rn = (this.rn || 0) + 1;
    const f = this.frame(e.id, e.a, e.r);
    const o = M.r.map(([x, c]) => ({
      e: this.E(x, f),
      cs: this.conds(c, f),
      op: this.x[x]?.[0] === 'x' && this.x[x][1] === 'java/util/Optional' ? this.x[x][2] : '',
    }));
    this.stack.pop();
    this.rn--;
    return o;
  },

  /** 条件から、カラムの状態の範囲を求める。戻り値は { n：指定以外か, s：状態 }。範囲が決まらない場合は null。 */
  range(c, t, q, d = 0, N = 0) {
    const rx = { self: this, c, t, q, d, N };
    let handled = rangeBase(rx);
    if (handled !== NEXT) {
      return handled;
    }
    handled = rangeLogic(rx);
    if (handled !== NEXT) {
      return handled;
    }
    handled = rangeCompare(rx);
    if (handled !== NEXT) {
      return handled;
    }
    return rangeCall(rx);
  },

  /** Optional を返すメソッドが、値を返さなかったことから決まる状態の範囲（エラーの内容を Optional で返すチェックなど）。 */
  absent(e, t, q, d) {
    if (d > 12) {
      return null;
    }
    const l = this.rets(e);
    if (!l || l.length < 2) {
      return null;
    }
    let r = { n: 0, s: new Set() };
    let some = 0;
    for (const z of l) {
      if (z.op === 'of') {
        some = 1;
        continue;
      }
      let y = z.cs.reduce((p, c) => bothRange(p, this.range(c, t, q, d + 1)), null);
      if (z.op !== 'empty' && z.e?.k === 'm') {
        const w = this.absent(z.e, t, q, d + 1);
        if (w) {
          y = bothRange(y, w);
          some = 1;
        }
      }
      if (!y) {
        return null;
      }
      r = unionRange(r, y);
    }
    return some ? r : null;
  },

  /** 設定する値を、固定値ごとに、その値になる条件とともに分ける。 */
  leaves(e, cs = [], d = 0) {
    e = cv(e);
    if (!e || d > 8) {
      return [{ e, cs }];
    }
    const not = (c) => (cv(c)?.k === 'not' ? cv(c).a : { k: 'not', a: c });
    if (e.k === 'alt' && e.a.length) {
      return e.c && e.a.length === 2
        ? [
            ...(fixed(e.c) === false ? [] : this.leaves(e.a[0], [...cs, e.c], d + 1)),
            ...(fixed(e.c) === true ? [] : this.leaves(e.a[1], [...cs, not(e.c)], d + 1)),
          ]
        : e.a.flatMap((z) => this.leaves(z, cs, d + 1));
    }
    if (e.k === 'x' && /^(when|otherwise|else_)$/.test(e.n) && e.a.length) {
      const o = [];
      let y = e;
      let n = 0;
      while (y && y.k === 'x' && n++ < 20) {
        if (y.n === 'when' && y.a.length === 2) {
          o.unshift(...this.leaves(y.a[1], [...cs, y.a[0]], d + 1));
        } else if (y.n !== 'when') {
          o.push(...this.leaves(y.a[0], cs, d + 1));
        }
        y = cv(y.r);
      }
      return o;
    }
    if (e.k === 'm' && e.mp) {
      return this.leaves(e.v, cs, d + 1);
    }
    if (e.k === 'm') {
      const M = this.v.m[e.id];
      if (M?.r && !this.stack.includes(e.id)) {
        this.stack.push(e.id);
        const f = this.frame(e.id, e.a, e.r);
        const o = M.r.flatMap(([x, c]) => this.leaves(this.E(x, f), [...cs, ...this.conds(c, f)], d + 1));
        this.stack.pop();
        if (o.some((z) => ['s', 'c'].includes(cv(z.e)?.k))) {
          return o;
        }
      }
    }
    return [{ e, cs }];
  },

  /** 更新する行を取得したときの条件（WHERE と、一覧の絞り込み）から、状態の範囲を求める。 */
  taken(w, t, q, d = 0) {
    let o = null;
    if (d > 3) {
      return null;
    }
    for (let c of w) {
      c = cv(c);
      if (c?.k !== 'x' || !/^(eq|in|equal)$/.test(c.n) || cv(c.r)?.k !== 'q' || cv(c.r).t !== t || !c.a?.length) {
        continue;
      }
      const k = cv(c.r).c;
      const l = [];
      const go = (e, d = 0) => {
        e = cv(e);
        if (!e || d > 4) {
          return;
        }
        if (e.k === 'alt' || e.k === 'arr') {
          e.a.forEach((z) => go(z, d + 1));
        } else if (e.k === 'obj') {
          const y = this.content(e);
          if (cv(y).k !== 'obj') {
            go(y, d + 1);
          }
        } else if (e.k === 'q' && e.t === t && e.c === k) {
          l.push(e);
        } else if (!(e.k === 'q' && /_id$/.test(e.c) && e.t !== t)) {
          l.push(null);
        }
      };
      c.a.forEach((z) => go(z));
      if (!l.length) {
        continue;
      }
      let u = { n: 0, s: new Set() };
      const neg = (r) => ({ n: 1 - r.n, s: r.s });
      for (const e of l) {
        const r =
          e &&
          bothRange(
            [...(e.w || []), ...(e.fw || [])].reduce((p, z) => bothRange(p, this.range(z, t, q)), null),
            e.w?.length ? this.taken(e.w, t, q, d + 1) : null,
          );
        if (!r) {
          u = null;
          break;
        }
        u = neg(bothRange(neg(u), neg(r)));
      }
      o = bothRange(o, u);
    }
    return o;
  },
};

/** 条件を整理し、共通の処理を準備する。 */
function rangeBase(rx) {
  const { t, q, d, N, self } = rx;

  if (rx.c?.k === 'm' && d < 12) {
    const l = self.rets(rx.c);
    if (l && (l.length > 1 || !rx.c.v)) {
      let r = { n: 0, s: new Set() };
      for (const z of l) {
        const v = fixed(z.e);
        if (v !== null && v === !!N) {
          continue;
        }
        const y = bothRange(
          z.cs.reduce((p, x) => bothRange(p, self.range(x, t, q, d + 1)), null),
          self.range(z.e, t, q, d + 1, N),
        );
        if (!y) {
          r = null;
          break;
        }
        r = unionRange(r, y);
      }
      if (r) {
        return r;
      }
    }
  }
  rx.c = cv(rx.c);
  if (!rx.c || d > 14) {
    return null;
  }
  const col = (e, k = 0) => {
    e = cv(e);
    return (
      !!e &&
      ((e.k === 'q' && e.t === t && e.c === q && (!self.must || self.same(e.w, t))) ||
        (k < 3 &&
          e.k === 'x' &&
          !e.a?.length &&
          /^(get|name|toString|strip|trim|orElseThrow|orElse)$/.test(e.n) &&
          col(e.r, k + 1)) ||
        (k < 3 &&
          e.k === 'alt' &&
          e.a.length > 0 &&
          e.a.some((z) => col(z, k + 1)) &&
          (self.must || e.a.every((z) => col(z, k + 1) || (cv(z)?.k === 'c' && cv(z).v === null)))))
    );
  };
  const neg = (r) => r && { n: 1 - r.n, s: r.s };
  const end = (r) => (N ? neg(r) : r);
  const R = (z, n) => self.range(z, t, q, d + 1, n);
  const NONE = { n: 0, s: new Set() };
  const any = (l) => {
    let r = NONE;
    for (const y of l) {
      if (!y) {
        return null;
      }
      r = neg(bothRange(neg(r), neg(y)));
    }
    return r;
  };
  const all = (l) => l.reduce((p, y) => bothRange(p, y), null);
  const set = (l, n) => {
    const v = l && self.consts(l);
    if (!v || !v.length) {
      return null;
    }
    for (const z of v) {
      if (z.k === 's') {
        self.uni = z.o;
      }
    }
    return end({ n: n ? 1 : 0, s: new Set(v.map((z) => (z.k === 's' ? z.n : String(z.v)))) });
  };
  if (rx.c.k === 'c') {
    const v = rx.c.v === true || rx.c.v === 1 ? 1 : rx.c.v === false || rx.c.v === 0 ? 0 : -1;
    return v < 0 ? null : end({ n: v, s: new Set() });
  }
  Object.assign(rx, { col, end, R, NONE, any, all, set });
  return NEXT;
}

/** 否定・かつ・または・場合分けの範囲を求める。 */
function rangeLogic(rx) {
  const { N, col, end, R, NONE, any, all, self } = rx;

  if (rx.c.k === 'gd') {
    if (N || (self.gn || 0) > 2) {
      return null;
    }
    const M = self.v.m[rx.c.id];
    self.gn = (self.gn || 0) + 1;
    const m0 = self.must;
    self.must = 1;
    try {
      return all(self.guards([[rx.c.f, M, M.ge]]).map((z) => R(z, 0)));
    } finally {
      self.must = m0;
      self.gn--;
    }
  }
  if (rx.c.k === 'not') {
    return R(rx.c.a, 1 - N);
  }
  if (rx.c.k === 'and' || rx.c.k === 'or') {
    const l = rx.c.a.map((z) => R(z, N));
    return (rx.c.k === 'and') === !N ? all(l) : any(l);
  }
  if (rx.c.k === 'alt') {
    if (!rx.c.c || rx.c.a.length !== 2) {
      return null;
    }
    const no = (z) => {
      const v = fixed(z);
      return v !== null && v === !!N;
    };
    const [a, b] = rx.c.a;
    return any([no(a) ? NONE : bothRange(R(rx.c.c, 0), R(a, N)), no(b) ? NONE : bothRange(R(rx.c.c, 1), R(b, N))]);
  }
  if (rx.c.k === 'case') {
    return col(rx.c.e) ? end(rx.c.v ? { n: 0, s: new Set(rx.c.v) } : { n: 1, s: new Set(rx.c.x || []) }) : null;
  }

  return NEXT;
}

/** 比較の範囲を求める。 */
function rangeCompare(rx) {
  const { t, q, d, N, col, end, R, NONE, all, set, self } = rx;

  if (rx.c.k === 'cmp') {
    const eq = rx.c.o === '==' ? 0 : rx.c.o === '!=' ? 1 : -1;
    if (eq < 0 || !rx.c.a) {
      return null;
    }
    const [x, y] = rx.c.a;
    const z = col(x) ? y : col(y) ? x : null;
    if (!z) {
      const bo = (u) =>
        /^(cmp|and|or|not|m|alt|case)$/.test(cv(u)?.k) ||
        (cv(u)?.k === 'x' && /^(is|has|contains|equals|any|all|none|exists)/.test(cv(u).n));
      const n01 = (u) => {
        const v = cv(u);
        return v?.k === 'c' && (v.v === 0 || v.v === 1 || typeof v.v === 'boolean') ? +v.v : -1;
      };
      for (const [u, k] of [
        [x, y],
        [y, x],
      ]) {
        if (n01(k) >= 0 && bo(u)) {
          return R(u, (n01(k) ? 0 : 1) ^ eq ^ N);
        }
      }
      const o = cv(x)?.k === 'c' && cv(x).v === null ? y : cv(y)?.k === 'c' && cv(y).v === null ? x : null;
      if (!o) {
        return null;
      }
      const isN = (eq === 0) === !N;
      const l = self.rets(o);
      if (l && l.length > 1 && l.every((u) => /^[cs]$/.test(cv(u.e)?.k))) {
        let r = NONE;
        for (const u of l) {
          if ((cv(u.e).k === 'c' && cv(u.e).v === null) !== isN) {
            continue;
          }
          const w = all(u.cs.map((b) => R(b, 0)));
          if (!w) {
            return null;
          }
          r = unionRange(r, w);
        }
        return r;
      }
      return isN ? null : self.found(o, t, q, d + 1);
    }
    const v = cv(z);
    return v?.k === 'c' && v.v === null ? end({ n: eq, s: new Set(['NULL']) }) : set(z, eq);
  }

  return NEXT;
}

/** メソッドの呼び出しによる条件の範囲を求める。 */
function rangeCall(rx) {
  const { t, q, d, N, col, end, R, set, self } = rx;

  if (rx.c.k !== 'x') {
    return null;
  }
  const a = rx.c.a || [];
  if ((rx.c.n === 'isPresent' && !N) || (rx.c.n === 'isEmpty' && N && /Optional/.test(rx.c.o || ''))) {
    return self.found(rx.c.r, t, q, d + 1);
  }
  if (rx.c.n === 'isPresent' || (rx.c.n === 'isEmpty' && /Optional/.test(rx.c.o || ''))) {
    return self.absent(rx.c.r, t, q, d + 1);
  }
  // 一覧のすべての要素についての条件。更新する行を含む一覧の場合だけ使う
  const every = (f) => {
    const m0 = self.must;
    self.must = 1;
    try {
      return f();
    } finally {
      self.must = m0;
    }
  };
  if (rx.c.n === 'isEmpty' && !N) {
    const F = (e, k) => {
      e = cv(e);
      if (!e || k > 5) {
        return null;
      }
      if (e.fw?.length) {
        return e.fw;
      }
      for (const z of [...(Array.isArray(e.a) ? e.a : []), e.r]) {
        if (z && typeof z === 'object') {
          const y = F(z, k + 1);
          if (y) {
            return y;
          }
        }
      }
      return null;
    };
    const fw = F(rx.c.r, 0);
    if (fw) {
      return every(() => R({ k: 'and', a: fw }, 1));
    }
  }
  if (
    /^(noneMatch|anyMatch|allMatch)$/.test(rx.c.n) &&
    a.length === 1 &&
    cv(a[0])?.k === 'lam' &&
    (rx.c.n === 'anyMatch') === !!N
  ) {
    const el = self.content(rx.c.r, 3);
    const y = self.apply(a[0], [el], 3);
    return every(() => R(y, rx.c.n === 'allMatch' ? 0 : 1));
  }
  if (/^(equals|eq|equal|is)$/.test(rx.c.n)) {
    const z = rx.c.r && cv(rx.c.r).k !== '?' && a.length === 1 ? [rx.c.r, a[0]] : a.length === 2 ? a : null;
    return z ? (col(z[0]) ? set(z[1]) : col(z[1]) ? set(z[0]) : null) : null;
  }
  if (/^(ne|notEqual)$/.test(rx.c.n) && col(rx.c.r)) {
    return set(a[0], 1);
  }
  if (/^(in|notIn)$/.test(rx.c.n) && col(rx.c.r)) {
    return set({ k: 'arr', a }, rx.c.n === 'notIn');
  }
  if (rx.c.n === 'contains' && a.length === 1 && col(a[0])) {
    return set(rx.c.r);
  }
  if (/^is(Not)?Null$/.test(rx.c.n) && col(rx.c.r)) {
    return end({ n: rx.c.n === 'isNull' ? 0 : 1, s: new Set(['NULL']) });
  }
  if (/^(and|or)$/.test(rx.c.n) && rx.c.r) {
    return R({ k: rx.c.n, a: [rx.c.r, a[0]] }, N);
  }
  if (rx.c.n === 'not' && rx.c.r) {
    return R(rx.c.r, 1 - N);
  }
  return null;
}
