// 標準の関数（配列・文字列・Object など）の評価。
import { Fn, Lazy, Maybe, Mix, Obj, Ref, Unk, concat, fromApi, originsOf, other, truth } from './values.js';

const val = (v) => (v instanceof Ref ? v.get() : v);

/** 一覧の要素。実行時に決まる一覧は、1件の見本とする。 */
export function elemOf(v) {
  v = val(v);
  if (Array.isArray(v)) {
    return v[0];
  }
  return v instanceof Unk ? new Unk(v.os) : v instanceof Obj && v.list ? v.list[0] : other('要素');
}

/** 配列・Set・Map と、実行時に決まる値のメソッド。 */
export function arrayCall(x, o, name, a) {
  const { call } = x;
  const unknown = o instanceof Unk;
  const list = unknown ? [elemOf(o)] : o instanceof Obj ? o.list : o;
  const sample = unknown || list.some((v) => fromApi(v));
  const os = unknown ? o.os : originsOf(list);
  const test = (v, i) => truth(call(a[0], [v, i, o]));
  if (o instanceof Obj) {
    if (name === 'has') {
      const k = val(a[0]);
      return k instanceof Unk || sample
        ? new Maybe(false, originsOf(k))
        : o.kind === 'Map'
          ? list.some((e) => val(e)?.[0] === k)
          : list.includes(k);
    }
    if (name === 'get') {
      const k = val(a[0]);
      const e = list.map(val).find((z) => Array.isArray(z) && (z[0] === k || k instanceof Unk));
      return k instanceof Unk ? new Unk([...k.os], e?.[1]) : e?.[1];
    }
  }
  switch (name) {
    case 'map':
    case 'flatMap': {
      const l = list.map((v, i) => call(a[0], [v, i, o]));
      return name === 'map' ? l : l.map(val).flatMap((v) => (v instanceof Unk ? [elemOf(v)] : v));
    }
    case 'filter':
      return unknown
        ? o
        : a[0] instanceof Fn
          ? list.filter((v, i) => {
              const c = test(v, i);
              return c.v || !c.sure;
            })
          : list.filter((v) => truth(v).v);
    case 'find':
    case 'at':
    case 'findLast':
      if (name === 'at') {
        return unknown ? elemOf(o) : list.at(val(a[0]));
      }
      if (unknown) {
        return elemOf(o);
      }
      return list.find((v, i) => {
        const c = test(v, i);
        return c.v && (c.sure || sample);
      });
    case 'some':
      return unknown ? new Maybe(true, os) : boolOf(list.map(test), true);
    case 'every':
      return unknown ? new Maybe(true, os) : boolOf(list.map(test), false);
    case 'includes':
      return unknown || a[0] instanceof Unk || a[0] instanceof Mix || sample
        ? new Maybe(unknown, [...os, ...originsOf(a[0])])
        : list.includes(val(a[0]));
    case 'join': {
      const sep = a[0] === undefined ? ',' : a[0];
      return unknown ? o : concat(list.flatMap((v, i) => (i ? [sep, v] : [v])));
    }
    case 'concat':
      return [...list, ...a.flatMap((v) => (Array.isArray(val(v)) ? val(v) : [v]))];
    case 'slice':
      return unknown || sample ? o : list.slice(...a.map(Number));
    case 'reverse':
    case 'toReversed':
      return unknown ? o : [...list].reverse();
    case 'reduce':
      return unknown || sample || !(a[0] instanceof Fn)
        ? new Unk(os)
        : list.reduce((p, v, i) => call(a[0], [p, v, i]), a[1]);
    case 'indexOf':
    case 'findIndex':
      return unknown || sample || a[0] instanceof Unk || a[0] instanceof Mix
        ? new Unk([...os, ...originsOf(a[0])])
        : name === 'indexOf'
          ? list.indexOf(val(a[0]))
          : list.findIndex((v, i) => test(v, i).v);
    case 'keys':
      return o.kind === 'Map' ? list.map((e) => val(e)?.[0]) : unknown ? o : list.map((v, i) => i);
    case 'values':
      return o.kind === 'Map' ? list.map((e) => val(e)?.[1]) : unknown ? o : list;
    case 'entries':
      return o.kind === 'Map' ? list : unknown ? [[o, o]] : list.map((v, i) => [i, v]);
    case 'startsWith':
    case 'endsWith':
    case 'test':
    case 'has':
      return new Maybe(true, os);
    case 'then':
      return a[0] instanceof Fn ? call(a[0], [o]) : o;
    case 'catch':
    case 'finally':
      return o;
    case 'forEach':
    case 'push':
      return undefined;
    default:
      return unknown ? new Unk([...o.os, ...a.flatMap((v) => originsOf(v))].slice(0, 4)) : o;
  }
}
/** some・every の結果。1つでも推定を含む場合は、推定とする。 */
function boolOf(l, some) {
  const v = some ? l.some((c) => c.v) : l.every((c) => c.v);
  return l.every((c) => c.sure) ? v : new Maybe(v);
}

export function stringCall(x, o, name, a) {
  if (o instanceof Mix) {
    return /^(includes|startsWith|endsWith)$/.test(name) ? new Maybe(false, originsOf(o)) : o;
  }
  const b = a.map(val);
  if (b.some((v) => typeof v === 'object' && v !== null)) {
    return /^(includes|startsWith|endsWith)$/.test(name) ? new Maybe(false, originsOf(b)) : o;
  }
  const s = String(o);
  if (name === 'toLocaleString' || name === 'toString') {
    return s;
  }
  if (name === 'toFixed') {
    return Number(o).toFixed(b[0] || 0);
  }
  return /^(trim|trimStart|trimEnd|toUpperCase|toLowerCase|slice|substring|split|padStart|padEnd|charAt|repeat|includes|startsWith|endsWith|indexOf|concat|replace|replaceAll|at|normalize)$/.test(
    name,
  )
    ? s[name](...b)
    : s;
}

export function objectCall(x, type, name, a) {
  const v = val(a[0]);
  if (type === 'Object') {
    if (v instanceof Unk) {
      return name === 'entries'
        ? [[new Unk(v.os), elemOf(v)]]
        : name === 'fromEntries' || name === 'assign'
          ? v
          : [elemOf(v)];
    }
    if (name === 'fromEntries') {
      const l = Array.isArray(v) ? v : v?.list || [];
      return new Obj(
        l
          .map(val)
          .filter((e) => Array.isArray(e) && typeof val(e[0]) === 'string')
          .map((e) => [val(e[0]), e[1]]),
      );
    }
    if (name === 'assign') {
      const o = new Obj();
      for (const q of a.map(val)) {
        for (const k of q instanceof Obj ? q.m.keys() : []) {
          o.m.set(k, new Lazy(() => x.prop(q, k)));
        }
      }
      return o;
    }
    if (!(v instanceof Obj)) {
      return name === 'freeze' ? v : [];
    }
    const keys = [...v.m.keys()];
    return name === 'keys'
      ? keys
      : name === 'values'
        ? keys.map((k) => x.prop(v, k))
        : name === 'entries'
          ? keys.map((k) => [k, x.prop(v, k)])
          : v;
  }
  if (type === 'Array') {
    if (name === 'isArray') {
      return v instanceof Unk ? new Maybe(true, v.os) : Array.isArray(v);
    }
    if (name === 'from') {
      const n = v instanceof Obj ? (v.list ?? x.prop(v, 'length')) : v;
      const l = typeof n === 'number' ? Array.from({ length: Math.min(n, 60) }) : Array.isArray(n) ? n : [elemOf(v)];
      return a[1] instanceof Fn ? l.map((e, i) => x.call(a[1], [e, i])) : l;
    }
    return a;
  }
  if (type === 'Promise') {
    return name === 'all' || name === 'allSettled' ? v : v;
  }
  if (type === 'Date' && name === 'now') {
    return new Unk([{ k: 'now', t: '現在日時', p: [] }]);
  }
  const os = a.flatMap((q) => originsOf(q));
  if (type === 'Number' && /^is/.test(name) && v instanceof Unk) {
    // 実行時に決まる値は、正しい数値が入っているとみなす
    return new Maybe(name !== 'isNaN', os);
  }
  if (os.length) {
    return new Unk(os.slice(0, 4));
  }
  if (type === 'Math' && typeof Math[name] === 'function' && name !== 'random') {
    return Math[name](...a.map(Number));
  }
  if (type === 'Number' && typeof Number[name] === 'function') {
    return Number[name](v);
  }
  return type === 'JSON' && name === 'stringify' ? '' : other(`${type}.${name}`);
}
