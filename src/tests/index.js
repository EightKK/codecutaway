// テストコードの解析。テストごとに、本体のどの処理を呼び出すかを求める。
import { Q, matcher, segRe, simple } from './common.js';
import { eventIndex, frontTests, pageMatcher } from './front.js';
import { javaTests } from './java.js';

/** テストの解析。{ list, note } を返す。 */
export function analyzeTests({
  files,
  classes,
  testClasses,
  opt,
  eps,
  ctx,
  nodes,
  edges,
  nodeOf,
  mainText,
  aliasPaths,
  javaParser,
  py,
}) {
  const hit = matcher(eps, ctx);
  const note = [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let list = [];
  const jsrc = files.filter((f) => /\.java$/.test(f.path));
  const fr = new Map(files.filter((f) => /\.[cm]?[jt]sx?$/.test(f.path)).map((f) => [f.path, f]));
  if (testClasses.length) {
    const sub = new Map();
    for (const c of classes) {
      for (const s of [c.sup, ...c.itf]) {
        (sub.get(s) || sub.set(s, []).get(s)).push(c.name);
      }
    }
    const supers = (l) => {
      const o = new Set(l);
      const q = [...l];
      while (q.length) {
        for (const x of sub.get(q.pop()) || []) {
          if (!o.has(x)) {
            o.add(x);
            q.push(x);
          }
        }
      }
      return [...o].filter((x) => classes.some((c) => c.name === x)).map((x) => 'c:' + x.replace(/\//g, '.'));
    };
    const r = javaTests({
      classes,
      opt,
      tests: testClasses,
      srcs: jsrc,
      javaParser,
      hit,
      nodeOf,
      trivial: (n) =>
        /static初期化$/.test(n.n) ||
        (n.x &&
          (/コンストラクタ(\(|$)/.test(n.n) ||
            !(
              /\bstatic\b/.test(n.sig || '') ||
              (!/\(\s*\)/.test(n.sig || '') && !/\.(set|with)[A-Z]\w*(\(|$)/.test(n.n))
            ))),
      supers,
    });
    list.push(...r.list);
    const have = new Set(testClasses.map((c) => simple(c.name).split('.')[0]));
    const lack = jsrc.filter(
      (f) =>
        /@(Test|ParameterizedTest|RepeatedTest|TestFactory)\b/.test(f.text) &&
        !have.has(
          f.path
            .split('/')
            .pop()
            .replace(/\.java$/, ''),
        ),
    );
    if (lack.length) {
      note.push(
        `クラスファイルがないため、解析していない Java のテストがあります（${lack.length} ファイル）。テストをコンパイルしてから、もう一度解析してください。`,
      );
    }
    if (r.errors.length) {
      note.push(`Java のテストのうち、${r.errors.length} 件のメソッドを解析できませんでした。`);
    }
  } else if (jsrc.length) {
    note.push(
      `Java のテストのクラスファイルがないため、Java のテスト（${jsrc.length} ファイル）は解析していません。テストをコンパイル（mvn test-compile、gradle testClasses など）してから、もう一度解析してください。`,
    );
  }
  if (fr.size) {
    const main = new Map(mainText.filter((f) => f.text !== undefined).map((f) => [f.path, f]));
    const P = pageMatcher(nodes);
    const l = frontTests({
      files: fr,
      main,
      nodes,
      hit,
      pages: P,
      aliasPaths,
      wantTest: (k) => mainText.some((f) => new RegExp(`(^|/)${k}\\.config\\.`).test(f.path)),
    });
    const EV = eventIndex(nodes, (f) => main.get(f)?.text);
    const kids = new Map();
    for (const e of edges) {
      if (['child', 'has', 'call', 'ref'].includes(e.k)) {
        (kids.get(e.s) || kids.set(e.s, []).get(e.s)).push(e.t);
      }
    }
    const reach = new Map();
    const under = (id) => {
      if (!reach.has(id)) {
        const s = new Set([id]);
        const q = [id];
        while (q.length) {
          for (const t of kids.get(q.pop()) || []) {
            if (!s.has(t) && /^f:/.test(t)) {
              s.add(t);
              q.push(t);
            }
          }
        }
        reach.set(id, s);
      }
      return reach.get(id);
    };
    // 操作の対象の名前・識別子から、画面の操作に対応付ける
    for (const t of l) {
      const from = t.to.map((x) => x[0]).filter((i) => /^(page|comp)$/.test(byId.get(i)?.k));
      const have = new Set(t.to.map((x) => x[0]));
      for (const [sel, ln, st] of t.acts) {
        for (const [k, v] of sel) {
          if (v === Q) {
            continue;
          }
          let c = (k === 'i' ? EV.i : EV.t).get(v) || [];
          if (!c.length && v.includes(Q)) {
            c = [...(k === 'i' ? EV.i : EV.t)].filter(([x]) => segRe(v).test(x)).flatMap((x) => x[1]);
          }
          c = from.length ? c.filter((n) => from.some((i) => under(i).has(n.id))) : [];
          for (const n of c) {
            if (!have.has(n.id)) {
              have.add(n.id);
              t.to.push([n.id, ln, st]);
            }
          }
          if (c.length) {
            break;
          }
        }
      }
      t.mk = t.mk.map((x) => (x.startsWith('a:') ? x : 'f:' + x));
      delete t.acts;
      delete t.pg;
      if (!t.un.length) {
        delete t.un;
      }
      if (!t.mk.length) {
        delete t.mk;
      }
    }
    list.push(...l);
  }
  if (py) {
    list.push(...py(hit));
  }
  list = list.map((t) => ({ ...t, to: t.to.filter((x) => byId.has(x[0])) }));
  return { list, note, files: files.length };
}
