// 画面の項目の一覧。入力欄の登録先と、表示する値の取得元を求める。
import { routeFinder } from '../common/route.js';
import { both, jp } from './kinds.js';
import { G, closure } from './model.js';
import { opsOf, updatesOf, valuesOf } from './updates.js';

/** 応答の内容を包む項目の名前。API の応答には含まれないことがある。 */
const WRAP = /^(data|value|body|result|payload|response|_data)$/;
const snake = (s) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/-/g, '_')
    .toLowerCase();

/** 画面の再現の情報。該当する画面でない場合は null。 */
export const screenOf = (id) => {
  const s = G.r.screens?.list[id];
  if (s) {
    s.id = id;
  }
  return s || null;
};

/** 分岐を切り替える単位。同じ箇所の条件は、まとめて切り替える。 */
export const chainKey = (c) => `${c.f}:${c.l}${c.x === undefined ? '' : `:${c.x}`}`;
const stateOf = (sc, g, state) => state.get(chainKey(sc.w[g])) ?? sc.w[g].d;
/** 要素を表示するか。条件の3つ目の値が 1 の場合は、その分岐以外で表示する。 */
export const shown = (sc, n, state) => (n.w || []).every(([g, i, not]) => (stateOf(sc, g, state) === i) === !not);
/** タブやメニューを選択したときの、分岐の切り替え。開いているメニューなどを選択した場合は閉じる。 */
export function toggle(sc, [g, i], state) {
  const c = sc.w[g];
  const v = stateOf(sc, g, state) === i && c.c.length === 1 ? -1 : i;
  if (v === c.d) {
    state.delete(chainKey(c));
  } else {
    state.set(chainKey(c), v);
  }
}
/** タブを選択する。st.tab は、タブの組ごとの選択した番号。 */
export function selectTab(sc, [g, i], st) {
  st.tab.set(g, i);
  for (const [j, b] of sc.t[g].s[i]) {
    const c = sc.w[j];
    if (b === c.d) {
      st.state.delete(chainKey(c));
    } else {
      st.state.set(chainKey(c), b);
    }
  }
}
/** 要素の表示の条件の一覧。 */
export const condTexts = (sc, w) => (w || []).filter(([, , not]) => !not).map(([g, i]) => sc.w[g].c[i]);

/** API が参照するテーブルのカラムのうち、項目と名前が一致するもの。4つ以上ある場合は、特定できないとみなす。 */
function named(api, name) {
  const nm = snake(name);
  const c = opsOf(api)
    .filter((o) => o.op.includes('R'))
    .map((o) => `${G.N.get(o.t).n}.${nm}`)
    .filter((x) => G.N.has(`k:${x}`));
  return c.length < 4 ? c : [];
}
/** 応答の項目の取得元のカラム。{ cols, txt, guess } を返す。 */
export function responseOf(api, path) {
  G.rsp ??= new Map();
  const key = `${api}\n${path.join('.')}`;
  if (G.rsp.has(key)) {
    return G.rsp.get(key);
  }
  const V = valuesOf();
  const count = path.at(-1) === 'length';
  const p0 = path.filter((x) => !/^\d+$/.test(x) && x !== 'length');
  const tries = [];
  for (let i = 0; ; i++) {
    tries.unshift(p0.slice(i));
    if (!WRAP.test(p0[i] || '')) {
      break;
    }
  }
  let r = { cols: [], txt: '' };
  if (G.N.get(api)?.m === 'DS') {
    // SmartGWT の DataSource は、項目の名前がカラムの名前を表す
    r.cols = named(api, p0.at(-1) || '');
    G.rsp.set(key, r);
    return r;
  }
  for (const p of tries) {
    if (!p.length || !V) {
      continue;
    }
    const e = V.response(api, p);
    if (!e || e.k === '?') {
      continue;
    }
    const src = V.srcs(e);
    const cols = [...new Set(src.map((x) => x.col).filter((c) => c && G.N.has(`k:${c}`)))];
    const txt = V.tx(e);
    if (cols.length > 6 || (!cols.length && !txt)) {
      continue;
    }
    r = { cols, txt: cols.length === 1 ? '' : txt };
    break;
  }
  if (!r.cols.length && !r.txt && p0.length) {
    // 値を追跡できない場合は、API が参照するテーブルのカラムのうち、名前が一致するものを推定として表示する
    const c = named(api, p0.at(-1));
    if (c.length) {
      r = { cols: c, txt: '', guess: 1 };
    }
  }
  if (count) {
    r = { ...r, txt: '件数', cols: [] };
  }
  G.rsp.set(key, r);
  return r;
}

/** 取得元の説明。t は画面に表示する短い名称。 */
export function originInfo(sc, i) {
  sc.oi ??= [];
  if (sc.oi[i]) {
    return sc.oi[i];
  }
  const o = sc.o[i];
  const last = o.p.filter((x) => !/^(\d+|length)$/.test(x)).at(-1) || '';
  let r;
  if (o.k === 'resp') {
    const l = (o.a || []).map((a) => [a, responseOf(a, o.p)]);
    const hit = l.find(([, x]) => x.cols.length) || l.find(([, x]) => x.txt) || l[0];
    const x = hit?.[1] || { cols: [], txt: '' };
    // 複数のカラムから作る値では、項目と名前が一致するカラムだけを、名称に使用する
    const same = x.cols.find((y) => y.toLowerCase().endsWith('.' + snake(last)));
    const c = G.N.get(`k:${x.cols.length === 1 ? x.cols[0] : same}`);
    const name = /件数$/.test(x.txt) ? '件数' : c ? jp(c) : '';
    r = { k: 'resp', api: hit?.[0] || null, u: `${o.m || 'GET'} ${o.u}`, p: o.p, ...x, t: name || label(last) || '値' };
  } else if (o.k === 'model') {
    // サーバーから渡される値は、画面を表示する API が参照するテーブルのカラムのうち、名前が一致するものを推定として表示する
    const by = G.inn.get(sc.id).filter((e) => e.k === 'nav' && G.N.get(e.s).f !== G.N.get(sc.id).f);
    const l = by.map((e) => {
      const api = [...closure([e.s], -1, true, (x) => G.N.get(x).k === 'api').keys()].find(
        (x) => G.N.get(x).k === 'api',
      );
      return [api || e.s, named(e.s, last)];
    });
    const hit = l.find(([, c]) => c.length) || l[0];
    const c = hit?.[1] || [];
    const name = c.length === 1 ? jp(G.N.get(`k:${c[0]}`)) : '';
    r = {
      k: 'model',
      api: hit?.[0] || null,
      u: o.t,
      p: o.p,
      cols: c,
      txt: '',
      guess: 1,
      t: o.p.at(-1) === 'length' ? '件数' : name || label(last) || o.t,
    };
  } else {
    r = {
      k: o.k,
      cols: [],
      txt: '',
      p: o.p,
      t:
        o.k === 'now'
          ? '現在日時'
          : last || (/^[\w$ぁ-んァ-ヶ一-龠]+$/.test(o.t || '') ? o.t : /Date|Time/.test(o.t || '') ? '日時' : '値'),
      src: o.t,
    };
  }
  // 画面には、末尾の括弧の中の補足を除いた名称を表示する
  r.t = r.t.replace(/(.)（[^）]*）?$/, '$1');
  return (sc.oi[i] = r);
}
/** 名前が一致するカラムの論理名。テーブルによって異なる場合は使用しない。 */
function label(name) {
  if (!name) {
    return '';
  }
  G.cnm ??= (() => {
    const m = new Map();
    for (const c of G.cols) {
      if (!c.unk && jp(c)) {
        (m.get(c.cn.toLowerCase()) || m.set(c.cn.toLowerCase(), new Set()).get(c.cn.toLowerCase())).add(jp(c));
      }
    }
    return m;
  })();
  const s = G.cnm.get(snake(name));
  return s?.size === 1 ? [...s][0] : name;
}

/** 年・月・日のように、1つの値を分けて組み立てた部分は、1つの値として表示する。 */
export function tidy(l) {
  const out = [];
  for (const x of l) {
    const [p, q] = [out.at(-2), out.at(-1)];
    const same = (y) => !!y?.o?.length && !!x?.o && !x.n && y.o[0] === x.o[0];
    if (same(p) && typeof q === 'string' && /^[-./:,]$/.test(q)) {
      out.pop();
    } else if (!same(q)) {
      out.push(x);
    }
  }
  return out;
}

/** 値（固定の文字列と取得元）を、文字列にする。 */
export function textOf(sc, v) {
  if (v === null || v === undefined || v === true || v === false) {
    return '';
  }
  if (v.x) {
    return tidy(v.x)
      .map((p) => textOf(sc, p))
      .join('');
  }
  if (v.o) {
    return v.t ?? (v.o.length ? originInfo(sc, v.o[0]).t : '値');
  }
  return Array.isArray(v) || typeof v === 'object' ? '' : String(v);
}
/** 値に含まれる取得元の番号。 */
export const originsIn = (v) =>
  !v || typeof v !== 'object'
    ? []
    : v.o
      ? v.o
      : v.x
        ? v.x.flatMap(originsIn)
        : Array.isArray(v)
          ? v.flatMap(originsIn)
          : [];

/** 要素の中の文字列。 */
export function innerText(sc, l, st) {
  return (l || [])
    .map((n) => {
      if (typeof n === 'string') {
        return n;
      }
      if (!n.n) {
        return textOf(sc, n);
      }
      return st && !shown(sc, n, st) ? '' : innerText(sc, n.k, st);
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

export const KINDS = [
  [/file/i, 'ファイル'],
  [/(auto-?complete|combobox|search-?select)/i, '選択（検索）'],
  [/(select|dropdown|cascader|picker-?list)/i, '選択'],
  [/(text-?area|editor)/i, '文字（複数行）'],
  [/(check-?box)/i, 'チェックボックス'],
  [/(radio)/i, 'ラジオボタン'],
  [/(switch|toggle)/i, '切り替え'],
  [/(date|calendar)/i, '日付'],
  [/(number|slider|rating)/i, '数値'],
];
const TYPES = {
  number: '数値',
  date: '日付',
  'datetime-local': '日時',
  time: '時刻',
  month: '年月',
  checkbox: 'チェックボックス',
  radio: 'ラジオボタン',
  file: 'ファイル',
  password: 'パスワード',
  hidden: '非表示',
};
export function kindOf(n) {
  const t = String(n.a?.['data-kind'] ?? n.a?.type ?? '');
  return TYPES[t] || KINDS.find(([re]) => re.test(n.n))?.[1] || '文字';
}
/** 選択肢。{ v, t } の一覧。 */
export function optionsOf(sc, n) {
  if (n.opt) {
    return n.opt;
  }
  const a = n.a || {};
  const l = a.items ?? a.options ?? a.data;
  if (Array.isArray(l)) {
    const tk = a.itemTitle || a.optionLabel || 'title';
    const vk = a.itemValue || a.optionValue || 'value';
    return l.map((x) =>
      x && typeof x === 'object' && !x.x
        ? { v: x[vk], t: x[tk] ?? x.title ?? x.label ?? x.text ?? x.name ?? x[vk] }
        : { v: x, t: x },
    );
  }
  const o = [];
  const w = (k) =>
    (k || []).forEach((e) => {
      if (e?.n && /option$/i.test(e.n)) {
        o.push({ v: e.a?.value, t: e.a?.label ?? { x: [innerText(sc, e.k)] } });
      } else if (e?.n) {
        w(e.k);
      }
    });
  w(n.k);
  return o;
}

/** 入力欄の箇所（ファイル:行）ごとの、リクエストの項目と、登録・更新するカラム。 */
function targets(id) {
  G.sct ??= new Map();
  if (G.sct.has(id)) {
    return G.sct.get(id);
  }
  const m = new Map();
  // 同じ行に複数の入力欄がある場合に備えて、項目名を付けた位置も登録する
  const at = (f, l, t) =>
    [`${f}:${l}`, `${f}:${l}\n${t}`].map((k) => m.get(k) || m.set(k, { rows: [], req: [] }).get(k));
  // GWT の部品は、部品を設定するフィールド、または項目名で照合する
  const at2 = (k) => [m.get(k) || m.set(k, { rows: [], req: [] }).get(k)];
  const of = (x) =>
    x.wk && (x.k === 'input' || x.k === 'resp') ? at2(x.wk) : x.k === 'input' && x.f ? at(x.f, x.l, x.t) : [];
  for (const r of updatesOf(id).rows) {
    for (const x of r.src) {
      for (const o of of(x)) {
        if (!o.rows.includes(r)) {
          o.rows.push(r);
        }
      }
    }
  }
  for (const [i] of closure([id], 1, true, (x) => G.N.get(x).k === 'api')) {
    for (const e of G.out.get(i)) {
      for (const [s, p, src] of (e.k === 'http' && e.rq) || []) {
        for (const x of src) {
          for (const o of of(x)) {
            if (!o.req.some((y) => y.api === e.t && y.p === p && y.s === s)) {
              o.req.push({ api: e.t, s, p });
            }
          }
        }
      }
    }
  }
  G.sct.set(id, m);
  return m;
}
/** 入力欄の登録先。v-model を中継する部品では、外側の画面の箇所から順に探す。 */
export function targetOf(id, n) {
  const m = targets(id);
  const { web, gw } = screenOf(id);
  const o = { rows: [], req: [] };
  for (const p of n.i?.m || []) {
    const x = m.get(`${p}\n${n.i.t}`) || (web && !gw ? null : m.get(p));
    if (x) {
      return x;
    }
  }
  return o;
}

// ---------- 移動先の画面 ----------
/** 値が決まらない部分を {x} とした文字列。 */
const pattern = (v) => (v?.x ? v.x.map((p) => (typeof p === 'string' ? p : '{x}')).join('') : v?.o ? '{x}' : v);
/** リンク先の指定。{ u: URL, q: クエリー } を返す。指定がない場合は null、値が決まらない場合は u が null。 */
function linkOf(n) {
  const to =
    n.a?.to ?? (/^(router|nuxt)-?link$|(^|-)(btn|button|card|list-item|chip|link)$|^a$/i.test(n.n) ? n.a?.href : null);
  if (to === null || to === undefined || to === false || to === '') {
    return null;
  }
  const isObj = typeof to === 'object' && !to.x && !to.o;
  const s = pattern(isObj ? to.path : to);
  if (typeof s !== 'string') {
    return isObj && to.query ? { u: '', q: queryOf(to.query) } : { u: null, q: '' };
  }
  const [u, q = ''] = s.split('#')[0].split('?');
  // 画面の中の位置、外部のサイト、ファイルは対象外
  if (/^(#|[a-z]+:|\/\/)/i.test(s) || /\.(csv|pdf|xlsx?|docx?|zip|png|jpe?g|svg|txt|bpmn)$/i.test(u)) {
    return null;
  }
  return { u: /^\/|^$/.test(u) ? u : null, q: q || queryOf(to.query) };
}
const queryOf = (o) =>
  Object.entries(o || {})
    .filter(([, v]) => typeof v === 'string' || typeof v === 'number')
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
export const hasLink = (n) => !!n.n && linkOf(n) !== null;

/** 多くの画面の操作から共通で呼び出される処理か。認証の期限が切れた場合の移動などを、操作の移動先に含めないために使用する。 */
function isCommon(id) {
  G.cmn ??= new Map();
  if (!G.cmn.has(id)) {
    const at = new Set();
    for (const i of closure([id], -1).keys()) {
      const n = G.N.get(i);
      if (n.k === 'event') {
        at.add(n.f);
      }
    }
    G.cmn.set(id, at.size > Math.max(10, Object.keys(G.r.screens.list).length * 0.3));
  }
  return G.cmn.get(id);
}

/** リンク・操作の、移動先の画面。{ id, q } の配列。候補が複数ある場合は、すべて含める。 */
export function movesOf(sc, n) {
  if (!n?.n) {
    return [];
  }
  G.mv ??= new Map();
  if (G.mv.has(n)) {
    return G.mv.get(n);
  }
  const out = [];
  const put = (id, q = '') => {
    if (screenOf(id) && !out.some((x) => x.id === id && x.q === q)) {
      out.push({ id, q });
    }
  };
  /** 接続のうち、ok に該当する位置の移動先。サーバー側で画面を決める場合は、API の処理からたどる。 */
  const seen = new Set();
  const edges = (id, ok = () => true) => {
    for (const e of G.out.get(id) || []) {
      const at = (e.at || [[e.l]]).filter(([l]) => ok(l));
      if (e.k === 'nav' && !e.cm) {
        at.forEach(([, q]) => put(e.t, q));
      }
      if (at.length && (e.k === 'nav' || e.k === 'http') && G.N.get(e.t).k === 'api') {
        follow([e.t]);
      }
    }
  };
  /** 処理と、処理が呼び出す関数・API の移動先。画面・部品の全体の移動は含めない。 */
  const follow = (ids) => {
    const part = /^(page|comp|module|table)$/;
    for (const i of closure(ids, 1, true, (x) => part.test(G.N.get(x).k)).keys()) {
      if (!seen.has(i) && (ids.includes(i) || (!part.test(G.N.get(i).k) && !isCommon(i)))) {
        seen.add(i);
        edges(i);
      }
    }
  };
  const to = linkOf(n);
  if (to) {
    G.route ??= routeFinder(G.r.nodes);
    const p = to.u === '' ? { id: sc.id } : to.u && G.route(to.u);
    if (p) {
      put(p.id, to.q);
    } else if (n.f !== undefined) {
      edges('f:' + G.r.screens.files[n.f], (l) => l === n.l);
    }
  }
  if (n.v?.length) {
    follow(n.v.filter((i) => G.N.has(i)));
  }
  // 移動先のタブが分かる場合は、分からない候補を除く
  const l = out.filter((x) => x.q || !out.some((y) => y.id === x.id && y.q));
  G.mv.set(n, l);
  return l;
}

/** 画面の中のタブ。{ g: 組の番号, i: 値の番号, t: 名称 } の配列。 */
function tabsOf(sc) {
  if (!sc.tl) {
    sc.tl = [];
    const w = (l) => {
      for (const n of l || []) {
        if (n?.n) {
          if (n.tg?.length && !sc.tl.some((x) => x.g === n.tg[0] && x.i === n.tg[1])) {
            const t = innerText(sc, n.k) || textOf(sc, n.a?.text ?? n.a?.title ?? n.a?.label ?? n.a?.ariaLabel);
            sc.tl.push({ g: n.tg[0], i: n.tg[1], t });
          }
          w(n.k);
          Object.values(n.sl || {}).forEach(w);
        }
      }
    };
    w(sc.k);
  }
  return sc.tl;
}
/** 移動先のクエリーで選択するタブ（?tab=... など）。 */
export function tabsFor(id, q) {
  const sc = screenOf(id);
  if (!q || !sc?.t) {
    return [];
  }
  return q.split('&').flatMap((x) => {
    const [k, v] = x.split('=');
    // 番号は、データの ID と区別できないため、タブを表す名前の項目だけを対象にする
    const ok = !/^\d+$/.test(v) || /tab|view|step|panel|mode/i.test(k);
    return ok ? tabsOf(sc).filter((t) => String(sc.t[t.g].v[t.i]) === v) : [];
  });
}
/**
 * タブを選択したときの移動先。タブごとに画面が分かれている場合に、囲んでいる部品の移動先 l から、
 * 同じ一覧のタブのうち、選択したタブが最初に選択されている画面を求める。求められない場合は l を返す。
 */
export function tabMoves(sc, [g, i], l) {
  const key = JSON.stringify(sc.t[g].v);
  const r = l.filter((m) => screenOf(m.id).t?.some((x) => x.d === i && JSON.stringify(x.v) === key));
  return r.length ? r : l;
}
/** 画面の部分にある、移動先の画面の一覧。全画面に共通する部分（メニューなど）の移動先は含めない。 */
export function pageMoves(sc) {
  if (!sc.ml) {
    sc.ml = [];
    const w = (l, pg) => {
      for (const n of l || []) {
        if (!n?.n) {
          continue;
        }
        const on = pg || n.pg;
        for (const m of on ? movesOf(sc, n) : []) {
          if (m.id !== sc.id && !sc.ml.some((x) => x.id === m.id && x.q === m.q)) {
            sc.ml.push(m);
          }
        }
        w(n.k, on);
        w(n.cell, on);
        n.tb?.r.forEach((r) => w(r, on));
        Object.values(n.sl || {}).forEach((s) => w(s, on));
      }
    };
    // 共通の部分を区別できない画面では、すべての移動先を対象にする
    w(sc.k, !JSON.stringify(sc.k).includes('"pg":1'));
  }
  return sc.ml;
}

/** 画面の項目の一覧。{ k: 'in' | 'out' | 'ev' | 'nv', n, t, req, hd } の配列。hd は表の見出し。 */
export function itemsOf(id) {
  const sc = screenOf(id);
  if (!sc) {
    return [];
  }
  if (sc.items) {
    return sc.items;
  }
  const out = [];
  const seen = new Map();
  const put = (x) => {
    const at = x.n.f === undefined ? '' : `${x.n.f}:${x.n.l}`;
    const key = `${x.k}|${x.t}|${x.k === 'out' ? x.n.o.join() : at}`;
    if (!seen.has(key)) {
      seen.set(key, x);
      out.push(x);
    }
  };
  /** 要素の直下の見出し（ラベル）。 */
  const head = (l) => {
    for (const n of l || []) {
      if (n?.n && (/^(label|dt|th|legend)$/i.test(n.n) || /(^|[-_\s])label\b/.test(n.c || ''))) {
        const t = innerText(sc, n.k);
        if (t) {
          return t;
        }
      }
    }
    return '';
  };
  const walk = (l, cx) => {
    const own = head(l);
    const c = own ? { ...cx, lb: own } : cx;
    for (const n of l || []) {
      if (typeof n === 'string') {
        continue;
      }
      if (!n.n) {
        if (!c.cap && n.o.some((i) => /^(resp|model)$/.test(sc.o[i].k))) {
          put({
            k: 'out',
            n,
            t: strip(c.hd || c.lb) || (n.o.length ? originInfo(sc, n.o[0]).t : ''),
            w: c.w,
            pg: c.pg,
          });
        }
        continue;
      }
      const w = [...c.w, ...(n.w || [])];
      // 見出しの中の値は、項目として扱わない（見出しで囲んだ入力欄は、項目として扱う）
      const cap = c.cap || (/^(label|dt|th|legend)$/i.test(n.n) && !!own);
      const d = { ...c, w, cap, pg: c.pg || n.pg, ...(/^table$/i.test(n.n) ? { lb: '' } : {}) };
      if (n.i) {
        put({
          k: 'in',
          n,
          t: n.i.t || strip(c.hd || c.lb) || '（項目名なし）',
          req: n.a?.required !== undefined && n.a.required !== false ? 1 : /[*＊※]|必須/.test(c.lb) ? 1 : 0,
          w,
          pg: d.pg,
        });
      } else if (n.v?.length) {
        // フォームの送信は、送信のボタンの名称で表す
        const form = /(^|-)form$/i.test(n.n) && G.N.get(n.v[0])?.n;
        const t = form || innerText(sc, n.k) || textOf(sc, n.a?.text ?? n.a?.title ?? n.a?.ariaLabel ?? n.a?.label);
        if (t && !n.tb) {
          put({ k: 'ev', n, t: t.slice(0, 40), w, pg: d.pg });
        }
      } else if (hasLink(n)) {
        const t = innerText(sc, n.k) || textOf(sc, n.a?.text ?? n.a?.title ?? n.a?.ariaLabel ?? n.a?.label);
        if (t && movesOf(sc, n).length) {
          put({ k: 'nv', n, t: t.slice(0, 40), w, pg: d.pg });
        }
      }
      if (n.tb) {
        n.tb.r.forEach((r, i) => walk(r, { ...d, hd: innerText(sc, n.tb.h[i].t), lb: '' }));
      }
      if (n.cell) {
        walk(n.cell, { ...d, hd: textOf(sc, n.a?.label ?? n.a?.header ?? n.a?.title), lb: '' });
      }
      walk(n.k, d);
      Object.values(n.sl || {}).forEach((s) => walk(s, d));
    }
  };
  walk(sc.k, { w: [], lb: '', hd: '' });
  // 全画面に共通する部分の項目は、画面の項目の後に表示する
  const own = out.some((x) => x.pg);
  return (sc.items = own
    ? [...out.filter((x) => x.pg), ...out.filter((x) => !x.pg).map((x) => ({ ...x, com: 1 }))]
    : out);
}
const strip = (t) => t.replace(/\s*[*＊※]\s*$|\s*必須\s*$/g, '').trim();
export const colName = (c) => {
  const n = G.N.get(`k:${c}`);
  return n ? `${both(G.N.get(n.t))} の ${both(n)}` : c;
};
