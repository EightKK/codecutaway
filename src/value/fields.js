// フィールドとローカル変数の値の取得。
import { LOOP, PL, UN, addends, alts, cv, snake, tally } from './common.js';

/** フィールドとローカル変数の値を求めるメソッド。 */
export const fieldMethods = {
  /** メソッドの中（呼び出し先を含む）に、値 x の属性 n・カラム c を設定する処理があるか。 */
  sets(m, x, n, c, d = 0) {
    const M = this.v.m[m];
    if (!M || d > 4) {
      return false;
    }
    const k = `${m}|${x}|${n}|${c}`;
    this.stm ??= new Map();
    if (this.stm.has(k)) {
      return this.stm.get(k);
    }
    this.stm.set(k, false);
    const cm = n ? n.replace(/_([a-z])/g, (y, q) => q.toUpperCase()) : null;
    const ti = (this.thi ??= this.x.findIndex((z) => z[0] === 'this'));
    const y =
      (M.u || []).some(
        (z) =>
          z[0] === x &&
          (/^(cp|all|put|cia)$/.test(z[1]) ||
            z[3] === n ||
            z[3] === cm ||
            z[3] === c ||
            (z[2] && this.v.ents?.[z[2]]?.some((e) => e[0] === n && e[1] === z[3]))),
      ) ||
      (M.s || []).some(
        (z) =>
          (z[2] === x && ti >= 0 && z[0].some((i) => this.sets(i, ti, n, c, d + 1))) ||
          z[1].some((a, i) => a === x && z[0].some((id) => this.pidx(i).some((p) => this.sets(id, p, n, c, d + 1)))),
      );
    this.stm.set(k, y);
    return y;
  },

  /** オブジェクト x の属性 n（一覧・Map）に、要素を追加する処理の位置。 */
  fmuts(x, fr, n, d = 0) {
    const M = this.v.m[fr?.m];
    if (!M || d > 4) {
      return [];
    }
    const fk = 'F' + x + '|' + n;
    if (fr.memo.has(fk)) {
      return fr.memo.get(fk);
    }
    fr.memo.set(fk, []);
    this.fx ??= new Map();
    const bs = fr.m;
    let F = this.fx.get(bs);
    if (!F) {
      const js = new Set([...(M.u || []).map((z) => z[0]), ...(M.s || []).flatMap((z) => [z[2], ...z[1]])]);
      this.fx.set(bs, (F = [...js].filter((j) => this.x[j]?.[0] === 'f')));
    }
    const out = [];
    for (const j of F) {
      if (
        this.x[j][2] === n &&
        (this.x[j][3] === x || (this.x[this.x[j][3]]?.[0] === 'alt' && this.x[this.x[j][3]][2].includes(x)))
      ) {
        out.push([j, fr]);
      }
    }
    const ti = (this.thi ??= this.x.findIndex((z) => z[0] === 'this'));
    for (const [ids, a, r, , , el] of M.s || []) {
      const rc = r === x && x >= 0;
      if (!rc && !a.includes(x)) {
        continue;
      }
      for (const id of ids) {
        if (!this.hasF(id, n) || this.stack.filter((z) => z === id).length > 1) {
          continue;
        }
        const f = this.frame(
          id,
          a.map((j) => this.E(j, fr, 3)),
          this.E(r, fr, 3),
          el >= 0 ? this.content(this.E(el, fr, 3)) : null,
        );
        if (rc && ti >= 0) {
          out.push(...this.fmuts(ti, f, n, d + 1));
        }
        a.forEach((j, i) => {
          if (j === x) {
            for (const p of this.pidx(i)) {
              out.push(...this.fmuts(p, f, n, d + 1));
            }
          }
        });
      }
    }
    fr.memo.set(fk, out);
    return out;
  },

  /** メソッドの中（呼び出し先を含む）で、属性 n の一覧・Map を変更するか。 */
  hasF(m, n, d = 0) {
    const M = this.v.m[m];
    if (!M || d > 4) {
      return false;
    }
    const k = m + '|' + n;
    this.hf ??= new Map();
    if (this.hf.has(k)) {
      return this.hf.get(k);
    }
    this.hf.set(k, false);
    const y =
      (M.u || []).some((z) => this.x[z[0]]?.[0] === 'f' && this.x[z[0]][2] === n) ||
      (M.s || []).some((z) => z[0].some((id) => this.hasF(id, n, d + 1)));
    this.hf.set(k, y);
    return y;
  },

  /** 取得した値や引数に、後から設定した属性の値。設定していない場合は null。 */
  later(r, n, base, t, c) {
    if (!r.al || this.raw || r.k === 'obj' || this.ovd > 8 || !r.al.some(([x, f]) => this.sets(f.m, x, n, c))) {
      return null;
    }
    if (this.v.py) {
      const k = `${n}|${c}|${r.al.map(([x, f]) => x + ':' + f.id)}`;
      this.lts ??= new Set();
      if (this.lts.has(k)) {
        return null;
      }
      this.lts.add(k);
      try {
        return this.later1(r, n, base, t, c);
      } finally {
        this.lts.delete(k);
      }
    }
    return this.later1(r, n, base, t, c);
  },

  later1(r, n, base, t, c) {
    this.ovd = (this.ovd || 0) + 1;
    const l = r.al
      .flatMap(([x, f]) => this.ents2(x, f, 0))
      .filter(
        (z) =>
          (n && (z.fld === n || z.fld === n.replace(/_([a-z])/g, (y, q) => q.toUpperCase()))) ||
          (c && z.q === c && (!z.t || z.t === t)) ||
          (n && z.q && z.t && this.v.ents?.[z.t]?.some((y) => (y[0] === n || y[1] === n) && y[1] === z.q)) ||
          (n && z.cp !== undefined && (!z.fl || z.fl.includes(n))),
      );
    let e = null;
    if (l.length) {
      const a = l.map((z) => (z.cp !== undefined ? this.field(z.cp, n, '') : z.e)).filter((z) => cv(z).k !== '?');
      if (l.every((z) => z.opt) || !a.length) {
        a.push(base());
      }
      e = alts(a);
    }
    this.ovd--;
    return e;
  },

  field(r, n, o) {
    if (r.eu && !this.ents(r).some((z) => z.fld === n || z.cp !== undefined || (z.key && cv(z.key).v === n))) {
      return { k: '?', none: 1, skip: 1 };
    }
    r = cv(r);
    if (r.k === 'alt') {
      const a = r.a.map((x) => this.field(x, n, o));
      return r.c ? { k: 'alt', c: r.c, a } : alts(a);
    }
    if (r.k === 'new') {
      const l = this.v.recs[r.o];
      const i = l ? l.indexOf(n) : -1;
      if (i >= 0) {
        const y = this.added(r.o, n, r.a[i] || UN);
        return r.fw ? r.fw.reduce((p, c) => this.held(p, c), y) : y;
      }
    }
    {
      const y = r.al && this.later(r, n, () => this.field({ ...r, al: null }, n, o));
      if (y) {
        return y;
      }
    }
    if (
      r.leaf ||
      (o === '' && ['c', 'q', 'now', 'gen', 'cat', 'calc', 'wid'].includes(r.k) && !(r.k === 'c' && r.v === null))
    ) {
      return r;
    }
    if (r.k === 'req' && r.th && /(Service|Dao|DAO|Manager|Facade|Repository|Mapper|Biz|Logic)$/.test(n)) {
      return { k: 'this' };
    }
    if (r.k === 'req' && r.th && /^(session|sessionMap|application)$/.test(n)) {
      return { k: 'ses', n: '' };
    }
    if (r.k === 'ses') {
      return { k: 'ses', n: r.n ? r.n + '.' + n : n, ...(r.lb ? { lb: r.lb } : {}) };
    }
    if (r.k === 'req') {
      return { k: 'req', s: r.s, p: [...r.p, n] };
    }
    if (r.k === 'obj') {
      let y = this.prop(r, n);
      if (
        cv(y).k === '?' ||
        (cv(y).k === 'f' && cv(y).n === n) ||
        (cv(y).k === 'obj' && /^java\/util\//.test(cv(y).o))
      ) {
        const al = [[r.x, r.fr], ...(r.al || [])].flatMap(([x, f]) => this.fmuts(x, f, n));
        if (al.length) {
          y = {
            ...(cv(y).k === 'obj'
              ? cv(y)
              : { k: 'obj', x: -1, fr: r.fr, o: 'java/util/Collection', b: null, pr: null }),
            al: [...(cv(y).al || []), ...al].slice(-10),
          };
        }
      }
      const z = cv(y);
      return /\$\w*Builder(Impl)?$/.test(r.o) &&
        !r.b &&
        (z.k === '?' ||
          (z.k === 'c' && z.v === null) ||
          (z.k === 'f' && z.n === n && cv(z.r).k === 'obj' && cv(z.r).o === r.o))
        ? { k: 'c', v: /\$set$/.test(n) ? 0 : null }
        : y;
    }
    if (r.k === 'new' && /(PropertySqlParameterSource|SqlParameterSource)$/.test(r.o) && r.a[0]) {
      return this.field(r.a[0], n, o);
    }
    if (r.k === 'mp') {
      return r.e.find((z) => cv(z[0]).v === n)?.[1] || UN;
    }
    if (r.k === 'row' && r.nm) {
      const w = [r.mp?.[n], n, snake(n), n.replace(/_/g, '')].filter(Boolean).map((z) => z.toLowerCase());
      for (const z of w) {
        const i = r.nm.findIndex(
          (y) => y.toLowerCase() === z || y.toLowerCase().replace(/_/g, '') === z.replace(/_/g, ''),
        );
        if (i >= 0 && r.sel?.[i]) {
          return this.pick(r, r.sel[i]);
        }
      }
    }
    if (r.k === 'c' && r.v === null) {
      return r;
    }
    if (r.k === 'row') {
      const q = r.sel?.find((x) => cv(x).c === snake(n));
      if (q) {
        return this.pick(r, q);
      }
      if (r.all) {
        return {
          k: 'q',
          t: r.all,
          c: this.v.py ? this.pyCol(r.all, n) : snake(n),
          w: r.w,
          ...(r.fw ? { fw: r.fw } : {}),
        };
      }
    }
    if (r.k === '?') {
      return r.none ? r : UN;
    }
    return { k: 'f', r, n, o };
  },

  /** new で作ったオブジェクトの属性の値。設定用のメソッド、コンストラクタの順に探す。 */
  prop(r, n) {
    if (r.pr && cv(r.pr[0]).v === n) {
      return r.pr[1];
    }
    if (r.fr?.memo.get((this.raw ? 'e' : 'E') + r.x) === PL) {
      if (this.mn === n) {
        return LOOP;
      }
      const l = (this.v.m[r.fr.m]?.u || [])
        .filter((z) => z[1] === 'fld' && z[3] === n && z[0] === r.x)
        .map((z) => this.E(z[4][0], r.fr, 4))
        .filter((z) => cv(z).k !== '?');
      if (l.length) {
        return alts(l);
      }
    }
    const es = this.ents(r);
    const l = es
      .filter(
        (z) =>
          z.fld === n ||
          (z.key && cv(z.key).v === n) ||
          (z.q && z.t && this.v.ents?.[z.t]?.some((y) => y[0] === n && y[1] === z.q)),
      )
      .map((z) => z.e);
    if (l.length) {
      const t = l.some((z) => addends(z))
        ? tally(
            l,
            r.id && Object.hasOwn(this.v.m[r.id]?.f || {}, n)
              ? alts(this.v.m[r.id].f[n].map(([e]) => this.E(e, this.frame(r.id, r.a, r), 4)))
              : null,
          )
        : null;
      return t || alts(l);
    }
    const cp = es.filter((z) => z.cp !== undefined);
    if (cp.length) {
      const y = cp
        .filter((z) => !z.fl || z.fl.includes(n))
        .map((z) => this.field(z.cp, n, ''))
        .filter((z) => cv(z).k !== '?');
      if (y.length) {
        return alts(y);
      }
    }
    const F0 = r.id && this.v.m[r.id]?.f;
    const F = F0 && Object.hasOwn(F0, n) ? F0[n] : null;
    if (F) {
      const f = this.frame(r.id, r.a, r);
      const y = alts(F.map(([e]) => this.E(e, f, 4)));
      const z = cv(y);
      if (z.k !== '?' && !(z.k === 'obj' && /^java\/util\//.test(z.o) && this.content(z).k === '?')) {
        return y;
      }
    }
    {
      const D = r.id && this.v.m[r.id]?.dl;
      if (D) {
        const f = this.frame(r.id, r.a, r);
        const y = this.field({ ...r, al: null, x: -1, id: D[0], a: D[1].map((j) => this.E(j, f, 4)) }, n, '');
        const z = cv(y);
        if (z.k !== '?' && !(z.k === 'f' && z.n === n)) {
          return z.k === 'c' && z.v === null ? { ...z, mb: 1 } : y;
        }
      }
    }
    if (r.b) {
      return this.field(r.b, n, '');
    }
    if (r.id && r.a?.length) {
      return { k: 'f', r, n, o: r.o };
    }
    return r.id && !F && es.length && !cp.length && !/id$/i.test(n) ? { k: 'c', v: null } : UN;
  },

  /** レコードのカラムの値。 */
  col(r, t, c, p) {
    r = cv(r);
    if (r.k === 'alt') {
      return alts(r.a.map((x) => this.col(x, t, c, p)));
    }
    {
      const y = r.al && this.later(r, p, () => this.col({ ...r, al: null }, t, c, p), t, c);
      if (y) {
        return y;
      }
    }
    if (p && r.k === 'req') {
      return { k: 'req', s: r.s, p: [...r.p, p] };
    }
    if (p && r.k === 'ses') {
      return { k: 'ses', n: r.n ? r.n + '.' + p : p, ...(r.lb ? { lb: r.lb } : {}) };
    }
    if (p && r.k === 'obj' && !this.ents(r).some((z) => z.t === t && z.q === c)) {
      const y = this.prop(r, p);
      if (this.v.py?.pk[t] === c && (y.k === '?' || (y.k === 'c' && y.v === null))) {
        return { k: 'q', t, c, gen: 1 };
      }
      return y.k === '?' && r.id ? { k: 'c', v: null } : y;
    }
    if (r.k === 'obj') {
      const l = this.ents(r)
        .filter((z) => z.t === t && z.q === c)
        .map((z) => z.e);
      if (l.length) {
        return alts(l);
      }
      if (r.b) {
        return this.col(r.b, t, c);
      }
      return { k: 'q', t, c, gen: 1 };
    }
    if (r.k === 'row') {
      const q = r.sel?.find((x) => {
        const y = cv(x);
        return y.k === 'q' && y.c === c && y.t === t;
      });
      return q ? this.pick(r, q) : { k: 'q', t, c, w: r.w, ins: r.ins, ...(r.fw ? { fw: r.fw } : {}) };
    }
    return { k: 'q', t, c, w: r.w, ...(r.fw ? { fw: r.fw } : {}) };
  },

  pyCol(t, n) {
    return (
      this.v.ents?.[t]?.find((x) => x[0] === n)?.[1] ||
      (this.v.py.fl?.includes(t) || this.v.tc?.[t]?.includes(n) ? n : snake(n))
    );
  },

  /** 絞り込みの条件を、一覧の要素に付ける（状態の変更を求めるときだけ使う）。 */
  held(z, c) {
    z = cv(z);
    return z.k === 'alt'
      ? { ...z, a: z.a.map((y) => this.held(y, c)) }
      : ['q', 'row', 'new', 'req'].includes(z.k)
        ? { ...z, fw: [...(z.fw || []), c] }
        : z;
  },

  /** 組・検索結果の行の i 番目の値（Python）。 */
  ixv(r, i, d = 0) {
    const y = cv(r);
    if (d > 6) {
      return UN;
    }
    if (y.k === 'arr') {
      return y.a[i < 0 ? y.a.length + i : i] || (y.a.length === 1 ? this.ixv(y.a[0], i, d + 1) : UN);
    }
    if (y.k === 'alt') {
      return alts(y.a.map((x) => this.ixv(x, i, d + 1)).filter((x) => x.k !== '?'));
    }
    if (y.k === 'obj' && /^java\/util\//.test(y.o)) {
      const l = this.ents(y);
      return l[i] ? l[i].e : UN;
    }
    const w = this.row(y);
    if (w) {
      const q = w.sel?.[i < 0 ? w.sel.length + i : i];
      if (q) {
        const z = cv(q);
        return z.k === 'T' ? { k: 'row', all: z.t, tb: w.tb, w: w.w } : this.pick(w, q);
      }
      return w.all ? { ...w } : UN;
    }
    return y.k === 'ses' || y.k === 'req'
      ? { ...y, ...(y.k === 'ses' ? { n: `${y.n ? y.n + ' ' : ''}${i + 1}番目` } : {}) }
      : y.k === '?'
        ? UN
        : { k: 'f', r: y, n: `${i + 1}番目`, o: '' };
  },

  pick(r, e) {
    const y = cv(e);
    return r.fw
      ? { ...this.pick({ ...r, fw: null }, e), fw: [...(y.fw || []), ...r.fw] }
      : y.k === '?' || y.k === 'gen' || y.k === 'now' || (!r.tb?.length && !r.w?.length)
        ? y
        : { ...y, w: [...(y.w || []), ...r.w], tb: r.tb, db: 1 };
  },
};
