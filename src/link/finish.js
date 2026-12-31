// 値の追跡で決まる操作の反映と、テストの対応付け。
import { tsPaths } from '../front/tsconfig.js';
import { parseClass } from '../java/classfile.js';
import { pyName, runPython } from '../python/link.js';
import { pyTestHooks, pyTests } from '../python/test.js';
import { analyzeTests } from '../tests/index.js';
import { Values } from '../value/index.js';
import { dbRec, reachDiff } from '../value/moves.js';

/** 変更検知による更新と、実行されないテーブルの操作を反映する。 */
export async function finishValues(cx) {
  const { edges, tick, progress, guard, srcClass, C, mNode, layerOf, SE, keep, ids, val } = cx;

  // 変更検知による更新（永続化されたエンティティの設定用メソッド）を、テーブルの更新として加える
  if (val && Object.values(val.m).some((m) => m.v?.some((x) => x.dirty !== undefined))) {
    addDirtyUpdates(cx);
  }
  const cls = {};
  const pyC = cx.PY ? new Map(cx.PY.classes.map((c) => [pyName(c.own, c.m), c])) : null;
  const pyM = cx.PY ? new Map(cx.PY.mods.map((m) => [pyName(m.name, m), m])) : null;
  for (const n of mNode.values()) {
    const top = n.g.split('$')[0];
    if (cx.PY && /\.py$/.test(n.f || '')) {
      const c = pyC.get(top);
      const m = pyM.get(top);
      if (!cls[top] || (cls[top].ly === 'other' && n.ly !== 'other')) {
        cls[top] = {
          ly: n.ly,
          f: n.f,
          l: c?.nl || 1,
          e: c?.e || m?.ast.e || n.e,
          d: c?.doc || m?.init0.doc || '',
          py: c ? 1 : 2,
        };
      }
      continue;
    }
    if (!cls[top]) {
      const c = srcClass.get(top.replace(/\./g, '/'));
      const c0 = C.get(top.replace(/\./g, '/')) || C.get(n.g.replace(/\./g, '/'));
      cls[top] = {
        ly: n.ly === 'client' || !c0 || SE.conf.ctl?.has(c0.name) ? n.ly : layerOf(c0),
        f: n.f,
        l: c?.l || n.l,
        e: c?.e || n.e,
        d: c?.doc || '',
      };
    }
  }
  // API・定期処理から渡す値で、実行されないことが決まるテーブルの操作
  await tick('テーブルの操作を確認中');
  if (val) {
    guard('テーブルの操作', null, () => {
      const V = new Values(val);
      const rec = dbRec(val);
      const out = new Map();
      const rx = {};
      for (const e of edges) {
        if (ids.has(e.s) && ids.has(e.t) && /^(call|aop|pub|db)$/.test(e.k)) {
          (out.get(e.s) || out.set(e.s, []).get(e.s)).push(e);
        }
      }
      const roots = keep.filter((n) => (n.k === 'api' ? val.api[n.id] : (n.en || n.rt) && n.k === 'method'));
      for (const [i, n] of roots.entries()) {
        progress('テーブルの操作を確認中', i / roots.length);
        const q = [n.id];
        const sn = new Set(q);
        const near = [];
        while (q.length) {
          for (const e of out.get(q.pop()) || []) {
            if (e.k === 'db') {
              near.push(e);
            } else if (!sn.has(e.t)) {
              sn.add(e.t);
              q.push(e.t);
            }
          }
        }
        const d = near.length ? reachDiff(V, rec, n.id, n.k === 'api', near) : null;
        rx[n.id] = d || 0;
      }
      val.rx = rx;
    });
  }
  cx.cls = cls;
}

/** 変更検知による更新（永続化されたエンティティの設定用メソッド）を、テーブルの更新として加える。 */
function addDirtyUpdates(cx) {
  const { guard, progress, issue, val, edges, mNode, nIdx, tables, keep } = cx;

  guard('変更検知による更新', null, () => {
    const V = new Values(val);
    const on = new Map(edges.filter((e) => e.k === 'db').map((e) => [e.s + '\n' + e.t, e]));
    let root = '';
    const hit = new Map();
    const bad = new Map();
    V.dh = (id, v, path, ok) => {
      const ch = [[root, 0], ...path.map((x) => [x.m, x.l])];
      const k = id + '\n' + v.l + '\n' + v.q;
      if (!ok) {
        const b = bad.get(k) || bad.set(k, new Set()).get(k);
        for (const [m] of ch) {
          b.add(m);
        }
        return;
      }
      const h = hit.get(k) || hit.set(k, { v, l: new Map() }).get(k);
      if (h.l.size < 60) {
        h.l.set(ch.map((x) => x[0]).join('>'), ch);
      }
    };
    const put = (id, v, l, c) => {
      const n = mNode.get(id);
      const tid = v.t && tables.get(String(v.t).toLowerCase());
      if (!n || !tid || n.del) {
        return;
      }
      const k = n.id + '\n' + tid;
      let e = on.get(k);
      if (!e) {
        e = { s: n.id, t: tid, k: 'db', op: '', l, c, ls: [] };
        on.set(k, e);
        edges.push(e);
      }
      if (!e.op.includes('U')) {
        e.op += 'U';
      }
      if (!e.ls.some((x) => x[0] === l && x[1] === 'U')) {
        e.ls.push([l, 'U']);
      }
      const cs = (n.cs ||= []);
      let g = cs.find((x) => x[0] === tid);
      if (!g) {
        cs.push((g = [tid, []]));
      }
      const q = g[1].find((x) => x[0] === v.q);
      if (!q) {
        g[1].push([v.q, 'U', l, c]);
      } else if (!q[1].includes('U')) {
        q[1] += 'U';
      }
    };
    // only：変更検知の対象だけを調べ、表示用の文は作成しない
    const apis = Object.keys(val.api);
    const jobs = keep.filter((n) => (n.en || n.rt) && n.k === 'method' && val.m[n.id.slice(2)]);
    const total = apis.length + jobs.length;
    let done = 0;
    // 時間で打ち切ると、使用する PC によって結果が変わるため、起点ごとの処理の量だけを制限する
    const each = (n, f) => {
      progress('変更検知による更新を確認中', done++ / total);
      f();
      if (V.over && n && !n.del) {
        issue('limit', `${n.n}: 呼び出しの経路が多いため、変更検知による更新の一部を確認していません。`, {
          id: n.id,
          f: n.f,
          l: n.l,
        });
      }
    };
    for (const id of apis) {
      each(nIdx.get(id), () => {
        root = val.api[id][0];
        V.api(id, { budget: 100000, only: 1 });
      });
    }
    for (const n of jobs) {
      each(n, () => {
        root = n.id.slice(2);
        V.run(root, [], { only: 1 });
      });
    }
    // 新規のエンティティにも使われるメソッドでは、更新になる側の呼び出し元に付ける
    for (const [k, h] of hit) {
      const id = k.split('\n')[0];
      const b = bad.get(k);
      if (!b) {
        put(id, h.v, h.v.l, 0);
        continue;
      }
      for (const ch of h.l.values()) {
        let i = ch.length - 1;
        while (i >= 0 && b.has(ch[i][0])) {
          i--;
        }
        if (i >= 0) {
          put(ch[i][0], h.v, ch[i + 1]?.[1] || h.v.l, 0);
        } else {
          put(id, h.v, h.v.l, 1);
        }
      }
    }
  });
}

/** テストコードを解析し、対象の処理に対応付ける。 */
export async function linkTests(cx) {
  const {
    lib,
    testFiles,
    edges,
    nIdx,
    tick,
    guard,
    classes,
    orm,
    di,
    C,
    J2,
    tableId,
    ddl,
    colsOf0,
    pyFiles,
    eps,
    ctx,
    keep,
    ids,
    outFiles,
  } = cx;

  // テストコード。本体の解析が終わってから、別に解析する
  const es = edges.filter((e) => ids.has(e.s) && ids.has(e.t) && e.s !== e.t);
  cx.tests = undefined;
  if (testFiles.length) {
    await tick('テストコードを解析中');
    const pyT = testFiles.filter((f) => /\.py$/.test(f.path) && f.text !== undefined);
    const tc = [];
    for (const f of testFiles) {
      if (/\.class$/.test(f.path) && !/(^|\/)(module|package)-info\.class$/.test(f.path)) {
        try {
          const c = parseClass(f.bytes);
          if (!C.has(c.name) && !tc.some((x) => x.name === c.name)) {
            tc.push(c);
          }
        } catch {
          /* 壊れたクラスファイルは対象にしない */
        }
      }
    }
    const kn = new Map(keep.map((n) => [n.id, n]));
    cx.tests = guard(
      'テスト',
      { list: [], note: ['テストコードの解析が途中で停止しました。'], files: testFiles.length },
      () =>
        analyzeTests({
          files: testFiles.filter((f) => f.text !== undefined),
          classes,
          testClasses: tc,
          opt: { ...orm, di },
          eps: eps.filter((e) => ids.has(e.an.id)),
          ctx,
          nodes: keep,
          edges: es,
          nodeOf: (id) => {
            const n = J2(id);
            return n && kn.has(n.id) ? n : null;
          },
          mainText: cx.files,
          aliasPaths: tsPaths(cx.tsconfigs),
          javaParser: lib.javaParser,
          py:
            cx.PY && pyT.length
              ? (hit) =>
                  pyTests(
                    runPython({
                      files: pyFiles,
                      tests: pyT,
                      others: cx.files.filter((f) => f.text !== undefined && /\.(sql|ya?ml)$/i.test(f.path)),
                      parser: lib.pyParser,
                      issue: () => {},
                      colsOf: colsOf0,
                      tables: () => ({
                        get: (k) => {
                          const id = tableId(k);
                          return id ? nIdx.get(id).n : null;
                        },
                        define: (l) => ddl.names.defineAll(l),
                      }),
                      selRow: () => null,
                      plug: (P) => pyTestHooks(P, cx.pyUrl),
                    }),
                    {
                      nodeOf: (id) => {
                        const n = J2(id);
                        return n && kn.has(n.id) ? n : null;
                      },
                      hit,
                    },
                  )
              : null,
        }),
    );
    const tf = new Set(cx.tests.list.map((t) => t.f));
    for (const f of testFiles) {
      if (tf.has(f.path) && f.text !== undefined) {
        outFiles[f.path] = f.text;
      }
    }
    {
      const dj = pyFiles.find((f) => /(^|\/)manage\.py$/.test(f.path));
      if (dj) {
        cx.tests.dj = dj.path.slice(0, -9);
      }
    }
    cx.tests.tool = testFiles.some((f) => /(^|\/)build\/classes\//.test(f.path)) ? 'gradle' : 'maven';
    if (!cx.tests.list.length && !cx.tests.note.length) {
      cx.tests = undefined;
    }
  }
  cx.es = es;
}
