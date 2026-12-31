// 入口から到達する操作・検索・条件の収集。
import { UN, cv, fixed, joinArgs, nPar } from './common.js';

/** 入口から到達する操作・検索・条件を集めるメソッド。 */
export const reachMethods = {
  /** 起点のメソッドから届くすべての登録・更新。 */
  run(mid, args, opt = {}) {
    this.stack = [];
    this.budget = opt.budget || 1500000;
    const out = new Map();
    let visits = 0;
    this.over = false;
    const emit = (t, q, op, e, cs, w, l, m, path, x = {}) => {
      {
        const z = cv(e);
        if (z.k === 'row' && z.sel?.length === 1 && q !== '?') {
          e = this.pick(z, z.sel[0]);
        }
      }
      if (e?.skip || cs.some((c) => fixed(c) === false)) {
        return;
      }
      opt.tr?.({ t, q, op, e, cs, w, l, m, path, g: gnow });
      if (opt.only) {
        return;
      }
      const o = { t, q, op, e, cs: cs.filter((c) => fixed(c) === null && this.tx(c) !== ''), w, l, m, path, ...x };
      o.txt = this.tx(e);
      o.src = this.srcs(e).map((x) =>
        x.w?.length
          ? {
              ...x,
              w: null,
              wt: [...new Set(x.w.map((c) => this.tx(c)))].filter((z) => {
                const p = z.split(' = ');
                return z && !(p.length === 2 && p[0] === p[1]);
              }),
            }
          : x,
      );
      o.ctx = [...new Set(o.cs.map((c) => this.tx(c)))];
      o.wt = [...new Set(w.map((c) => this.tx(c)))];
      const k = [t, q, op, o.txt, l, m].join('\n');
      const h = out.get(k);
      if (!h) {
        o.alt = 1;
        out.set(k, o);
      } else if (h.ctx.join('\n') !== o.ctx.join('\n')) {
        h.alt++;
        if (o.ctx.length < h.ctx.length) {
          h.ctx = o.ctx;
          h.cs = o.cs;
          h.path = path;
        }
      }
    };
    const wait = [];
    const met = new Set(); // 関数として渡した処理は、呼び出される場所でたどる
    let gnow = [];
    const visit = (id, fr, conds, path, gs = []) => {
      const M = this.v.m[id];
      if (!M || path.length > 14) {
        return;
      }
      if (++visits > 6000 || this.budget < 0) {
        this.over = true;
        return;
      }
      this.stack.push(id);
      const E = (j) => this.E(j, fr);
      for (const v of M.v || []) {
        gnow = v.g ? [...gs, [fr, M, v.g]] : gs;
        const cs = [...conds, ...this.conds(v.c, fr)];
        const w = (v.w || []).map(E);
        if (v.dirty !== undefined) {
          const r = cv(E(v.dirty));
          const per = (z, k = 0) => {
            z = cv(z);
            return (
              (z.k === 'row' && !z.jd) ||
              (z.k === 'q' && k > 0) ||
              (k < 6 &&
                ((z.k === 'alt' && z.a.some((y) => per(y, k))) ||
                  (z.k === 'f' && z.r && per(z.r, k + 1)) ||
                  (z.k === 'x' && /^java\/util\//.test(z.o || '') && z.r && per(z.r, k + 1))))
            );
          };
          if (per(r)) {
            if (!cs.some((c) => fixed(c) === false)) {
              this.dh?.(id, v, path, 1);
            }
            emit(v.t, v.q, 'U', E(v.e), cs, r.w || [], v.l, id, path);
          } else {
            this.dh?.(id, v, path, 0);
          }
          continue;
        }
        if (v.all) {
          const o = cv(E(v.e));
          const l = [];
          const T0 = v.t?.[0];
          const EC = this.v.ents?.[T0];
          if (EC || v.pojo) {
            const cols = v.pojo ? this.v.tc?.[T0] || [] : null;
            const put = (o) => {
              if (o.k === 'alt') {
                o.a.forEach((z) => put(cv(z)));
                return;
              }
              if (o.k === 'row' && !v.pojo) {
                if (o.al && this.v.np?.[T0]) {
                  for (const z of o.al.flatMap(([x, f]) => this.ents2(x, f, 0))) {
                    const c = z.q || (z.fld && EC.find((y) => y[0] === z.fld)?.[1]);
                    if (c && z.cp === undefined) {
                      emit(T0, c, v.op, z.e, [...cs, ...z.c], w, z.l, z.m, path, { at: v.l, atm: id });
                    }
                  }
                }
                return;
              }
              if (o.k === 'new' && /ParameterSource$/.test(o.o) && o.a[0]) {
                put(cv(o.a[0]));
                return;
              }
              if (o.k === 'ses' && (o.n || o.lb)) {
                for (const [p, c] of EC || cols.map((c) => [c.replace(/_([a-z])/g, (z, q) => q.toUpperCase()), c])) {
                  emit(T0, c, v.op, { ...o, n: o.n ? o.n + ' の ' + p : p }, cs, w, v.l, id, path);
                }
                return;
              }
              if (o.k === 'new' && this.v.recs[o.o] && EC) {
                this.v.recs[o.o].forEach((p, i) => {
                  const c = EC.find((y) => y[0] === p)?.[1];
                  if (c) {
                    emit(T0, c, v.op, o.a[i] || UN, cs, w, v.l, id, path);
                  }
                });
                return;
              }
              if (o.k === 'req') {
                for (const [p, c] of EC || cols.map((c) => [c.replace(/_([a-z])/g, (z, q) => q.toUpperCase()), c])) {
                  emit(
                    T0,
                    c,
                    v.op,
                    o.al ? this.field(o, p, '') : { k: 'req', s: o.s, p: [...o.p, p] },
                    cs,
                    w,
                    v.l,
                    id,
                    path,
                  );
                }
                return;
              }
              if (o.k === 'obj') {
                const e = this.ents(o);
                let n = 0;
                for (const z of e) {
                  const c =
                    z.q && z.t
                      ? z.q
                      : z.key || z.fld
                        ? (() => {
                            const k = z.fld || cv(z.key).v;
                            if (typeof k !== 'string') {
                              return null;
                            }
                            const h =
                              EC?.find((y) => y[0] === k)?.[1] ||
                              cols?.find(
                                (y) => y.replace(/_/g, '').toLowerCase() === k.replace(/_/g, '').toLowerCase(),
                              );
                            return h || null;
                          })()
                        : null;
                  if (c) {
                    n++;
                    emit(z.t || T0, c, v.op, z.e, [...cs, ...z.c], w, z.l, z.m, path, { at: v.l, atm: id });
                  }
                }
                const F = o.id && this.v.m[o.id]?.f;
                if (F) {
                  for (const k in F) {
                    const c =
                      EC?.find((y) => y[0] === k)?.[1] || cols?.find((y) => y.replace(/_/g, '') === k.toLowerCase());
                    if (c && !e.some((z) => z.q === c || z.fld === k)) {
                      const x = this.prop(o, k);
                      if (x.k !== '?') {
                        n++;
                        emit(T0, c, v.op, x, cs, w, v.l, id, path);
                      }
                    }
                  }
                }
                if (e.some((z) => z.cp !== undefined)) {
                  for (const [k, c] of EC || cols.map((c) => [c.replace(/_([a-z])/g, (z, q) => q.toUpperCase()), c])) {
                    if (e.some((z) => (z.q && z.q === c) || z.fld === k) || (F && Object.hasOwn(F, k))) {
                      continue;
                    }
                    const x = this.prop(o, k);
                    if (!/^[?f]$/.test(cv(x).k) && !(cv(x).k === 'c' && cv(x).v === null)) {
                      n++;
                      emit(T0, c, v.op, x, cs, w, v.l, id, path);
                    }
                  }
                }
                if (n || !v.pojo) {
                  return;
                }
              }
              if (v.pojo && o.k === 'row') {
                for (const c of cols) {
                  const x = this.field(o, c, '');
                  if (x.k !== '?' && x.k !== 'f') {
                    emit(T0, c, v.op, x, cs, w, v.l, id, path);
                  }
                }
                return;
              }
              const W = T0 && /U/.test(v.op) ? this.wrapper(o) : null;
              if (W?.set.length) {
                const fx = (x) => {
                  const y = cv(x);
                  return y.k === 'calc' ? { ...y, a: y.a.map((z) => (z.k === 'q' && !z.t ? { ...z, t: T0 } : z)) } : x;
                };
                for (const z of W.set) {
                  emit(T0, z.c, v.op, fx(z.e), [...cs, ...z.cs], [...w, ...W.w], v.l, id, path);
                }
                if (!W.un) {
                  return;
                }
              }
              if (o.k !== 'this' && !(o.k === 'c' && o.v === null)) {
                emit(T0 || '', '?', v.op, o, cs, w, v.l, id, path);
              }
            };
            put(o);
            continue;
          }
          if (o.k === 'obj') {
            l.push(...this.ents(o));
          }
          if (!(o.k === 'obj' && o.x === v.e && o.fr === fr)) {
            l.push(...this.ents2(v.e, fr, 0));
          }
          if (o.k === 'alt') {
            for (const z of o.a) {
              if (cv(z).k === 'obj') {
                l.push(...this.ents(cv(z)));
              }
            }
          }
          if (o.k === 'obj' && o.copy) {
            emit(
              o.b?.all || v.t?.[0] || l[0]?.t,
              '*',
              v.op,
              { k: 'copy', w: cv(o.b).w, t: cv(o.b).all },
              cs,
              w,
              v.l,
              id,
              path,
            );
          }
          if (!l.length && !(o.k === 'obj' && o.copy)) {
            emit(v.t?.[0] || '', '?', v.op, o, cs, w, v.l, id, path);
            continue;
          }
          for (const z of l) {
            if (!z.q) {
              if (z.key) {
                emit(v.t?.[0] || '', this.keyCol(v.t?.[0], z.key), v.op, z.e, [...cs, ...z.c], w, z.l, z.m, path);
              }
              continue;
            }
            emit(z.t, z.q, v.op, z.e, [...cs, ...z.c], w, z.l, z.m, path, { at: v.l, atm: id });
          }
        } else if (v.f !== undefined) {
          const f = cv(E(v.f));
          const l0 = f.k === 'alt' ? f.a.map(cv) : [f];
          const l1 = l0.filter((q) => !(q.k === 'c' && q.v === null));
          const l = l1.length ? l1 : l0;
          for (const q of l) {
            emit(
              q.k === 'q' ? q.t : v.t?.[0] || '',
              q.k === 'q' ? q.c : this.keyCol(v.t?.[0], q),
              v.op,
              E(v.e),
              cs,
              w,
              v.l,
              id,
              path,
            );
          }
        } else {
          emit(v.t, v.q, v.op, E(v.e), cs, w, v.l, id, path);
        }
      }
      for (const [ids, a, r, l, c, el, , g] of M.s || []) {
        for (const t of ids) {
          const g1 = g ? [...gs, [fr, M, g]] : gs;
          if (!(this.up.has(t) || this.fu.has(t)) || this.stack.includes(t)) {
            continue;
          }
          let A = null;
          if (!this.up.has(t)) {
            A = a.map(E);
            if (!A.some((z) => this.lamUp(z))) {
              continue;
            }
          }
          const cx = this.conds(c, fr);
          if (cx.some((q) => fixed(q) === false)) {
            continue;
          }
          A ??= a.map(E);
          const th = r >= 0 ? E(r) : null;
          const f = this.frame(t, A, th, el >= 0 ? this.entry(this.content(E(el)), el, fr, nPar(t) - A.length) : null);
          if (el === -2) {
            wait.push([t, f, [...conds, ...cx], [...path, { m: t, l }], this.stack.slice(), g1]);
            continue;
          }
          visit(t, f, [...conds, ...cx], [...path, { m: t, l }], g1);
        }
      }
      for (const [r, a, l, c, g] of M.fc || []) {
        const g1 = g ? [...gs, [fr, M, g]] : gs;
        const F = cv(E(r));
        for (const y of F.k === 'alt' ? F.a.map(cv) : [F]) {
          if (y.k !== 'lam' || !y.id || !this.up.has(y.id) || this.stack.includes(y.id)) {
            continue;
          }
          const cx = this.conds(c, fr);
          if (cx.some((q) => fixed(q) === false)) {
            continue;
          }
          let all = [...y.cap, ...a.map(E)];
          let th = null;
          const e0 = all[y.cap.length];
          if (y.inst) {
            th = all[0];
            all = all.slice(1);
          }
          met.add(y.id);
          visit(y.id, this.frame(y.id, all, th, e0), [...conds, ...cx], [...path, { m: y.id, l }], g1);
        }
      }
      for (const t of M.ax || []) {
        if (this.up.has(t) && !this.stack.includes(t)) {
          visit(t, this.frame(t, joinArgs(t), null), conds, [...path, { m: t, l: 0, ax: 1 }], gs);
        }
      }
      this.stack.pop();
    };
    if (!this.up) {
      const by = new Map();
      for (const k in this.v.m) {
        for (const t of [...(this.v.m[k].s || []).flatMap((s) => s[0]), ...(this.v.m[k].ax || [])]) {
          (by.get(t) || by.set(t, []).get(t)).push(k);
        }
      }
      const reach = (f) => {
        const o = new Set();
        const q = Object.keys(this.v.m).filter((k) => f(this.v.m[k]));
        while (q.length) {
          const k = q.pop();
          if (o.has(k)) {
            continue;
          }
          o.add(k);
          q.push(...(by.get(k) || []));
        }
        return o;
      };
      this.up = reach((m) => m.v);
      this.fu = reach((m) => m.fc);
    }
    visit(mid, this.frame(mid, args || [], opt.th), [], []);
    while (wait.length) {
      const [t, f, c, p, st, g] = wait.shift();
      if (met.has(t)) {
        continue;
      }
      this.stack = st;
      visit(t, f, c, p, g);
    }
    this.stack = [];
    return [...out.values()];
  },

  /** 起点から渡す値で決まる分岐とテーブルを考慮して、実行される可能性があるテーブルの操作を求める。
   *  戻り値は、「メソッド|テーブル」→ { op：操作, one：テーブルが1つに決まる操作があるか }。cut が 0 の場合は、分岐を考慮しない（照合用）。 */
  reach(mid, args, th, cut = 1) {
    this.stack = [];
    this.budget = 120000;
    const out = new Map();
    const full = new Set();
    const blk = new Set();
    const lk = new Map();
    out.lk = lk;
    const lkPut = (k, m) => {
      if (lk.get(k) !== 'x') {
        lk.set(k, m);
      }
    };
    let n = 0;
    const M0 = this.v.m;
    const me = this;
    const put = (nid, t, op, one) => {
      const k = nid + '|' + t;
      const h = out.get(k) || out.set(k, { op: '', one: false }).get(k);
      for (const c of op) {
        if (!h.op.includes(c)) {
          h.op += c;
        }
      }
      if (one) {
        h.one = true;
      }
    };
    const names = (e, d = 0) => {
      const y = cv(e);
      if (y.k === 'T' && y.t) {
        return [y.t];
      }
      if (this.v.py && y.k === 'c' && typeof y.v === 'string') {
        return [y.v];
      }
      if (y.k === 'c' && y.v === null) {
        return [];
      }
      if (y.k !== 'alt' || d > 5) {
        return null;
      }
      const o = [];
      for (const z of y.a) {
        const l = names(z, d + 1);
        if (!l) {
          return null;
        }
        o.push(...l);
      }
      return o;
    };
    const lazy = (l, f) => {
      const a = new Array(l.length);
      l.forEach((j, i) =>
        Object.defineProperty(a, i, {
          configurable: true,
          enumerable: true,
          get() {
            const v = f(j);
            Object.defineProperty(a, i, { value: v, enumerable: true });
            return v;
          },
        }),
      );
      return a;
    };
    // 分岐を考慮せずに、届くすべての操作を加える
    const all = (id) => {
      const q = [id];
      while (q.length) {
        const i = q.pop();
        if (blk.has(i)) {
          continue;
        }
        blk.add(i);
        const M = M0[i];
        if (!M) {
          continue;
        }
        lock(M, me.frame(i, [], null));
        for (const [, op, , ts, nid] of M.db || []) {
          for (const t of ts) {
            put(nid, t, op);
          }
        }
        for (const s of M.qs || []) {
          q.push(...s[0]);
        }
        q.push(...(M.ax || []));
      }
    };
    const lock = (M, fr) => {
      let dep = false;
      for (const [, q, a, nm, c] of M.qy || []) {
        if (!me.hasLk(q) && !a.some((j) => me.hasLk(j))) {
          continue;
        }
        dep = true;
        if (cut && c.length && me.conds(c, fr).some((z) => fixed(z) === false)) {
          continue;
        }
        for (const y of me.qrows(q, a, nm, fr)) {
          if (y.lk) {
            for (const t of y.lk.of?.length ? y.lk.of : y.tb) {
              lkPut(((M.db || [])[0]?.[4] || '') + '|t:' + t, /Share/.test(y.lk.n) ? 's' : 'x');
            }
          }
        }
      }
      for (const [l, q] of M.sy || []) {
        if (/\bfor\s+((no\s+key\s+)?update|(key\s+)?share)\b/i.test(q)) {
          for (const [l2, op, , ts, nid] of M.db || []) {
            if (l2 === l && op.includes('R')) {
              ts.forEach((t) => lkPut(nid + '|' + t, /\bshare\b/i.test(q) ? 's' : 'x'));
            }
          }
        }
      }
      return dep;
    };
    const off = (l, fr) => cut && l.length > 0 && me.conds(l, fr).some((q) => fixed(q) === false);
    const visit = (id, fr, d) => {
      const M = M0[id];
      if (!M || full.has(id) || blk.has(id)) {
        return true;
      }
      if (++n > 4000 || me.budget < 0 || d > 40) {
        all(id);
        return true;
      }
      me.stack.push(id);
      let ok = true;
      if (lock(M, fr)) {
        ok = false;
      }
      for (const [, op, e, ts, nid, c] of M.db || []) {
        if (off(c, fr)) {
          ok = false;
          continue;
        }
        if (e < 0) {
          ts.forEach((t) => put(nid, t, op));
          continue;
        }
        ok = false;
        const g = cut ? names(me.E(e, fr)) : null;
        const ids = g?.map((x) => ts.find((z) => z.toLowerCase() === 't:' + x.toLowerCase()));
        if (!ids?.length || ids.includes(undefined)) {
          ts.forEach((t) => put(nid, t, op));
        } else {
          const one = new Set(ids).size === 1;
          ids.forEach((t) => put(nid, t, op, one));
        }
      }
      for (const s of M.qs || []) {
        const [, a, r, , c, el] = s.length === 2 ? M.s[s[1]] : s;
        if (s[0].every((t) => full.has(t) || blk.has(t))) {
          continue;
        }
        if (off(c, fr)) {
          ok = false;
          continue;
        }
        const A = lazy(a, (j) => me.E(j, fr));
        for (const t of s[0]) {
          if (full.has(t) || blk.has(t)) {
            continue;
          }
          if (me.stack.includes(t)) {
            all(t);
            continue;
          }
          const f = me.frame(t, A, r >= 0 ? me.E(r, fr) : null, null);
          if (el >= 0) {
            let v;
            Object.defineProperty(f, 'el', {
              get: () => (v ??= me.entry(me.content(me.E(el, fr)), el, fr, nPar(t) - A.length)),
            });
          }
          if (!visit(t, f, d + 1)) {
            ok = false;
          }
        }
      }
      for (const t of M.ax || []) {
        if (!full.has(t) && !blk.has(t) && !me.stack.includes(t) && !visit(t, me.frame(t, joinArgs(t), null), d + 1)) {
          ok = false;
        }
      }
      me.stack.pop();
      if (ok) {
        full.add(id);
      }
      return ok;
    };
    visit(mid, this.frame(mid, args || [], th), 0);
    this.stack = [];
    return out;
  },

  /** 行ロック（FOR UPDATE など）を含む検索か。 */
  hasLk(i, d = 0) {
    this.hl ??= new Map();
    if (!(i >= 0) || d > 60) {
      return false;
    }
    if (this.hl.has(i)) {
      return this.hl.get(i);
    }
    this.hl.set(i, false);
    const n = this.x[i];
    let y = false;
    if (n?.[0] === 'x') {
      y = /^for(NoKey)?(Update|Share)$|^forKeyShare$/.test(n[2]) || this.hasLk(n[3], d + 1);
    } else if (n?.[0] === 'alt') {
      y = n[2].some((j) => this.hasLk(j, d + 1));
    }
    this.hl.set(i, y);
    return y;
  },

  /** 実行する検索・更新・削除の内容。 */
  qrows(q, a, nm, fr) {
    const get = (e, d = 0) => {
      const y = cv(e);
      return y?.k === 'row' ? [y] : y?.k === 'alt' && d < 4 ? y.a.flatMap((z) => get(z, d + 1)) : [];
    };
    let l = q >= 0 ? get(this.E(q, fr)) : [];
    if (!l.length && a.length) {
      const A = a.map((j) => this.E(j, fr));
      const t = cv(A[0]);
      l =
        t?.k === 'T'
          ? [{ k: 'row', all: t.t, tb: [t.t], w: A.slice(1), wq: A.slice(1).filter((z) => cv(z).k !== '?') }]
          : get(A[0]);
    }
    return l.filter((y) => !y.ins && y.tb?.length);
  },

  /** 起点から実行される検索・更新・削除の、結合条件と絞り込み条件。 */
  queries(mid, args, th) {
    this.stack = [];
    this.budget = 500000;
    const out = [];
    const seen = new Map();
    let n = 0;
    let over = false;
    const M0 = this.v.m;
    const visit = (id, fr, d, cs) => {
      const M = M0[id];
      if (!M) {
        return;
      }
      if (++n > 2500 || this.budget < 0 || d > 40) {
        over = true;
        return;
      }
      this.stack.push(id);
      for (const [l, q, a, nm, c] of M.qy || []) {
        const C = this.conds(c, fr);
        if (C.some((z) => fixed(z) === false)) {
          continue;
        }
        for (const y of this.qrows(q, a, nm, fr)) {
          out.push({ m: id, l, y, cs: [...cs, ...C].filter((z) => fixed(z) === null) });
        }
      }
      for (const [l, q, c] of M.sy || []) {
        const C = this.conds(c, fr);
        if (!C.some((z) => fixed(z) === false)) {
          out.push({ m: id, l, sql: q, cs: [...cs, ...C].filter((z) => fixed(z) === null) });
        }
      }
      for (const s of M.qs || []) {
        const [, a, r, , c, el] = s.length === 2 ? M.s[s[1]] : s;
        const C = this.conds(c, fr);
        if (C.some((z) => fixed(z) === false)) {
          continue;
        }
        for (const t of s[0]) {
          if (this.stack.includes(t) || (seen.get(t) || 0) >= 6) {
            continue;
          }
          seen.set(t, (seen.get(t) || 0) + 1);
          const A = a.map((j) => this.E(j, fr));
          visit(
            t,
            this.frame(
              t,
              A,
              r >= 0 ? this.E(r, fr) : null,
              el >= 0 ? this.entry(this.content(this.E(el, fr)), el, fr, nPar(t) - A.length) : null,
            ),
            d + 1,
            [...cs, ...C],
          );
        }
      }
      for (const t of M.ax || []) {
        if (!this.stack.includes(t)) {
          visit(t, this.frame(t, joinArgs(t), null), d + 1, cs);
        }
      }
      this.stack.pop();
    };
    visit(mid, this.frame(mid, args || [], th), 0, []);
    this.stack = [];
    out.over = over;
    return out;
  },

  /** 満たさないと例外になる条件。呼び出し先で確認する条件も含める。 */
  guards(gs, d = 0) {
    const o = [];
    for (const [fr, M, l] of gs) {
      for (const i of l) {
        const g = M.gd[i];
        if (g.length === 1) {
          o.push(...this.conds([g[0]], fr));
          continue;
        }
        if (d > 3) {
          continue;
        }
        const T = this.v.m[g[0]];
        if (T?.ge) {
          const f = this.frame(
            g[0],
            g[1].map((j) => this.E(j, fr)),
            g[2] >= 0 ? this.E(g[2], fr) : null,
          );
          o.push(...this.guards([[f, T, T.ge]], d + 1));
        }
      }
    }
    return o;
  },
};
