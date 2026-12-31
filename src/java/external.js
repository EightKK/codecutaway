// 外部のライブラリーのメソッドの呼び出しの解析。
import { NEXT } from '../common/next.js';
import { parseDesc } from './classfile.js';
import { externalJdbc, externalJpa } from './external-db.js';
import { externalJooq } from './external-jooq.js';
import { U, join, merge, uni } from './merge.js';

/** ライブラリーのメソッドの呼び出しを扱う。 */
export function defineExternal(mx) {
  mx.external = external;

  mx.external = external;
  function external(r, op, a, recv, isRef) {
    const ex = Object.create(mx);
    ex.mx = mx;
    Object.assign(ex, { r, op, a, recv, isRef });
    startExternal(ex);
    let handled = externalJooq(ex);
    if (handled !== NEXT) {
      return handled;
    }
    handled = externalJdbc(ex);
    if (handled !== NEXT) {
      return handled;
    }
    handled = externalJpa(ex);
    if (handled !== NEXT) {
      return handled;
    }
    handled = externalFramework(ex);
    if (handled !== NEXT) {
      return handled;
    }
    externalCollection(ex);
    handled = externalString(ex);
    if (handled !== NEXT) {
      return handled;
    }
    return externalOther(ex);
  }
}

/** DB アクセスのライブラリーかを判定する。 */
function startExternal(ex) {
  const { r, a, recv, isRef, mk, tableOf, recOf, info, mx, nowCs } = ex;

  const d = parseDesc(r.d);
  for (const x of a) {
    if (x?.lam?.el && !x.lam.el.r) {
      x.lam.el.r = recv?.e || a.find((z) => z && !z.lam)?.e || null;
    }
  }
  const res = mk(d.r);
  const jooq = r.o.startsWith('org/jooq/') || tableOf.has(r.o) || recOf.has(r.o);
  if (r.n === 'proceed' && /(ProceedingJoinPoint|MethodInvocation|InvocationContext)$/.test(r.o)) {
    (info.pr ||= []).push(mx.line);
  }
  if (
    /^(execute|executeWithoutResult|executeInTransaction)$/.test(r.n) &&
    /Transaction(Template|Operations|al)?$|TransactionOperator$/.test(r.o)
  ) {
    const q = a.find((x) => x?.e?.k === 'lam')?.e;
    (info.txl ||= []).push([mx.line, q?.id || null]);
  }
  if (jooq && !isRef && /^(fetch\w*|execute\w*|iterator|stream|forEach|collect)$/.test(r.n)) {
    (info.qr ||= []).push({ l: mx.line, n: r.n, r: recv?.e, a: a.slice(0, 3).map((x) => x?.e), c: nowCs() });
  }
  Object.assign(ex, { d, res, jooq });
}

/** Criteria・リフレクション・イベントの呼び出しを扱う。 */
function externalFramework(ex) {
  const { r, a, recv, d, info, mx, nowCs, isStr, entOf } = ex;

  if (/\/criteria\/(Root|Path|From|Join)$/.test(r.o) && r.n === 'get' && isStr(0)) {
    return { t: d.r, pp: a[0]?.e?.v, K: recv?.K };
  }
  if (/^org\/hibernate\/Criteria$/.test(r.o)) {
    return { t: d.r, K: recv?.K, V: recv?.V, eo: recv?.e };
  }
  if (r.o === 'java/lang/Class' && recv && /^(getName|getSimpleName|getCanonicalName|getTypeName)$/.test(r.n)) {
    const nm = (z) => (r.n === 'getSimpleName' ? z.split(/[/$]/).pop() : z.replace(/\//g, '.'));
    if (recv.cl) {
      return { t: d.r, K: new Set(['S:' + nm(recv.cl)]), eo: { k: 'c', v: nm(recv.cl) } };
    }
    const T = [...(recv.K || [])].filter((z) => z[0] === 'T').map((z) => z.slice(2));
    const E = [...entOf.values()].filter((x) => T.includes(x.t));
    if (E.length) {
      return { t: d.r, K: new Set(E.map((x) => 'S:' + nm(x.cls))) };
    }
  }
  if (r.n === 'publishEvent' && a[0]) {
    info.events.push({ t: a[0].t, l: mx.line });
  }
  if (r.o === 'java/util/Arrays' && r.n === 'fill' && a.length === 2 && a[0]?.e) {
    info.muts.push({ r: a[0].e, k: 'add', a: [a[1]?.e], l: mx.line, c: nowCs() });
  }

  return NEXT;
}

/** コレクションの変更を扱う。 */
function externalCollection(ex) {
  const { r, a, recv, info, mx, nowCs, mutate } = ex;

  if (
    /^java\/util\//.test(r.o) &&
    recv &&
    recv !== U &&
    /^(put|putIfAbsent|putAll|add|addAll|addFirst|addLast|offer|push)$/.test(r.n) &&
    (recv.e &&
      info.muts.push({
        r: recv.e,
        k: /^put/.test(r.n) ? (r.n === 'putAll' ? 'all' : 'put') : r.n === 'addAll' ? 'all' : 'add',
        a: a.map((z) => z?.e),
        l: mx.line,
        c: nowCs(),
      }),
    true)
  ) {
    for (const x of a) {
      if (x && (x.K || x.V || x.C)) {
        for (const q of x.C || []) {
          q.arg = 1;
        }
        mutate(
          recv,
          [...(x.K || [])].filter((z) => z[0] !== 'S'),
        );
        if (x.V && !x.self) {
          recv.V = uni(recv.V, x.V);
        }
      }
    }
  }
}

/** 文字列の組み立てを扱う。 */
function externalString(ex) {
  const { r, a, recv, d, res } = ex;

  if (/^java\/lang\/String(Builder|Buffer)$/.test(r.o)) {
    // 追加した文字列をつなぎ、組み立てた SQL を求める
    const parts = (x, t) => {
      const l = x?.K ? [...x.K].filter((z) => z.startsWith('S:')).map((z) => z.slice(2)) : [];
      if (l.length) {
        return l.slice(0, 4);
      }
      const v = x?.e?.k === 'c' ? x.e.v : undefined;
      if (v !== undefined && v !== null) {
        return [t === 'C' && typeof v === 'number' ? String.fromCharCode(v) : String(v)];
      }
      return ['{?}'];
    };
    if (r.n === '<init>') {
      if (recv && recv !== U && d.a[0] !== 'I') {
        recv.K = new Set(a.length ? parts(a[0]).map((z) => 'S:' + z) : ['S:']);
      } else if (recv && recv !== U) {
        recv.K = new Set(['S:']);
      }
      return res;
    }
    if (r.n === 'append' && recv && recv !== U) {
      const b = recv.K ? [...recv.K].map((z) => z.slice(2)) : ['{?}'];
      const q = parts(a[0], d.a[0]);
      const o = new Set();
      for (const x of b) {
        for (const y of q) {
          if (o.size < 6 && x.length < 60000) {
            o.add('S:' + x + y);
          }
        }
      }
      recv.K = o;
      if (recv.e?.k === 'new') {
        const l = (recv.e.sb ??= []);
        if (l.length < 16) {
          l.push(a[0]?.e || { k: '?' });
          recv.e.a = [...(recv.e.ini ??= recv.e.a.filter((z) => z && !(z.k === 'c' && typeof z.v === 'number'))), ...l];
        }
      }
      return { ...res, K: recv.K, e: recv.e, same: recv };
    }
    if (r.n === 'toString' && recv) {
      return { t: d.r, K: recv.K, V: recv.V };
    }
  }
  if (r.o === 'java/lang/String' || r.o === 'java/lang/StringBuilder') {
    if (/^(strip\w*|trim|toString|intern|toLowerCase|toUpperCase)$/.test(r.n) && recv) {
      return { t: d.r, K: recv.K, V: recv.V };
    }
    if (r.n === 'formatted' && recv?.K) {
      return {
        t: d.r,
        K: new Set([...recv.K].map((z) => z.replace(/%(\d+\$)?[-#+ 0,(]*\d*(\.\d+)?[sdf]/g, '{?}'))),
      };
    }
    if (r.n === 'format' && a[0]?.K) {
      return {
        t: d.r,
        K: new Set([...a[0].K].map((z) => z.replace(/%(\d+\$)?[-#+ 0,(]*\d*(\.\d+)?[sdf]/g, '{?}'))),
      };
    }
    return res;
  }

  return NEXT;
}

/** そのほかの呼び出しを、値として記録する。 */
function externalOther(ex) {
  const { r, a, recv, d, res, strJ, flowTo, evalRef } = ex;

  if (strJ && /^java\/util\//.test(r.o)) {
    const pf = a.reduce((z, x) => join(z, x?.pf), recv?.pf);
    if (pf?.length) {
      if (recv && recv !== U && /^(add|addAll|put|addFirst|addLast)$/.test(r.n)) {
        recv.pf = pf;
      }
      if (d.r[0] === 'L' || d.r[0] === '[') {
        res.pf = pf;
      }
    }
  }
  // ラムダの引数に、受け手の値を渡す
  const taint = [recv, ...a.filter((x) => x && !x.lam)].reduce(
    (z, x) => (x && (x.K || x.V) && !x.self ? merge(z, { t: undefined, K: x.K, V: x.V }) : z),
    U,
  );
  for (const x of a) {
    if (x?.lam && taint !== U) {
      for (const t of x.lam.ts) {
        const n = parseDesc(t.d).a.length;
        for (let i = Math.max(0, x.lam.cap - (x.lam.inst ? 1 : 0)); i < n; i++) {
          flowTo(taint, 'P:' + t.id + ':' + i);
        }
      }
    }
  }
  const ks = [recv, ...a].reduce((z, x) => uni(z, x?.KS), undefined); // 文字列の一覧は、メソッド参照に渡すときだけ使う
  for (const x of a) {
    if (x?.lam?.ext && !x.lam.ext.done && (taint !== U || ks)) {
      evalRef(x.lam.ext, ks ? { K: uni(taint.K, ks), V: taint.V } : taint);
    }
  }
  if (res.K) {
    return res;
  }
  if (/^java\/util\//.test(r.o) && (d.r[0] === 'L' || d.r[0] === '[') && (taint !== U || ks)) {
    const own = [...(taint.K || [])].filter((z) => z[0] !== 'S');
    const st = [...(taint.K || [])].filter((z) => z[0] === 'S');
    return {
      t: d.r,
      ...(res.pf ? { pf: res.pf } : {}),
      K: own.length ? new Set(own) : undefined,
      V: taint.V,
      KS: uni(ks, st.length ? new Set(st) : undefined),
    };
  }
  return res;
}
