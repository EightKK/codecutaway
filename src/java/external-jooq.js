// jOOQ のメソッドの呼び出しの解析。
import { NEXT } from '../common/next.js';
import { U, join, uni } from './merge.js';
import { BATCH_OP, JOOQ_OP, R, REC_OP, TABLEISH, UP, WRITES, rop } from './ops.js';

/** jOOQ の呼び出しを扱う。 */
export function externalJooq(ex) {
  const { jooq } = ex;

  if (jooq) {
    {
      const handled = jooqCall(ex);
      if (handled !== NEXT) {
        return handled;
      }
    }
  }

  return NEXT;
}

/** jOOQ の1つの呼び出しを扱う。 */
function jooqCall(ex) {
  const jx = Object.create(ex);
  jx.ex = ex;
  jx.ex = ex;
  jooqStart(jx);
  let handled = jooqNames(jx);
  if (handled !== NEXT) {
    return handled;
  }
  handled = jooqColumns(jx);
  if (handled !== NEXT) {
    return handled;
  }
  jooqStatement(jx);
  jooqAssign(jx);
  return jooqResult(jx);
}

/** 文の中のテーブルを求める。 */
function jooqStart(jx) {
  const { ex } = jx;

  const {
    r,
    info,
    recv,
    tbOf,
    d,
    a,
    bindF,
    putT,
    conS,
    cx,
    sinks,
    tabName,
    strJ,
    mx,
    recCol,
    nowCs,
    mutate,
    res,
    recOf,
    wr,
    mk,
    mapKeys,
  } = ex;

  if (r.n === 'with' || r.n === 'withRecursive') {
    info.with = true;
  }
  // 文の中のテーブルと、所属テーブルが決まっていない列
  const op0 = JOOQ_OP.get(r.n);
  const wrt = recv?.iop || (op0 && op0 !== R);
  jx.tb = join(recv?.tb, recv && !recv.tb && recv.ins ? tbOf(recv.ins) : undefined);
  if (op0 && !(r.n === 'table' && !TABLEISH.test(d.a[0] || ''))) {
    d.a.forEach((t, i) => {
      if (TABLEISH.test(t) || (t[0] === '[' && TABLEISH.test(t))) {
        jx.tb = join(jx.tb, tbOf(a[i]));
      }
    });
  }
  if (jx.tb?.length) {
    info.tbs = join(info.tbs, jx.tb);
  }
  jx.pf = join(
    recv?.pf,
    a.reduce((z, x) => join(z, x?.pf), undefined),
  );
  if (jx.pf) {
    jx.pf = bindF(jx.pf, jx.tb, 0);
    if (jx.pf?.length && wrt) {
      const w = tbOf(recv?.ins || a[0]);
      const ss = a.flatMap((x, i) => (i === 0 || r.n === 'columns' || op0 ? x?.C || [] : []));
      if (w.length === 1 && w[0].t) {
        for (const q of ss) {
          if (!q.t && /^(set|setNull|columns|insertInto|onConflict|doUpdate)$/.test(r.n)) {
            putT(q, w[0].t);
          }
        }
      }
      jx.pf = jx.pf.filter((q) => !q.t);
    }
  }
  Object.assign(jx, {
    r,
    info,
    recv,
    tbOf,
    d,
    a,
    conS,
    cx,
    sinks,
    tabName,
    strJ,
    mx,
    recCol,
    nowCs,
    mutate,
    res,
    recOf,
    wr,
    mk,
    mapKeys,
  });
}

/** 名前で指定したテーブルとカラムを扱う。 */
function jooqNames(jx) {
  const { r, info, d, a, conS, cx, sinks, tabOf, strJ, mx } = jx;

  const lastPart = (x) => (x && x.K ? [...x.K].filter((z) => z.startsWith('S:')).map((z) => z.slice(2)) : []);
  if (r.n === 'name') {
    const el = a.length === 1 && a[0]?.e?.k === 'arr' ? a[0].e.a : a.map((x) => x?.e);
    const l = el.map((x, i) => (x?.k === 'c' && typeof x.v === 'string' ? x.v : el.length === 1 ? conS(a[0]) : null));
    if (el.length && l[l.length - 1] !== null && l[l.length - 1] !== undefined) {
      return { t: d.r, K: new Set(['S:' + l[l.length - 1]]), nm: l };
    }
    const all = a.flatMap(lastPart);
    return { t: d.r, K: new Set(all.slice(-1).map((z) => 'S:' + z)), V: a[a.length - 1]?.V, nm: all };
  }
  if (r.n === 'table' && a[0] && !TABLEISH.test(d.a[0])) {
    if (/^L(java\/lang\/String|org\/jooq\/Name);$/.test(d.a[0])) {
      for (const v of a[0].V || []) {
        if (v.startsWith('P:') && !cx.sinkOn) {
          sinks.set(v, 'T');
        }
      }
    }
    if (/^L(java\/lang\/String|org\/jooq\/Name);$/.test(d.a[0])) {
      const n = a[0].nm?.length > 1 ? a[0].nm.join('.') : conS(a[0]);
      const T = n && tabOf(n);
      if (T) {
        const x = { t: d.r, K: new Set(['T:' + T]), named: 1, tb: [{ t: T, a: T }], eo: { k: 'T', t: T } };
        info.tbs = join(info.tbs, x.tb);
        return x;
      }
      if (n && strJ && r.n === 'table' && d.a[0] === 'Lorg/jooq/Name;') {
        const b = n.split('.').pop();
        return { t: d.r, K: new Set(['N:' + n]), named: 1, tb: [{ t: b, a: b }], eo: { k: 'T', t: b } };
      }
    }
    if (d.a[0] === 'Ljava/lang/String;' || d.a[0] === 'Lorg/jooq/Name;') {
      return {
        t: d.r,
        K: a[0].K ? new Set([...a[0].K].map((z) => 'N:' + z.slice(2))) : undefined,
        V: a[0].V,
        named: 1,
      };
    }
    return { t: d.r, der: 1 };
  }
  if (r.n === 'field' && d.a[0] === 'Lorg/jooq/Name;' && a[0]) {
    for (const v of a[0].V || []) {
      if (v.startsWith('P:') && !sinks.has(v) && !cx.sinkOn) {
        sinks.set(v, 'C');
      }
    }
    const nm = a[0].nm;
    const c = (nm ? nm[nm.length - 1] : conS(a[0]))?.toLowerCase();
    if (c) {
      const al = nm?.length > 1 ? nm[nm.length - 2] : null;
      const q = { t: null, c, al, l: mx.line, w: 0 };
      q.e = { k: 'q', t: null, c };
      info.cols.push(q);
      info.pf = join(info.pf, [q]);
      return { t: d.r, C: [q], pf: [q], eo: q.e };
    }
  }

  return NEXT;
}

/** カラムの参照を扱う。 */
function jooqColumns(jx) {
  const { r, info, recv, d, a, mx, recCol, nowCs, mutate, res, recOf } = jx;

  const rc = recCol.get(r.o + '.' + r.n + r.d);
  if (rc) {
    info.cols.push({ t: rc.t, c: rc.c, l: mx.line, w: rc.w ? '*' : 0 });
    if (rc.w && recv?.nr && !recv.V?.size) {
      info.cols[info.cols.length - 1].nr = 1;
    }
    if (rc.w && recv?.e) {
      info.muts.push({ r: recv.e, k: 'set', t: rc.t, q: rc.c, a: [a[0]?.e], l: mx.line, c: nowCs() });
    }
    if (rc.w) {
      mutate(recv, ['C:' + rc.t + '.' + rc.c], info.cols[info.cols.length - 1]);
    }
    if (d.r !== 'V' && res.K && recv?.K) {
      return { ...res, K: recv.K, V: recv.V };
    }
    return res;
  }
  // レコードのコピーは全カラム、POJO からの転記は特定できないカラムとして扱う
  if (recv && (recv.rec || recOf.has(r.o)) && /^(copy|touched|changed|from|fromMap|fromArray)$/.test(r.n)) {
    const ts = [...(recv.K || [])].filter((z) => z[0] === 'T').map((z) => z.slice(2));
    const all = r.n === 'copy' || (/^(touched|changed)$/.test(r.n) && d.a.length === 1 && d.r === 'V');
    if (r.n === 'copy') {
      return { t: d.r, rec: 1, nr: 1, K: new Set([...(recv.K || []), ...ts.map((t) => 'C:' + t + '.*')]) };
    }
    if (all || /^from/.test(r.n)) {
      mutate(
        recv,
        ts.map((t) => 'C:' + t + (all ? '.*' : '.?')),
      );
    }
  }

  return NEXT;
}

/** 文の種類と条件を扱う。 */
function jooqStatement(jx) {
  const { r, info, recv, d, a, mx, nowCs } = jx;

  jx.ins = recv?.ins || null;
  jx.iop = recv?.iop || null;
  jx.sa = recv?.sa || 0;
  jx.st = recv?.st || null;
  jx.fl = recv?.fl || null;
  jx.mpe = recv?.mpe || null;
  const val = (o) => info.vals.push({ op: jx.iop, l: mx.line, c: nowCs(), st: jx.st, ...o });
  const tn = (v) => [...(v?.K || [])].filter((z) => z[0] === 'T').map((z) => z.slice(2));
  if (jx.st && /^(where|and|or|andExists|andNotExists)$/.test(r.n)) {
    jx.st.w.push(...a.map((x) => x?.e).filter(Boolean));
  }
  if (REC_OP[r.n] && WRITES.test(r.n) && !d.a.some((t) => TABLEISH.test(t)) && recv?.e) {
    val({ all: 1, e: recv.e, op: rop(r.n, recv), t: tn(recv) });
  }
  if (r.n === 'values' && jx.fl) {
    jx.fl.forEach((q, i) => {
      const e = a.length === 1 && a[0]?.e?.k === 'arr' ? a[0].e.a[i] : a[i]?.e;
      val({ t: q.t, q: q.c, e });
    });
  }
  if (r.n === 'select' && jx.fl && a[0]) {
    jx.fl.forEach((q, i) => val({ t: q.t, q: q.c, e: { k: 'sel', i, r: a[0].e } }));
  }
  const none = (x) => !x || (x.arr && !x.n);
  if (/^select(Distinct)?$/.test(r.n) && a.every(none)) {
    jx.sa = 1;
  }
  if (r.n === 'asterisk' || (r.n === 'fields' && !d.a.length)) {
    const v = recv && (recv.K || recv.V) ? recv : null;
    if (v) {
      info.ops.push({ op: R, v, l: mx.line, n: r.n, ra: 1, soft: 1 });
    }
  }
  const ops = JOOQ_OP.get(r.n);
  Object.assign(jx, { val, tn, ops });
}

/** 登録・更新するカラムと値を扱う。 */
function jooqAssign(jx) {
  const { r, info, recv, d, a, mx, nowCs, mutate, recOf, wr, mk, mapKeys, val, tn, ops } = jx;

  if (ops) {
    d.a.forEach((t, i) => {
      if (!TABLEISH.test(t) && !(t[0] === '[' && TABLEISH.test(t))) {
        return;
      }
      info.ops.push({
        op: ops,
        v: a[i] || U,
        l: mx.line,
        n: r.n,
        ra:
          ops === R &&
          (jx.sa || /^(selectFrom|fetch(One|Single|Optional|Any|Stream|Lazy|ByExample)?|selectQuery)$/.test(r.n))
            ? 1
            : 0,
      });
      if (ops !== R) {
        jx.ins = a[i];
        jx.iop = ops;
        jx.st = { w: [] };
        jx.fl = a.slice(i + 1).flatMap((x) => x?.C || []);
      }
    });
    if (ops === R && /[jJ]oin|Apply/.test(r.n) && recv && (recv.K || recv.V) && /^(Lorg\/jooq\/Table)/.test(d.r)) {
      info.ops.push({ op: R, v: recv, l: mx.line, n: r.n });
    }
    if (ops !== R) {
      a.slice(1).forEach((x, i) => {
        if (/^\[?Lorg\/jooq\/(Table)?Field;$|^Ljava\/util\/Collection;$/.test(d.a[i + 1])) {
          wr(x, ops);
        }
      });
    }
  }
  if (/^(doUpdate|onDuplicateKeyUpdate|onConflictDoUpdate)$/.test(r.n)) {
    jx.iop = UP;
  }
  if (/^(doUpdate|onDuplicateKeyUpdate|onConflictDoUpdate)$/.test(r.n) && jx.ins) {
    info.ops.push({ op: UP, v: jx.ins, l: mx.line, n: r.n });
  }
  if (/^(set|setNull|columns|addValue|setAllToExcluded)$/.test(r.n)) {
    if (r.n === 'setAllToExcluded') {
      info.unk.push({ v: jx.ins || U, op: UP, l: mx.line, ex: 1 });
      for (const q of info.vals.filter((q) => q.st === jx.st && q.op === 'C' && q.q)) {
        val({ t: q.t, q: q.q, e: q.e, op: UP });
      }
    } else if (recv?.rec || /^org\/jooq\/(Updatable|Table)?Record\w*$/.test(r.o)) {
      (a[0]?.C || []).forEach((q) => {
        q.w = '*';
      });
      if (a[0]?.K) {
        mutate(
          recv,
          [...a[0].K].filter((z) => z[0] === 'C'),
          (a[0].C || [])[0],
        );
      }
    } else {
      a.forEach((x, i) => {
        if (i === 0 || r.n === 'columns') {
          wr(x, jx.iop || '*', jx.ins);
        }
      });
    }
  }
  if (REC_OP[r.n] && recv && !ops && /Record|^com/.test(r.o) && (recv.K || recv.V)) {
    info.ops.push({ op: rop(r.n, recv), v: recv, l: mx.line, n: r.n });
  }
  if (REC_OP[r.n] && recOf.has(r.o)) {
    info.ops.push({ op: rop(r.n, recv), v: mk('L' + r.o + ';'), l: mx.line, n: r.n });
  }
  if (REC_OP[r.n] && WRITES.test(r.n) && recv && (recv.K || recv.V) && !ops) {
    info.cws.push({
      v: { K: recv.K ? new Set([...recv.K].filter((z) => z[0] === 'C')) : undefined, V: recv.V },
      op: rop(r.n, recv),
      l: mx.line,
      soft: 1,
    });
  }
  if (BATCH_OP[r.n]) {
    info.ops.push({ op: BATCH_OP[r.n], v: a[0] || U, l: mx.line, n: r.n });
  }
  if (d.a[0] === 'Ljava/lang/String;' && /^(execute|query|resultQuery|fetch\w*|sql|condition|field|batch)$/.test(r.n)) {
    info.sqls.push({
      v: a[0],
      ar: a.slice(1).flatMap((x) => (x?.e?.k === 'arr' ? x.e.a : [x?.e])),
      c: nowCs(),
      l: mx.line,
      frag: /^(condition|field|sql)$/.test(r.n),
      n: r.n,
    });
  }
  if (r.n === 'columns') {
    jx.fl = a.flatMap((x) => x?.C || []);
    const M = !jx.fl.length && a.length === 1 ? mapKeys(a[0]?.e) : null;
    if (M) {
      jx.mpe = M;
    }
  }
  if (r.n === 'values' && jx.mpe && a.length === 1) {
    val({ all: 1, e: jx.mpe, t: tn(jx.ins) });
  }
  if ((r.n === 'set' || r.n === 'setNull') && (jx.iop || recv?.rec) && a[0]) {
    const e = r.n === 'setNull' ? { k: 'c', v: null } : a[1]?.e;
    const rcd = recv?.rec && !jx.ins;
    if (d.a.length === 1 && r.n === 'set') {
      if (!rcd) {
        val({ all: 1, e: a[0].e, t: tn(jx.ins) });
      }
    } else if (a[0].C?.length) {
      for (const q of a[0].C) {
        if (rcd) {
          info.muts.push({ r: recv.e, k: 'set', t: q.t, q: q.c, a: [e], l: mx.line, c: nowCs() });
        } else {
          val({ t: q.t, q: q.c, e });
        }
      }
    } else if (rcd) {
      info.muts.push({ r: recv.e, k: 'put', a: [a[0].e, e], l: mx.line, c: nowCs() });
    } else {
      val({ f: a[0].e, e, t: tn(jx.ins) });
    }
  }
}

/** 呼び出しの結果を作成する。 */
function jooqResult(jx) {
  const { r, recv, tbOf, d, a, conS, strJ, res } = jx;

  if (res.K) {
    res.ins = jx.ins;
    res.iop = jx.iop;
    res.st = jx.st;
    res.fl = jx.fl;
    if (jx.pf?.length) {
      res.pf = jx.pf;
    }
    if (jx.tb) {
      res.tb = jx.tb;
    }
    return res;
  }
  const isTab = /^Lorg\/jooq\/(Table|TableLike|Record\w*|UpdatableRecord|TableRecord|Result);$/.test(d.r);
  if (isTab && r.n === 'newRecord') {
    const K = a[0]?.K || recv?.K;
    const ts = a.length > 1 ? [...(K || [])].filter((z) => z[0] === 'T').map((z) => 'C:' + z.slice(2) + '.?') : [];
    return { t: d.r, K: uni(K, new Set(ts)), V: a[0]?.V || recv?.V, rec: 1, nr: 1 };
  }
  if (
    isTab &&
    recv &&
    /^(as|rename|useIndex\w*|forceIndex\w*|asTable|with|partition|tablesample|where)$/.test(r.n) &&
    (recv.K || recv.V) &&
    !recv.der
  ) {
    const al = /^(as|asTable)$/.test(r.n) && a[0] ? conS(a[0]) : null;
    return {
      t: d.r,
      K: recv.K,
      V: recv.V,
      named: recv.named,
      ...(strJ ? { tb: al ? tbOf(recv).map((x) => ({ t: x.t, a: al })) : tbOf(recv) } : {}),
    };
  }
  const CC = [...(recv?.C || []), ...a.flatMap((x) => x?.C || [])];
  {
    const al = isTab && strJ && jx.tb?.length && /^(as|asTable|table|lateral)$/.test(r.n) && a[0] ? conS(a[0]) : null;
    if (al) {
      jx.tb = jx.tb.map((x) => ({ t: x.t, a: al }));
    }
  }
  return {
    t: d.r,
    ins: jx.ins,
    iop: jx.iop,
    sa: jx.sa,
    st: jx.st,
    fl: jx.fl,
    der: 1,
    ...(jx.pf?.length ? { pf: jx.pf } : {}),
    ...(jx.tb?.length ? { tb: jx.tb } : {}),
    ...(jx.mpe ? { mpe: jx.mpe } : {}),
    C: /\/(\w*Field|Row\w*);$/.test(d.r) && CC.length ? CC.slice(0, 80) : undefined,
  };
}
