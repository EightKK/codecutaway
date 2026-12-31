// 複数の要素で構成するタグ（表・タブ・フレームなど）の展開。画面の再現に使用する。
import { pathIn } from './web-path.js';
import { scriptVars } from './web-scriptlet.js';
import { option, pack, plain, under } from './web-screen.js';

/** 一覧の繰り返しの中で使用する変数を追加した環境。 */
export function loopEnv(env, name, items) {
  const vars = new Map(env.vars);
  const from = pathIn(items || '');
  if (name && from.length) {
    const v = vars.get(from[0]) || scriptVars(env.q).get(from[0]);
    vars.set(name, v ? [...v, ...from.slice(1)] : from);
  }
  return { ...env, vars };
}

/** 展開できるタグの場合は要素の一覧、それ以外は null を返す。 */
export function composite(st, x, n, env) {
  const { a } = x;
  const f = st.fileNo(env.q.f.path);
  const el = (tag, k, o = {}) => ({ n: tag, l: x.l, f, ...o, ...(k?.length ? { k } : {}) });
  const kids = (e = env) => st.nodes(st, under(env, x), e);
  const h = { st, x, a, env, el, kids };
  if (/:(options|optionscollection|options-collection|options-enumeration|selectitems|optgroup-collection)$/.test(n)) {
    const items =
      a.items ??
      a.collection ??
      (n === 'f:selectitems' ? a.value : undefined) ??
      [a.name, a.property].filter(Boolean).join('.');
    const label = a.itemLabel ?? a.labelProperty ?? a.label ?? (n === 'html:options' ? a.property : undefined);
    // JSF では、選択肢の変数の項目（#{k.name}）を指定する
    const col = label?.replace(/^#\{\w+\.|^#\{|\}$/g, '');
    return items ? [option(st, { itemLabel: col }, items, env, f, x.l)] : [];
  }
  if (n === 's:form') {
    return strutsForm(h);
  }
  if (/^(display:table|[hp]:datatable|p:(treetable|datalist))$/.test(n)) {
    return dataTable(h, n);
  }
  if (/^[hp]:panelgrid$/.test(n)) {
    return panelGrid(h);
  }
  if (/^(sx:tabbedpanel|p:(tabview|accordionpanel))$/.test(n)) {
    return tabs(h);
  }
  if (/^(p:(panel|fieldset|dialog)|sj:dialog)$/.test(n)) {
    const t = a.header ?? a.legend ?? a.title;
    return [el('fieldset', [...(t ? [el('legend', st.split(st, t, env))] : []), ...kids()])];
  }
  if (n === 'f:facet' || n === 'f:view' || n === 'f:subview') {
    return kids();
  }
  if (n === 'f:selectitem') {
    return [el('option', st.split(st, a.itemLabel ?? '', env), { a: { value: a.itemValue ?? '' } })];
  }
  if (n === 'frameset') {
    return frames(h);
  }
  if (n === 'frame' || n === 'iframe') {
    return frame(h, n);
  }
  return null;
}

// ---------- Struts 2

/** Struts 2 の標準のテーマでは、フォームを、項目名と入力欄の2列の表で表示する。 */
function strutsForm({ st, x, a, env, el }) {
  const theme = a.theme || st.cx.conf.theme || 'xhtml';
  const [form] = plain(st, x, 's:form', { ...env, rows: theme === 'simple' ? 0 : 1 });
  const k = [];
  let tb = null;
  for (const y of form.k || []) {
    if (y.n === 'tr') {
      if (!tb) {
        tb = el('tbody', [], { k: [] });
        k.push(el('table', [tb], { c: 'wwFormTable' }));
      }
      tb.k.push(y);
    } else if (y !== ' ') {
      tb = null;
      k.push(y);
    }
  }
  return [{ ...form, k }];
}

// ---------- 表

/** displaytag と JSF の表。見出しと、見本の1行を表示する。 */
function dataTable({ st, x, a, env, el }, n) {
  const jsf = !/^display:/.test(n);
  const e = loopEnv(
    env,
    jsf ? a.var : a.id || a.uid || '#row',
    jsf ? a.value : (a.name || a.list || '').replace(/^(requestScope|sessionScope|pageScope)\./, ''),
  );
  if (!jsf && !a.id && !a.uid) {
    e.vars.set('#row', pathIn(a.name || a.list || ''));
  }
  const head = [];
  const row = [];
  for (const y of under(env, x)) {
    if (!/:(column|commandcolumn)$/i.test(y.n || '')) {
      continue;
    }
    const b = y.a;
    const inner = under(env, y);
    const facet = inner.find((z) => /^f:facet$/i.test(z.n || '') && z.a.name === 'header');
    const title = b.title ?? b.headerText ?? b.header;
    const key = b.titleKey && (st.cx.T(b.titleKey, env.q, y) || b.titleKey);
    head.push(
      el(
        'th',
        facet
          ? st.nodes(st, under(env, facet), env)
          : title
            ? st.split(st, title, env)
            : key
              ? [key]
              : b.property
                ? [b.property]
                : [],
      ),
    );
    const body = st.nodes(
      st,
      inner.filter((z) => !/^f:facet$/i.test(z.n || '')),
      e,
    );
    const path = [...(e.vars.get(a.id || a.uid || '#row') || []), ...(b.property || '').split('.')];
    const value = b.property ? st.split(st, `{${path.join('.')}}`, { ...env, vars: new Map() }) : [];
    const cls = b.class ?? b.styleClass;
    row.push(el('td', body.length ? body : value, cls ? { c: cls } : {}));
  }
  const cls = a.class ?? a.styleClass ?? (jsf ? '' : 'displaytag');
  return [
    el('table', [el('thead', [el('tr', head)]), el('tbody', [el('tr', row, { r: 1 })])], {
      ...(cls ? { c: cls } : {}),
      ...(a.border ? { a: { border: a.border } } : {}),
    }),
  ];
}
/** JSF の panelGrid。子の要素を、列数で折り返す。 */
function panelGrid({ st, x, a, env, el }) {
  const cols = Math.max(1, parseInt(a.columns, 10) || 1);
  const l = under(env, x)
    .filter((y) => y.n && !/^f:/i.test(y.n))
    .map((y) => el('td', st.nodes(st, [y], env)));
  const rows = [];
  for (let i = 0; i < l.length; i += cols) {
    rows.push(el('tr', l.slice(i, i + cols)));
  }
  return [el('table', [el('tbody', rows)], a.styleClass ? { c: a.styleClass } : {})];
}

// ---------- タブとフレーム

/** タブ。見出しの選択で、表示する内容を切り替える。 */
function tabs({ st, x, env, el }) {
  const l = under(env, x).filter((y) => /^(sx:div|p:tab)$/i.test(y.n || ''));
  if (!l.length) {
    return null;
  }
  const g = st.chains.length;
  const names = l.map((y, i) => pack(st.split(st, y.a.label ?? y.a.title ?? `タブ${i + 1}`, env)));
  st.chains.push({
    c: names.map((t, i) => `タブ「${typeof t === 'string' ? t : i + 1}」`),
    d: 0,
    f: st.fileNo(env.q.f.path),
    l: x.l,
  });
  return [
    el('div', [
      el(
        'div',
        names.map((t, i) => el('span', [t], { c: 'cc-tab', sw: [g, i] })),
        { c: 'cc-tabbar' },
      ),
      ...l.map((y, i) => el('div', st.nodes(st, under(env, y), env), { c: 'cc-tabpane', w: [[g, i]] })),
    ]),
  ];
}

/** frameset の、行または列の大きさの指定。 */
function sizes(v) {
  return (v || '').split(',').map((s) => {
    const t = s.trim();
    return /^\d+$/.test(t) ? `0 0 ${t}px` : /%$/.test(t) ? `1 1 ${t}` : `${parseInt(t, 10) || 1} 1 0`;
  });
}
function frames({ st, x, a, env, el }) {
  const l = under(env, x).filter((y) => /^(html:)?frame(set)?$/i.test(y.n || ''));
  const size = sizes(a.cols || a.rows);
  const k = l.flatMap((y, i) =>
    st
      .element(st, y, y.n.toLowerCase().replace(/^html:/, ''), env)
      .map((z) => ({ ...z, s: `flex: ${size[i] || '1 1 0'}; ${z.s || ''}` })),
  );
  return [el('div', k, { c: 'cc-frames', s: `flex-direction: ${a.cols ? 'row' : 'column'}` })];
}
/** フレームの中の画面。画面のファイルを特定できない場合は、URL を表示する。 */
function frame({ st, x, a, env, el }, n) {
  // 通信や履歴の管理だけに使用する、表示しないフレーム
  if (
    n === 'iframe' &&
    (/(^|;)\s*((width|height)\s*:\s*0(px|%)?|display\s*:\s*none)\s*(;|$)/i.test(a.style || '') || a.width === '0')
  ) {
    return [];
  }
  // html:frame は、移動先を href・page で指定する
  const src = a.src || a.href || a.page;
  const inc = src && st.cx.findPage(src, env.q.f.path);
  const q = inc && st.cx.P.get(inc);
  const css =
    n === 'iframe'
      ? [a.width, a.height].map((v, i) => v && `${i ? 'height' : 'width'}: ${/^\d+$/.test(v) ? v + 'px' : v}`)
      : [];
  const k = q ? st.include(st, x, { q, name: '', whole: true }, env) : [a.name || a.id || src || ''].filter(Boolean);
  return [
    el('div', k, {
      c: `cc-frame${q ? '' : ' cc-noframe'}`,
      ...(css.some(Boolean) ? { s: css.filter(Boolean).join('; ') } : {}),
    }),
  ];
}
