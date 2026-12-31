// テンプレートと画面のイベントの登録。
import ts from 'typescript';
import { evName, pascal } from './common.js';

/** 画面の操作（イベント）と、部品の親子関係を登録する。 */
export function registerEvents(cx) {
  const {
    onProgress,
    sfc,
    resolve,
    autoComp,
    prog,
    nodes,
    edges,
    evNodes,
    vpath,
    isPage,
    isFn,
    evId,
    ev,
    prop,
    returns,
  } = cx;

  // 3. 画面のイベント
  for (const [vf, g] of sfc) {
    const sf = prog.getSourceFile(vf);
    if (!sf) {
      continue;
    }
    const w = (n) => {
      if (ts.isCallExpression(n) && n.expression.getText(sf) === '__ev') {
        const e = g.events[+n.arguments[0].text];
        const id = 'f:' + vpath(vf) + '@' + e.name + ':' + e.line + ':' + n.arguments[0].text;
        evId.set(n.arguments[1], id);
        e.id = id;
        e.sf = vf;
        evNodes.push(e);
      }
      ts.forEachChild(n, w);
    };
    w(sf);
  }
  const exprAt = new Map(); // 生成したコードの位置 → 式
  for (const [vf, g] of sfc) {
    const sf = prog.getSourceFile(vf);
    const m = new Map();
    const w = (n) => {
      if (ts.isParenthesizedExpression(n)) {
        m.set(n.getStart(sf) + 1, n.expression);
      }
      if (n.end >= g.segs.tplStart) {
        ts.forEachChild(n, w);
      }
    };
    w(sf);
    exprAt.set(vf, m);
  }
  const tidy = (x0) => {
    const x = tidy0(x0);
    return /^\s*\{/.test(x0) && x.length > 2 ? x.replace(/^[のをがはへと]\s*/, '') : x;
  };
  const tidy0 = (x) =>
    x
      .replace(/[（(][^（）()]*\{[^}]*\}\s*[)）]/g, '')
      .replace(/\{[^}]*\}/g, ' ')
      .replace(/[（(][\s件個枚人台本・／:：,、]*[)）]/g, '')
      .replace(/^[\s・:：／-]+|[\s・:：／-]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const pick = (r) => {
    const nw = r.filter((x) => !/(中|しています)(…|\.{3}|です。?)?$/.test(x));
    if (nw.length) {
      r = nw;
    }
    const q = r.filter((x) => !x.endsWith('。'));
    return (q.length ? q : r).slice(0, 3);
  };
  const label = (vf, parts) => {
    const o = [];
    for (const p of parts) {
      if (p.text) {
        o.push(p.text);
      } else {
        const e = exprAt.get(vf).get(p.gs);
        if (e) {
          const r = [
            ...new Set(
              ev(e)
                .flatMap((x) => x.box || [x])
                .filter((x) => x.s && !/\u0001/.test(x.s))
                .map((x) => tidy(x.s))
                .filter(Boolean),
            ),
          ];
          if (r.length) {
            o.push(pick(r).join('／'));
          }
        }
      }
    }
    return o.join(' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  };
  const compOf = (vf, tag) => {
    const sf = prog.getSourceFile(vf);
    const P = pascal(tag);
    for (const st of sf.statements) {
      if (ts.isImportDeclaration(st) && st.importClause) {
        const c = st.importClause;
        const hit =
          c.name && pascal(c.name.text) === P
            ? 1
            : c.namedBindings &&
                ts.isNamedImports(c.namedBindings) &&
                c.namedBindings.elements.some((x) => pascal(x.name.text) === P)
              ? 1
              : 0;
        if (hit) {
          const r = resolve(st.moduleSpecifier.text, vf);
          if (r && r.endsWith('.vue.ts')) {
            return r;
          }
        }
      }
    }
    // Nuxt が自動で読み込む部品は、同じ名前の画面から使用する場合も、部品を優先する
    const own = P === pascal(vpath(vf).split('/').pop().replace('.vue', ''));
    return autoComp.get(P) || (own ? vf : null);
  };
  const idx = new Map(nodes.map((n) => [n.id, n]));
  const anon = [];
  for (const [vf, g] of sfc) {
    const own = 'f:' + vpath(vf);
    const seen = new Set();
    const nd = idx.get(own);
    for (const c of g.tags) {
      const t = compOf(vf, c.tag);
      c.file = t;
      if (t && !seen.has(t) && t !== vf) {
        seen.add(t);
        edges.push({ s: own, t: 'f:' + vpath(t), k: 'child', l: c.line });
      }
    }
    for (const e of g.events) {
      if (!e.id) {
        continue;
      }
      const t = compOf(vf, e.tag);
      const lb = /^click:row/.test(e.name) ? '' : label(vf, e.label);
      const nm = evName(e.name) + (lb ? `「${lb}」` : '');
      e.child = t;
      const n = { id: e.id, k: 'event', n: nm, f: vpath(vf), l: e.line, e: e.end, d: '', tag: e.tag, ev: e.name };
      nodes.push(n);
      idx.set(n.id, n);
      edges.push({ s: own, t: e.id, k: 'has', l: e.line });
      if (!lb && t && /^クリック/.test(nm)) {
        anon.push([n, t]);
      }
    }
    if (nd) {
      let tl = '';
      const sf = prog.getSourceFile(vf);
      const w = (n) => {
        if (tl) {
          return;
        }
        if (
          ts.isCallExpression(n) &&
          /^(useHead|useSeoMeta|definePageMeta)$/.test(n.expression.getText(sf)) &&
          n.arguments[0]
        ) {
          const r = ev(n.arguments[0])
            .flatMap((x) => prop(x, 'title', 0))
            .flatMap((x) => (x.n && isFn(x.n) ? returns(x.n).flatMap((q) => ev(q)) : [x]))
            .flatMap((x) => x.box || [x])
            .filter((x) => x.s && !/\u0001/.test(x.s))
            .map((x) => tidy(x.s))
            .filter(Boolean);
          if (r.length) {
            tl = pick([...new Set(r)]).join('／');
          }
        }
        if (n.end) {
          ts.forEachChild(n, w);
        }
      };
      w(sf);
      if (!tl && g.title) {
        tl = label(vf, [g.title]);
      }
      if (!tl && g.h1 && isPage(vpath(vf))) {
        tl = g.h1;
      }
      if (!tl && isPage(vpath(vf))) {
        const q = /^[^\n。]+/.exec((nd.d || '').trim())?.[0] || '';
        if (q && q.length <= 40 && /[^\x00-\x7f]/.test(q)) {
          tl = q;
        }
      }
      if (!tl && g.title2) {
        tl = label(vf, [g.title2]);
      }
      if (tl) {
        nd.title = tl;
      }
    }
  }
  // 名前のない部品のクリックは、部品の中のボタンの文言を表示する（ボタンが1つの場合）
  for (const [n, t] of anon) {
    const b = sfc.get(t)?.btns || [];
    if (b.length !== 1) {
      continue;
    }
    const lb = label(t, b[0]);
    if (lb) {
      n.n = n.n.replace(/^クリック/, `クリック「${lb}」`);
    }
  }
  onProgress('front-calls');
  Object.assign(cx, { exprAt, tidy, label, compOf, idx });
}

/** オプション形式の部品の処理と、Vuex の呼び出しを対応付ける。 */
export function linkOptions(cx) {
  const { sfc, edges, fnId, vpath, pos, files2, symAt, strs, ev } = cx;

  // 4. 呼び出し
  // オプション形式の部品：表示時に動く処理（setup・created など）、Vuex の呼び出し、$refs による子の部品の関数の呼び出し
  const optFn = new Map();
  const store = new Map();
  for (const [n, id] of fnId) {
    let p = n.parent;
    if (ts.isPropertyAssignment(p)) {
      p = p.parent;
    } else if (!ts.isObjectLiteralExpression(p)) {
      continue;
    }
    let k = n.name?.text || n.parent.name?.text;
    if (!k && n.parent.name && ts.isComputedPropertyName(n.parent.name)) {
      k = null;
    }
    let o = p;
    const g = sfc.get(n.getSourceFile().fileName);
    if (g?.opt) {
      for (let i = 0; i < 3 && o; i++) {
        if (ts.isObjectLiteralExpression(o) && o.getStart() === g.opt.at) {
          const top = i === 0 ? k : optFn.get(p);
          if (top && top !== 'methods') {
            edges.push({
              s: 'f:' + vpath(n.getSourceFile().fileName),
              t: id,
              k: 'call',
              l: pos(n),
              ...(top === 'watch' ? { tw: 'watch' } : {}),
            });
          }
          break;
        }
        const q = o.parent;
        if (q && ts.isPropertyAssignment(q)) {
          if (!optFn.has(p)) {
            optFn.set(p, '');
          }
          optFn.set(p, q.name.getText());
          o = q.parent;
        } else {
          break;
        }
      }
    }
  }
  for (const f of files2) {
    const w = (n) => {
      if (
        (ts.isPropertyAssignment(n) || ts.isVariableDeclaration(n) || ts.isShorthandPropertyAssignment(n)) &&
        /^(actions|mutations)$/.test(n.name.getText())
      ) {
        let o = ts.isShorthandPropertyAssignment(n) ? symAt(n.name)?.valueDeclaration?.initializer : n.initializer;
        for (
          let i = 0;
          o && i < 3 && (ts.isAsExpression(o) || ts.isSatisfiesExpression(o) || ts.isIdentifier(o));
          i++
        ) {
          o = ts.isIdentifier(o) ? symAt(o)?.valueDeclaration?.initializer : o.expression;
        }
        if (o && ts.isObjectLiteralExpression(o)) {
          for (const x of o.properties) {
            const fn = ts.isMethodDeclaration(x)
              ? x
              : ts.isPropertyAssignment(x)
                ? x.initializer
                : ts.isShorthandPropertyAssignment(x)
                  ? symAt(x.name)?.valueDeclaration
                  : null;
            const d = fn && ts.isVariableDeclaration(fn) ? fn.initializer : fn;
            const id = d && fnId.get(d);
            if (!id || !x.name) {
              continue;
            }
            let k = [x.name.text];
            if (ts.isComputedPropertyName(x.name)) {
              k = strs(ev(x.name.expression));
            }
            for (const z of k) {
              if (z && !z.includes('{')) {
                const t = n.name.getText()[0] + ':' + z;
                const l = store.get(t) || store.set(t, []).get(t);
                if (!l.some((y) => y.id === id)) {
                  l.push({ id, f: vpath(d.getSourceFile().fileName) });
                }
              }
            }
          }
        }
      }
      ts.forEachChild(n, w);
    };
    w(f);
  }
  // new Vuex.Store({ modules: { users, incident_type: incidentTypeStore } }) の名前と、モジュールのファイル
  const modF = new Map();
  for (const f of files2) {
    if (!/\bmodules\b/.test(f.text)) {
      continue;
    }
    const w = (n) => {
      if (ts.isPropertyAssignment(n) && n.name.getText() === 'modules' && ts.isObjectLiteralExpression(n.initializer)) {
        for (const q of n.initializer.properties) {
          const d =
            q.name &&
            (ts.isShorthandPropertyAssignment(q)
              ? symAt(q.name)
              : ts.isPropertyAssignment(q) && ts.isIdentifier(q.initializer)
                ? symAt(q.initializer)
                : null
            )?.declarations?.[0];
          if (d) {
            modF.set(q.name.text, vpath(d.getSourceFile().fileName));
          }
        }
      }
      ts.forEachChild(n, w);
    };
    w(f);
  }
  /** Vuex の dispatch・commit。名前空間（'users/add' の users）がある場合は、ファイルの場所で絞り込む。 */
  const storeTo = (kind, name, h, l, from, q, pay) => {
    const p = name.split('/');
    const k = p.pop();
    let c = store.get(kind + ':' + k) || [];
    if (c.length > 1 && p.length) {
      const mf = modF.get(p[p.length - 1]);
      const m0 = mf ? c.filter((x) => x.f === mf) : [];
      const m = m0.length
        ? m0
        : c.filter((x) =>
            x.f
              .toLowerCase()
              .replace(/[-_]/g, '')
              .split(/[/.]/)
              .includes(p[p.length - 1].toLowerCase().replace(/[-_]/g, '')),
          );
      if (m.length) {
        c = m;
      }
    } else if (c.length > 1) {
      const m = c.filter((x) => x.f === from);
      if (m.length) {
        c = m;
      }
    }
    for (const x of c.slice(0, 6)) {
      if (x.id !== h) {
        edges.push({ s: h, t: x.id, k: 'call', l, c: c.length > 1 ? 1 : 0 });
        if (q) {
          (cx.callsTo.get(x.id) || cx.callsTo.set(x.id, []).get(x.id)).push(
            Object.create(q, { arguments: { value: [undefined, pay] } }),
          );
        }
      }
    }
    return c.length;
  };
  Object.assign(cx, { store, storeTo });
}
