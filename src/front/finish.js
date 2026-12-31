// コールバック・画面の移動の対応付けと、解析結果の整理。
import ts from 'typescript';
import { analyzeTsDb } from './tsdb.js';

/** オブジェクトに入れて渡した関数を対応付け、リクエストの項目を確定する。 */
export function linkCallbacks(cx) {
  const { onProgress, errors, edges, http, fnId, vpath, pos, hostOf, enclosingFn, reqOf } = cx;

  // オブジェクトに入れてほかの関数へ渡す関数（useList({ fetch: () => … }) など）。呼び出し元を特定できない場合は、渡す側から呼び出すとみなす。
  {
    const got = new Set(edges.filter((e) => e.k !== 'has').map((e) => e.t));
    for (const [fn, id] of fnId) {
      if (got.has(id)) {
        continue;
      }
      let o = ts.isMethodDeclaration(fn)
        ? fn.parent
        : ts.isPropertyAssignment(fn.parent) && fn.parent.initializer === fn
          ? fn.parent.parent
          : null;
      if (!o || !ts.isObjectLiteralExpression(o)) {
        continue;
      }
      const wrap = (x) => {
        for (;;) {
          const q = x.parent;
          if (
            ts.isAsExpression(q) ||
            ts.isParenthesizedExpression(q) ||
            ts.isSatisfiesExpression(q) ||
            ts.isObjectLiteralExpression(q) ||
            ts.isArrayLiteralExpression(q) ||
            (ts.isPropertyAssignment(q) && q.initializer === x)
          ) {
            x = q;
          } else {
            return x;
          }
        }
      };
      o = wrap(o);
      let u = o.parent;
      let sure = 0;
      // 画面の部品の中で、変数・ref・computed に入れた関数は、部品から使うとみなす（推定）。
      if (/\.vue\.ts$/.test(fn.getSourceFile().fileName)) {
        let q = u;
        const f = ts.isArrowFunction(q) && q.body === o ? q : ts.isReturnStatement(q) ? enclosingFn(q) : null;
        if (
          f &&
          ts.isCallExpression(f.parent) &&
          /^(computed|ref|shallowRef|reactive)$/.test(f.parent.expression.getText())
        ) {
          q = f.parent.parent;
        } else if (
          ts.isCallExpression(q) &&
          q.arguments[0] === o &&
          /^(ref|shallowRef|reactive|markRaw)$/.test(q.expression.getText())
        ) {
          q = q.parent;
        }
        if (ts.isVariableDeclaration(q)) {
          const h = hostOf(q);
          if (h && h !== id) {
            edges.push({ s: h, t: id, k: 'call', l: pos(fn), c: 1 });
          }
          continue;
        }
      }
      if (ts.isCallExpression(u) && u.arguments.includes(o)) {
        if (
          /^(define\w+|\w*create\w*|reactive|ref|shallowRef|Object\.\w+|provide|expose)$/i.test(u.expression.getText())
        ) {
          continue;
        }
        sure = 1;
      } else if (ts.isElementAccessExpression(u) && u.expression === o) {
        sure = 0;
      } else {
        continue;
      }
      const h = hostOf(u);
      if (h && h !== id) {
        edges.push({ s: h, t: id, k: 'call', l: pos(fn), ...(sure ? {} : { c: 1 }) });
      }
    }
  }
  onProgress('front-req');
  for (const x of http) {
    if (x.node && x.u.length) {
      try {
        if (x.og?.via.length && x.og.n) {
          const a = x.og.n.arguments || [];
          const own = reqOf(x.og.n, x.cu, x.og.via);
          if (
            own.length ||
            (a.length === 1 &&
              (ts.isStringLiteralLike(a[0]) || ts.isTemplateExpression(a[0]) || ts.isBinaryExpression(a[0])))
          ) {
            x.rq = own;
            continue;
          }
        }
        x.rq = reqOf(x.node, x.cu);
      } catch (e) {
        errors.push({
          f: vpath(x.node.getSourceFile().fileName),
          m: 'リクエストの項目: ' + String(e.message || e),
          l: x.l,
        });
      }
    }
    delete x.node;
    delete x.og;
  }
}

/** 画面の移動と、子の部品が発生させるイベントを対応付ける。 */
export function linkNavigation(cx) {
  const { sfc, resolve, edges, navs, emits, evNodes, vpath, files2, exprAt, idx, navTo, kebab } = cx;

  // to 属性による画面の移動
  for (const [vf, g] of sfc) {
    for (const t of g.tos) {
      if (t.text) {
        const [u, q] = t.text.split(/[?#]/);
        navs.push({ h: 'f:' + vpath(vf), l: t.line, u, ...(t.text.includes('?') ? { q } : {}) });
      } else {
        const e = exprAt.get(vf).get(t.gs);
        if (e) {
          navTo(e, 'f:' + vpath(vf), t.line, t.el);
        }
      }
    }
  }
  // 子コンポーネントのイベントの受け手
  const recv = new Map();
  for (const e of evNodes) {
    if (e.child) {
      const k = e.child + '|' + kebab(e.name.split('.')[0]);
      (recv.get(k) || recv.set(k, []).get(k)).push(e.id);
    }
  }
  for (const x of emits) {
    for (const t of recv.get(x.f + '|' + kebab(x.n)) || []) {
      edges.push({ s: x.h, t, k: 'emit', l: x.l });
    }
  }
  // vue-router の経路定義
  for (const f of files2) {
    const w = (n) => {
      if (ts.isObjectLiteralExpression(n)) {
        const g = (k) => n.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === k)?.initializer;
        const p = g('path');
        const c = g('component');
        if (p && c && ts.isStringLiteralLike(p)) {
          const m = /import\(\s*['"]([^'"]+)/.exec(c.getText());
          let r = m ? resolve(m[1], f.fileName) : null;
          if (!r && ts.isIdentifier(c)) {
            const im = f.statements.find((s) => ts.isImportDeclaration(s) && s.importClause?.name?.text === c.text);
            if (im) {
              r = resolve(im.moduleSpecifier.text, f.fileName);
            }
          }
          if (r) {
            const nd = idx.get('f:' + vpath(r));
            if (nd) {
              nd.k = 'page';
              nd.route = p.text.startsWith('/') ? p.text : '/' + p.text;
            }
          }
        }
      }
      ts.forEachChild(n, w);
    };
    if (/createRouter|routes/.test(f.text)) {
      w(f);
    }
  }
}

/** 結果をまとめる。 */
export function finishFront(cx) {
  const {
    files,
    prisma,
    defineTables,
    errors,
    ck,
    nodes,
    edges,
    http,
    navs,
    vpath,
    pos,
    files2,
    hostOf,
    symAt,
    strs,
    ev,
  } = cx;

  let db = { tables: [], db: [] };
  if (prisma.length || files.some((f) => /drizzle-orm|supabase|hub:db/i.test(f.text) && !f.path.endsWith('.d.ts'))) {
    try {
      db = analyzeTsDb({
        files: files2,
        prisma,
        defineTables,
        casing: files.some(
          (f) => /drizzle/.test(f.path + f.text.slice(0, 2000)) && /casing:\s*['"]snake_case/.test(f.text),
        ),
        ck,
        symAt,
        ev,
        strs,
        pos,
        hostOf,
        vpath,
      });
    } catch (e) {
      errors.push({ f: prisma[0]?.path || '', m: String(e.message || e) });
    }
  }
  return {
    nodes,
    edges,
    http,
    navs: navs.map((v) => (cx.wraps.has(v.h) ? { ...v, cm: 1 } : v)),
    errors,
    lits: urlTexts(),
    imports: importsOf(cx),
    count: files2.length,
    ...db,
  };
  /** URL に見える文字列と、それを渡している関数。API の呼び出しとして認識できなかった書き方を調べるために使う。 */
  function urlTexts() {
    const out = [];
    const byName = new Map();
    const NOT =
      /^(push|replace|startsWith|endsWith|includes|indexOf|match|test|split|join|log|warn|error|info|debug|t|\$t|import|require|mock|on|off|navigateTo|redirect|resolve|defineProps|defineConfig|createRouter|useRoute|RegExp|Error|concat|encodeURI|encodeURIComponent)$/;
    const last = (e) => (ts.isPropertyAccessExpression(e) ? e.name.text : ts.isIdentifier(e) ? e.text : '');
    const clean = (e) =>
      e
        .getText()
        .replace(/\s+/g, '')
        .replace(/<[^>]*>/g, '')
        .replace(/^this\./, '')
        .slice(0, 60);
    const site = (x) => {
      let c = x;
      let k = null;
      for (let g = 0; c.parent && g < 6; g++) {
        const p = c.parent;
        if (ts.isCallExpression(p)) {
          const i = p.arguments.indexOf(c);
          if (i === 0 && /^(String|encodeURI|unref|toValue|toRef|ref|computed)$/.test(p.expression.getText())) {
            c = p;
            continue;
          }
          return i < 0 || NOT.test(last(p.expression)) || last(p.expression).startsWith('__')
            ? null
            : { fn: clean(p.expression), u: k || String(i), n: p };
        }
        if (ts.isPropertyAssignment(p) && p.initializer === c) {
          if (k) {
            return null;
          }
          k = p.name.getText().replace(/['"]/g, '');
        } else if (!(
          ts.isObjectLiteralExpression(p) ||
          ts.isConditionalExpression(p) ||
          ts.isParenthesizedExpression(p) ||
          ts.isAsExpression(p) ||
          ts.isBinaryExpression(p)
        )) {
          return null;
        }
        c = p;
      }
      return null;
    };
    for (const f of files2) {
      const path = vpath(f.fileName);
      if (path.startsWith('__')) {
        continue;
      }
      const w = (x) => {
        let u = null;
        if (ts.isStringLiteralLike(x)) {
          u = x.text;
        } else if (ts.isTemplateExpression(x)) {
          u = x.head.text + x.templateSpans.map((z) => '{x}' + z.literal.text).join('');
        }
        if (
          u &&
          u.length < 200 &&
          /^(\{x\})?\/?[\w-]+(\/[\w{}.:-]+)+\/?(\?.*)?$/.test(u) &&
          !/\.(vue|ts|js|css|scss|png|svg|jpe?g|json|html?)$/.test(u) &&
          !ts.isImportDeclaration(x.parent) &&
          !ts.isExportDeclaration(x.parent)
        ) {
          const s = site(x);
          const v =
            !s &&
            (ts.isPropertyAssignment(x.parent) || ts.isVariableDeclaration(x.parent)) &&
            x.parent.initializer === x
              ? x.parent.name.getText().replace(/['"]/g, '')
              : null;
          if (out.length < 8000) {
            const o = { u, f: path, l: pos(x), fn: s?.fn || null, a: s?.u || null, v };
            out.push(o);
            if (v) {
              (byName.get(v) || byName.set(v, []).get(v)).push(o);
            }
          }
        }
        ts.forEachChild(x, w);
      };
      w(f);
    }
    // 定数やオブジェクトに定義した URL は、使用している関数を探す
    if (byName.size) {
      for (const f of files2) {
        const path = vpath(f.fileName);
        if (path.startsWith('__')) {
          continue;
        }
        const w = (x) => {
          if (
            (ts.isPropertyAccessExpression(x) ||
              (ts.isIdentifier(x) &&
                !ts.isPropertyAccessExpression(x.parent) &&
                byName.get(x.text)?.length < 3 &&
                !ts.isVariableDeclaration(x.parent) &&
                !ts.isPropertyAssignment(x.parent))) &&
            byName.has(last(x)) &&
            !/^(url|uri|path|api|href|to|name|key|value|src|link|base|baseUrl|route|id|text|label|title)$/i.test(
              last(x),
            )
          ) {
            const l = byName.get(last(x));
            if (l.some((o) => !o.fn)) {
              const s = site(x);
              if (s) {
                for (const o of l) {
                  if (!o.fn) {
                    o.fn = s.fn;
                    o.a = s.u;
                    o.cl = [path, pos(x)];
                  }
                }
              }
            }
          }
          ts.forEachChild(x, w);
        };
        w(f);
      }
    }
    return out;
  }
}

/** ファイルの間の import。[読み込むファイル, 読み込まれるファイル, 種類] の一覧で返す。 */
function importsOf(cx) {
  const { files2, resolve, vpath } = cx;

  const out = [];
  for (const f of files2) {
    const add = (spec, k) => {
      const to = spec && ts.isStringLiteralLike(spec) && resolve(spec.text, f.fileName);
      if (to) {
        out.push([vpath(f.fileName), vpath(to), k]);
      }
    };
    const walk = (n) => {
      if (ts.isImportDeclaration(n)) {
        const c = n.importClause;
        const l = c?.namedBindings?.elements;
        add(n.moduleSpecifier, c?.isTypeOnly || (l?.length && !c.name && l.every((x) => x.isTypeOnly)) ? 't' : 'm');
      } else if (ts.isExportDeclaration(n)) {
        const l = n.exportClause?.elements;
        add(n.moduleSpecifier, n.isTypeOnly || (l?.length && l.every((x) => x.isTypeOnly)) ? 't' : 'm');
      } else if (
        ts.isCallExpression(n) &&
        (n.expression.kind === ts.SyntaxKind.ImportKeyword || n.expression.getText() === 'require')
      ) {
        add(n.arguments[0], 'm');
      } else if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument)) {
        add(n.argument.literal, 't');
      }
      ts.forEachChild(n, walk);
    };
    walk(f);
  }
  return out;
}
