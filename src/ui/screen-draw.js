// 画面の再現。解析した要素の木から、別の文書（iframe）の中に画面を作る。
import { hasLink, originInfo, shown, textOf, tidy } from './screen-data.js';
import { libElement } from './screen-lib.js';
import { addStyle, responsive, themeOf, utility } from './screen-style.js';
import { G } from './model.js';
import base from './screen.css';
import gwt from './screen-gwt.css';

const SVG =
  /^(svg|path|rect|circle|line|polyline|polygon|ellipse|g|defs|text|tspan|marker|use|pattern|clippath|lineargradient|stop)$/i;
/** 表示しない要素と、枠だけを表示する要素。 */
const SKIP = /^(script|style|link|meta|title|base|noscript|template)$/i;
const FRAME = /^(img|iframe|video|audio|canvas|object|embed|picture)$/i;
/** 元の要素から引き継ぐ属性。動作や外部の参照に関係する属性は含めない。 */
const ATTR =
  /^(id|type|placeholder|rows|cols|colspan|rowspan|for|role|dir|lang|open|disabled|checked|selected|multiple|size|maxlength|min|max|step|name|scope|start|reversed|align|valign|width|height|border|cellpadding|cellspacing|bgcolor|data-.+|aria-.+)$/i;
const SVG_ATTR =
  /^(viewBox|d|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|width|height|points|fill|stroke|stroke-.+|transform|text-anchor|font-.+|opacity|preserveAspectRatio|dominant-baseline|dx|dy)$/i;
const dash = (k) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const safeCss = (s) => String(s).replace(/url\([^)]*\)/gi, 'none');

/**
 * 画面を描画する。st.state は切り替えた条件、st.tab は選択したタブ、st.open は開いているダイアログ、st.mark は取得元のある値の強調。
 * ダイアログなどの一覧 { key, t, on } を返す。
 */
export function drawScreen(doc, sc, st) {
  const { screens } = G.r;
  doc.open();
  doc.write('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>');
  doc.close();
  const root = doc.documentElement;
  root.lang = 'ja';
  for (const [k, v] of Object.entries(sc.html || {})) {
    if (/^(class|lang|dir|data-[\w-]+)$/.test(k)) {
      root.setAttribute(k, v);
    }
  }
  for (const [k, v] of Object.entries(sc.body || {})) {
    doc.body.setAttribute(k, k === 'style' ? safeCss(v) : v);
  }
  root.classList.toggle('cc-web', !!sc.web);
  root.classList.toggle('cc-mark', st.mark);
  const theme = themeOf(screens.ui);
  addStyle(doc, base);
  if (sc.gw) {
    addStyle(doc, gwt);
  }
  addStyle(doc, theme.css);

  const used = new Set();
  const overlays = new Map();
  const make = (tag, cls, ...kids) => {
    const e = doc.createElement(tag);
    if (cls) {
      e.className = cls.trim();
    }
    for (const l of kids) {
      e.append(...(l || []));
    }
    return e;
  };
  const svg = (tag, attrs) => {
    const e = doc.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) {
      e.setAttribute(k, v);
    }
    return e;
  };
  const value = (n) => {
    const e = make('span', 'cc-v cc-hit');
    e.textContent = n.t ?? (n.o.length ? originInfo(sc, n.o[0]).t : '値');
    e.__cc = n;
    return e;
  };
  /** 部品に渡した値を、表示する要素にする。 */
  const parts = (v) => {
    if (v === null || v === undefined || typeof v === 'boolean' || v === '') {
      return [];
    }
    if (v.x) {
      return tidy(v.x).flatMap(parts);
    }
    if (v.o) {
      return [value(v)];
    }
    return typeof v === 'object' ? [] : [doc.createTextNode(String(v))];
  };
  const image = (alt) => {
    const e = make('span', 'cc-img');
    e.textContent = textOf(sc, alt) || '画像';
    e.title = e.textContent;
    return e;
  };
  const d = {
    sc,
    theme: theme.names,
    defaults: screens.ui?.defaults || {},
    el: make,
    svg,
    parts,
    image,
    str: (v) => textOf(sc, v),
    text: (l) =>
      (l || [])
        .filter((x) => typeof x === 'string')
        .join('')
        .trim(),
    nodes: (l) => nodes(l),
    kids: (n) => nodes(n.k),
    slots: (n) => Object.values(n.sl || {}).flatMap(nodes),
    /** 複数の要素を、枠を表示せずにまとめる。 */
    group: (l) => {
      const e = make('span', 'cc-group');
      e.style.display = 'contents';
      e.append(...l);
      return e;
    },
    /** 選択しているタブか。 */
    isTab: (n) => !!n?.tg?.length && (st.tab.get(n.tg[0]) ?? sc.t[n.tg[0]].d) === n.tg[1],
    isOpen: (n, a) => {
      const key = `${n.f}:${n.l}`;
      const def = a.modelValue === true || a.visible === true;
      const isOn = st.open.get(key) ?? def;
      if (n.k?.length || n.sl) {
        overlays.set(key, { key, n, on: isOn });
      }
      return isOn;
    },
  };

  /** 続けて並ぶ文字と値は、元の画面と同じように、1つの文字列として配置する。 */
  function nodes(l) {
    const out = [];
    let run = [];
    const flush = () => {
      run = tidy(run);
      if (run.length > 1 && run.some((n) => typeof n !== 'string')) {
        const e = make('span', 'cc-run');
        e.append(...run.flatMap(node));
        out.push(e);
      } else {
        out.push(...run.flatMap(node));
      }
      run = [];
    };
    for (const n of l || []) {
      if (typeof n === 'string' || !n.n) {
        run.push(n);
      } else {
        flush();
        out.push(...node(n));
      }
    }
    flush();
    return out;
  }

  function node(n) {
    if (typeof n === 'string') {
      return [doc.createTextNode(n)];
    }
    if (!n.n) {
      return [value(n)];
    }
    if (!shown(sc, n, st.state)) {
      return [];
    }
    if (n.n === 'template') {
      return d.kids(n);
    }
    if (SKIP.test(n.n)) {
      return [];
    }
    const e = n.lib ? libElement(n, d) : html(n);
    if (e) {
      dress(e, n);
    }
    return e ? [e] : [];
  }

  /** クラス・スタイル・部品の番号と、選択したときに使用する情報を設定する。 */
  function dress(e, n) {
    e.__cc ??= n;
    if (n.c) {
      for (const c of n.c.split(/\s+/).filter(Boolean)) {
        e.classList.add(c);
        used.add(c);
      }
    }
    if (n.s) {
      e.style.cssText += ';' + safeCss(n.s);
    }
    for (const z of n.z || []) {
      e.setAttribute(`data-s${z}`, '');
    }
    if (n.a?.id && typeof n.a.id === 'string') {
      e.id = n.a.id;
    }
    if (n.i || n.v || hasLink(n)) {
      e.classList.add('cc-hit');
    }
    if (n.sw) {
      e.classList.add('cc-sw');
    }
    if (n.tg?.length) {
      e.classList.add('cc-sw');
      if (d.isTab(n) && !e.classList.contains('v-tab')) {
        e.classList.add('cc-tab');
      }
    }
  }

  function html(n) {
    const a = n.a || {};
    const tag = n.n.toLowerCase();
    if (FRAME.test(tag)) {
      return image(a.alt ?? a.title);
    }
    if (SVG.test(tag) && tag !== 'text') {
      return svgOf(n);
    }
    if (tag === 'input') {
      return input(n, a);
    }
    if (tag === 'select' || tag === 'textarea') {
      const e = make(tag);
      attrs(e, a);
      const v = parts(a.value ?? a.modelValue);
      if (tag === 'select') {
        e.append(...d.kids(n));
        const s = String(a.value ?? '');
        const o = [...e.options].find((x) => x.__cc?.a?.value === s);
        if (o) {
          o.selected = true;
        } else if (v.length && v[0].nodeType === 1) {
          const x = make('option');
          x.textContent = v.map((y) => y.textContent).join('');
          x.selected = true;
          e.prepend(x);
        }
      } else {
        e.textContent = v.map((y) => y.textContent).join('') || d.text(n.k);
        e.readOnly = true;
      }
      return e;
    }
    const e = make(tag === 'form' ? 'form' : tag);
    attrs(e, a);
    if (tag === 'button') {
      e.type = 'button';
    }
    e.append(...d.kids(n));
    if (tag === 'option' && !e.textContent) {
      e.textContent = textOf(sc, a.label ?? a.value);
    }
    return e;
  }

  function input(n, a) {
    const e = make('input');
    attrs(e, a);
    const type = String(a.type ?? 'text').toLowerCase();
    if (type === 'hidden') {
      return null;
    }
    const v = textOf(sc, a.value ?? a.modelValue);
    if (type === 'checkbox' || type === 'radio') {
      e.checked = a.value === true || a.checked === '';
      return e;
    }
    if (/^(submit|button|reset)$/.test(type)) {
      e.type = 'button';
      e.value = v || (type === 'submit' ? '送信' : '');
      return e;
    }
    // 日付などの入力欄には、取得元の名称を表示できないため、文字の入力欄に置き換える
    if (v && (a.value?.x || a.value?.o)) {
      e.type = 'text';
    }
    e.value = type === 'file' ? '' : v;
    e.readOnly = true;
    return e;
  }

  function attrs(e, a) {
    for (const [k0, v] of Object.entries(a)) {
      const k = k0 === 'readonly' ? k0 : dash(k0);
      if (!ATTR.test(k) || v === false || v === null || (typeof v === 'object' && !v.x)) {
        continue;
      }
      if (k === 'disabled' && v?.x) {
        continue;
      }
      e.setAttribute(k, v === true ? '' : textOf(sc, v));
    }
  }

  function svgOf(n) {
    const e = doc.createElementNS('http://www.w3.org/2000/svg', n.n);
    for (const [k0, v] of Object.entries(n.a || {})) {
      const k = SVG_ATTR.test(k0) ? k0 : dash(k0);
      if (SVG_ATTR.test(k) && typeof v !== 'object') {
        e.setAttribute(k, safeCss(v));
      }
    }
    e.append(...d.kids(n));
    return e;
  }

  doc.body.append(...d.nodes(sc.k));
  // 使用しているクラスのうち、余白などの共通のクラスだけを定義する
  // プロジェクトのスタイルが同じ名前のクラスを定義している場合は、そのスタイルを優先する
  const own0 = [...screens.css.map((c) => c.t), ...screens.styles.flatMap((s) => s.l.map((x) => x.text))].join('\n');
  const defined = (c) => new RegExp(`\\.${c.replace(/[^\w-]/g, '\\$&')}(?![\\w-])`).test(own0);
  const names = sc.web ? [] : [...used].filter((c) => !defined(c));
  const rule = (c, v) => (v ? `.${CSS.escape(c)}{${v.replace(/(?=;|$)/g, ' !important')}}` : '');
  const wide = names
    .map((c) => [c, responsive(c)])
    .filter(([, v]) => v)
    .sort((a, b) => a[1].min - b[1].min);
  addStyle(
    doc,
    `@layer util{${names.map((c) => rule(c, utility(c, theme.names))).join('')}${wide
      .map(([c, v]) => `@media (min-width:${v.min}px){${rule(c, v.css)}}`)
      .join('')}}`,
  );
  const page = new Set(sc.css || []);
  const own = new Set(Object.values(G.r.screens.list).flatMap((x) => x.css || []));
  for (const c of screens.css) {
    if (page.has(c.p) || (!sc.web && !own.has(c.p))) {
      addStyle(doc, c.t);
    }
  }
  (sc.st || []).forEach((t) => addStyle(doc, t));
  for (const s of sc.web ? [] : screens.styles) {
    for (const x of s.l) {
      if (x.lang === 'css' || x.lang === 'postcss') {
        addStyle(doc, x.text, x.scoped ? `data-s${s.i}` : '');
      }
    }
  }
  panes(doc, st);
  return [...overlays.values()];
}

/** Bootstrap のタブ（data-toggle="tab"）。見出しの href・data-target で指定した要素だけを表示する。 */
export const paneOf = (e) => {
  const s = e.getAttribute('data-bs-target') || e.getAttribute('data-target') || e.__cc?.a?.href || '';
  return typeof s === 'string' && /^#[\w-]+$/.test(s) ? s.slice(1) : '';
};
export const PANE_HEAD = '[data-toggle=tab],[data-toggle=pill],[data-bs-toggle=tab],[data-bs-toggle=pill]';
function panes(doc, st) {
  const groups = new Map();
  for (const e of doc.querySelectorAll(PANE_HEAD)) {
    const p = doc.getElementById(paneOf(e));
    if (p) {
      const k = p.parentElement;
      (groups.get(k) || groups.set(k, []).get(k)).push([e, p]);
    }
  }
  for (const l of groups.values()) {
    const cur =
      l.find(([, p]) => st.pane.has(p.id)) ||
      l.find(([e, p]) => p.classList.contains('active') || e.classList.contains('active')) ||
      l[0];
    for (const x of l) {
      const [e, p] = x;
      const on = x === cur;
      e.classList.add('cc-sw');
      for (const y of [e, e.closest('li'), p]) {
        y?.classList.toggle('active', on);
      }
      p.style.display = on ? 'block' : 'none';
      p.style.opacity = '1';
    }
  }
}
