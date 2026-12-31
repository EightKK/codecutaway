// Python の解析。ソースから、関数の呼び出し・値・条件・テーブルの操作を求め、Java と同じ形の中間データにする。
import { F, FF, flowPy, parsePy } from './ast.js';
import { defineArguments, defineCalls, defineConstruct, defineExternal, defineGuess, defineMethods } from './calls.js';
import { Cn, STD, UNK, last, makeTypes } from './common.js';
import { pyDb } from './db.js';
import { defineAttributes, defineElements, defineEvaluator, defineOperators, defineStrings } from './eval.js';
import { pyPandas } from './pandas.js';
import { defineAssign, defineConditions, defineDefinitions, defineRun, defineStatements } from './run.js';
import { collectDefinitions, defineNames, defineReferences, defineScopes } from './scope.js';
import { defineAnnotations, defineUnits } from './types.js';
import { pyUi } from './ui.js';

export function analyzePython({
  files,
  others,
  parser,
  issue,
  colsOf,
  tables,
  selRow,
  tests,
  onModels,
  onSql,
  migs,
  plug,
}) {
  const cx = { files, others, parser, issue, colsOf, tables, selRow, tests, onModels, onSql, migs, plug };
  initValues(cx);
  loadModules(cx);
  defineScopes(cx);
  collectDefinitions(cx);
  defineNames(cx);
  defineReferences(cx);
  defineAnnotations(cx);
  defineUnits(cx);
  defineRun(cx);
  defineConditions(cx);
  defineAssign(cx);
  defineStatements(cx);
  defineDefinitions(cx);
  defineStrings(cx);
  defineOperators(cx);
  defineEvaluator(cx);
  defineElements(cx);
  defineAttributes(cx);
  defineArguments(cx);
  defineConstruct(cx);
  defineExternal(cx);
  defineCalls(cx);
  defineMethods(cx);
  defineGuess(cx);
  installPlugins(cx);
  return runPython(cx);
}

/** 値の版の管理と、共通の値を用意する。 */
function initValues(cx) {
  const { files, others, issue, colsOf, tables, selRow } = cx;

  const T = makeTypes();
  const P = {
    T,
    files,
    others,
    issue,
    colsOf,
    tables,
    selRow,
    statics: new Map(),
    units: new Map(),
    byId: new Map(),
    models: new Map(),
    classes: [],
    mods: [],
    emit: false,
    conf: {},
    stat: { ok: 0, guess: 0, un: 0, ext: 0, dyn: 0 },
  };
  cx.ver = 0;
  const touch = () => {
    cx.ver++;
  };
  const mk = (e, t = [], x) => ({ e: e || UNK, t, ...x });
  P.mk = mk;
  const NONE = () => mk(Cn(null), [T.none]);
  Object.assign(cx, { T, P, touch, mk, NONE });
}

/** モジュールを読み込み、名前からファイルを探せるようにする。 */
function loadModules(cx) {
  const { files, parser, issue, tests, P } = cx;

  // ---------- 読み込み ----------
  const allPy = tests ? [...files, ...tests] : files;
  const bySeg = new Map();
  const byPath = new Map();
  const dirs = new Set();
  for (const f of allPy) {
    byPath.set(f.path, f);
    const p = f.path.replace(/\/__init__\.py$|\.py$/, '');
    const s = p.split('/').pop();
    (bySeg.get(s) || bySeg.set(s, []).get(s)).push([p, f]);
    for (let d = f.path; d.includes('/');) {
      d = d.slice(0, d.lastIndexOf('/'));
      dirs.add(d);
    }
  }
  const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
  const modCache = new Map();
  const roots = new Set();
  /** モジュールの名前を、ファイルまたはフォルダに対応付ける。 */
  const findMod = (dotted, from) => {
    const ck = dotted + '\n' + dirOf(from);
    if (modCache.has(ck)) {
      return modCache.get(ck);
    }
    const parts = dotted.split('.');
    const suf = parts.join('/');
    let best = null;
    let bs = -1;
    const D = dirOf(from).split('/');
    const score = (p) => {
      const root = p.slice(0, p.length - suf.length).replace(/\/$/, '');
      const R = root ? root.split('/') : [];
      let i = 0;
      while (i < R.length && R[i] === D[i]) {
        i++;
      }
      if (byPath.has((root ? root + '/' : '') + '__init__.py')) {
        return parts.length === 1 && STD.has(parts[0]) ? -5 : 40 + i;
      }
      return i === R.length
        ? 1000 + i
        : /^(src|lib|python|layers?|common|shared)$/.test(R[R.length - 1] || '') || R[R.length - 1] === 'python'
          ? 500 + i
          : parts.length > 1
            ? 100 + i
            : i;
    };
    const cand = (bySeg.get(parts[parts.length - 1]) || []).filter(([p]) => p === suf || p.endsWith('/' + suf));
    for (const [p, f] of cand) {
      const s = score(p);
      if (s >= 0 && s > bs) {
        bs = s;
        best = { f, root: p.slice(0, p.length - suf.length).replace(/\/$/, '') };
      }
    }
    if (best && bs < 100 && cand.length > 1) {
      best = null;
    }
    if (!best) {
      for (const d of dirs) {
        if (d === suf || d.endsWith('/' + suf)) {
          const s = score(d);
          if (s >= 500 || (parts.length > 1 && s >= 100)) {
            if (s > bs) {
              bs = s;
              best = { d, root: d.slice(0, d.length - suf.length).replace(/\/$/, '') };
            }
          }
        }
      }
    }
    if (best) {
      roots.add(best.root);
    }
    modCache.set(ck, best);
    return best;
  };
  const modOf = new Map(); // パス → モジュール
  for (const f of allPy) {
    const r = parsePy(parser, f.text);
    if (!r) {
      continue;
    }
    if (r.err) {
      issue('parse', 'Python のソースに、解析できない構文があります。', { f: f.path, l: r.el || 1 });
    }
    const m = {
      k: 'M',
      path: f.path,
      text: f.text,
      ast: r.root,
      cm: r.cm,
      top: new Map(),
      stars: [],
      dir: dirOf(f.path),
      init: /(^|\/)__init__\.py$/.test(f.path),
      test: !!(tests && tests.includes(f)),
    };
    modOf.set(f.path, m);
    P.mods.push(m);
  }
  const Tx = (m, n) => (n ? m.text.slice(n.s, n.z) : '');
  P.Tx = Tx;
  P.modOf = modOf;
  // import で確認できた起点のフォルダーから、モジュールの名前を決める
  const impOf = (m, n) => {
    // [名前, { mod: モジュール名, x: 取り込む名前 }]
    const o = [];
    const full = (r) => {
      const t = Tx(m, r);
      if (r.t !== 'relative_import') {
        return t;
      }
      const k = /^\.+/.exec(t)[0].length;
      let d = m.dir.split('/').filter(Boolean);
      d = d.slice(0, d.length - (k - 1));
      return { rel: d.join('/'), x: t.slice(k) };
    };
    if (n.t === 'import_statement') {
      for (const c of n.c) {
        if (c.t === 'aliased_import') {
          o.push([Tx(m, F(c, 'alias')), { mod: Tx(m, F(c, 'name')) }]);
        } else {
          const t = Tx(m, c);
          o.push([t.split('.')[0], { mod: t.split('.')[0], deep: t }]);
        }
      }
    } else if (n.t === 'import_from_statement') {
      const M0 = full(F(n, 'module_name'));
      if (n.c.some((c) => c.t === 'wildcard_import')) {
        o.push(['*', { mod: M0 }]);
      }
      for (const c of FF(n, 'name')) {
        const a = c.t === 'aliased_import';
        o.push([Tx(m, a ? F(c, 'alias') : c), { mod: M0, x: Tx(m, a ? F(c, 'name') : c) }]);
      }
    }
    return o;
  };
  const relMod = (d, x) => {
    const p = [d, x.replace(/\./g, '/')].filter(Boolean).join('/');
    const f =
      byPath.get(p + '.py') ||
      byPath.get(p + '/__init__.py') ||
      (x ? null : byPath.get((d ? d + '/' : '') + '__init__.py'));
    return f ? { f } : dirs.has(p) ? { d: p } : null;
  };
  const modRef = (mod, m) => {
    if (typeof mod !== 'string') {
      return relMod(mod.rel, mod.x);
    }
    // ライブラリーと同じ名前のファイル（models/tortoise.py など）から、そのライブラリーを取り込む書き方
    const r = findMod(mod, m.path);
    return r?.f?.path === m.path && !m.init ? null : r;
  };
  const modName = (mod) => (typeof mod === 'string' ? mod : mod.x || last(mod.rel.replace(/\//g, '.')));
  const walkS = (n, f) => {
    for (const c of n.c) {
      f(c);
      if (
        !/^(function_definition|class_definition|decorated_definition|lambda)$/.test(c.t) &&
        /_statement$|^(block|if_statement|elif_clause|else_clause|try_statement|except_clause|finally_clause|with_statement|case_clause)$/.test(
          c.t,
        )
      ) {
        walkS(c, f);
      }
    }
  };
  for (const m of P.mods) {
    walkS(m.ast, (n) => {
      if (/^import(_from)?_statement$/.test(n.t)) {
        for (const [, r] of impOf(m, n)) {
          modRef(r.deep || r.mod, m);
          if (r.x && typeof r.mod === 'string') {
            findMod(r.mod + '.' + r.x, m.path);
          }
        }
      }
    });
  }
  {
    const rl = [...roots].sort((a, b) => b.length - a.length);
    const used = new Map();
    for (const m of P.mods) {
      const p = m.path.replace(/\/__init__\.py$|\.py$/, '');
      let r = rl.find((x) => x && p.startsWith(x + '/'));
      if (r === undefined) {
        r = m.dir;
        while (r && byPath.has(r + '/__init__.py')) {
          r = dirOf(r);
        }
      }
      m.name = (r ? p.slice(r.length + 1) : p).replace(/[^\w/]/g, '_') || 'main';
      (used.get(m.name) || used.set(m.name, []).get(m.name)).push(m);
    }
    for (const l of used.values()) {
      if (l.length > 1) {
        for (const m of l) {
          m.name = m.path.replace(/\/__init__\.py$|\.py$/, '').replace(/[^\w/]/g, '_');
        }
      }
    }
  }
  /** モジュールの間の import。[読み込むファイル, 読み込まれるファイル, 種類] の一覧で返す。 */
  P.imports = () => {
    const out = [];
    for (const m of P.mods) {
      const walk = (n) => {
        if (/^import(_from)?_statement$/.test(n.t)) {
          for (const [, r] of impOf(m, n)) {
            const deep =
              r.x &&
              (typeof r.mod === 'string'
                ? r.mod + '.' + r.x
                : { rel: r.mod.rel, x: [r.mod.x, r.x].filter(Boolean).join('.') });
            const f = (deep && modRef(deep, m)?.f) || modRef(r.deep || r.mod, m)?.f;
            if (f && !m.test) {
              out.push([m.path, f.path, 'm']);
            }
          }
          return;
        }
        n.c.forEach(walk);
      };
      walk(m.ast);
    }
    return out;
  };
  Object.assign(cx, { dirOf, modOf, Tx, impOf, relMod, modRef, modName });
}

/** DB・画面・pandas の処理を登録する。 */
function installPlugins(cx) {
  const { plug, P, block, mergeV, setAttr, findSet, uniq, cross, cat, tup, call, impls, isAbs, method } = cx;

  Object.assign(P, {
    call0: call,
    callM: method,
    setAttr,
    tup,
    mergeV,
    cat,
    isAbs,
    impls,
    findSet,
    block,
    cross,
    uniq,
  });
  pyDb(P);
  pyPandas(P);
  pyUi(P);
  plug?.(P);
  if (globalThis.__pyDbg) {
    P.dbg = globalThis.__pyDbg;
  }
}

/** すべての単位を、結果が変わらなくなるまで解析する。 */
function runPython(cx) {
  const { parser, issue, onModels, onSql, migs, P, unit, run } = cx;

  // ---------- 実行 ----------
  P.prepare?.();
  onModels?.(P.tableDefs());
  if (migs?.length) {
    onModels?.(P.migTables(migs, (t) => parsePy(parser, t)));
  }
  for (const m of P.mods) {
    unit(m.init0);
  }
  const roots0 = [];
  for (const m of P.mods) {
    for (const f of m.fns) {
      roots0.push([f, null]);
    }
  }
  for (const c of P.classes) {
    for (const f of [...c.fn.values(), ...(c.set?.values() || [])]) {
      roots0.push([f, c]);
    }
  }
  for (const [f, c] of roots0) {
    unit(f, c);
  }
  P.roots?.();
  const all = (last1) => {
    for (const u of [...P.units.values()]) {
      try {
        run(u);
      } catch (e) {
        cx.fr = null;
        if (last1) {
          console.error(e);
          issue('parse', `関数を解析できません: ${u.f.n}（${e?.message || e}）`, { f: u.m.path, l: u.f.l });
        }
      }
    }
  };
  let v0 = -1;
  let g = 0;
  while (v0 !== cx.ver && g++ < 7) {
    v0 = cx.ver;
    P.holes = [];
    P.stat = { ok: 0, guess: 0, un: 0, ext: 0, dyn: 0 };
    all(false);
    P.round?.(g);
  }
  {
    const s = new Map();
    for (const u of P.units.values()) {
      if (!u.m.test) {
        for (const q of u.inf.sqls) {
          for (const k of q.v.K) {
            if (!s.has(k)) {
              s.set(k, [u.m.path, q.l]);
            }
          }
        }
      }
    }
    onSql?.([...s].map(([k, [f, l]]) => ({ q: k.slice(2), f, l })));
  }
  P.emit = true;
  P.holes = [];
  P.stat = { ok: 0, guess: 0, un: 0, ext: 0, dyn: 0 };
  P.unres = new Map();
  P.begin?.();
  all(true);
  {
    const n = P.units.size;
    for (const u of [...P.units.values()].slice(n)) {
      run(u);
    }
  }
  P.rounds = g;
  P.flow = (f) => flowPy(f.node, f.m.text);
  return P;
}
