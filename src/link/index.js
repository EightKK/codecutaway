// 画面・API・Java・テーブルをつなぎ、1つのグラフにする。
import { META, TSCONFIG, want } from '../common/filter.js';
import { trimBlocks } from '../common/flow.js';
import { Messages } from '../common/messages.js';
import { analyzeGwt } from '../java/gwt.js';
import { annName, litParam } from './common.js';
import { diagnose, prefixes, scan, unknownCalls } from './diag.js';
import {
  addDeclaredApis,
  addPythonEntries,
  addSpringEntries,
  collectControllers,
  linkAspects,
  linkMessages,
  prepareEntries,
} from './entries.js';
import { finishValues, linkTests } from './finish.js';
import { linkFront, prepareFront } from './front.js';
import { addClasses, addTables, addVirtualMethods, collectQueries, loadJava } from './java.js';
import { collectSites, finishColumns, linkMethods } from './methods.js';
import { packValues } from './pack.js';
import { finishScreens } from './screens.js';
import { pyClasses, pyNodes, pyTables, runPython } from '../python/link.js';
import { sqlRefs } from '../sql/assigns.js';
import { analyzeDdl } from '../sql/ddl.js';
import { TableNames } from '../sql/names.js';
import { setSqlParser, setTableNames } from '../sql/parse.js';
import { cleanHost } from '../common/host.js';
import { collectDeps } from './deps.js';

/** opt.conf：「解析の設定」の内容、opt.seen：対応していない言語のファイルの件数、opt.unread：読み取れないファイルとフォルダ、opt.bad：展開できないアーカイブ */
export async function run(files, lib, progress = () => {}, opt = {}) {
  const cx = { files, lib, progress, opt };
  loadInputs(cx);
  await loadDdl(cx);
  await loadJava(cx);
  addClasses(cx);
  addVirtualMethods(cx);
  addTables(cx);
  collectQueries(cx);
  await loadPython(cx);
  await prepareLinks(cx);
  collectSites(cx);
  linkMethods(cx);
  finishColumns(cx);
  prepareEntries(cx);
  collectControllers(cx);
  addDeclaredApis(cx);
  addPythonEntries(cx);
  addSpringEntries(cx);
  if (cx.GW) {
    cx.GW.screens = cx.guard('GWT の画面の再現', null, () => cx.GW.draw(cx.SE.asyncM));
  }
  linkAspects(cx);
  linkMessages(cx);
  await prepareFront(cx);
  await linkFront(cx);
  collectDeps(cx);
  pruneNodes(cx);
  collectSources(cx);
  await finishValues(cx);
  await linkTests(cx);
  return finishRun(cx);
}

/** 読み込むファイルを整理し、共通の処理を用意する。 */
function loadInputs(cx) {
  const { lib, progress, opt } = cx;

  const cfg = {
    calls: opt.conf?.calls || [],
    prefix: opt.conf?.prefix || [],
    hosts: (opt.conf?.hosts || []).map(cleanHost).filter(Boolean),
  };
  const settings = cx.files.filter((f) => META.test(f.path) && f.text !== undefined);
  const tsconfigs = settings.filter((f) => TSCONFIG.test(f.path));
  const metas = settings.filter((f) => !TSCONFIG.test(f.path));
  cx.files = cx.files.filter((f) => !META.test(f.path));
  cx.lits = [];
  cx.apiL = [];
  cx.reqU = [];
  setSqlParser(lib.sqlParse);
  cx.files = cx.files.slice().sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const testFiles = cx.files.filter((f) => f.test ?? want.test(f.path));
  if (testFiles.length) {
    const s = new Set(testFiles);
    cx.files = cx.files.filter((f) => !s.has(f));
  }
  const t0 = Date.now();
  const nodes = [];
  const edges = [];
  const issues = [];
  const nIdx = new Map();
  const node = (n) => {
    if (!nIdx.has(n.id)) {
      nIdx.set(n.id, n);
      nodes.push(n);
    }
    return nIdx.get(n.id);
  };
  const issue = (k, m, o = {}) => issues.push({ k, m, ...o });
  for (const p of (opt.unread || []).slice().sort()) {
    issue('read', `${p.endsWith('/') ? 'フォルダ' : 'ファイル'}を読み取れません: ${p.replace(/\/$/, '')}`);
  }
  for (const x of opt.bad || []) {
    issues.push(x);
  }
  const tick = async (s, p) => {
    progress(s, p);
    await new Promise((r) => setTimeout(r, 0));
  };
  const guard = (what, alt, fn) => {
    try {
      return fn();
    } catch (e) {
      console.error(e);
      issue(
        'parse',
        `${what}の解析が途中で停止しました: ${String(e?.stack || e)
          .split('\n')
          .slice(0, 2)
          .join(' ')
          .slice(0, 300)}`,
      );
      return alt;
    }
  };
  const by = (re) => cx.files.filter((f) => re.test(f.path));
  Object.assign(cx, { cfg, metas, tsconfigs, testFiles, t0, nodes, edges, issues, nIdx, node, issue, tick, guard, by });
}

/** SQL の定義を解析する。 */
async function loadDdl(cx) {
  const { issue, tick, guard, by } = cx;

  // SQL の定義
  await tick('PostgreSQL の定義を解析中');
  const ddl = guard('SQL', { tables: new Map(), funcs: new Map(), errors: [], names: new TableNames() }, () =>
    analyzeDdl(by(/\.(sql|ddl|db2|pks|pkb|prc|trg)$/i)),
  );
  for (const e of ddl.errors) {
    issue('parse', `SQL を解析できません: ${e.m}`, { f: e.f, l: e.l });
  }
  cx.ddl = ddl;
  setTableNames(ddl.names);
}

/** Python を解析する。 */
async function loadPython(cx) {
  const { lib, nIdx, node, issue, tick, guard, by, ddl, J, hostOf, mNode, tables, tableId, mkTable, colsOf0, L } = cx;

  // Python
  const migs = by(/(^|\/)versions\/[^/]*\.py$/).filter((f) => /\bop\.\w+\(/.test(f.text));
  const pyFiles = by(/\.py$/).filter((f) => !migs.includes(f));
  cx.PY = null;
  cx.pyRoutes = [];
  if (pyFiles.length && lib.pyParser) {
    await tick('Python を解析中');
    const nameOf = () => ({
      get: (k) => {
        const id = tableId(k);
        return id ? nIdx.get(id).n : null;
      },
      define: (l) => ddl.names.defineAll(l),
    });
    cx.PY = guard('Python', null, () =>
      runPython({
        files: pyFiles,
        tests: null,
        others: cx.files.filter((f) => f.text !== undefined && /\.(sql|ya?ml)$/i.test(f.path)),
        parser: lib.pyParser,
        issue,
        colsOf: colsOf0,
        tables: nameOf,
        selRow: L?.selRow || (() => null),
        migs,
        onSql: (l) => pyTables(l, { sqlRefs, litParam, tables, mkTable, ddl }),
        onModels: (l) => {
          for (const t of l) {
            mkTable({ ...t, py: 1 });
          }
        },
      }),
    );
    if (cx.PY) {
      for (const t of [...cx.PY.tableDefs(), ...cx.PY.fileDefs()]) {
        mkTable({ ...t, py: 1 });
      }
      for (const t of cx.PY.newT?.values() || []) {
        mkTable({
          name: t.n,
          comment: '',
          cols: t.cols.map((c) => ({ n: c, ty: '', c: '' })),
          file: t.f,
          line: t.l,
          py: 1,
        });
      }
      cx.pyRoutes = guard('Python の入口', [], () => cx.PY.entries()).filter((r) => !r.u.m.test);
      guard('Python の関数', null, () => pyNodes({ P: cx.PY, node, mNode, J, hostOf, eps: cx.pyRoutes }));
    }
  }
  cx.pyFiles = pyFiles;
}

/** 画面の文言と GWT を解析し、テーブルの操作を記録する処理を用意する。 */
async function prepareLinks(cx) {
  const { edges, nIdx, node, issue, tick, guard, orm, J, GH, mNode, addVirtual, J2, tables, mkTable, L } = cx;

  const msg = new Messages(cx.files);
  const GW = GH
    ? guard('GWT', null, () =>
        analyzeGwt({
          tables,
          mkTable,
          J,
          orm,
          files: cx.files,
          mNode,
          node,
          edges,
          issue,
          hostNode: J2,
          handlers: GH,
          msg,
          addVirtual,
          blank: L.blank,
          srcClass: cx.srcClass,
        }),
      )
    : null;
  J.ui = GW?.ui;
  // メソッドからの呼び出しとテーブルの操作
  await tick('呼び出し関係を連結中');
  const db = new Map();
  cx.nOp = 0;
  cx.nVia = 0;
  const dbEdge = (n, tid, op, line, c) => {
    const k = n.id + '\n' + tid;
    let e = db.get(k);
    if (!e) {
      e = { s: n.id, t: tid, k: 'db', op: '', l: line, c: c ? 1 : 0, ls: [] };
      db.set(k, e);
      edges.push(e);
    }
    for (const o of op) {
      if (!e.op.includes(o)) {
        e.op += o;
      }
    }
    if (!c) {
      e.c = 0;
    }
    if (!e.ls.some((x) => x[0] === line && x[1] === op)) {
      e.ls.push([line, op]);
    }
  };
  const colsOf = (t) => nIdx.get(tables.get(String(t).toLowerCase()))?.cols.map((c) => c.n);
  /** カラムの操作を記録する。c が '*' なら全カラム、'?' なら特定できないカラム。 */
  const colAdd = (n, t, c, op, l, g) => {
    const tid = tables.get(t.toLowerCase());
    if (!tid) {
      return;
    }
    if (c !== '*' && c !== '?') {
      const q = nIdx.get(tid).cols.find((x) => x.n.toLowerCase() === c.toLowerCase());
      if (!q) {
        return;
      }
      c = q.n;
    }
    const m = (n._c ??= new Map());
    const k = m.get(tid) || m.set(tid, new Map()).get(tid);
    const o = k.get(c);
    if (!o) {
      k.set(c, [c, op, l, g ? 1 : 0]);
    } else {
      for (const x of op) {
        if (!o[1].includes(x)) {
          o[1] += x;
          if (x !== 'R' && o[1][0] === 'R') {
            o[2] = l;
          }
        }
      }
      if (!g) {
        o[3] = 0;
      }
    }
  };
  // 引数や Map で渡した先で書き込むカラムは、渡しただけの箇所を参照に数えない
  const passed = new Set();
  Object.assign(cx, { msg, GW, db, dbEdge, colsOf, colAdd, passed });
}

/** 使用しない要素と件数を整理する。 */
function pruneNodes(cx) {
  const { nodes, edges, issues, nIdx, mNode, GW, pyStat, eps, frontFiles, W } = cx;

  const called = new Set(edges.filter((e) => e.k === 'http').map((e) => e.t));
  if (frontFiles.length || W?.nodes.length || GW) {
    for (const e of eps) {
      if (!called.has(e.an.id) && !/^(JOB|GQL)$/.test(e.m)) {
        e.an.nu = 1;
      }
    }
  }
  {
    const inn = new Set(edges.filter((e) => e.s !== e.t).map((e) => e.t));
    const sps = nodes.filter((n) => n.sp && !n.del);
    for (const n of sps) {
      if (!inn.has(n.id) && !n.en) {
        n.del = 1;
      }
    }
    const base = new Set(sps.filter((n) => !n.del).map((n) => n.sp));
    for (const id of base) {
      const n = nIdx.get(id);
      if (n && !inn.has(id) && !n.en) {
        n.del = 1;
      }
    }
  }
  {
    const u = new Set(edges.filter((e) => e.k === 'http' || e.k === 'nav').map((e) => e.t));
    for (const e of eps) {
      if (e.gen && !u.has(e.an.id)) {
        e.an.del = 1;
      }
    }
  }
  {
    const del = new Set(nodes.filter((n) => n.del).map((n) => n.id));
    const based = new Set(nodes.filter((n) => n.sp && !n.del).map((n) => n.sp));
    for (let i = issues.length - 1; i >= 0; i--) {
      if (issues[i].id && (del.has(issues[i].id) || (based.has(issues[i].id) && /^(table|sql)$/.test(issues[i].k)))) {
        issues.splice(i, 1);
      }
    }
  }
  // 継承先のクラスごとに解析した共通メソッドは、元のメソッドの件数を集計に含めない。
  if (cx.PY) {
    const t = { ok: 0, guess: 0, un: 0, ext: 0, dyn: 0 };
    for (const u of cx.PY.units.values()) {
      if (!u.cnt || u.m.test) {
        continue;
      }
      let h = u;
      while (h && !mNode.get(h.id)) {
        h = h.hu;
      }
      if (h && mNode.get(h.id).del) {
        continue;
      }
      for (const k in t) {
        t[k] += u.cnt[k];
      }
    }
    Object.assign(pyStat, t);
  }
}

/** 結果に含めるソースを集める。 */
function collectSources(cx) {
  const { nodes, edges, issues, nIdx, guard, orm, J, srcClass, C, host, tables, colsOf, eps, rpcs } = cx;

  const keep = nodes.filter((n) => !n.del);
  const ids = new Set(keep.map((n) => n.id));
  const fs = new Set(keep.map((n) => n.f).filter(Boolean));
  for (const x of issues) {
    if (x.f) {
      fs.add(x.f);
    }
  }
  trimBlocks(keep, edges);
  const outFiles = {};
  for (const f of cx.files) {
    if (fs.has(f.path) && f.text !== undefined) {
      outFiles[f.path] = f.text;
    }
  }
  if (cx.PY) {
    guard('Python のクラス', null, () => pyClasses(cx.PY, C, J));
  }
  const val = guard('設定値', null, () =>
    packValues(
      J,
      C,
      host,
      eps.concat(rpcs),
      annName,
      srcClass,
      colsOf,
      orm,
      (t) => nIdx.get(tables.get(String(t).toLowerCase())),
      edges,
      cx.PY && { ents: cx.PY.ents(), fl: [...cx.PY.fileT.keys()], pk: cx.PY.pks() },
    ),
  );
  Object.assign(cx, { keep, ids, outFiles, val });
}

/** 結果をまとめ、診断を加える。 */
function finishRun(cx) {
  const {
    opt,
    cfg,
    metas,
    t0,
    issues,
    by,
    classes,
    javaFiles,
    stat,
    pyStat,
    frontFiles,
    keep,
    outFiles,
    val,
    cls,
    es,
  } = cx;

  const res = {
    v: 8,
    cls,
    val,
    at: new Date().toISOString(),
    ms: Date.now() - t0,
    nodes: keep,
    edges: es,
    deps: cx.deps,
    ...(cx.tests ? { tests: cx.tests } : {}),
    issues,
    files: outFiles,
    stat: {
      ...stat,
      op: cx.nOp,
      opG: cx.nVia,
      classes: classes.length,
      java: javaFiles.length,
      front: frontFiles.length,
      ...(cx.PY ? { py: pyStat } : {}),
      sql: by(/\.(sql|ddl|db2|pks|pkb|prc|trg)$/i).length,
    },
  };
  const screens = cx.guard('画面の再現', null, () => finishScreens(cx));
  if (screens && Object.keys(screens.list).length) {
    res.screens = screens;
  }
  // 診断。解析の結果には影響しない。
  try {
    const called = new Set(es.filter((e) => e.k === 'http').map((e) => e.t));
    const miss = issues
      .filter((x) => x.k === 'noapi' && /対応する API/.test(x.m))
      .map((x) => x.m.split(' ').pop())
      .filter((u) => u.startsWith('/'));
    res.diag = diagnose(res, {
      un: unknownCalls(cx.lits, { eps: cx.apiL, urls: cx.reqU, called, conf: cfg }),
      pre: prefixes(miss, cx.apiL),
      hosts: cx.extHosts,
      src: scan([...metas, ...by(/(template|serverless|service|stack|sam|cfn)[^/]*\.ya?ml$/i)], opt.seen),
    });
  } catch (e) {
    console.error(e);
  }
  if (cfg.calls.length || cfg.prefix.length || cfg.hosts.length) {
    res.conf = cfg;
  }
  return res;
}
