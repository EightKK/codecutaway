// Python の解析結果を、Java と同じグラフに加える。
import { flowPy } from './ast.js';
import { last } from './common.js';
import { analyzePython } from './index.js';

const obj = 'Ljava/lang/Object;';
/** SQL の式を、テンプレートの記法に置き換える。URL の指定は、対応する API の URL にする。 */
export function jinja(text, urlOf) {
  const nl = (z) => z.replace(/[^\n]/g, '');
  const U = (n) => {
    const u = urlOf(n);
    return u === null ? '{x}' : u.replace(/\{[^}]*\}/g, '{x}');
  };
  return text
    .replace(/\{#[\s\S]*?#\}|\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}/g, nl)
    .replace(
      /\{\{-?\s*url_for\(\s*['"]([^'"]+)['"][\s\S]*?\)[^}]*-?\}\}/g,
      (z, n) => (n === 'static' ? '/static/x' : U(n)) + nl(z),
    )
    .replace(/\{%-?\s*url\s+['"]([^'"]+)['"][^%]*?(?:\s+as\s+\w+\s*)?-?%\}/g, (z, n) => U(n) + nl(z))
    .replace(
      /\{%-?\s*(?:include|extends)\s+['"]([^'"]+)['"][^%]*-?%\}/g,
      (z, f) => `<jsp:include page="/${f}"/>${nl(z)}`,
    )
    .replace(/\{%[\s\S]*?%\}/g, nl)
    .replace(
      /\{\{([\s\S]*?)\}\}/g,
      (z, e) =>
        `{${
          e
            .trim()
            .split(/[|(]/)[0]
            .replace(/["'<>{}\n]/g, '')
            .trim() || 'x'
        }}` + nl(z),
    );
}

export const isJinja = (t) => /\{%|\{\{\s*url_for|\{\{\s*[\w.]+\s*(\||\}\})/.test(t);

/** 定義を読み込んでいないテーブルは、SQL に書かれた名前とカラムから仮の定義を作る。 */
export function pyTables(l, { sqlRefs, litParam, tables, mkTable, ddl }) {
  const nw = new Map();
  for (const { q: q0, f, l: ln } of l) {
    const q = litParam(q0);
    if (/^\s*(create|alter|drop|copy|set|pragma)\b/i.test(q)) {
      continue;
    }
    let r = sqlRefs(q, () => []);
    const ts = [...new Set(r.refs.map((x) => x.t))];
    if (ts.length === 1) {
      r = sqlRefs(q, () => ({ includes: () => true }));
    }
    for (const t of ts) {
      if (
        tables.has(t.toLowerCase()) ||
        !/^[^\s{}?()'"]+$/.test(t) ||
        /^(pg_|information_schema|sqlite_|dual$|sysdummy)/i.test(t) ||
        !r.ok ||
        ddl.funcs?.has(t)
      ) {
        continue;
      }
      const x = nw.get(t.toLowerCase()) || { name: t, comment: '', cols: [], file: f, line: ln, end: ln, py: 1, ud: 1 };
      nw.set(t.toLowerCase(), x);
      for (const c of r.cols) {
        if (
          c.t === t &&
          c.c !== '*' &&
          /^\w+$/u.test(c.c) &&
          !x.cols.some((z) => z.n.toLowerCase() === c.c.toLowerCase())
        ) {
          x.cols.push({ n: c.c, ty: '', c: '' });
        }
      }
    }
  }
  for (const x of nw.values()) {
    mkTable(x);
  }
}

/** 本体の解析。tests を渡した場合は、テストコードも同じ範囲で解析する。 */
export function runPython(o) {
  return analyzePython(o);
}

/** 関数の表示名・層・トランザクションなどを、メソッドの要素にする。 */
export function pyNodes({ P, node, mNode, J, hostOf, eps, tests }) {
  const { units, Tx } = P;
  const ctl = new Set(eps.map((e) => e.u));
  const dn = new Map();
  const all = [...units.values(), ...(P.virts?.values() || [])];
  const host = (u) => {
    while (u.f.lam && u.hu) {
      u = u.hu;
    }
    return u;
  };
  for (const u of all) {
    J.infos.set(u.id, u.inf);
    if (u.f.lam) {
      const h = host(u);
      if (!u.evh) {
        hostOf.set(u.id, h.id);
      }
      continue;
    }
    if (u.m.test && !tests) {
      continue;
    }
    const f = u.f;
    const m = f.m;
    const inf = u.inf;
    const busy = inf.calls.length || inf.ops.length || inf.sqls.length;
    if (f.mod && !busy) {
      continue;
    }
    if (
      f.mod &&
      !inf.ops.length &&
      !inf.sqls.length &&
      !u.en &&
      !u.st &&
      !inf.calls.some((c) => {
        const t = P.byId.get(c.id);
        return t && !t.f.lam && t.f.n !== '__init__';
      })
    ) {
      J.infos.delete(u.id);
      continue;
    }
    const cn = u.sc ? u.sc.own.slice(u.sc.m.name.length).replace(/^\//, '').replace(/\//g, '.') || u.sc.n : null;
    const mn = m.name.split('/').pop();
    const nm = `${cn || (/^(__init__|main|views|models)$/.test(mn) && m.name.includes('/') ? m.name.split('/').slice(-2).join('.') : mn)}.${f.mod ? 'モジュールの処理' : f.nm.replace(/\$/g, '.').replace(/\.\.(\d+)$/, '（$1）')}`;
    const p = m.path;
    const C = f.c?.n || '';
    const ly =
      ctl.has(u) || u.pg
        ? 'controller'
        : /(Repository|Repo|Dao|DAO|Crud|CRUD\w*|Manager|QuerySet)$/.test(u.sc?.n || C) ||
            /(^|\/)(repositor(y|ies)|crud|dao|daos|queries|db|database|models?)(\/|\.py$)/.test(p)
          ? 'repository'
          : /(Service|UseCase|Usecase|Interactor|Handler)(Impl)?$/.test(u.sc?.n || C) ||
              /(^|\/)(services?|usecases?|use_cases|logic|domain|service_layer|handlers)(\/|\.py$)|_service\.py$/.test(
                p,
              )
            ? 'service'
            : 'other';
    const body = f.mod || u.virt ? null : f.node.c.find((x) => x.fn === 'body');
    const sg = f.mod
      ? 'モジュールの読み込み時に実行する処理'
      : u.virt
        ? `${f.n}(self)`
        : m.text.slice(f.node.s, body.s).replace(/\s+/g, ' ').replace(/:\s*$/, '').trim();
    const fl = f.mod || u.virt ? null : flowPy(f.node, m.text);
    const bs = body?.c.filter((s) => !(s.t === 'expression_statement' && /string|ellipsis/.test(s.c[0]?.t))) || [];
    const spec = u.sc && f.c && u.sc !== f.c && !u.virt;
    const n = node({
      id: 'j:' + u.id,
      k: 'method',
      n: nm,
      g: u.sc && !f.h ? pyName(u.sc.own, u.sc.m) : pyName(f.own, m),
      ly,
      f: p,
      l: f.mod ? m.main || inf.ops[0]?.l || inf.sqls[0]?.l || inf.calls[0]?.l || 1 : f.nl,
      e: f.e,
      d: f.doc,
      sig: sg.slice(0, 400),
      a: [...(spec ? [`継承元: ${f.c.n}`] : []), ...f.dec.map((d) => '@' + Tx(m, d).replace(/\s+/g, ' ').slice(0, 90))],
    });
    if (spec) {
      const b = units.get(f.key);
      if (b) {
        n.sp = 'j:' + b.id;
      }
    }
    if (fl) {
      n.cx = fl.cx;
      if (fl.bl.length) {
        n.bl = fl.bl;
      }
    }
    if (
      !busy &&
      !u.virt &&
      bs.length <= 1 &&
      /^(pass_statement|return_statement|)$/.test(bs[0]?.t || '') &&
      (bs[0]?.t !== 'return_statement' || /^return(\s+[\w.]+)?$/.test(Tx(m, bs[0])))
    ) {
      n.x = 1;
    }
    if (f.abs) {
      n.ab = 1;
    }
    if (/^__\w+__$/.test(f.n) && f.n !== '__init__' && f.n !== '__call__') {
      n.ov = 1;
    }
    if (u.en) {
      n.en = u.en;
    }
    if (u.evh || u.pg || u.st) {
      n.rt = 1;
    }
    if (u.txn || (u.txd && ctl.has(u))) {
      n.tx = { r: 0, p: 'REQUIRED', i: '', ...(u.txn ? {} : { d: 1 }) };
    }
    const tt = (inf.tw || []).slice();
    let from = body?.l || 1;
    for (const l of [...new Set(inf.cm || [])].sort((a, b) => a - b)) {
      if (!tt.some(([a, z]) => l >= a && l <= z)) {
        tt.push([from, l]);
      }
      from = l + 1;
    }
    if (tt.length) {
      n.tt = tt;
    }
    mNode.set(u.id, n);
    const h = dn.get(n.g + '\n' + n.n);
    if (h) {
      (h.dup ||= [h]).push(n);
    } else {
      dn.set(n.g + '\n' + n.n, n);
    }
  }
  for (const n of dn.values()) {
    if (n.dup) {
      n.dup.forEach((x, i) => {
        if (i) {
          x.n += `（${i + 1}）`;
        }
      });
      delete n.dup;
    }
  }
  for (const [id, c] of P.syn || []) {
    if (!J.infos.has(id)) {
      J.infos.set(id, P.synInf(c));
    }
  }
}

/** 一覧で使う名前。ファイルのパス（フォルダー・モジュール）とクラスで表す。 */
export const pyName = (own, m) =>
  (m?.path && own.startsWith(m.name)
    ? m.path.replace(/(\/__init__)?\.py$/, '') + own.slice(m.name.length)
    : own
  ).replace(/\//g, '.');

/** 値の追跡で使う、クラスとモジュールの情報。 */
export function pyClasses(P, C, J) {
  const st = new Map();
  for (const [k, v] of P.statics) {
    J.statics.set(k, v);
    const i = k.lastIndexOf('.');
    const o = k.slice(0, i);
    (st.get(o) || st.set(o, []).get(o)).push(k.slice(i + 1));
  }
  for (const c of [...P.classes, ...P.pseudos]) {
    if (!C.has(c.own)) {
      C.set(c.own, {
        name: c.own,
        sup: c.enum ? 'java/lang/Enum' : 'py/Object',
        itf: [],
        anns: [],
        methods: [],
        acc: 1,
        py: 1,
        fields: (st.get(c.own) || []).map((n) => ({ n, d: obj, acc: 0x4018, anns: [] })),
      });
    }
  }
  for (const m of P.mods) {
    if (!C.has(m.name) && st.has(m.name)) {
      C.set(m.name, {
        name: m.name,
        sup: 'py/Module',
        itf: [],
        anns: [],
        methods: [],
        acc: 1,
        py: 1,
        fields: st.get(m.name).map((n) => ({ n, d: obj, acc: 0x18, anns: [] })),
      });
    }
  }
}

/** API、画面、操作と、処理のつながり。 */
export function pyLinks({ P, routes, node, nIdx, edges, mNode, addEp, issue, stat }) {
  const cx = { P, routes, node, nIdx, edges, mNode, addEp, issue, stat };
  linkRoutes(cx);
  linkPages(cx);
  linkEvents(cx);
  return linkButtons(cx);
}

/** API の入口を登録する。 */
function linkRoutes(cx) {
  const { P, routes, nIdx, edges, mNode, addEp } = cx;

  const seen = new Set();
  const E = (s, t, k, l, x) => {
    const q = s + '\n' + t + '\n' + k + '\n' + l;
    if (s === t || seen.has(q) || !nIdx.has(s) || !nIdx.has(t)) {
      return;
    }
    seen.add(q);
    edges.push({ s, t, k, l, ...x });
  };
  const N = (u) => mNode.get(u.id);
  const names = new Map();
  for (const r of routes) {
    const n = N(r.u);
    if (!n) {
      continue;
    }
    const id = addEp(r, n);
    for (const nm of [r.nm, r.u.f.n, r.bp && `${r.bp}.${r.u.f.n}`]) {
      if (nm && !names.has(nm)) {
        names.set(nm, r.p);
      }
    }
    for (const d of r.deps || []) {
      if (d.k === 'fn') {
        const t = N(P.unit(d.f, d.b?.c, d.hu));
        if (t) {
          E(id, t.id, 'call', r.l);
        }
      }
    }
  }
  for (const [k, p] of P.urlNames || []) {
    names.set(k, p);
  }
  for (const u of P.units.values()) {
    const n = N(u);
    if (!n) {
      continue;
    }
    for (const w of u.wrap || []) {
      const t = N(w);
      if (t && t !== n && !t.x) {
        E(n.id, t.id, 'aop', n.l);
      }
    }
    if (P.recv) {
      for (const o of u.inf.ops) {
        if (/[CU]/.test(o.op)) {
          for (const [q, r] of P.recv) {
            if (q !== u && o.v.K.has('T:' + r.t) && !/delete/.test(r.ev)) {
              const t = N(q);
              if (t) {
                E(n.id, t.id, 'pub', o.l);
              }
            }
          }
        }
      }
    }
  }
  Object.assign(cx, { E, N, names });
}

/** 画面を登録し、画面からの移動を対応付ける。 */
function linkPages(cx) {
  const { P, N } = cx;

  // 画面と操作
  const own = (u) => {
    if (u.sc) {
      return { id: 'u:' + u.sc.own, n: u.sc.n, f: u.sc.m.path, l: u.sc.nl, e: u.sc.e, d: u.sc.doc, c: u.sc, m: u.m };
    }
    let h = u;
    while (h.hu) {
      h = h.hu;
    }
    return h.f.mod
      ? { id: 'u:' + h.m.name, n: h.m.path.split('/').pop(), f: h.m.path, l: 1, e: h.f.e, d: h.f.doc, m: h.m, mod: 1 }
      : { id: 'u:' + h.key, n: h.f.nm, f: h.m.path, l: h.f.nl, e: h.f.e, d: h.f.doc, m: h.m, u: h };
  };
  const pages = new Map();
  const pg = (u, page, ttl) => {
    if (u.m.test) {
      return null;
    }
    const o = own(u);
    let x = pages.get(o.id);
    if (!x) {
      x = { ...o, us: new Set(), page: 0 };
      pages.set(o.id, x);
    }
    x.us.add(u);
    if (page) {
      x.page = 1;
    }
    if (ttl) {
      x.t ||= ttl;
    }
    return x;
  };
  for (const u of P.flet || []) {
    if (
      u.pg ||
      P.evs.some((e) => e.u === u) ||
      u.f.ps.some((p) => p.an && /Page$/.test(P.Tx(u.m, p.an))) ||
      (u.sc && P.extBase(u.sc, /^flet\b/))
    ) {
      pg(u, u.pg, P.titles.get(u));
    }
  }
  for (const u of P.units.values()) {
    if (u.pg) {
      pg(u, 1, P.titles.get(u));
    }
  }
  for (const v of P.views) {
    const x = pg(v.u, 1);
    if (x) {
      (x.rs ||= []).push(v.r);
    }
  }
  for (const e of P.evs) {
    pg(e.u, 0);
  }
  const stm = new Map();
  for (const u of P.sts || []) {
    let h = u;
    while (h.hu) {
      h = h.hu;
    }
    if (!u.m.test) {
      (stm.get(u.m) || stm.set(u.m, new Set()).get(u.m)).add(u);
    }
  }
  for (const [m, us] of stm) {
    const mu = P.units.get(m.init0.key);
    const run = us.has(mu) || m.main || /(^|\/)pages\//.test(m.path);
    const x = {
      id: 'u:' + m.name,
      n: m.path.split('/').pop(),
      f: m.path,
      l: 1,
      e: m.ast.e,
      d: m.init0.doc,
      m,
      us,
      page: run ? 1 : 0,
      st: 1,
      t: [...us].map((u) => P.titles.get(u)).find(Boolean),
    };
    const h = pages.get(x.id);
    if (h) {
      for (const u of us) {
        h.us.add(u);
      }
      h.page ||= x.page;
      h.t ||= x.t;
      h.st = 1;
    } else {
      pages.set(x.id, x);
    }
    if (N(mu)) {
      x.us.add(mu);
    }
  }
  cx.pages = pages;
}

/** 画面の操作と処理を対応付ける。 */
function linkEvents(cx) {
  const { P, node, E, N, pages } = cx;

  for (const x of pages.values()) {
    node({
      id: x.id,
      k: x.page ? 'page' : 'comp',
      n: x.t ? `${x.t}（${x.n}）` : x.n,
      f: x.f,
      l: x.l,
      e: x.e,
      d: (x.d || '').split('\n')[0],
      ...(x.rs?.[0]
        ? { route: x.rs[0] }
        : x.st && x.page
          ? { route: '/' + (/pages\/(?:\d+_)?(.*)\.py$/.exec(x.f)?.[1] || '') }
          : {}),
    });
  }
  const byU = new Map();
  for (const x of pages.values()) {
    for (const u of x.us) {
      byU.set(u, x);
    }
  }
  const inMod = (u) => {
    let h = u;
    while (h.hu) {
      h = h.hu;
    }
    return byU.get(u) || byU.get(h) || (u.sc && pages.get('u:' + u.sc.own)) || null;
  };
  const handler = (u) => {
    if (!u.f.lam) {
      const t = N(u);
      return t ? [[t.id, 0]] : [];
    }
    const o = [];
    const w = (q, d) => {
      for (const c of q.inf.calls) {
        const t = P.byId.get(c.id);
        if (t?.f.lam && d < 4) {
          w(t, d + 1);
        } else if (t && N(t)) {
          o.push([N(t).id, c.l]);
        }
      }
    };
    w(u, 0);
    if (!o.length && (u.inf.ops.length || u.inf.sqls.length)) {
      let h = u.hu;
      while (h?.f.lam) {
        h = h.hu;
      }
      if (h && N(h)) {
        o.push([N(h).id, 0]);
      }
    }
    return o;
  };
  const ev = (x, k, lab, c, l, f, ts) => {
    const id = `${x.id}@${k}:${l}:${lab}`;
    node({ id, k: 'event', n: `${k}${lab ? `「${lab}」` : ''}`, f, l, e: l, d: c || '', own: x.id });
    E(x.id, id, 'has', l);
    for (const [t, tl] of ts) {
      E(id, t, 'call', tl || l);
    }
  };
  for (const e of P.evs) {
    const x = inMod(e.u);
    if (!x) {
      continue;
    }
    const ts = handler(e.t);
    if (ts.length) {
      ev(x, e.k, e.lab, e.c, e.l, e.u.m.path, ts);
    }
  }
  Object.assign(cx, { inMod, ev });
}

/** ボタンの条件で分岐する処理を対応付け、特定できない箇所を記録する。 */
function linkButtons(cx) {
  const { P, issue, stat, E, N, names, pages, inMod, ev } = cx;

  for (const b of P.btns) {
    const x = inMod(b.u);
    if (!x) {
      continue;
    }
    let r = null;
    for (let n = b.n, p = n.p; p; n = p, p = p.p) {
      if (p.t === 'if_statement' || p.t === 'elif_clause') {
        if (n.fn === 'condition') {
          const c = p.c.find((z) => z.fn === 'consequence');
          r = c && [c.l, c.e];
        }
        break;
      }
      if (p.t === 'assignment' && p.p.t === 'expression_statement') {
        const v = P.Tx(b.u.m, p.c[0]);
        const w = (q) => {
          if (r) {
            return;
          }
          if (
            q.t === 'if_statement' &&
            q.l >= p.l &&
            new RegExp(`\\b${v.replace(/\W/g, '\\$&')}\\b`).test(
              P.Tx(
                b.u.m,
                q.c.find((z) => z.fn === 'condition'),
              ),
            )
          ) {
            const c = q.c.find((z) => z.fn === 'consequence');
            r = [c.l, c.e];
            return;
          }
          q.c.forEach(w);
        };
        w(b.u.f.node);
        break;
      }
      if (p.t === 'block') {
        break;
      }
    }
    if (!r) {
      continue;
    }
    const inn = (l) => l >= r[0] && l <= r[1];
    const o = b.u.inf.calls
      .filter((c) => inn(c.l))
      .map((c) => [N(P.byId.get(c.id) || {})?.id, c.l])
      .filter((z) => z[0]);
    if ([...b.u.inf.ops, ...b.u.inf.sqls].some((z) => inn(z.l)) && N(b.u)) {
      o.push([N(b.u).id, r[0]]);
    }
    if (o.length) {
      ev(x, 'クリック', b.lab, 'ボタン', b.l, b.u.m.path, o);
    }
  }
  // 画面から、表示のときに実行する処理と、含まれる部品
  const kids = new Map();
  for (const u of P.units.values()) {
    kids.set(u, [...new Set(u.inf.calls.map((c) => P.byId.get(c.id)).filter(Boolean))]);
  }
  for (const x of pages.values()) {
    const st = [];
    for (const u of x.us) {
      let h = u;
      while (h.hu) {
        h = h.hu;
      }
      const t = N(h.f.mod && x.st ? h : u.hu ? h : u);
      if (t && !(u.evh && x.us.size > 1)) {
        E(x.id, t.id, 'call', t.l);
      }
      st.push(u);
    }
    const sn = new Set(st);
    while (st.length) {
      for (const k of kids.get(st.pop()) || []) {
        if (sn.has(k)) {
          continue;
        }
        sn.add(k);
        const y = inMod(k);
        if (y && y !== x) {
          E(x.id, y.id, 'child', x.l);
          continue;
        }
        st.push(k);
      }
    }
  }
  for (const x of [...(P.unres?.values() || [])].flat()) {
    const n = N(x.u) || N({ id: x.u.hu?.id });
    issue(
      'pycall',
      `${x.t}：${x.n ? `同じ名前のメソッドが ${x.n} 件あります。` : '呼び出す対象の型を特定できません。'}`,
      { id: n?.id, f: x.u.m.path, l: x.l },
    );
  }
  for (const x of P.dynL?.values() || []) {
    const n = N(x.u) || N({ id: x.u.hu?.id });
    issue('pydyn', `${x.k} の呼び出し: ${x.t}`, { id: n?.id, f: x.u.m.path, l: x.l });
  }
  for (const x of P.sqlUn || []) {
    const n = N(x.u);
    if (!x.u.m.test) {
      issue(x.k || 'sql', x.k ? '出力先のテーブルを特定できません。' : 'SQL の内容を特定できません。', {
        id: n?.id,
        f: x.u.m.path,
        l: x.l,
      });
    }
  }
  Object.assign(stat, P.stat, { files: P.mods.filter((m) => !m.test).length, rounds: P.rounds });
  void last;
  return names;
}
