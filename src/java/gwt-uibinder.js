// UiBinder（.ui.xml）と、HTML の文字列から、部品を作成する。
import { ln } from '../common/xml.js';
import { scanHtml } from '../front/html.js';
import { kindOf, libCall, libInit, link } from './gwt-widgets.js';

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const SPACE = /[ \t\r\n]+/g;

/** HTML の要素。 */
function raw(run, n, a, at) {
  const o = run.make('#raw', at, at.line);
  o.lib = '#raw';
  o.raw = n;
  o.a = {};
  for (const [k, v] of Object.entries(a)) {
    if (k === 'class') {
      o.c = v.split(/\s+/).filter(Boolean);
    } else if (k === 'style') {
      o.css = v;
    } else if (!/^(on\w+|src|href|ui:.*|xmlns.*)$/.test(k)) {
      o.a[k] = v;
    }
  }
  return o;
}

/** HTML の文字列（値を含む場合がある）を、部品の一覧にする。 */
export function htmlKids(run, t, o) {
  const vals = [];
  const s =
    typeof t === 'string'
      ? t
      : t.x
        ? t.x.map((x) => (typeof x === 'string' ? x : `\uE000${vals.push(x) - 1}\uE001`)).join('')
        : null;
  if (s === null) {
    return [{ v: { txt: t }, w: [] }];
  }
  const text = (x) =>
    x
      .split(/\uE000(\d+)\uE001/)
      .map((y, i) => (i % 2 ? vals[+y] : y))
      .filter((y) => y !== '')
      .map((y) => ({ v: { txt: y }, w: [] }));
  if (!/[<&]/.test(s)) {
    return text(s);
  }
  const { els } = scanHtml(s);
  const by = new Map([[null, []]]);
  for (const x of els) {
    const l = by.get(x.up) || by.get(null);
    if (x.n) {
      if (/^(script|style|link|meta)$/i.test(x.n)) {
        continue;
      }
      const clean = Object.fromEntries(Object.entries(x.a).map(([k, v]) => [k, v.replace(/\uE000\d+\uE001/g, '')]));
      const e = raw(run, x.n.toLowerCase(), clean, { file: o.f, line: o.l });
      e.kids = [];
      by.set(x, e.kids);
      l.push({ v: e, w: [] });
    } else {
      l.push(...text(x.t));
    }
  }
  return by.get(null);
}

/** 画面のクラスに対応する .ui.xml を読み取り、部品を作成する。 */
export function bindUi(run, owner) {
  if (!owner?.cls) {
    return undefined;
  }
  const { env } = run;
  const ui = env.uiXml(owner.cls);
  if (!ui) {
    return undefined;
  }
  const ns = { ...ui.root.a };
  const names = {};
  const res = {};
  for (const [k, v] of Object.entries(ns)) {
    const m = /^xmlns:(\w+)$/.exec(k);
    if (m) {
      names[m[1]] = v;
    }
  }
  const at = { file: env.fileNo(ui.f.path) };
  const b = { run, env, owner, names, res, at };
  let out;
  for (const x of ui.root.c) {
    if (!x.n) {
      continue;
    }
    if (isUiNs(b, x)) {
      if (ln(x) === 'with') {
        res[x.a.field] = x.a.type;
      }
      continue;
    }
    out ??= build(b, x);
  }
  const hs = [];
  for (let c = owner.cls; c; c = env.C.get(c.sup)) {
    hs.push(...(env.uiHandlers.get(c.name) || []));
  }
  for (const h of hs) {
    const o = owner.flds.get(h.field);
    if (o?.kids) {
      o.ev.push(h.ev);
      run.hs.push({
        v: { mid: h.id, self: owner },
        ty: h.ty,
        o,
        l: o.l,
        f: o.f,
        known: 1,
        lv: run.evt ? run.evt.lv + 1 : 0,
      });
    }
  }
  return out;
}
const isUiNs = (b, x) => /^urn:ui:/.test(b.names[/^(\w+):/.exec(x.n)?.[1]] || '');
const typeOf = (b, x) => {
  const u = /^urn:import:(.*)$/.exec(b.names[/^(\w+):/.exec(x.n)?.[1]] || '');
  return u ? `${u[1].replace(/\./g, '/')}/${ln(x).replace(/\./g, '$')}` : null;
};

/** 属性の中の {style.name} などを、値に置き換える。 */
function value(b, v) {
  return v
    .replace(/\{\{/g, '\uE002')
    .replace(/\{([\w.]+)\}/g, (z, p) => {
      const l = p.split('.');
      const t = b.res[l[0]];
      const m = t && l.length === 2 && b.env.messageOf(t.replace(/\./g, '/'), l[1]);
      return m || l.at(-1);
    })
    .replace(/\uE002/g, '{');
}
const constant = (v) =>
  v === 'true' ? { c: 1 } : v === 'false' ? { c: 0 } : /^-?\d+(\.\d+)?$/.test(v) ? { c: +v } : { c: v };

/** 要素の中の文字列。ui:msg などの中の文字列も含める。 */
const inner = (b, x) =>
  x.c
    .map((y) => (y.t !== undefined ? y.t : inner(b, y)))
    .join('')
    .replace(SPACE, ' ');

function build(b, x) {
  const { run, owner } = b;
  const at = { ...b.at, line: x.l };
  const t = typeOf(b, x);
  const fd = x.a['ui:field'];
  if (!t) {
    const o = raw(
      run,
      ln(x).toLowerCase(),
      Object.fromEntries(Object.entries(x.a).map(([k, v]) => [k, value(b, v)])),
      at,
    );
    kids(b, x, o);
    if (fd) {
      run.setField(owner, fd, o, declares(b, fd));
    }
    return o;
  }
  const had = fd && owner.flds.get(fd);
  const o = had?.kids ? had : run.make(t, at, x.l);
  if (!had?.kids) {
    if (fd) {
      run.setField(owner, fd, o, declares(b, fd));
    }
    if (o.cls) {
      const l = o.cls.methods.filter((m) => m.n === '<init>');
      const k =
        l.find((m) => m.anns.some((a) => /UiConstructor;?$/.test(a.t))) || l.sort((p, q) => p.d.length - q.d.length)[0];
      if (k) {
        run.call(
          k.id,
          o,
          (k.pn || []).map((n) => (x.a[n] === undefined ? undefined : constant(value(b, x.a[n])))),
        );
      }
    } else {
      libInit(run, o, x.a.group ? [{ c: x.a.group }] : [], { a: [], l: x.l }, at);
    }
  }
  for (const [k, v] of Object.entries(x.a)) {
    if (/[:]|^xmlns/.test(k)) {
      continue;
    }
    const a = value(b, v);
    if (/^(styleName|addStyleNames|stylePrimaryName)$/.test(k)) {
      libCall(run, o, k === 'addStyleNames' ? 'addStyleName' : 'setStyleName', [{ c: a }], { a: [], l: x.l }, at);
      continue;
    }
    set(b, o, k, constant(a), x, at);
  }
  kids(b, x, o);
  return o;
}
const declares = (b, fd) => {
  for (let c = b.owner.cls; c; c = b.env.C.get(c.sup)) {
    if (c.fields.some((f) => f.n === fd)) {
      return c.name;
    }
  }
  return b.owner.o;
};
function set(b, o, k, v, x, at) {
  const { run, env } = b;
  const n = 'set' + cap(k);
  for (let c = o.cls; c; c = env.C.get(c.sup)) {
    const m = c.methods.find((y) => y.n === n && y.code && !(y.acc & 0x1040));
    if (m) {
      run.call(m.id, o, [v]);
      return;
    }
  }
  if (/lignment$/.test(k)) {
    v = { st: String(v.c).toUpperCase() };
  }
  if (k === 'defaultHorizontalAlignment' || k === 'defaultVerticalAlignment') {
    return;
  }
  libCall(run, o, n, [v], { a: [], l: x.l }, at);
}

/** 子の要素を追加する。 */
function kids(b, x, o) {
  const { run } = b;
  const k = kindOf(o);
  const leaf = /^(label|button|link|check|radio|title|menuitem|treeitem|input|area)$/.test(k);
  const add = (c, pos) => {
    if (!c.n) {
      const t = c.t.replace(SPACE, ' ');
      if (t.trim()) {
        link(run, o, { c: value(b, k === 'raw' || o.lib === 'HTMLPanel' ? t : t.trim()) }, pos);
      }
      return;
    }
    if (isUiNs(b, c)) {
      const t = ln(c) === 'text' ? value(b, c.a.from || '') : inner(b, c).trim();
      if (t && !/^(attribute|with|style|import|image|data)$/.test(ln(c))) {
        link(run, o, { c: t }, pos);
      }
      return;
    }
    link(run, o, build(b, c), pos);
  };
  const real = x.c.filter((c) => c.n || c.t.trim());
  if (leaf && k !== 'treeitem' && k !== 'menuitem') {
    if (real.some((c) => c.n && !isUiNs(b, c) && !special(b, c))) {
      real.forEach((c) => add(c));
      o.p.rich = 1;
    } else {
      const t = inner(b, x).trim();
      if (t) {
        o.p.text = value(b, t);
      }
    }
    return;
  }
  for (const c of k === 'raw' || o.lib === 'HTMLPanel' ? x.c : real) {
    const s = c.n && special(b, c);
    if (!s) {
      add(c);
      continue;
    }
    const w = c.c.filter((y) => y.n || y.t.trim());
    const hd = w.find((y) => y.n && special(b, y) && /^(header|customHeader|tab|customTab)$/.test(ln(y)));
    const body = w.filter((y) => y !== hd);
    const px = (z) => (z === undefined ? undefined : /^\d+(\.\d+)?$/.test(z) ? z + 'px' : z);
    if (/^(caption|header|customHeader|upFace|text)$/.test(s)) {
      const el = body.find((y) => y.n && !isUiNs(b, y));
      if (el) {
        link(run, o, build(b, el), { at: 'header' });
      } else {
        o.p.text = value(b, inner(b, c).trim());
      }
    } else if (s === 'item') {
      libCall(
        run,
        o,
        'addItem',
        [{ c: value(b, inner(b, c).trim()) }, { c: c.a.value }].slice(0, c.a.value ? 2 : 1),
        { a: [], l: c.l },
        b.at,
      );
    } else if (s === 'row') {
      const r = o.rows?.size || 0;
      body.filter((y) => y.n).forEach((y, i) => cell(b, o, r, i, y));
    } else if (/^(tab|stack)$/.test(s)) {
      const t = hd && inner(b, hd).trim();
      const el = hd?.c.find((y) => y.n && !isUiNs(b, y));
      body.forEach((y) => add(y, el ? { hdw: build(b, el) } : { hd: value(b, t || '') }));
    } else if (/^(north|south|east|west|center|lineStart|lineEnd|Dock)$/.test(s)) {
      const d = (s === 'Dock' ? c.a.direction : s)
        .toLowerCase()
        .replace(/linestart|line_start/, 'west')
        .replace(/lineend|line_end/, 'east');
      body.forEach((y) => add(y, { at: d, ...(c.a.size ? { size: parseFloat(c.a.size) } : {}) }));
    } else if (s === 'layer') {
      o.p.abs = 1;
      const st = { position: 'absolute' };
      for (const z of ['left', 'right', 'top', 'bottom', 'width', 'height']) {
        if (c.a[z]) {
          st[z] = px(c.a[z]);
        }
      }
      body.forEach((y) => add(y, { st }));
    } else {
      const st = {};
      if (c.a.width) {
        st.width = px(c.a.width);
      }
      if (c.a.horizontalAlignment) {
        st['text-align'] = c.a.horizontalAlignment.replace(/^ALIGN_/, '').toLowerCase();
      }
      body.forEach((y) => add(y, { st }));
    }
  }
}
/** 部品の中だけで使用する要素（g:cell・g:tab など）の名前。 */
function special(b, c) {
  const n = ln(c);
  const t = typeOf(b, c);
  return t && (/^[a-z]/.test(n) || n === 'Dock') ? n : null;
}
function cell(b, o, r, i, y) {
  const { run } = b;
  const el = y.c.find((z) => z.n && !isUiNs(b, z));
  const v = el ? build(b, el) : { c: value(b, inner(b, y).trim()) };
  libCall(run, o, el ? 'setWidget' : 'setText', [{ c: r }, { c: i }, v], { a: [], l: y.l }, b.at);
}
