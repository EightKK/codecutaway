// Java のクラスファイルの解析。命令を順に解釈し、呼び出し・テーブルの操作・設定する値を求める。
import { splitName } from '../sql/names.js';
import { parseDesc, sigTypes } from './classfile.js';
import { defineSimulate, runSimulation, solveFlow } from './simulate.js';
import { oplen } from './step.js';

export function analyzeJava(classes, opt = {}) {
  const cx = { classes, opt };
  defineScan(cx);
  indexTables(cx);
  defineColumnNames(cx);
  indexSubclasses(cx);
  defineBindings(cx);
  defineTargets(cx);
  initResults(cx);
  defineSimulate(cx);
  runSimulation(cx);
  return solveFlow(cx);
}

/** 命令の走査と、必ず例外になるメソッドの判定を用意する。 */
function defineScan(cx) {
  /** 必ず例外になる（return がない）メソッドか。 */
  function throws(id) {
    const i = Array.isArray(id) ? id[0] : id;
    if (!i) {
      return false;
    }
    if (cx.thr.has(i)) {
      return cx.thr.get(i);
    }
    const o = String(i).replace(/\.[^./(]+\(.*$/, '');
    const k = cx.C_.get(o);
    const z = k?.methods.find((y) => y.id === i);
    let v = !!z?.code;
    if (v) {
      each(k, z, (op) => {
        if (op >= 172 && op <= 177) {
          v = false;
        }
      });
    }
    cx.thr.set(i, v);
    return v;
  }
  function each(c, m, fn) {
    const v = c.view;
    let [p, e] = m.code;
    const s = p;
    while (p < e) {
      const op = v.getUint8(p);
      fn(op, p + 1);
      p += oplen(v, p, s);
    }
  }
  function scanTableClass(c, t) {
    const field = new Map(
      c.fields.filter((f) => /^Lorg\/jooq\/(TableField|Field);$/.test(f.d) && !(f.acc & 8)).map((f) => [f.n, f]),
    );
    for (const m of c.methods) {
      if (!m.code) {
        continue;
      }
      if (m.n === '<init>') {
        let strs = [];
        each(c, m, (op, at) => {
          if (op === 18 || op === 19) {
            const q = c.cp.c[op === 18 ? c.view.getUint8(at) : c.view.getUint16(at)];
            if (q?.t === 8) {
              strs.push(c.cp.c[q.a]);
            }
          } else if (op >= 182 && op <= 185) {
            const r = c.cp.ref(c.view.getUint16(at));
            if (r.n === 'name' && strs.length && !field.size) {
            }
            if (r.o === 'org/jooq/TableOptions' && /^(view|materializedView)$/.test(r.n)) {
              t.view = r.n === 'view' ? 1 : 2;
              const q = strs.find((x) => /\bselect\b/i.test(x));
              if (q) {
                t.viewSql = q;
              }
            }
            if (r.n === 'comment' && strs.length && !t.comment) {
              t.comment = strs[strs.length - 1];
              strs = [];
            }
          } else if (op === 181) {
            const f = c.cp.ref(c.view.getUint16(at));
            if (field.has(f.n) && strs.length && !t.cols.some((x) => x.f === f.n)) {
              t.cols.push({ f: f.n, n: strs[0], c: strs.length > 1 ? strs[strs.length - 1] : '' });
            }
            strs = [];
          }
        });
        if (!t.cand) {
          t.cand = [];
        }
        // this(DSL.name("table"), null) の形のコンストラクタ
        const only = [];
        each(c, m, (op, at) => {
          if (op === 18 || op === 19) {
            const q = c.cp.c[op === 18 ? c.view.getUint8(at) : c.view.getUint16(at)];
            if (q?.t === 8) {
              only.push(c.cp.c[q.a]);
            }
          }
        });
        if (m.d === '()V' && only.length) {
          t.name = only[0];
        }
      }
    }
  }
  Object.assign(cx, { scanTableClass, each, throws });
}

/** テーブル・レコード・エンティティのクラスを登録する。 */
function indexTables(cx) {
  const { classes, opt, scanTableClass, each } = cx;

  const entOf = opt.ent || new Map();
  const repoOf = opt.repo || new Map();
  const C_ = new Map(classes.map((c) => [c.name, c]));
  cx.C_ = C_;
  const isSub = (n, base) => {
    for (let g = 0; n && g < 30; g++) {
      if (n === base) {
        return true;
      }
      n = C_.get(n)?.sup;
    }
    return false;
  };
  const mIndex = new Map();
  for (const c of classes) {
    for (const m of c.methods) {
      mIndex.set(m.id, m);
    }
  }

  // jOOQ のテーブルとレコードのクラス
  const tableOf = new Map();
  const jooqTables = [];
  /** getSchema() が返すスキーマの名前。 */
  const schemaOf = (c) => {
    const m = c.methods.find((x) => x.n === 'getSchema' && x.code);
    let cls = null;
    if (m) {
      each(c, m, (op, at) => {
        if (op === 178) {
          cls = c.cp.ref(c.view.getUint16(at)).d.slice(1, -1);
        }
      });
    }
    const s = C_.get(cls);
    const init = s?.methods.find((x) => x.n === '<init>' && x.code);
    let name = '';
    if (init) {
      each(s, init, (op, at) => {
        if (!name && (op === 18 || op === 19)) {
          const q = s.cp.c[op === 18 ? s.view.getUint8(at) : s.view.getUint16(at)];
          name = q?.t === 8 ? s.cp.c[q.a] : '';
        }
      });
    }
    return name;
  };
  const isTbl = (c) => isSub(c.sup, 'org/jooq/impl/TableImpl');
  for (const c of classes) {
    if (!isTbl(c) || (C_.has(c.sup) && isTbl(C_.get(c.sup)))) {
      continue;
    }
    const t = { cls: c.name, name: null, schema: null, comment: '', cols: [] };
    scanTableClass(c, t);
    if (!t.name) {
      t.name = c.name
        .split('/')
        .pop()
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .toLowerCase();
    }
    t.schema = schemaOf(c);
    jooqTables.push(t);
  }
  const keys = opt.names?.defineAll(jooqTables);
  jooqTables.forEach((t, i) => {
    t.name = keys?.[i] ?? t.name;
    tableOf.set(t.cls, t.name);
  });
  for (const c of classes) {
    if (!tableOf.has(c.name) && isTbl(c)) {
      let n = c.sup;
      while (n && !tableOf.has(n)) {
        n = C_.get(n)?.sup;
      }
      if (n) {
        tableOf.set(c.name, tableOf.get(n));
      }
    }
  }
  const recOf = new Map();
  for (const c of classes) {
    if (!/^org\/jooq\/impl\/(UpdatableRecordImpl|TableRecordImpl)$/.test(c.sup || '')) {
      continue;
    }
    const init = c.methods.find((m) => m.n === '<init>' && m.code);
    if (!init) {
      continue;
    }
    each(c, init, (op, at) => {
      if (op === 178) {
        const f = c.cp.ref(c.view.getUint16(at));
        const k = f.d.slice(1, -1);
        if (tableOf.has(k) && !recOf.has(c.name)) {
          recOf.set(c.name, tableOf.get(k));
        }
      }
    });
  }
  const recCol = new Map(); // レコードのクラス.メソッド → 列
  {
    const byName = new Map(jooqTables.map((t) => [t.name, t]));
    for (const c of classes) {
      const t = byName.get(recOf.get(c.name));
      if (!t) {
        continue;
      }
      for (const m of c.methods) {
        if (!m.code || m.acc & 0x1040) {
          continue;
        }
        const na = parseDesc(m.d).a.length;
        if (na > 1 || /^(value|component|field|key|with|from|into)\d*$/.test(m.n)) {
          continue;
        }
        let k = null;
        let hit = null;
        each(c, m, (op, at) => {
          if (op >= 2 && op <= 8) {
            k = op - 3;
          } else if (op === 16) {
            k = c.view.getInt8(at);
          } else if (op === 17) {
            k = c.view.getInt16(at);
          } else if (op === 182 || op === 183) {
            const n = c.cp.ref(c.view.getUint16(at)).n;
            if ((n === 'set' && na === 1) || (n === 'get' && na === 0)) {
              hit = [k, n];
            }
          }
        });
        if (hit && hit[0] != null && t.cols[hit[0]]) {
          recCol.set(c.name + '.' + m.n + m.d, { t: t.name, c: t.cols[hit[0]].n, w: hit[1] === 'set' });
        }
      }
    }
  }
  // エンティティの属性の取得・設定は、レコードのカラムの取得・設定として扱う
  const entFld = new Map();
  for (const [n, E] of entOf) {
    for (let k = C_.get(n), g = 0; k && g < 12; k = C_.get(k.sup), g++) {
      for (const p of E.props) {
        if (p.c && !p.p.includes('.')) {
          entFld.set(k.name === n || !entOf.has(k.name) ? n + '.' + p.p : '', { t: E.t, c: p.c, p: p.p, np: E.np });
        }
      }
      for (const m of k.methods) {
        const q = /^(get|is|set|with)?([A-Za-z_].*)$/.exec(m.n);
        const na = parseDesc(m.d).a.length;
        if (m.acc & 8 || !q) {
          continue;
        }
        const w = q[1] === 'set' || (q[1] === 'with' && na === 1);
        if (w ? na !== 1 : na !== 0) {
          continue;
        }
        const nm = q[1] ? (/^[A-Z]{2}/.test(q[2]) ? q[2] : q[2][0].toLowerCase() + q[2].slice(1)) : null;
        if (!nm) {
          continue;
        }
        const p = E.props.find((x) => x.p === nm) || E.props.find((x) => x.p.toLowerCase() === q[2].toLowerCase());
        if (p?.c && !recCol.has(n + '.' + m.n + m.d)) {
          recCol.set(n + '.' + m.n + m.d, { t: E.t, c: p.c, w, p: p.p, ent: 1, np: E.np });
        }
      }
    }
  }
  // 多対多の関連（中間テーブル）は、関連の設定とコレクションの変更を登録・削除とみなす
  const jtSet = new Map();
  const jtGet = new Map();
  for (const [n, E] of entOf) {
    for (const p of E.props) {
      if (p.jt && !p.mb && !p.p.includes('.')) {
        const u = p.p[0].toUpperCase() + p.p.slice(1);
        for (const o of new Set([n, C_.has(E.n) ? E.n : n])) {
          jtSet.set(o + '.set' + u, p.jt);
          jtSet.set(o + '$' + o.split('/').pop().split('$').pop() + 'Builder.' + p.p, p.jt);
          jtGet.set(o + '.get' + u, p.jt);
        }
      }
    }
  }
  Object.assign(cx, { entOf, repoOf, isSub, mIndex, tableOf, jooqTables, recOf, recCol, entFld, jtSet, jtGet });
}

/** 文字列で指定したテーブル名・カラム名を扱う処理を用意する。 */
function defineColumnNames(cx) {
  const { classes, C_, mIndex, jooqTables } = cx;

  /** クラスの属性名（継承した属性を含む）。Object やライブラリの型の場合は 0。 */
  const propC = new Map();
  const propsOf = (t) => {
    const n = /^L(.+);$/.exec(t || '')?.[1] || t;
    if (!C_.has(n)) {
      return 0;
    }
    let l = propC.get(n);
    if (!l) {
      l = [];
      for (let k = C_.get(n), g = 0; k && g < 12; k = C_.get(k.sup), g++) {
        for (const f of k.fields) {
          if (!(f.acc & 8)) {
            l.push(f.n);
          }
        }
      }
      if (!l.length) {
        l = 0;
      }
      propC.set(n, l);
    }
    return l;
  };
  // 文字列で指定したテーブル名・カラム名（table(name("t_order"))・field(name("status"))）
  const tabCols = new Map(jooqTables.map((t) => [t.name.toLowerCase(), new Set(t.cols.map((c) => c.n.toLowerCase()))]));
  const tabName = new Map(jooqTables.map((t) => [t.name.toLowerCase(), t.name]));
  /** 文字列で指定したテーブル。 */
  const tabOf = (s) => {
    const r = splitName(s);
    return tabName.get((cx.opt.names?.find(r.name, r.schema) || r.name).toLowerCase());
  };
  const hasCol = (t, c) => !!t && !!tabCols.get(t.toLowerCase())?.has(c);
  const strJ = classes.some((c) =>
    c.cp?.c?.some(
      (x, i) =>
        (x?.t === 10 || x?.t === 11) &&
        /^org\/jooq\/(impl\/)?DSL$/.test(c.cp.cls(x.a)) &&
        c.cp.nt(x.b).n === 'name' &&
        i,
    ),
  );
  const putT = (q, t) => {
    q.t = t;
    if (q.e) {
      q.e.t = t;
    }
  };
  /** 列の所属テーブルを、同じ文の中のテーブルから求める。求められない列を返す。 */
  const bindF = (pf, tb, force) => {
    if (!pf?.length || !tb?.length) {
      return pf;
    }
    return pf.filter((q) => {
      if (q.t) {
        return false;
      }
      const l = tb.filter((x) => x.t && (!q.al || x.a === q.al || x.t === q.al));
      const h =
        l.find((x) => hasCol(x.t, q.c)) ||
        ((q.al || force) && new Set(l.map((x) => x.t)).size === 1 && (q.al || !tabCols.get(l[0].t.toLowerCase())?.size)
          ? l[0]
          : null);
      if (!h) {
        return true;
      }
      putT(q, h.t);
      return false;
    });
  };
  const tbOf = (x) =>
    x?.tb || [...(x?.K || [])].filter((z) => z[0] === 'T').map((z) => ({ t: z.slice(2), a: z.slice(2) }));
  const conS = (x) =>
    x?.e?.k === 'c' && typeof x.e.v === 'string'
      ? x.e.v
      : x?.K?.size === 1 && !x.V?.size && [...x.K][0].startsWith('S:')
        ? [...x.K][0].slice(2)
        : null;
  /** 列名と値を交互に受け取り、Map を返すメソッド（values("col", 値, …) など）。 */
  const PAIRS = /^\(\[Ljava\/lang\/Object;\)Ljava\/util\/\w*Map;$/;
  const statV = new Map(); // static フィールドに保持するテーブル・列
  const sinks = new Map(); // テーブル名・カラム名として使う引数（P:メソッド:番号 → T または C）
  cx.sinkOn = false;
  /** テーブル名を文字列で受け取る共通処理は、テーブルごとに解析する。 */
  const strSpec = (t, a) => {
    if (!cx.sinkOn || !t.code || t.sk || cx.specQ.length > 30000) {
      return t;
    }
    const b = {};
    const l = [];
    const base = t.sb || t.id;
    a.forEach((x, i) => {
      const k = sinks.get('P:' + base + ':' + i);
      const v = k ? conS(x) : null;
      if (v === null) {
        return;
      }
      b[i] = v;
      if (k === 'T') {
        l.push(v);
      }
    });
    if (!l.length || !l.some(tabOf)) {
      return t;
    }
    const at = t.id.indexOf('(');
    const id = `${t.id.slice(0, at)}<${Object.entries(b)
      .map(([k, v]) => k + '=' + v)
      .join(',')}>${t.id.slice(at)}`;
    const h = mIndex.get(id);
    if (h) {
      return h;
    }
    const m = { ...t, id, spec: t.spec || t, mt: t.mt || {}, sk: b, sb: base, lb: [...new Set(l)].join(', ') };
    mIndex.set(id, m);
    C_.get(t.o).methods.push(m);
    cx.specQ.push(m);
    return m;
  };
  Object.assign(cx, {
    propsOf,
    tabCols,
    tabName,
    tabOf,
    hasCol,
    strJ,
    putT,
    bindF,
    tbOf,
    conS,
    PAIRS,
    statV,
    sinks,
    strSpec,
  });
}

/** 列の名前と、継承関係を登録する。 */
function indexSubclasses(cx) {
  const { classes, C_, mIndex, jooqTables } = cx;

  const colName = new Map();
  for (const t of jooqTables) {
    for (const c of t.cols) {
      colName.set(t.cls + '.' + c.f, c.n);
    }
  }

  const subs = new Map();
  for (const c of classes) {
    for (const s of [c.sup, ...c.itf]) {
      if (C_.has(s)) {
        (subs.get(s) || subs.set(s, []).get(s)).push(c.name);
      }
    }
  }
  const allSubs = (n, acc = new Set()) => {
    for (const s of subs.get(n) || []) {
      if (!acc.has(s)) {
        acc.add(s);
        allSubs(s, acc);
      }
    }
    return acc;
  };
  const declCache = new Map();
  const findDecl = (o, nd) => {
    const key = o + '.' + nd;
    if (declCache.has(key)) {
      return declCache.get(key);
    }
    let r = null;
    const seen = new Set();
    const q = [o];
    while (q.length && !r) {
      const n = q.shift();
      if (seen.has(n)) {
        continue;
      }
      seen.add(n);
      const c = C_.get(n);
      if (!c) {
        continue;
      }
      const m = mIndex.get(n + '.' + nd);
      if (m) {
        r = m;
        break;
      }
      if (c.sup) {
        q.push(c.sup);
      }
      q.push(...c.itf);
    }
    declCache.set(key, r);
    return r;
  };
  Object.assign(cx, { colName, allSubs, findDecl });
}

/** 総称型の実際の型と、継承したメソッドの解析の単位を求める。 */
function defineBindings(cx) {
  const { entOf, C_, mIndex, tableOf, recOf } = cx;

  // 抽象クラス・総称クラスから継承したメソッドは、サブクラスごとに解析する
  const specQ = [];
  cx.specQ = specQ;
  const bindCache = new Map();
  /** サブクラス n から見た、祖先クラスの型変数の実際の型。 */
  const binds = (n) => {
    let r = bindCache.get(n);
    if (r) {
      return r;
    }
    if (C_.get(n)?.pseudo) {
      return binds(C_.get(n).sup);
    }
    bindCache.set(n, (r = new Map()));
    let c = C_.get(n);
    let cur = new Map();
    for (let g = 0; c && g < 20; g++) {
      const s = c.sig ? sigTypes(c.sig) : null;
      const up = s?.out[0];
      const k = C_.get(c.sup);
      if (!k) {
        break;
      }
      const f = k.sig ? sigTypes(k.sig).formal : [];
      const nx = new Map();
      f.forEach((v, i) => {
        const a = up?.a?.[i];
        const t = a?.v ? cur.get(a.v) : a?.o;
        if (t && t !== '*') {
          nx.set(v, t);
        }
      });
      r.set(k.name, nx);
      cur = nx;
      c = k;
    }
    return r;
  };
  /** サブクラス n から見た、祖先のクラスとインターフェースの型変数。 */
  const allBind = new Map();
  const bindAll = (n) => {
    let r = allBind.get(n);
    if (r) {
      return r;
    }
    allBind.set(n, (r = new Map()));
    const go = (cn, cur, g) => {
      const c = C_.get(cn);
      if (!c || g > 14) {
        return;
      }
      const s = c.sig ? sigTypes(c.sig) : null;
      for (const [i, k0] of [c.sup, ...c.itf].entries()) {
        const k = C_.get(k0);
        if (!k) {
          continue;
        }
        const f = k.sig ? sigTypes(k.sig).formal : [];
        const up = s?.out[i];
        const nx = new Map();
        f.forEach((v, j) => {
          const a = up?.a?.[j];
          const t = a?.v ? cur.get(a.v) : a?.o;
          if (t && t !== '*') {
            nx.set(v, t);
          }
        });
        if (!r.has(k0) || nx.size > r.get(k0).size) {
          r.set(k0, nx);
        }
        go(k0, nx, g + 1);
      }
    };
    go(n, new Map(), 0);
    return r;
  };
  const subT = (n, b, g = 0) => {
    if (n === b) {
      return true;
    }
    const c = C_.get(n);
    return !!c && g < 14 && [c.sup, ...c.itf].some((x) => x && subT(x, b, g + 1));
  };
  /** 受け手の総称型の引数に合わない実装を除く。 */
  const narrow = (ts, ga) => {
    if (ts.length < 2 || !ga) {
      return ts;
    }
    const f = C_.get(ga.o)?.sig ? sigTypes(C_.get(ga.o).sig).formal : [];
    const l = ts.filter((m) => {
      const b = bindAll(m.o).get(ga.o);
      return (
        !b ||
        f.every((v, i) => {
          const x = ga.a[i];
          const y = b.get(v);
          return !x || !y || x === y || subT(y, x);
        })
      );
    });
    return l.length ? l : ts;
  };
  /** エンティティを受け取る汎用のメソッドは、引数のエンティティごとに解析する。 */
  const mspec = (t, a, d) => {
    if (
      !entOf.size ||
      !t.code ||
      t.mt ||
      t.n[0] === '<' ||
      specQ.length > 30000 ||
      tableOf.has(t.o) ||
      recOf.has(t.o) ||
      entOf.has(t.o)
    ) {
      return t;
    }
    const sg = t.sig || '';
    const fm = sg[0] === '<' ? sigTypes(sg).formal : [];
    const ps = sg.includes('(') ? sigTypes(sg.slice(sg.indexOf('(') + 1, sg.indexOf(')'))).out : [];
    const b = {};
    const dao = /dao|repository|hibernate|persist|manager|service|base/i.test(t.o.split('/').pop());
    a.forEach((x, i) => {
      const E = x?.cl && entOf.has(x.cl) ? x.cl : x?.tc && entOf.has(x.tc) ? x.tc : null;
      if (!E) {
        return;
      }
      const q = ps[i];
      if (q?.v && fm.includes(q.v)) {
        b[q.v] = E;
      } else if (q?.o === 'java/lang/Class' && fm.includes(q.a?.[0]?.v)) {
        b[q.a[0].v] = E;
      } else if (dao && /^Ljava\/(lang\/(Object|Class)|io\/Serializable);$/.test(d.a[i]) && !q?.v) {
        b['#' + i] = E;
      }
    });
    const ks = Object.keys(b);
    if (!ks.length) {
      return t;
    }
    const lb = [...new Set(ks.map((k) => b[k].split(/[/$]/).pop()))].join(', ');
    const id = `${t.id.slice(0, t.id.indexOf('('))}<${ks.map((k) => k + '=' + b[k]).join(',')}>${t.d}`;
    const h = mIndex.get(id);
    if (h) {
      return h;
    }
    const m = { ...t, id, spec: t.spec || t, mt: b, lb };
    mIndex.set(id, m);
    C_.get(t.o).methods.push(m);
    specQ.push(m);
    return m;
  };
  Object.assign(cx, { binds, subT, narrow, mspec });
}

/** 呼び出しの対象になるメソッドを求める。 */
function defineTargets(cx) {
  const { opt, entOf, C_, mIndex, tableOf, recOf, specQ, allSubs, findDecl } = cx;

  const di = opt.di || { refs: new Map(), pseudo: new Map() };
  const canSpec = (q) => {
    const k = C_.get(q.o);
    return (
      q.code &&
      !q.spec &&
      !(q.acc & 0x100a) &&
      q.n[0] !== '<' &&
      !(k.acc & 0x200) &&
      (k.acc & 0x400 || k.sig?.[0] === '<' || di.multi?.has(k.name)) &&
      !tableOf.has(q.o) &&
      !recOf.has(q.o) &&
      !entOf.has(q.o)
    );
  };
  const spec = (n, q, sup) => {
    if (q.o === n || !canSpec(q) || specQ.length > 30000 || entOf.has(n)) {
      return q;
    }
    const id = n + (sup ? '^' + q.o : '') + '.' + q.n + q.d;
    const h = mIndex.get(id);
    if (h) {
      return h;
    }
    const m = { ...q, o: n, id, spec: q };
    mIndex.set(id, m);
    C_.get(n).methods.push(m);
    specQ.push(m);
    return m;
  };
  const tgtCache = new Map();
  const targets = (o, n, d, op) => {
    const key = op + o + '.' + n + d;
    if (tgtCache.has(key)) {
      return tgtCache.get(key);
    }
    let res = [];
    const decl = findDecl(o, n + d);
    if (op === 184 || op === 183) {
      if (decl) {
        res = [decl];
      }
    } else {
      const set = new Set();
      const conc = (n) => C_.get(n) && !(C_.get(n).acc & 0x600);
      if (decl && !(decl.acc & 0x400)) {
        const sp = C_.has(o) && conc(o) ? spec(o, decl) : decl;
        if (sp !== decl || !canSpec(decl) || ![...allSubs(o)].some(conc)) {
          set.add(sp);
        }
      }
      if (C_.has(o)) {
        for (const s of allSubs(o)) {
          const m = mIndex.get(s + '.' + n + d);
          if (m && !(m.acc & 0x400)) {
            set.add(m);
          } else if (!m && C_.get(s) && !(C_.get(s).acc & 0x600)) {
            const q = findDecl(s, n + d);
            if (q && !(q.acc & 0x400)) {
              set.add(spec(s, q));
            }
          }
        }
      }
      res = [...set];
      if (res.length > 1) {
        const pr = res.filter((m) => C_.get(m.o).anns.some((a) => a.t.endsWith('/Primary')));
        if (pr.length === 1) {
          res = pr;
        }
      }
      if (!res.length && decl) {
        res = [decl];
      }
    }
    // ブリッジメソッドは実体に置き換える
    res = [
      ...new Set(
        res.map((m) => {
          if (!(m.acc & 0x40)) {
            return m;
          }
          const na = parseDesc(m.d).a.length;
          for (let c = C_.get(m.o), g = 0; c && g < 14; c = C_.get(c.sup), g++) {
            const l = c.methods.filter(
              (x) => x.n === m.n && !x.mt && !x.spec && !(x.acc & 0x40) && parseDesc(x.d).a.length === na,
            );
            const q = l.find((x) => parseDesc(x.d).r !== parseDesc(m.d).r) || l[0];
            if (q) {
              return q.o !== m.o && !(q.acc & 0x400) ? spec(m.o, q) : q;
            }
          }
          return m;
        }),
      ),
    ];
    tgtCache.set(key, res);
    return res;
  };
  Object.assign(cx, { di, canSpec, spec, tgtCache, targets });
}

/** 解析の結果を保持する変数を用意する。 */
function initResults(cx) {
  const thr = new Map();
  cx.thr = thr; // 必ず例外になるメソッド
  const swm = new Map(); // enum の switch の番号 → 定数名
  const statics = new Map(); // static フィールドの初期値
  const flow = []; // [値, 変数]
  const infos = new Map();
  const errors = [];
  Object.assign(cx, { swm, statics, flow, infos, errors });
}
