// GWT・SmartGWT の画面の再現。画面のクラスごとに部品の構成を求め、要素の木にする。
import { ln, walk, text as xmlText } from '../common/xml.js';
import { parseDesc } from './classfile.js';
import { Run } from './gwt-run.js';
import { Tree } from './gwt-tree.js';
import { htmlKids } from './gwt-uibinder.js';
import { kindOf } from './gwt-widgets.js';

const EVENT = /^(on[A-Z]\w*|execute|run)$/;
/** 部品の処理のうち、画面の再現には使用しないもの。 */
const SKIP =
  /^(on[A-Z]|get|is|has|remove|clear|hide|close|lambda\$|access\$|main$|delete|save|validate|toString|hashCode|equals)/;
const rare = (t) => /err|fail|invalid|isEmpty\(|== null/i.test(t);

/** cx：gwt.js の解析の途中の情報。 */
export function gwtScreens(cx) {
  const env = environment(cx);
  const list = {};
  let total = 0;
  for (const [cn, node] of cx.comp) {
    const c = cx.C.get(cn);
    if (c.acc & 0x600 || total > 250_000) {
      continue;
    }
    try {
      const s = screen(env, cx, c, node);
      if (s) {
        total += s.size;
        delete s.size;
        list[node.id] = s;
      }
    } catch (e) {
      cx.issue('parse', `画面を再現できません: ${node.n}（${e.message || e}）`, { id: node.id, f: node.f, l: node.l });
    }
  }
  return { list, files: env.files, styles: [], css: [], ui: {}, host: env.host };
}

function screen(env, cx, c, node) {
  const run = new Run(env);
  const page = node.k === 'page';
  const o = run.make(c.name, { file: env.fileOf(c.name), line: env.lineOf(c.name) });
  o.at = [];
  run.top = o;
  const init = c.methods.filter((m) => m.n === '<init>' && m.code);
  const main =
    init.find((m) => m.anns.some((a) => /\/(Inject|UiConstructor);?$/.test(a.t))) ||
    init.sort((a, b) => b.code[1] - b.code[0] - (a.code[1] - a.code[0]))[0];
  if (main) {
    run.call(main.id, o, null);
  }
  const more = (re) => {
    for (let k = c; k; k = env.C.get(k.sup)) {
      for (const m of k.methods) {
        if (m.code && !(m.acc & 0x1048) && re.test(m.n) && !run.done.has(m.id)) {
          run.call(m.id, o, null);
        }
      }
    }
  };
  more(page ? /^onModuleLoad$/ : /^(onLoad|onAttach|onDraw|onInit|initialize|onBind|onRender)$/);
  if (!page && !o.kids.length && !o.lib) {
    const w = env.widgetOf(run, o);
    if (w) {
      o.kids.push({ v: w, w: [] });
      o.lib = 'Composite';
    }
  }
  run.settle();
  // ボタンやラベルだけの部品は、画面として扱わない
  if (!page && kindOf(o) !== 'popup' && isSmall(new Tree(run), o)) {
    return null;
  }
  // 操作によって開くダイアログや、操作の後に表示する内容
  const ran = new Set();
  for (let i = 0; i < run.hs.length && i < 200 && run.steps < 60_000; i++) {
    const h = run.hs[i];
    const t = labelOf(env, run, h.o, h.ty);
    const key = [h.v.lam?.id || h.v.mid || h.v.o, h.id, t].join('\n');
    if (h.lv > (page ? 2 : 1) || ran.has(key)) {
      continue;
    }
    ran.add(key);
    run.mode = 'event';
    run.era = ++run.eras;
    run.evt = { t, lv: h.lv };
    run.invoke(h.v, EVENT, []);
    run.settle();
  }
  run.evt = null;
  // 画面のクラスの外から呼び出す処理で設定する値
  run.mode = 'fill';
  run.era = ++run.eras;
  run.over = false;
  run.steps = 0;
  fill(env, run, o);
  run.settle();
  linkEvents(env, cx, run);

  run.mode = 'main';
  const t = new Tree(run);
  const roots = [...run.roots].filter(([, r]) => r.kids.length);
  let k;
  const at = {};
  if (page) {
    k = [];
    for (const [id, r] of roots) {
      const l = t.list(r.kids, (x, n) => (x.st ? [t.box(r, 'gw-pos', n, x.st)] : n));
      if (id) {
        at[id] = l;
      } else {
        k.push(...l);
      }
    }
    if (!roots.length && o.kids.length) {
      k = t.node(o);
    }
  } else {
    k = t.node(o);
  }
  const boxes = run.dialogs.flatMap((d) => {
    const n = t.node(d.o);
    if (!n.length) {
      return [];
    }
    const name = strip(d.o.p.text);
    const by = d.evt ? `${d.evt.t}で開く` : '自動で開く';
    const w = run.chain({
      key: `dlg:${d.o.no}`,
      t: `${by}ダイアログ${name ? `「${name}」` : ''}`,
      f: d.o.f,
      l: d.o.l,
      d: -1,
    });
    return t.when([{ ...t.box(d.o, 'gw-mask', n), sw: [w[0], -1] }], [w]);
  });
  if (!k.length && !Object.keys(at).length) {
    return null;
  }
  labels(env, [...k, ...Object.values(at).flat(), ...boxes]);
  node.d ||= env.docOf(c.name) || (kindOf(o) === 'popup' && strip(o.p.text)) || '';
  const s = {
    k: [...k, ...boxes],
    o: run.os,
    w: run.chains.map(({ c: l, d, f, l: line, no }) => ({ c: l.map((x) => x || ''), d, f, l: line, x: no })),
    web: 1,
    gw: 1,
    ...(t.over || run.over ? { over: 1 } : {}),
    ...(Object.keys(at).length ? { at } : {}),
    ...(env.css.has(c.name) ? { st: env.css.get(c.name) } : {}),
    size: t.count,
  };
  const css = cssOf(env, run);
  if (css.length) {
    s.st = css;
  }
  prune(s);
  choose(s);
  return s;
}
/** 入力欄・一覧・操作が少ない部品か。 */
function isSmall(t, o) {
  t.node(o);
  const { stat } = t;
  return stat.in * 2 + stat.bt + stat.tb * 4 + Math.min(stat.out, 3) < 3;
}
const strip = (t) =>
  typeof t === 'string'
    ? t
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : '';

/** 操作の名称。「保存」のクリックなど。 */
function labelOf(env, run, o, ty) {
  const t = strip(o.p.text) || strip(o.p.title) || (o.key && env.ui[o.key]) || '';
  return t ? `「${t.slice(0, 30)}」` : env.evn[ty] || ty || '操作';
}

/** 使用した .ui.xml のスタイル。 */
function cssOf(env, run) {
  const s = new Set();
  for (const id of run.done) {
    const l = env.css.get(id.slice(0, id.lastIndexOf('.', id.indexOf('('))));
    l?.forEach((x) => s.add(x));
  }
  return [...s];
}

/** 画面のクラスのメソッドのうち、画面の外から呼び出す処理を実行する。値が未設定の項目だけに反映される。 */
function fill(env, run, top) {
  const seen = new Set();
  const go = (o, d) => {
    if (!o || seen.has(o) || d > 12) {
      return;
    }
    seen.add(o);
    if (o.cls) {
      for (let c = o.cls; c; c = env.C.get(c.sup)) {
        for (const m of c.methods) {
          if (m.code && !(m.acc & 0x1048) && m.n[0] !== '<' && !SKIP.test(m.n) && !run.done.has(m.id)) {
            run.call(m.id, o, null);
          }
        }
      }
    }
    o.kids?.forEach((k) => go(k.v, d + 1));
    o.rows?.forEach((r) => r.cells.forEach((c) => c.kids.forEach((k) => go(k.v, d + 1))));
  };
  go(top, 0);
  run.roots.forEach((r) => go(r, 0));
  run.dialogs.forEach((x) => go(x.o, 0));
}

/** イベントの登録を、解析済みの操作に対応付ける。対応する操作がない場合は、操作を追加する。 */
function linkEvents(env, cx, run) {
  for (const h of run.hs) {
    if (h.known) {
      continue;
    }
    h.ev = h.x && env.evOf.get(h.x);
    if (h.ev || !h.o.lib) {
      continue;
    }
    const ids = h.v.lam ? [h.v.lam.id].filter(Boolean) : handlerIds(env, h.v.cls);
    const lb = labelOf(env, run, h.o, '').replace(/^「|」$|^操作$/g, '');
    if (!ids.length) {
      continue;
    }
    const key = `${ids.join()}\n${lb}`;
    if (!env.made.has(key)) {
      const f = env.files[h.f];
      env.made.set(key, f ? cx.evNode(cx.ownerOf(h.id), h.ty, lb, f, h.l, ids) : null);
    }
    h.ev = env.made.get(key);
  }
}
const handlerIds = (env, c) =>
  (c?.methods || []).filter((m) => m.code && !(m.acc & 0x1048) && EVENT.test(m.n)).map((m) => m.id);

/** 入力欄に項目名がない場合は、直前の文字列を項目名とする。 */
function labels(env, l) {
  let prev = '';
  const skip = /^(button|a|option|select|legend|h\d)$/;
  const go = (n) => {
    if (typeof n === 'string') {
      const t = n
        .replace(/\s+/g, ' ')
        .replace(/[:：*＊※]\s*$/, '')
        .trim();
      if (t && t.length <= 30) {
        prev = t;
      }
      return;
    }
    if (!n.n) {
      return;
    }
    if (n.i) {
      n.i.t ||= prev;
      const k = n.i.m[0];
      if (n.i.t && k && !/^#|:\d+$/.test(k)) {
        env.ui[k] ||= n.i.t;
      }
      prev = '';
      return;
    }
    if (skip.test(n.n)) {
      prev = '';
      return;
    }
    if (/gw-tabbody|sg-section|gw-dialogbody/.test(n.c || '') || n.n === 'thead') {
      prev = '';
    }
    n.k?.forEach(go);
    if (n.n === 'tr' && n.k?.some((x) => x.n === 'th')) {
      prev = '';
    }
  };
  l.forEach(go);
}

/** 使用していない条件を除き、番号を付け直す。 */
function prune(s) {
  const no = new Map();
  const w = [];
  const map = (i) => {
    if (!no.has(i)) {
      no.set(i, w.length);
      w.push(s.w[i]);
    }
    return no.get(i);
  };
  const seen = new Set();
  const go = (n) => {
    if (!n || typeof n !== 'object' || seen.has(n)) {
      return;
    }
    seen.add(n);
    if (n.w) {
      n.w = n.w.map(([g, ...r]) => [map(g), ...r]);
    }
    if (n.sw) {
      n.sw = [map(n.sw[0]), n.sw[1]];
    }
    n.k?.forEach(go);
  };
  s.k.forEach(go);
  Object.values(s.at || {})
    .flat()
    .forEach(go);
  s.w = w;
}

/** 条件による表示のうち、最初に表示するもの。入力欄や一覧のある分岐を優先する。 */
function choose(s) {
  const n = s.w.map(() => []);
  const size = (x) =>
    !x || typeof x !== 'object' || !x.n
      ? 0
      : (x.i ? 3 : 0) + (x.n === 'table' ? 1 : 0) + (x.k || []).reduce((a, y) => a + size(y), 0);
  const go = (x) => {
    if (!x?.n) {
      return;
    }
    for (const [g, i, not] of x.w || []) {
      if (!not) {
        n[g][i] = (n[g][i] || 0) + size(x);
      }
    }
    x.k?.forEach(go);
  };
  s.k.forEach(go);
  Object.values(s.at || {})
    .flat()
    .forEach(go);
  s.w.forEach((c, g) => {
    if (c.d !== 0 || /^(最初の表示|タブ|表示する内容|項目|開いた)/.test(c.c[0])) {
      return;
    }
    if (c.c.length === 1) {
      c.d = rare(c.c[0]) && !n[g][0] ? -1 : 0;
      return;
    }
    const m = Math.max(0, ...n[g].filter((x) => x !== undefined));
    c.d = m
      ? n[g].indexOf(m)
      : Math.max(
          0,
          c.c.findIndex((t) => !rare(t)),
        );
  });
}

/** 全画面に共通の情報と、クラスの情報を求める処理。 */
function environment(cx) {
  const { J, C, asyncM, consts, mNode, orm, ui, evOf, evn, isUi, srcClass } = cx;
  const files = [];
  const no = new Map();
  const fileNo = (p) => {
    if (!no.has(p)) {
      no.set(p, files.length);
      files.push(p);
    }
    return no.get(p);
  };
  const memo = (fn) => {
    const m = new Map();
    return (k) => {
      if (!m.has(k)) {
        m.set(k, fn(k));
      }
      return m.get(k);
    };
  };
  const place = memo((o) => {
    const s = srcClass?.get(o) || srcClass?.get(o.split('$')[0]);
    if (s) {
      return { f: s.path, l: s.l };
    }
    const c = C.get(o);
    const l = (c?.methods || []).map((m) => mNode.get(m.id)).filter((x) => x?.f);
    return l.length ? { f: l[0].f, l: Math.min(...l.map((x) => x.l || 1)) } : { f: o.split('$')[0] + '.class', l: 1 };
  });

  // フィールドの設定と、メソッドの呼び出し元
  const sets = new Map();
  const callers = new Map();
  const put = (m, k, v) => (m.get(k) || m.set(k, []).get(k)).push(v);
  const callbacks = new Map();
  for (const [id, inf] of J.infos) {
    const o = J.mIndex.get(id)?.o;
    for (const [k, l] of Object.entries(inf.flds || {})) {
      l.forEach((x) => put(sets, `${o}.${k}`, { id, e: x.e }));
    }
    for (const m of inf.muts) {
      if (m.k === 'fld' && m.r?.k === 'this') {
        put(sets, `${o}.${m.q}`, { id, e: m.a[0] });
      }
    }
    for (const s of inf.sites) {
      if (s.rpc || s.lam || s.cb) {
        continue;
      }
      const api = s.ids.map((i) => asyncM.get(i)).find(Boolean);
      if (api) {
        const e = s.a.at(-1);
        if (e?.k === 'lam' && e.id) {
          callbacks.set(e.id, { id: api.id, i: e.cap.length - (e.inst ? 1 : 0) });
        } else {
          for (let c = C.get(e?.k === 'new' ? e.o : e?.k === 'this' ? o : ''); c; c = C.get(c.sup)) {
            c.methods
              .filter((m) => m.n === 'onSuccess' && m.code)
              .forEach((m) => callbacks.has(m.id) || callbacks.set(m.id, { id: api.id, i: 0 }));
          }
        }
        continue;
      }
      s.ids.forEach((i) => put(callers, i, { id, a: s.a }));
    }
  }

  const sub = (o, re, d = 0) => {
    const c = C.get(o);
    return re.test(o || '') || (!!c && d < 12 && (sub(c.sup, re, d + 1) || c.itf.some((i) => sub(i, re, d + 1))));
  };
  const libOf = memo((o) => {
    let n = o;
    for (let c = C.get(n), g = 0; c && g < 20; c = C.get(n), g++) {
      n = c.sup;
    }
    return !n || n === 'java/lang/Object' || /^java\//.test(n) ? '' : n;
  });
  const css = new Map();
  const xmls = orm.xmls.filter((x) => /\.ui\.xml$/.test(x.f.path));
  const styleText = memo((x) =>
    [...walk(x.root)]
      .filter((y) => ln(y) === 'style' && !y.a.src)
      .map((y) =>
        xmlText(y)
          .replace(/@(external|def|url|eval|sprite|noflip)[^;{]*;/g, '')
          .replace(/@sprite\s+/g, ''),
      )
      .filter((t) => t.trim()),
  );
  const uiXml = memo((c) => {
    const names = [c.name.split('$')[0], c.name.replace(/\$/g, '')];
    for (const i of C.values()) {
      if (i.name.startsWith(c.name + '$')) {
        const t = i.anns.find((a) => /UiTemplate;?$/.test(a.t))?.a.value;
        if (t) {
          names.unshift(c.name.replace(/[^/]*$/, '') + String(t).replace(/\.ui\.xml$/, ''));
        }
      }
    }
    for (const n of names) {
      const x = xmls.find((y) => ('/' + y.f.path).endsWith(`/${n}.ui.xml`));
      if (x) {
        css.set(c.name, styleText(x));
        return x;
      }
    }
    return null;
  });
  const isCss = memo((o) => sub(o, /^com\/google\/gwt\/resources\/client\/CssResource$/));
  const isBundle = memo((o) =>
    sub(o, /^com\/google\/gwt\/(resources\/client\/ClientBundle|user\/client\/ui\/ImageBundle)$/),
  );
  const isMsg = memo((o) =>
    sub(
      o,
      /^com\/google\/gwt\/i18n\/client\/(Constants|ConstantsWithLookup|Messages|Localizable|LocalizableResource)$/,
    ),
  );

  const typed = memo((o) => {
    const l = [];
    for (const a of asyncM.values()) {
      const m = J.mIndex.get(a.tg[0]);
      const r = m && (m.sig || m.d).split(')').pop();
      if (r?.includes(`L${o};`)) {
        l.push(a.id);
      }
    }
    return l.length && l.length < 8 ? { a: l.slice(0, 3), m: 'RPC', u: l[0].slice(6), g: 1 } : null;
  });
  const uiHandlers = new Map();
  for (const h of cx.uiH || []) {
    put(uiHandlers, h.o, h);
  }

  const env = {
    J,
    C,
    asyncM,
    ui,
    files,
    fileNo,
    sets,
    callers,
    // 値を求められないことが分かっている、フィールドとメソッドの引数
    none: new Set(),
    callbacks,
    css,
    evOf,
    evn,
    made: new Map(),
    inputs: [],
    host: [],
    uiHandlers,
    uiXml,
    libOf,
    typed,
    htmlKids,
    isUi: isUi,
    fileOf: (o) => fileNo(place(o).f),
    lineOf: (o) => place(o).l,
    docOf: (o) => (srcClass?.get(o)?.doc || '').split('\n')[0].trim().slice(0, 60),
    fieldOf(c, n) {
      for (let k = c; k; k = C.get(k.sup)) {
        const f = k.fields.find((x) => x.n === n);
        if (f) {
          return f;
        }
      }
      return null;
    },
    methodOf(c, re) {
      for (let k = c; k; k = C.get(k.sup)) {
        const m = k.methods.find((x) => re.test(x.n) && x.code && !(x.acc & 0x1040));
        if (m) {
          return m;
        }
      }
      return null;
    },
    dataOf: (id) => ({ d: { a: [id], m: id.slice(2).split(' ')[0], u: id.split(' ').slice(1).join(' '), p: [] } }),
    seq: (() => {
      const m = new WeakMap();
      return (inf) => {
        if (!m.has(inf)) {
          const l = [
            ...inf.ext.map((x) => ({ t: 'ext', x })),
            ...inf.sites.map((x) => ({ t: 'site', x })),
            ...inf.muts.map((x) => ({ t: 'mut', x })),
            ...Object.entries(inf.flds || {}).flatMap(([n, v]) => v.map((x) => ({ t: 'fld', x: { ...x, n } }))),
          ].filter((s) => s.x.sq);
          m.set(
            inf,
            l.sort((a, b) => a.x.sq - b.x.sq),
          );
        }
        return m.get(inf);
      };
    })(),
    /** パッケージを除いたクラス名。 */
    nameOf: memo((o) => o.split(/[/$]/).pop()),
    /** 文言・スタイル・画像の定義。 */
    bundled: (() => {
      const m = new Map();
      return (id, x) => {
        if (!m.has(id)) {
          let v = null;
          const r = x && parseDesc(x.d).r;
          if (consts.has(id)) {
            v = { msg: consts.get(id) };
          } else if (x && !x.code) {
            if (isCss(x.o)) {
              v = { c: x.anns.find((a) => /ClassName;?$/.test(a.t))?.a.value || x.n };
            } else if (isBundle(x.o)) {
              const t = r.slice(1, -1);
              v = isCss(t) || isBundle(t) ? { iface: t } : { img: x.n };
            } else if (isMsg(x.o)) {
              v = { msg: x.n };
            }
          }
          m.set(id, v);
        }
        return m.get(id);
      };
    })(),
    messageOf(o, n) {
      for (let k = [o], g = 0; k.length && g < 6; g++) {
        for (const i of k) {
          const m = C.get(i)?.methods.find((x) => x.n === n);
          if (m && consts.has(m.id)) {
            return consts.get(m.id);
          }
        }
        k = k.flatMap((i) => C.get(i)?.itf || []);
      }
      return null;
    },
    /** 値を返すメソッドに対応する項目の名前。strict の場合は、値を返すだけのメソッドに限る。 */
    propOf(id, m, strict) {
      const l = J.infos.get(id)?.rets || [];
      if (l.length === 1 && l[0].e?.k === 'f' && l[0].e.r?.k === 'this') {
        return l[0].e.n;
      }
      const g = /^(?:get|is|has)([A-Z]\w*)$/.exec(m?.n || '');
      return g ? g[1][0].toLowerCase() + g[1].slice(1) : strict ? null : m?.n || '';
    },
    widgetOf(run, x) {
      if (x.wg === undefined) {
        x.wg = null;
        const m = env.methodOf(x.cls, /^(asWidget|getWidget|getView|getDisplay|asCanvas|getCanvas|getPanel)$/);
        const v = m && run.call(m.id, x, []);
        x.wg = v?.kids ? v : null;
        if (!x.wg) {
          x.wg =
            [...x.flds.values()].find((f) => f?.kids && f.lib && !/\./.test(f.lib) && f.kids.length && !f.up) || null;
        }
      }
      return x.wg;
    },
    isText: (e) =>
      e.k === 'x' &&
      !!e.r &&
      /^(getText|getValue|getHTML|getValueAsString|getSelectedValue|getItemText|getSelectedItemText|getDisplayValue)$/.test(
        e.n,
      ),
    /** 部品を表す式か。引数・フィールド・戻り値の型で判定する。 */
    isWidgetExpr(e, fr) {
      let t = null;
      if (e.k === 'p') {
        const m = J.mIndex.get(fr.id);
        t = m && parseDesc(m.d).a[e.i];
      } else if (e.k === 'f') {
        t = env.fieldOf(C.get(e.o), e.n)?.d;
      } else if (e.k === 'm') {
        t = parseDesc(J.mIndex.get(e.id[0])?.d || '()V').r;
      }
      return !!t && t[0] === 'L' && (isUi(t.slice(1, -1)) || /\/IsWidget;$/.test(t));
    },
    byId(o, id) {
      const go = (x, d) => {
        for (const k of x.kids || []) {
          if (k.v.a?.id === id) {
            return k.v;
          }
          const r = d < 12 && k.v.kids && go(k.v, d + 1);
          if (r) {
            return r;
          }
        }
        return null;
      };
      return go(o, 0);
    },
    /** 一覧・フォームに表示するデータの取得元と、項目の定義。 */
    sourceOf(run, o) {
      let s = o.p.ds;
      let d = o.p.data?.d;
      let fields;
      for (let g = 0; s && g < 4; g++) {
        if (s.ds) {
          const x = cx.dsf.get(s.ds);
          fields ??= x?.fields;
          d ??= x?.api ? { a: [x.api], m: 'DS', u: s.ds, p: [] } : undefined;
          break;
        }
        if (!s.kids) {
          break;
        }
        const l = s.kids.map((k) => k.v).filter((v) => v.p?.name && kindOf(v) === 'dsf');
        if (l.length) {
          fields ??= l.map((v) => ({
            name: v.p.name,
            title: v.p.text,
            type: (/^DataSource(\w+)Field$/.exec(v.lib)?.[1] || 'Text').toLowerCase(),
            hidden: v.p.hidden,
            length: v.p.maxlength,
            required: v.p.required,
            options: v.p.options,
          }));
        }
        d ??= s.p.data?.d || (typeof s.p.url === 'string' && s.p.url ? { m: 'GET', u: s.p.url, p: [] } : undefined);
        s = s.p.ds;
      }
      return fields || d ? { fields, d } : null;
    },
  };
  return env;
}
