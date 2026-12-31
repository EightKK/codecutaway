// ライブラリーの部品の描画。部品の種類を名前から判定し、標準的な見た目の部品で表示する。
import { optionsOf } from './screen-data.js';
import { iconPath } from './screen-icons.js';

const kebab = (s) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
/** 部品の名前から、ライブラリーの接頭辞を除いた種類。 */
export const baseName = (n) => kebab(n).replace(/^(v|el|q|a|p|n|b|van|ion|u|ui|mat|base|app)-(?=\w)/, '');
const on = (v) => v !== undefined && v !== null && v !== false && v !== 'false';
const px = (v) => (/^\d+(\.\d+)?$/.test(String(v)) ? `${v}px` : String(v));

/** d：描画の処理（el・kids・parts・str・theme など）。 */
export function libElement(n, d) {
  const base = baseName(n.n);
  const pascal = n.n
    .split('-')
    .map((x) => x[0]?.toUpperCase() + x.slice(1))
    .join('');
  const a = { ...(d.defaults.global || {}), ...(d.defaults[pascal] || {}), ...(n.a || {}) };
  const [, draw] = TYPES.find(([re]) => re.test(base)) || [];
  const e = draw ? draw(n, a, d, base) : d.el('div', kebab(n.n), d.kids(n), d.slots(n));
  if (e?.style) {
    size(e, a);
  }
  return e;
}

function size(e, a) {
  for (const [k, p] of [
    ['width', 'width'],
    ['minWidth', 'minWidth'],
    ['maxWidth', 'maxWidth'],
    ['height', 'height'],
    ['minHeight', 'minHeight'],
    ['maxHeight', 'maxHeight'],
  ]) {
    if ((typeof a[k] === 'string' || typeof a[k] === 'number') && a[k] !== '') {
      e.style[p] = px(a[k]);
    }
  }
}
/** 色の指定を、変数として要素に設定する。 */
function tint(e, c, d) {
  if (typeof c === 'string' && d.theme.has(c)) {
    e.style.setProperty('--cv', `var(--v-theme-${c})`);
    e.style.setProperty('--co', `var(--v-theme-on-${c}, var(--v-theme-on-surface))`);
  } else if (typeof c === 'string' && /^#[\da-f]{6}$/i.test(c)) {
    const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    e.style.setProperty('--cv', v.join(' '));
    // 文字の色は、背景の明るさから決める
    e.style.setProperty('--co', v[0] * 299 + v[1] * 587 + v[2] * 114 > 150000 ? '31 38 46' : '255 255 255');
  }
  return e;
}
const icon = (name, d, o = {}) => {
  const i = d.el('i', `v-icon${/menu-down|caret|drop-down/.test(name) ? ' v-icon--fill' : ''}`);
  const s = d.svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  s.append(d.svg('path', { d: iconPath(String(name || '')) }));
  i.append(s);
  if (o.size && !/^(default|small|large|x-small|x-large)$/.test(o.size)) {
    i.style.fontSize = px(o.size);
  } else if (o.size) {
    i.style.fontSize = { 'x-small': '16px', small: '20px', large: '32px', 'x-large': '40px' }[o.size] || '';
  }
  if (o.color && d.theme.has(o.color)) {
    i.style.color = `rgb(var(--v-theme-${o.color}))`;
  }
  return i;
};

function button(n, a, d, base) {
  const tab = base === 'tab';
  const v =
    a.variant ||
    (tab ? 'text' : on(a.text) && a.text === true ? 'text' : on(a.plain) || on(a.flat) ? 'text' : 'elevated');
  const ic = a.icon ?? undefined;
  const isIcon = ic !== undefined && ic !== false;
  const e = d.el(
    'button',
    [
      'v-btn',
      tab ? 'v-tab' : '',
      `v-btn--variant-${v}`,
      `v-btn--size-${a.size || 'default'}`,
      `v-btn--density-${a.density || 'default'}`,
      isIcon ? 'v-btn--icon' : '',
      on(a.block) ? 'v-btn--block' : '',
      on(a.disabled) && !a.disabled?.x ? 'v-btn--disabled' : '',
      on(a.stacked) ? 'v-btn--stacked' : '',
    ].join(' '),
  );
  e.type = 'button';
  // 接頭辞が v- 以外のライブラリーでは、type（primary など）が色を表す
  tint(e, a.color || (typeof a.type === 'string' && d.theme.has(a.type) ? a.type : a.severity), d);
  if (a.prependIcon) {
    const p = d.el('span', 'v-btn__prepend');
    p.append(icon(a.prependIcon, d));
    e.append(p);
  }
  const c = d.el('span', 'v-btn__content', d.kids(n));
  if (isIcon && typeof ic === 'string' && ic) {
    c.append(icon(ic, d));
  }
  if (!c.childNodes.length) {
    c.append(...d.parts((typeof a.text === 'boolean' ? undefined : a.text) ?? a.label ?? (tab ? a.title : undefined)));
  }
  e.append(c);
  if (a.appendIcon) {
    const p = d.el('span', 'v-btn__append');
    p.append(icon(a.appendIcon, d));
    e.append(p);
  }
  return e;
}

/** 選択した値の表示。選択肢と一致しない場合は、値の取得元の名称を表示する。 */
function chosen(n, a, d) {
  const v = a.modelValue ?? a.value;
  if (v === undefined || v === null || v === '') {
    return [];
  }
  const l = optionsOf(d.sc, { a, k: n.k });
  const one = (x) => {
    const o = typeof x !== 'object' ? l.find((y) => y.v === x) : null;
    return d.parts(o ? o.t : x);
  };
  return Array.isArray(v) ? v.flatMap((x, i) => (i ? ['、', ...one(x)] : one(x))) : one(v);
}

function field(n, a, d, base) {
  const area = /text-?area|editor/.test(base);
  const pick = /select|autocomplete|combobox|dropdown|cascader|picker|date|calendar/.test(base);
  const v = a.variant || 'filled';
  const root = d.el(
    'div',
    `v-input v-input--density-${a.density || 'default'} ${area ? 'v-textarea' : 'v-text-field'}${pick ? ' v-select' : ''}`,
  );
  const f = d.el(
    'div',
    `v-field v-field--variant-${v}${a.label ? ' v-field--labeled' : ''}${on(a.disabled) && !a.disabled?.x ? ' v-field--disabled' : ''}`,
  );
  if (a.prependInnerIcon || n.sl?.['prepend-inner']) {
    const p = d.el('div', 'v-field__prepend-inner', d.nodes(n.sl?.['prepend-inner']));
    if (a.prependInnerIcon) {
      p.append(icon(a.prependInnerIcon, d));
    }
    f.append(p);
  }
  const w = d.el('div', 'v-field__field');
  if (a.label) {
    const l = d.el('label', 'v-label v-field-label');
    l.append(...d.parts(a.label));
    w.append(l);
  }
  const box = d.el('div', 'v-field__input');
  const val = chosen(n, a, d);
  if (val.length) {
    // 値の取得元を選択できるように、入力欄ではなく文字として表示する
    const s = d.el('span', 'cc-value');
    s.append(...val);
    box.append(s);
    if (area) {
      box.style.minHeight = `${(+a.rows || 3) * 24 + 16}px`;
      box.style.alignItems = 'flex-start';
    }
  } else {
    const i = d.el(area ? 'textarea' : 'input', '');
    i.readOnly = true;
    if (area) {
      i.rows = +a.rows || 3;
    }
    // 未入力の場合は、項目名を枠の中に表示する（入力例は、選択するまで表示されない）
    if (a.label && !on(a.persistentPlaceholder) && !/^(date|time|datetime-local|month|week|file|color)$/.test(a.type)) {
      f.classList.add('v-field--empty');
    } else {
      i.placeholder = d.str(a.placeholder);
    }
    box.append(i);
  }
  w.append(box);
  f.append(w);
  const ap = d.el('div', 'v-field__append-inner', d.nodes(n.sl?.['append-inner']));
  if (a.suffix) {
    ap.append(...d.parts(a.suffix));
  }
  if (a.appendInnerIcon) {
    ap.append(icon(a.appendInnerIcon, d));
  } else if (pick) {
    ap.append(icon(/date|calendar/.test(base) ? 'calendar' : 'menu-down', d));
  }
  if (ap.childNodes.length) {
    f.append(ap);
  }
  f.append(d.el('div', 'v-field__outline'));
  const c = d.el('div', 'v-input__control');
  c.append(f);
  root.append(c);
  if (a.hint && on(a.persistentHint)) {
    const h = d.el('div', 'v-input__details');
    h.append(...d.parts(a.hint));
    root.append(h);
  }
  return root;
}

function check(n, a, d, base) {
  const radio = /radio/.test(base);
  const sw = /switch|toggle/.test(base);
  const isOn = a.modelValue === true || on(a.checked) || (radio && a.$on);
  const e = d.el('div', `v-selection-control v-${base}`);
  e.append(icon(radio ? (isOn ? 'radiobox-marked' : 'radiobox') : isOn ? 'checkbox-marked' : 'checkbox-blank', d));
  if (sw) {
    e.firstChild.style.borderRadius = '999px';
  }
  const l = d.el('label', 'v-label', d.kids(n));
  l.append(...d.parts(a.label), ...d.nodes(n.sl?.label));
  e.append(l);
  return e;
}

function table(n, a, d, base) {
  const e = d.el(
    'div',
    `v-table v-table--density-${a.density || 'default'}${/data/.test(base) ? ' v-data-table' : ''}`,
  );
  const w = d.el('div', 'v-table__wrapper');
  const t = d.el('table', '');
  const cols = n.tb ? null : columnsIn(n.k);
  if (n.tb || cols?.length) {
    const tr = d.el('tr', '');
    const r = d.el('tr', 'v-data-table__tr');
    const each = (h, c, al, width) => {
      const th = d.el('th', 'v-data-table__td v-data-table__th');
      const td = d.el('td', 'v-data-table__td');
      th.append(...h);
      td.append(...d.nodes(c));
      if (al) {
        th.style.textAlign = td.style.textAlign = al;
      }
      if (width !== undefined) {
        th.style.width = px(width);
      }
      tr.append(th);
      r.append(td);
    };
    if (n.tb) {
      n.tb.h.forEach((h, i) => each(d.nodes(h.t), n.tb.r[i], h.al, h.w));
    } else {
      cols.forEach((c) => each(d.parts(c.a?.label ?? c.a?.header ?? c.a?.title), c.cell, c.a?.align, c.a?.width));
    }
    const hd = d.el('thead', '');
    const bd = d.el('tbody', '');
    hd.append(tr);
    bd.append(r);
    t.append(hd, bd);
  } else {
    t.append(...d.kids(n));
  }
  w.append(t);
  e.append(...d.nodes(n.sl?.top), w, ...d.nodes(n.sl?.bottom));
  return e;
}
/** 列を子の部品で指定する表の、列の一覧。 */
const columnsIn = (l) => (l || []).flatMap((c) => (c?.cell ? [c] : c?.n === 'template' ? columnsIn(c.k) : []));

const box =
  (cls, tag = 'div') =>
  (n, a, d) =>
    d.el(tag, cls, d.kids(n), d.slots(n));

function card(n, a, d) {
  const e = tint(d.el('div', `v-card v-card--variant-${a.variant || 'elevated'}`), a.color, d);
  const t = a.title ?? a.header;
  const hd = [...d.nodes(n.sl?.title || n.sl?.header)];
  if (t !== undefined || hd.length) {
    const x = d.el('div', 'v-card-title');
    x.append(...d.parts(t), ...hd);
    e.append(x);
  }
  if (a.subtitle) {
    const x = d.el('div', 'v-card-subtitle');
    x.append(...d.parts(a.subtitle));
    e.append(x);
  }
  if (typeof a.text === 'string' || a.text?.x) {
    const x = d.el('div', 'v-card-text');
    x.append(...d.parts(a.text));
    e.append(x);
  }
  e.append(...d.kids(n), ...d.nodes(n.sl?.actions || n.sl?.footer));
  return e;
}

function alert(n, a, d) {
  const e = d.el('div', `v-alert v-alert--variant-${a.variant || 'flat'} v-alert--density-${a.density || 'default'}`);
  tint(e, a.color || a.type || a.severity, d);
  if (a.icon !== false && (a.type || a.icon)) {
    e.append(icon(a.icon || { error: 'alert-circle', warning: 'alert', success: 'check-circle' }[a.type] || 'info', d));
  }
  const c = d.el('div', 'v-alert__content');
  if (a.title) {
    const t = d.el('div', 'v-alert-title');
    t.append(...d.parts(a.title));
    c.append(t);
  }
  c.append(...d.parts(a.text ?? a.description ?? a.message), ...d.kids(n));
  e.append(c, ...d.nodes(n.sl?.append));
  return e;
}

/** 選択時に開く部品。普段の表示では、開くための部品だけを表示する。 */
function overlay(n, a, d, base) {
  const act = d.nodes(n.sl?.activator || n.sl?.reference || n.sl?.trigger);
  const modal = /dialog|modal|drawer|sheet|snackbar|toast/.test(base);
  if (!d.isOpen(n, a) || (!n.k && !n.sl)) {
    return d.group(act);
  }
  const e = d.el('div', modal ? 'v-overlay v-dialog' : 'v-overlay v-menu');
  const c = d.el('div', 'v-overlay__content', d.kids(n), d.nodes(n.sl?.footer));
  c.style.maxWidth = px(a.maxWidth || a.width || (modal ? 560 : 320));
  if ((a.title || n.sl?.header) && modal) {
    const t = d.el('div', 'v-card-title');
    t.append(...d.parts(a.title ?? a.header), ...d.nodes(n.sl?.header));
    c.prepend(t);
    c.style.background = 'rgb(var(--v-theme-surface))';
  }
  e.append(c);
  return d.group([...act, e]);
}

/** 画面の側面のメニュー。一時的に開くものは、ダイアログと同じように扱う。 */
function drawer(n, a, d) {
  const right = /^(right|end)$/.test(a.location) || on(a.right);
  if ((on(a.temporary) || (right && a.modelValue === false)) && !d.isOpen(n, a)) {
    return d.group([]);
  }
  const e = d.el('div', `v-navigation-drawer${right ? ' v-navigation-drawer--right' : ''}`, d.nodes(n.sl?.prepend));
  e.append(...d.kids(n), ...d.nodes(n.sl?.append));
  return tint(e, a.color, d);
}
/** 画面全体。側面のメニューと本文を横に並べる。メニューより前にある上部のバーは、全体の幅で表示する。 */
function application(n, a, d) {
  const e = d.el('div', 'v-application');
  const l = [...d.kids(n), ...d.slots(n)];
  const side = (x) => x.classList?.contains('v-navigation-drawer');
  const right = (x) => x.classList.contains('v-navigation-drawer--right');
  const first = l.findIndex(side);
  if (first < 0) {
    e.append(...l);
    return e;
  }
  const isBar = (x) => /(^|\s)v-(app-bar|toolbar|system-bar)(\s|$)/.test(x.className || '');
  const top = l.slice(0, first).filter(isBar);
  const rest = l.filter((x) => !side(x) && !top.includes(x));
  const body = d.el('div', 'cc-app-body');
  const main = d.el('div', 'cc-app-main', rest);
  const sides = l.filter(side);
  body.append(...sides.filter((x) => !right(x)), main, ...sides.filter(right));
  e.append(...top, body);
  return e;
}

function listItem(n, a, d) {
  const e = d.el('div', 'v-list-item');
  if (a.prependIcon) {
    e.append(icon(a.prependIcon, d));
  }
  const c = d.el('div', 'v-list-item__content');
  for (const [k, cls] of [
    ['title', 'v-list-item-title'],
    ['subtitle', 'v-list-item-subtitle'],
  ]) {
    if (a[k] !== undefined) {
      const x = d.el('div', cls);
      x.append(...d.parts(a[k]));
      c.append(x);
    }
  }
  c.append(...d.kids(n));
  e.append(...d.nodes(n.sl?.prepend), c, ...d.nodes(n.sl?.append));
  return e;
}

function column(n, a, d) {
  const e = d.el('div', 'v-col', d.kids(n));
  // 24分割の指定（span）と、12分割の指定（cols・md など）
  const s = a.span !== undefined ? a.span / 24 : (a.lg ?? a.md ?? a.sm ?? a.cols) / 12;
  if (a.cols === 'auto') {
    e.style.flex = '0 0 auto';
  } else if (s > 0 && s <= 1) {
    e.style.flex = `0 0 ${s * 100}%`;
    e.style.maxWidth = `${s * 100}%`;
  }
  return e;
}

function tabs(n, a, d) {
  const e = d.el('div', `v-tabs v-tabs--density-${a.density || 'default'}`, d.kids(n));
  const v = a.modelValue;
  const l = [...e.querySelectorAll('.v-tab')];
  const sel =
    l.find((t) => d.isTab(t.__cc)) || l.find((t) => t.__cc?.a?.value !== undefined && t.__cc.a.value === v) || l[0];
  sel?.classList.add('v-tab--selected');
  if (sel && a.color) {
    tint(sel, a.color, d);
  }
  return e;
}

/** 見出しと入力欄を並べる部品（フォームの項目）。 */
function formItem(n, a, d) {
  const e = d.el('div', 'v-form-item');
  if (a.label) {
    const l = d.el('label', 'v-label');
    l.append(...d.parts(a.label));
    e.append(l);
  }
  e.append(...d.kids(n));
  return e;
}

const NONE = (n, a, d) => d.group([]);
/** 種類の判定と描画。先に一致したものを使用する。 */
const TYPES = [
  [/^(nuxt-link|router-link|link)$/, (n, a, d) => d.el('a', 'cc-a', d.kids(n))],
  [/^(btn|button|fab|tab|icon-button|split-button)$/, button],
  [/^(tabs|tab-list)$/, tabs],
  [/^icon$/, (n, a, d) => icon(typeof a.icon === 'string' ? a.icon : d.text(n.k) || a.name || '', d, a)],
  [/^(radio-group|checkbox-group|chip-group|item-group)$/, group],
  [/^(checkbox|check-box|checkbox-btn|switch|input-switch|toggle-switch|toggle|radio|radio-button)$/, check],
  [/^(btn-toggle|button-group|btn-group)$/, box('v-btn-toggle')],
  [
    /^(text-field|input|input-text|text-?area|select|autocomplete|auto-complete|combobox|dropdown|multi-?select|cascader|tree-select|number-input|input-number|file-input|file-upload|date-input|date-picker|date-time-picker|time-picker|calendar|password|input-password|input-mask|otp-input|search|editor|mask-input|field)$/,
    field,
  ],
  [/(^|-)(table|datatable|data-grid|grid-table)(-server|-virtual)?$/, table],
  [/^(table-column|column)$/, NONE],
  [/^(card|panel)$/, card],
  [/^alert$|^(message|banner)$/, alert],
  [/^(dialog|modal|menu|snackbar|toast|bottom-sheet|popover|popconfirm|overlay|drawer|popup)$/, overlay],
  [/^tooltip$/, (n, a, d) => d.group([...d.nodes(n.sl?.activator || n.k)])],
  [/^list-item$/, listItem],
  [/^col$/, column],
  [
    /^row$/,
    (n, a, d) =>
      d.el(
        'div',
        `v-row${on(a.dense) ? ' v-row--dense' : ''}${on(a.noGutters) ? ' v-row--no-gutters' : ''}`,
        d.kids(n),
      ),
  ],
  [/^container$/, (n, a, d) => d.el('div', `v-container${on(a.fluid) ? ' v-container--fluid' : ''}`, d.kids(n))],
  [/^chip$|^tag$|^badge$/, chip],
  [/^divider$/, (n, a, d) => d.el('hr', `v-divider${on(a.vertical) ? ' v-divider--vertical' : ''}`)],
  [/^(progress-linear|progress-bar|progress)$/, bar],
  [
    /^(progress-circular|progress-spinner|spinner)$/,
    (n, a, d) => tint(d.el('span', 'v-progress-circular'), a.color, d),
  ],
  [/^skeleton/, NONE],
  [/^form-item$|^form-group$|^form-field$/, formItem],
  [/^app$|^layout$/, application],
  [/^navigation-drawer$/, drawer],
  [
    /^(app-bar|toolbar|header|footer|system-bar)$/,
    (n, a, d, b) => tint(d.el('div', `v-${b}`, d.kids(n), d.slots(n)), a.color, d),
  ],
  [/^app-bar-nav-icon$/, (n, a, d) => button({ ...n, k: [] }, { variant: 'text', icon: 'mdi-menu', ...a }, d, 'btn')],
  [/^img$|^image$/, (n, a, d) => d.image(a.alt)],
  [/^expansion-panel$|^accordion-tab$|^collapse-item$/, panel],
  [/^pagination$|^paginator$/, pages],
];

function group(n, a, d, base) {
  const e = d.el(
    'div',
    `v-selection-control-group${on(a.inline) || on(a.row) ? ' v-selection-control-group--inline' : ''} v-${base}`,
  );
  if (a.label) {
    const l = d.el('label', 'v-label');
    l.append(...d.parts(a.label));
    e.append(l);
  }
  e.append(...d.kids(n));
  return e;
}
function chip(n, a, d) {
  const e = d.el(
    'span',
    `v-chip v-chip--variant-${a.variant || 'tonal'} v-chip--size-${a.size || 'default'}${on(a.label) ? ' v-chip--label' : ''}`,
  );
  if (a.prependIcon) {
    e.append(icon(a.prependIcon, d, { size: 14 }));
  }
  e.append(...d.parts(a.text ?? (typeof a.value === 'object' ? a.value : undefined)), ...d.kids(n));
  return tint(e, a.color || a.type || a.severity, d);
}
const bar = (n, a, d) => (a.active === false ? d.group([]) : tint(d.el('div', 'v-progress-linear'), a.color, d));
function panel(n, a, d) {
  const e = d.el('div', 'v-expansion-panel');
  if (a.title ?? a.header) {
    const t = d.el('div', 'v-expansion-panel-title');
    t.append(...d.parts(a.title ?? a.header));
    e.append(t);
  }
  e.append(...d.kids(n), ...d.slots(n));
  return e;
}
function pages(n, a, d) {
  const e = d.el('div', 'v-pagination');
  for (const t of ['‹', '1', '2', '3', '›']) {
    const b = d.el('button', 'v-btn v-btn--variant-text v-btn--size-small');
    b.append(t);
    e.append(b);
  }
  return e;
}
