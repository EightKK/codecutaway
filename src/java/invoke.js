// メソッドの呼び出しの解析。
import { parseDesc } from './classfile.js';
import { U, uni } from './merge.js';
import { EXT, setterOf } from './ops.js';

/** プロジェクトのメソッドの呼び出しを扱う。 */
export function defineInvoke(mx) {
  mx.invoke = invoke;

  function invoke(op, r) {
    const iv = Object.create(mx);
    iv.mx = mx;
    Object.assign(iv, { op, r });
    if (startInvoke(iv)) {
      return;
    }
    invokeFunction(iv);
    invokeCopy(iv);
    if (invokeEntity(iv)) {
      return;
    }
    if (invokeProject(iv)) {
      return;
    }
    invokeLibrary(iv);
  }
  mx.invoke = invoke;
}

/** 呼び出しの対象になるメソッドを求める。 */
function startInvoke(iv) {
  const {
    op,
    popArgs,
    pop,
    self,
    isSub,
    C_,
    subT,
    jtSet,
    jtGet,
    c,
    entOf,
    info,
    mx,
    targets,
    narrow,
    mspec,
    spec,
    cx,
    strSpec,
    strJ,
    PAIRS,
    nowCs,
    push,
  } = iv;

  const d = parseDesc(iv.r.d);
  const a = popArgs(d.a);
  const recv = op === 184 ? null : pop();
  if (self && recv?.self && (op === 182 || op === 185) && iv.r.o !== self && isSub(self, iv.r.o)) {
    iv.r = { ...iv.r, o: self };
  }
  if (
    (op === 182 || op === 185) &&
    recv?.rt &&
    !recv.self &&
    iv.r.o !== recv.rt &&
    C_.has(recv.rt) &&
    subT(recv.rt, iv.r.o)
  ) {
    iv.r = { ...iv.r, o: recv.rt };
  }
  const inProj = C_.has(iv.r.o);
  const jt =
    jtSet.size && recv
      ? jtSet.get(iv.r.o + '.' + iv.r.n) ||
        (/^java\/util\/(Collection|List|Set)$/.test(iv.r.o) &&
        /^(add|addAll|remove|removeAll|removeIf|retainAll|clear)$/.test(iv.r.n) &&
        recv.e?.k === 'm'
          ? jtGet.get(String(recv.e.id?.[0]).split('(')[0])
          : null)
      : null;
  if (jt && !/Builder$|^toBuilder$/.test(c.name) && !entOf.has(c.name)) {
    info.ops.push({ op: 'CD', v: { K: new Set(['N:' + jt]) }, l: mx.line, n: iv.r.n, guess: 1 });
  }
  iv.ts = inProj ? targets(iv.r.o, iv.r.n, iv.r.d, op) : [];
  if (recv?.ga && iv.ts.length > 1) {
    iv.ts = narrow(iv.ts, recv.ga);
  }
  if (entOf.size && iv.ts.length && a.length) {
    iv.ts = [...new Set(iv.ts.map((t) => mspec(t, a, d)))];
  }
  if (op === 183 && recv?.self && iv.r.n !== '<init>' && iv.ts.length === 1 && iv.ts[0].o !== (self || c.name)) {
    iv.ts = [spec(self || c.name, iv.ts[0], 1)];
  }
  if (cx.sinkOn && iv.ts.length) {
    iv.ts = [...new Set(iv.ts.map((t) => strSpec(t, a)))];
  }
  if (
    strJ &&
    iv.ts.length &&
    PAIRS.test(iv.r.d) &&
    a[0]?.e?.k === 'arr' &&
    a[0].e.a.length &&
    a[0].e.a.length % 2 === 0 &&
    a[0].e.a.every((x, i) => i % 2 || (x?.k === 'c' && typeof x.v === 'string'))
  ) {
    for (const t of iv.ts) {
      info.calls.push({ id: t.id, l: mx.line, multi: iv.ts.length > 1 });
    }
    const l = a[0].e.a;
    const e = { k: 'new', o: 'java/util/LinkedHashMap', a: [] };
    for (let i = 0; i < l.length; i += 2) {
      info.muts.push({ r: e, k: 'put', a: [l[i], l[i + 1]], l: mx.line, c: nowCs() });
    }
    push({ t: d.r, e, K: new Set(l.filter((x, i) => i % 2 === 0).map((x) => 'C:*.' + x.v.toLowerCase())) });
    return true;
  }
  Object.assign(iv, { d, a, recv, inProj });
  return false;
}

/** 引数で受け取った関数と、継承したリポジトリのメソッドの呼び出しを扱う。 */
function invokeFunction(iv) {
  const { op, a, recv, C_, inProj, info, mx, nowCs, repoOf, mIndex, tgtCache } = iv;

  // 引数などで受け取った関数（ラムダ式）の呼び出し
  if (
    op === 185 &&
    recv?.e &&
    (inProj
      ? iv.ts.length &&
        iv.ts.every((t) => !t.code) &&
        !repoOf.has(iv.r.o) &&
        C_.get(iv.r.o).methods.filter((z) => z.acc & 0x400).length === 1
      : /^java\/util\/function\/|^java\/(util\/concurrent\/Callable|lang\/Runnable)$|TransactionCallback$/.test(iv.r.o))
  ) {
    (info.fcs ??= []).push({ r: recv.e, a: a.map((x) => x?.e), l: mx.line, c: nowCs() });
  }
  // 継承したリポジトリのメソッドは、対象のエンティティに対する操作として補う
  if (inProj && !iv.ts.length && repoOf.has(iv.r.o) && op !== 184) {
    const q = {
      acc: 0x401,
      n: iv.r.n,
      d: iv.r.d,
      anns: [],
      lines: [],
      o: iv.r.o,
      id: iv.r.o + '.' + iv.r.n + iv.r.d,
      syn: 1,
    };
    C_.get(iv.r.o).methods.push(q);
    mIndex.set(q.id, q);
    tgtCache.clear();
    iv.ts = [q];
  }
}

/** Bean のコピー・変換を扱う。 */
function invokeCopy(iv) {
  const { op, d, a, C_, inProj, info, mx, nowCs, propsOf } = iv;

  // Bean のコピー・変換
  iv.cpE = null;
  if (
    a.length > 1 &&
    /(Bean|Property|Properties|Dozer|Model|Object|Convert|Copy|Copier|Mapper)\w*$/.test(iv.r.o.split('/').pop()) &&
    /^(copy|to(Bean|List|Obj)|convert|map|clone|transform)/i.test(iv.r.n)
  ) {
    const ic = a.findIndex((x) => x?.e?.k === 'cls');
    const L = /(List|Set|Page|Coll)/i.test(iv.r.n) || /^Ljava\/util\/(List|Collection|Set);/.test(d.r);
    if (ic > 0 && C_.has(a[ic].e.o) && a[0]?.e && (inProj || !/readValue|parse/.test(iv.r.n))) {
      iv.cpE = { k: 'new', o: a[ic].e.o, a: [], id: a[ic].e.o + '.<init>()V' };
      info.muts.push({
        r: iv.cpE,
        k: 'cp',
        q: L ? 0 : propsOf(a[0].t),
        a: [L ? { k: 'el', r: a[0].e } : a[0].e],
        l: mx.line,
        c: nowCs(),
      });
    } else if (
      ic < 0 &&
      !iv.ts.length &&
      /^copy/i.test(iv.r.n) &&
      a[0]?.e &&
      a[1]?.e &&
      d.a[0][0] === 'L' &&
      d.a[1][0] === 'L'
    ) {
      const s = /^org\/apache\/commons\/beanutils\//.test(iv.r.o) ? 1 : 0;
      info.muts.push({ r: a[1 - s].e, k: 'cp', q: propsOf(a[s].t), a: [a[s].e], l: mx.line, c: nowCs() });
    } else if (op === 185 || op === 182) {
      if (iv.r.n === 'copy' && /BeanCopier$/.test(iv.r.o) && a[0]?.e && a[1]?.e) {
        info.muts.push({ r: a[1].e, k: 'cp', q: propsOf(a[0].t), a: [a[0].e], l: mx.line, c: nowCs() });
      }
    }
  }
}

/** エンティティの設定と取得を扱う。 */
function invokeEntity(iv) {
  const { d, a, recv, info, mx, nowCs, recCol, pushT, mk } = iv;

  const eg = recCol.get(iv.r.o + '.' + iv.r.n + iv.r.d);
  if (eg?.ent && recv) {
    for (const t of iv.ts) {
      info.calls.push({ id: t.id, l: mx.line, acc: 1 });
    }
    info.cols.push({ t: eg.t, c: eg.c, l: mx.line, w: eg.w ? '*' : 0, ent: 1, nr: recv.nr });
    if (eg.w) {
      if (recv.e) {
        info.muts.push({ r: recv.e, k: 'set', t: eg.t, q: eg.c, p: eg.p, a: [a[0]?.e], l: mx.line, c: nowCs() });
      }
      if (recv.e && !eg.np) {
        info.vals.push({ t: eg.t, q: eg.c, op: 'U', dirty: recv.e, e: a[0]?.e, l: mx.line, c: nowCs(), st: null });
      }
      if (d.r !== 'V') {
        pushT(d.r, { ...recv, t: d.r });
      }
      return true;
    }
    const x = mk(d.r);
    if (x.K || d.r[0] === 'L') {
      x.V = iv.ts.length ? new Set(iv.ts.map((t) => 'R:' + t.id)) : undefined;
    }
    x.e = { k: 'g', t: eg.t, c: eg.c, r: recv.e, p: eg.p };
    pushT(d.r, x);
    return true;
  }

  return false;
}

/** プロジェクトのメソッドの呼び出しを扱う。 */
function invokeProject(iv) {
  const {
    op,
    d,
    a,
    recv,
    self,
    isSub,
    C_,
    c,
    entOf,
    info,
    mx,
    nowCs,
    pushT,
    mk,
    tableOf,
    recOf,
    gAdd,
    flowTo,
    flow,
    m,
    findDecl,
    opt,
    tyOf,
  } = iv;

  if (iv.ts.length && !tableOf.has(iv.r.o) && !recOf.has(iv.r.o)) {
    const V = new Set();
    const st1 =
      iv.ts.length === 1 && recv?.e && op !== 184 ? setterOf(C_.get((iv.ts[0].spec || iv.ts[0]).o), iv.ts[0]) : null;
    if (st1) {
      info.muts.push({ r: recv.e, k: 'fld', q: st1.f, a: [a[0]?.e], l: mx.line, c: nowCs() });
    }
    for (const x of a) {
      for (const q of x?.C || []) {
        q.arg = 1;
      }
    }
    {
      const q = {
        ids: iv.ts.map((t) => t.id),
        a: a.map((x) => x?.e),
        r: recv?.e,
        l: mx.line,
        c: nowCs(),
        sq: mx.cx.sq++,
      };
      iv.site = q;
      info.sites.push(q);
      if (iv.ts.length === 1 && iv.ts[0].code) {
        gAdd({ q });
      }
    }
    for (const t of iv.ts) {
      info.calls.push({ id: t.id, l: mx.line, multi: iv.ts.length > 1 });
      a.forEach((x, i) => {
        flowTo(x, 'P:' + t.id + ':' + i);
        if (x && x !== U && (x.rec || /^Ljava\/util\//.test(d.a[i]))) {
          const q = 'M:' + t.id + ':' + i;
          for (const v of x.V || []) {
            if (v.startsWith('P:')) {
              flow.push([{ V: new Set([q]) }, 'M:' + v.slice(2), m.id]);
            }
          }
          x.V = uni(x.V, new Set([q]));
        }
      });
      V.add('R:' + t.id);
    }
    if (iv.r.n === '<init>') {
      if (m.n === '<init>' && recv?.self && iv.ts[0]) {
        info.dl = { id: iv.ts[0].id, a: a.map((x) => x?.e) };
      }
      if (recv?.e?.k === 'new') {
        recv.e.a = a.map((x) => x?.e);
        recv.e.id = iv.ts[0].id;
        if (/\$\d+$/.test(iv.r.o) && !/^(java\/lang\/Enum)$/.test(C_.get(iv.r.o).sup)) {
          const k = C_.get(iv.r.o);
          const own = k.methods.filter(
            (z) =>
              z.code &&
              !(z.acc & 0x104a) &&
              z.n !== '<init>' &&
              !(C_.has(k.sup) && findDecl(k.sup, z.n + z.d)) &&
              !k.itf.some((q) => C_.has(q) && findDecl(q, z.n + z.d)),
          );
          if (own.length <= 12) {
            for (const z of own) {
              info.calls.push({ id: z.id, l: mx.line, cb: 1 });
              info.sites.push({ ids: [z.id], a: [], r: recv.e, l: mx.line, c: nowCs(), cb: 1 });
            }
          }
        }
      }
      return true;
    }
    if (EXT.test(iv.r.o) || opt.extra?.test(iv.r.o)) {
      info.ext.push({ o: iv.r.o, n: iv.r.n, d: iv.r.d, a, recv, l: mx.line, c: nowCs(), e: null });
    }
    const x = mk(d.r);
    if (iv.ts.length && d.r[0] === 'L') {
      const g = (iv.ts[0].spec || iv.ts[0]).sig;
      const own = self && isSub(self, (iv.ts[0].spec || iv.ts[0]).o);
      const b = g && (own || !/\)T/.test(g)) ? tyOf(g.slice(g.indexOf(')') + 1)) : null;
      if (b?.ga) {
        x.ga = b.ga;
      }
      if (b?.rt && own) {
        x.rt = b.rt;
      }
      const cl = own ? b?.cl : null;
      const wr0 = C_.get(self || c.name);
      void wr0;
      if (cl) {
        x.cl = cl;
        if (entOf.has(cl)) {
          x.K = new Set(['T:' + entOf.get(cl).t]);
        }
      }
    }
    if ((!x.K || x.rec) && (d.r[0] === 'L' || d.r[0] === '[')) {
      x.V = V;
    }
    x.e =
      iv.cpE ||
      (st1?.flu ? recv.e : { k: 'm', id: iv.ts.map((t) => t.id).slice(0, 6), r: recv?.e, a: a.map((z) => z?.e) });
    // 呼び出しと、戻り値の式の対応（画面の部品を組み立てる処理で使用する）
    iv.site.e = x.e;
    pushT(d.r, x);
    return true;
  }

  return false;
}

/** ライブラリーのメソッドの呼び出しを扱う。 */
function invokeLibrary(iv) {
  const { op, d, a, recv, C_, inProj, info, mx, nowCs, repoOf, recCol, pushT, tableOf, recOf, gAdd, throws } = iv;

  // ライブラリのクラスから継承したメソッドは、ライブラリの呼び出しとして扱う
  if (
    inProj &&
    op !== 184 &&
    iv.r.n !== '<init>' &&
    !tableOf.has(iv.r.o) &&
    !recOf.has(iv.r.o) &&
    !repoOf.has(iv.r.o)
  ) {
    let k = C_.get(iv.r.o);
    for (let g = 0; k && C_.has(k.sup) && g < 20; g++) {
      k = C_.get(k.sup);
    }
    const o =
      k &&
      (k.acc & 0x200
        ? k.itf.find((i) => !C_.has(i))
        : k.sup !== 'java/lang/Object'
          ? k.sup
          : k.itf.find((i) => !C_.has(i)));
    if (o && !o.startsWith('org/jooq/')) {
      iv.r = { ...iv.r, o, own: iv.r.o };
    }
  }
  if (iv.r.o === 'java/util/Optional' && recv?.e && (iv.r.n === 'orElseThrow' || iv.r.n === 'get')) {
    gAdd({ c: { k: 'x', o: iv.r.o, n: 'isPresent', r: recv.e, a: [] } });
  }
  if (
    iv.r.o === 'java/util/Optional' &&
    iv.r.n === 'ifPresent' &&
    recv?.e &&
    a[0]?.e?.k === 'lam' &&
    throws(a[0].e.id)
  ) {
    gAdd({ c: { k: 'not', a: { k: 'x', o: iv.r.o, n: 'isPresent', r: recv.e, a: [] } } });
  }
  const xr = mx.external(iv.r, op, a, recv, false);
  const g = recCol.get(iv.r.o + '.' + iv.r.n + iv.r.d);
  if (iv.r.n === '<init>') {
    if (recv?.e?.k === 'new') {
      recv.e.a = a.map((x) => x?.e);
    }
    return;
  }
  if (d.r !== 'V') {
    const y = xr && xr !== U ? { ...xr } : { t: d.r };
    y.t ??= d.r;
    y.e = iv.cpE
      ? iv.cpE
      : xr?.eo
        ? xr.eo
        : recv?.e?.sb && iv.r.n === 'append'
          ? recv.e
          : g && !g.w
            ? { k: 'g', t: g.t, c: g.c, r: recv?.e }
            : {
                k: 'x',
                o: iv.r.o,
                n: iv.r.n,
                r: recv?.e,
                a: a.map((z) => z?.e),
                ...(iv.r.own && iv.r.n === 'ordinal' ? { en: iv.r.own } : {}),
              };
    if (
      recv?.e &&
      /^java\/util\/.*Map$/.test(iv.r.o) &&
      /^(merge|compute|computeIfAbsent|computeIfPresent|replace)$/.test(iv.r.n)
    ) {
      info.muts.push({
        r: recv.e,
        k: 'cia',
        q: iv.r.n,
        a: [...a.slice(0, 3).map((z) => z?.e), ...[null, null, null]].slice(0, 3).concat(y.e),
        l: mx.line,
        c: nowCs(),
      });
    }
    if (recv?.st && y.der) {
      y.st = recv.st;
    }
    if (xr?.xt) {
      xr.xt.e = y.e;
    }
    if (xr?.qr) {
      xr.qr.push(y.e);
    }
    y.eo = y.xt = y.qr = undefined;
    pushT(d.r, xr?.same || y);
  }
}
