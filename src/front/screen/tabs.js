// タブの切り替え。タブを選択した場合に、条件によって変わる表示がどう変わるかを求める。
import ts from 'typescript';
import { Ref, plain } from './values.js';

/** 選択した値を保持する部品と、選択するための部品、選択した場合に表示する部品。 */
export const TABS =
  /(^|-)(tabs|tab-list|tab-bar|tab-view|btn-toggle|button-toggle|button-group|segmented|stepper|bottom-navigation)$/;
const HEAD = /(^|-)(tab|btn|button|toggle-button|stepper-item|step)$/;
export const PANES = /(^|-)(window|tabs-window|tabs-items|tab-panels|stepper-window|stepper-items)$/;
const PANE = /(^|-)(window-item|tabs-window-item|stepper-window-item|tab-item|tab-panel|tab-pane|stepper-panel)$/;
/** 選択した値を指定する属性。 */
export const MODEL = /^(modelValue|value|activeKey|activeIndex|selectedIndex|active)$/;
/** 選択する値の数の上限。 */
const MAX = 30;

/** 変数を使用しない部品（<Tabs value="0"> など）の、選択した値。 */
export function fixedSlot(x, v) {
  const s = { v };
  return {
    id: s,
    key: '',
    get: () => {
      x.hit++;
      return s.v;
    },
    set: (w) => {
      const old = s.v;
      s.v = w;
      return () => (s.v = old);
    },
  };
}

const literal = (v) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
const same = (a, b) => a === b || (literal(a) && literal(b) && String(a) === String(b));
/** 選択する部品の値。指定がない場合は、並び順の番号とする。 */
function valueOf(n, i) {
  const a = n.a || {};
  const v = [a.value, a.name, a.eventKey, a.key, a.itemKey].find((x) => x !== undefined && x !== null);
  return v === undefined ? i : literal(v) ? v : undefined;
}

/** 要素の中の、選択するための部品。ほかのタブの部品の中は対象にしない。 */
function headsIn(l, kebab, out = []) {
  for (const n of l || []) {
    if (!n?.n) {
      continue;
    }
    const k = n.lib ? kebab(n.n) : '';
    if (HEAD.test(k)) {
      out.push(n);
    } else if (!TABS.test(k) && !PANES.test(k)) {
      headsIn(n.k, kebab, out);
      Object.values(n.sl || {}).forEach((s) => headsIn(s, kebab, out));
    }
  }
  return out;
}

/** タブの部品を登録する。中身も含む部品（el-tabs など）は、見出しと中身に分ける。 */
export function putTabs(x, o, k, slot, kebab) {
  const panes = (o.k || []).filter((n) => n?.lib && PANE.test(kebab(n.n)));
  if (panes.length) {
    const strip = !PANES.test(k);
    const vals = putPanes(x, o, slot, kebab);
    if (strip) {
      const heads = panes.map((p, i) => ({
        n: 'v-tab',
        lib: 1,
        l: p.l,
        f: p.f,
        k: p.sl?.label || p.sl?.header || p.sl?.tab || p.sl?.title || labelOf(p.a || {}, vals[i]),
        tg: [],
      }));
      for (const p of panes) {
        ['label', 'header', 'tab', 'title'].forEach((s) => delete p.sl?.[s]);
      }
      heads.forEach((n, i) => join(x, slot, n, vals[i], 1));
      o.k = [{ n: 'v-tabs', lib: 1, l: o.l, f: o.f, z: o.z, k: heads }, ...o.k];
      plainBox(o);
    }
    return;
  }
  if (PANES.test(k)) {
    return;
  }
  headsIn([...(o.k || []), ...Object.values(o.sl || {}).flat()], kebab).forEach((n, i) => {
    const v = valueOf(n, i);
    if (v !== undefined && !n.tg) {
      n.tg = [];
      join(x, slot, n, v, /tab|step/.test(k));
    }
  });
  // 見出しの一覧と中身を、別の部品として含む場合は、枠だけを表示する
  if ((o.k || []).some((n) => n?.lib && (TABS.test(kebab(n.n)) || PANES.test(kebab(n.n))))) {
    plainBox(o);
  }
}
const labelOf = (a, v) => {
  const t = a.label ?? a.header ?? a.tab ?? a.title ?? v;
  return [...(t?.x || (literal(t) ? [String(t)] : []))];
};
function plainBox(o) {
  o.n = 'div';
  delete o.lib;
  delete o.a;
}

/** タブの中身を、選択した値によって変わる表示として登録する。値の一覧を返す。 */
function putPanes(x, o, slot, kebab) {
  const vals = [];
  const id = x.chains.length;
  const g = { c: [], d: -1, f: o.f, l: o.l, x: 't', t: [] };
  x.chains.push(g);
  o.k = o.k.map((n) => {
    if (!n?.lib || !PANE.test(kebab(n.n))) {
      return n;
    }
    const i = vals.length;
    const v = valueOf(n, i) ?? i;
    vals.push(v);
    g.c.push(`タブ：${v}`);
    g.t.push(() => same(plain(slot.get()), v));
    return { ...n, w: [...(n.w || []), [id, i]] };
  });
  g.d = Math.max(
    g.t.findIndex((t) => t()),
    0,
  );
  return vals;
}

/** 選択するための要素を、切り替える変数ごとにまとめる。first は、値が決まらない場合に先頭を選択するか。 */
export function join(x, slot, node, v, first) {
  let g = x.groups.find((q) => q.slot.id === slot.id && q.slot.key === slot.key);
  if (!g) {
    x.groups.push((g = { slot, v: [], of: [], first: 0 }));
  }
  let i = g.v.findIndex((q) => same(q, v));
  if (i < 0) {
    if (g.v.length >= MAX) {
      return;
    }
    i = g.v.push(v) - 1;
  }
  g.first ||= first;
  g.of.push([node, i]);
}

/** tab = '...' のように、変数に固定の値を設定する操作。{ to, v } を返す。該当しない場合は null。 */
export function setterOf(fn, ev) {
  let e = fn?.body?.statements?.length === 1 ? fn.body.statements[0].expression : null;
  while (e && (ts.isParenthesizedExpression(e) || ts.isArrowFunction(e))) {
    e = ts.isArrowFunction(e) ? e.body : e.expression;
  }
  if (e && ts.isBlock(e)) {
    e = e.statements.length === 1 ? e.statements[0].expression : null;
  }
  if (!e || !ts.isBinaryExpression(e) || e.operatorToken.kind !== ts.SyntaxKind.EqualsToken) {
    return null;
  }
  const r = ev(e.right);
  const v = r instanceof Ref ? r.get() : r;
  return (typeof v === 'string' && v) || typeof v === 'number' ? { to: e.left, v } : null;
}

/**
 * タブごとの表示を求める。要素の tg にはタブの番号と値の番号を設定し、画面の情報の t に、
 * 値の一覧 v、最初に選択する番号 d、選択したときに切り替える分岐 s を設定する。
 */
export function tabStates(x) {
  const over = x.over;
  const out = [];
  /** 指定した条件で、最初に成立する分岐の番号。 */
  const state = (l) => {
    x.alt = new Map();
    try {
      return new Map(
        l.map((j) => {
          const h = x.hit;
          return [j, { i: x.chains[j].t.findIndex((t) => t()), on: x.hit > h }];
        }),
      );
    } finally {
      x.alt = null;
    }
  };
  const at0 = x.chains.map((g, j) => j);
  let base = null;
  for (const g of x.groups) {
    x.steps = 0;
    const cur = plain(g.slot.get());
    base ||= state(at0);
    // 2つ目の値からは、変数を参照している条件だけを求め直す
    let l = at0;
    const r = g.v.map((v) => {
      const undo = g.slot.set(v);
      try {
        const q = state(l);
        l = g.slot.all ? l : l.filter((j) => q.get(j).on);
        return q;
      } finally {
        undo();
      }
    });
    if (x.over && !over) {
      // 式の評価の回数が上限を超えた場合は、残りのタブの切り替えを省略する
      break;
    }
    const at = g.v.findIndex((v) => same(v, cur));
    const diff = (q, j) => q.has(j) && q.get(j).i !== base.get(j).i;
    const vary = at0.filter((j) => r.some((q) => diff(q, j)));
    if (!vary.length && !g.first) {
      continue;
    }
    const s = r.map((q) => vary.map((j) => [j, diff(q, j) ? q.get(j).i : x.chains[j].d]));
    if (at < 0 && g.first) {
      s[0].forEach(([j, i]) => (x.chains[j].d = i));
    }
    const no = out.push({ v: g.v, d: at < 0 ? (g.first ? 0 : -1) : at, s }) - 1;
    for (const [n, i] of g.of) {
      n.tg.push(no, i);
    }
  }
  x.over = over;
  // 表示が変わらない要素は、選択の対象にしない
  for (const [n] of x.groups.flatMap((g) => g.of)) {
    if (!n.tg.length) {
      delete n.tg;
    }
  }
  return out;
}
