// GWT・SmartGWT の画面。部品のイベント、UiBinder、DataSource、HTTP の呼び出しを対応付ける。
import { GWT_LIB as G, GWT_UI as UI } from '../common/gwt-lib.js';
import { kids, ln, text, walk } from '../common/xml.js';
import { gwtScreens } from './gwt-screen.js';

const S = (o) => (o || '').split('/').pop().replace(/\$/g, '.');
const EVN = {
  Keyboard: 'キー入力',
  Mouse: 'マウス操作',
  WindowResize: '画面サイズの変更',
  Click: 'クリック',
  DoubleClick: 'ダブルクリック',
  CellClick: 'セルのクリック',
  RecordClick: '行のクリック',
  RecordDoubleClick: '行のダブルクリック',
  Change: '値の変更',
  Changed: '値の変更',
  ValueChange: '値の変更',
  Selection: '選択',
  SelectionChange: '選択の変更',
  SelectionChanged: '選択の変更',
  KeyUp: 'キー入力',
  KeyDown: 'キー入力',
  KeyPress: 'キー入力',
  Blur: 'フォーカス解除',
  Focus: 'フォーカス',
  Submit: '送信',
  SubmitComplete: '送信の完了',
  Close: '閉じる',
  ItemClick: '項目のクリック',
  TabSelected: 'タブの選択',
  EditComplete: '編集の確定',
  RowEditorExit: '行の編集の終了',
  Drop: 'ドロップ',
  LeafClick: '項目のクリック',
  NodeClick: '項目のクリック',
  IconClick: 'アイコンのクリック',
};
/** GWT の画面の部品を返すインターフェース。 */
const VIEW = /^com\/google\/gwt\/user\/client\/ui\/IsWidget$/;

export function gwtUsed(J) {
  for (const c of J.classes.values()) {
    if (G.test(c.sup || '') || c.itf.some((i) => G.test(i))) {
      return true;
    }
  }
  return false;
}

const isSubX = (C, n, re, g = 0) => {
  if (!n || g > 20) {
    return false;
  }
  if (re.test(n)) {
    return true;
  }
  const c = C.get(n);
  return c ? isSubX(C, c.sup, re, g + 1) || c.itf.some((i) => isSubX(C, i, re, g + 1)) : false;
};
/** イベントの登録を探す。ラムダの本体は、独立したメソッドとして扱う。 */
export function gwtHandlers(J) {
  const C = J.classes;
  const out = [];
  const lam = new Set();
  for (const [id, inf] of J.infos) {
    for (const x of inf.ext || []) {
      const m = /^(?:add|set)(?:Dom)?(\w*?)(Handler|Delegate|Command|ScheduledCommand|Listener)$/.exec(x.n);
      if (
        !m ||
        /^(add|set)(Attach|Initialize|Load|Window|Native|UncaughtException)/.test(x.n) ||
        /\/(DeferredCommand|IncrementalCommand|Scheduler\w*|CommandExecutor|HandlerManager|SimpleEventBus|EventBus)$/.test(
          x.o,
        )
      ) {
        continue;
      }
      for (const a of x.a) {
        const e = a?.e;
        let ids = [];
        if (a?.lam) {
          ids = a.lam.ts.map((t) => t.id);
        } else if (e?.k === 'new' && C.has(e.o)) {
          ids = C.get(e.o)
            .methods.filter(
              (z) =>
                z.code &&
                z.n !== '<init>' &&
                !(z.acc & 0x1048) &&
                /^(on[A-Z]|execute)/.test(z.n) &&
                !(z.code[1] - z.code[0] <= 1),
            )
            .map((z) => z.id);
        } else if (e?.k === 'this') {
          const c = C.get(J.mIndex.get(id)?.o);
          const w = m[1];
          ids = (c?.methods || [])
            .filter(
              (z) =>
                z.code &&
                !(z.acc & 0x1040) &&
                new RegExp('^on' + (w || 'Execute') + '$').test(z.n) &&
                z.code[1] - z.code[0] > 1,
            )
            .map((z) => z.id);
        }
        if (!ids.length) {
          continue;
        }
        if (a.lam) {
          ids.forEach((i) => /\.lambda\$/.test(i) && lam.add(i));
        }
        out.push({
          id,
          x,
          ty: m[1] || (/^on([A-Z]\w*)$/.exec(J.mIndex.get(ids[0])?.n || '') || [])[1] || '選択',
          ids,
          anon: e?.k === 'new' ? e.o : null,
        });
        break;
      }
    }
  }
  // gwt-dnd のドラッグ・アンド・ドロップ
  for (const [id, inf] of J.infos) {
    for (const z of inf.sites) {
      for (const i of z.ids) {
        const m = J.mIndex.get(i);
        const c = m?.n === '<init>' ? C.get(m.o) : null;
        if (
          !c ||
          !/\/\w*(DropController|DragHandler\w*)$/.test(c.sup || '') ||
          C.has(c.sup) ||
          J.mIndex.get(id)?.o === c.name
        ) {
          continue;
        }
        const ids = c.methods
          .filter((q) => q.code && /^on(Drop|DragEnd)$/.test(q.n) && !(q.acc & 0x1040))
          .map((q) => q.id);
        if (ids.length) {
          out.push({ id, x: { l: z.l, a: [], recv: null, c: z.c }, ty: 'Drop', ids, anon: c.name });
        }
      }
    }
  }
  return { list: out, lam };
}

/** opt：J・orm・files・mNode・node・edges・issue・hostNode・handlers・msg・addVirtual・blank・srcClass。 */
export function analyzeGwt(opt) {
  const cx = { ...opt, evOf: new WeakMap(), evn: EVN, uiH: [], dsf: new Map() };
  collectMessages(cx);
  collectClients(cx);
  collectLabels(cx);
  defineEvents(cx);
  collectEvents(cx);
  collectDataSources(cx);
  return collectRequests(cx);
}

/** 画面の文言を集める。 */
function collectMessages(cx) {
  const { J, files, edges } = cx;

  const C = J.classes;
  const http = [];
  const navs = [];
  const ui = {};
  const comp = new Map();
  const consts = new Map();
  const E = (s, t, k, l) => edges.push({ s, t, k, l });
  // 文言
  for (const c of C.values()) {
    if (
      c.acc & 0x200 &&
      isSubX(C, c.name, /^com\/google\/gwt\/i18n\/client\/(Constants|ConstantsWithLookup|Messages|Localizable)$/)
    ) {
      const p = files
        .filter(
          (f) =>
            f.path.endsWith(c.name.split('$')[0] + '.properties') ||
            f.path.endsWith(c.name.split('$')[0] + '_ja.properties'),
        )
        .sort((a, b) => b.path.length - a.path.length);
      const m = new Map();
      for (const f of p) {
        // 行末が \\ の場合は、次の行に続く
        for (const x of f.text.replace(/\\\r?\n[ \t]*/g, '').split(/\r?\n/)) {
          const q = /^\s*([^#!\s:=][^\s:=]*)\s*[:=]?\s*(.*)$/.exec(x);
          if (q && !m.has(q[1])) {
            m.set(q[1], unescape(q[2]));
          }
        }
      }
      for (const z of c.methods) {
        const a = z.anns.find((y) => /Default(StringValue|Message)$/.test(y.t));
        const v = m.get(z.n) || a?.a.value;
        if (v) {
          consts.set(z.id, v);
        }
      }
    }
  }
  Object.assign(cx, { C, http, navs, ui, comp, consts, E });
}

/** .properties のファイルのエスケープを、元の文字に変換する。 */
function unescape(t) {
  return t.replace(/\\(?:u([\da-f]{4})|(.))/gi, (z, h, c) =>
    h ? String.fromCharCode(parseInt(h, 16)) : ({ n: '\n', t: '\t', r: '', f: '' }[c] ?? c),
  );
}

/** クライアント側のクラスと画面を集める。 */
function collectClients(cx) {
  const { J, orm, mNode, node, C, comp, consts, E } = cx;

  const strs = (e, o = [], d = 0) => {
    if (!e || d > 8) {
      return o;
    }
    if (e.k === 'c') {
      if (typeof e.v === 'string') {
        o.push(e.v);
      }
    } else if (e.k === 's') {
      strs(J.statics.get(e.o + '.' + e.n), o, d + 1);
    } else if (e.k === 'alt') {
      e.a.forEach((x) => strs(x, o, d + 1));
    } else if (e.k === 'm') {
      for (const i of e.id) {
        if (consts.has(i)) {
          o.push(consts.get(i));
        } else if (J.infos.get(i)?.rets.length === 1) {
          strs(J.infos.get(i).rets[0].e, o, d + 2);
        }
      }
    } else if (e.k === 'cat') {
      let i = 0;
      o.push(
        [...e.r]
          .map((c) => {
            if (c !== '\u0001') {
              return c;
            }
            const q = strs(e.a[i++], [], d + 1);
            return q.length === 1 ? q[0] : '{x}';
          })
          .join(''),
      );
    }
    return o;
  };
  const srcOf = (c) => {
    const n = [...c.methods].map((m) => mNode.get(m.id)).find((x) => x?.f);
    const top = cx.srcClass?.get(c.name) || cx.srcClass?.get(c.name.split('$')[0]);
    return n
      ? {
          f: n.f,
          l: Math.min(
            ...c.methods
              .map((m) => mNode.get(m.id))
              .filter(Boolean)
              .map((x) => x.l),
          ),
        }
      : { f: top?.path || `${c.name.split('$')[0]}.class`, l: top?.l || 1 };
  };
  // クライアント側のクラス
  const isClient = (c) => /(^|\/)client\//.test(c.name) || isSubX(C, c.name, UI);
  for (const c of C.values()) {
    if (isClient(c)) {
      for (const m of c.methods) {
        const n = mNode.get(m.id);
        if (n) {
          n.ly = 'client';
        }
      }
    }
  }
  const EP = /^com\/google\/gwt\/core\/client\/EntryPoint$/;
  const mods = orm.xmls.filter((x) => ln(x.root) === 'module' && /\.gwt\.xml$/.test(x.f.path));
  for (const c of C.values()) {
    const top = c.name.split('$')[0];
    const ep = isSubX(C, c.name, EP);
    if (!ep && !((isSubX(C, c.sup, UI) || isSubX(C, c.name, VIEW)) && !/\$\d+$/.test(c.name))) {
      continue;
    }
    if (c.acc & 0x200) {
      continue;
    }
    const s = srcOf(c);
    const md = mods.find((x) =>
      [...walk(x.root)].some((y) => ln(y) === 'entry-point' && y.a.class === c.name.replace(/[/$]/g, '.')),
    );
    const n = node({
      id: 'w:' + c.name,
      k: ep ? 'page' : 'comp',
      n: S(c.name),
      route: md ? md.root.a['rename-to'] || md.f.path.split('/').pop().replace('.gwt.xml', '') : '',
      f: s.f,
      l: s.l,
      e: s.l,
      d: '',
      w: 1,
    });
    comp.set(c.name, n);
    void top;
  }
  const compOf = (cn) => {
    for (let n = cn; n; n = n.includes('$') ? n.slice(0, n.lastIndexOf('$')) : null) {
      if (comp.has(n)) {
        return comp.get(n);
      }
    }
    return null;
  };
  const ownerOf = (id) => {
    const o = J.mIndex.get(id)?.o;
    return o ? compOf(o) : null;
  };
  for (const [cn, n] of comp) {
    for (const m of C.get(cn).methods) {
      if (/^(onModuleLoad|onLoad|onDraw|onAttach)$/.test(m.n) || m.n === '<init>') {
        const q = mNode.get(m.id);
        if (q) {
          E(n.id, q.id, 'has', q.l);
        }
      }
    }
  }
  for (const [id, inf] of J.infos) {
    const s = ownerOf(id);
    if (s) {
      for (const c of inf.calls) {
        const m = J.mIndex.get(c.id);
        if (m?.n === '<init>' && comp.has(m.o) && comp.get(m.o) !== s) {
          E(s.id, comp.get(m.o).id, 'child', c.l);
        }
      }
    }
  }
  const uiOf = new Map();
  const isUi = (o) => {
    if (!uiOf.has(o)) {
      uiOf.set(o, isSubX(C, o, UI));
    }
    return uiOf.get(o);
  };
  Object.assign(cx, { strs, compOf, ownerOf, isUi });
}

/** 項目の表示名を集める。 */
function collectLabels(cx) {
  const { J, orm, C, ui, comp, strs } = cx;

  // 項目の表示名
  const put = (k, v) => {
    v = (v || '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/[:：]\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (v && v.length < 60 && !ui[k]) {
      ui[k] = v;
    }
  };
  for (const { f, root } of orm.xmls) {
    if (/\.ui\.xml$/.test(f.path)) {
      const cn = f.path.replace(/^.*?(?:src\/main\/(?:java|resources)|src|java)\//, '').replace(/\.ui\.xml$/, '');
      const c =
        C.get(cn) || [...C.values()].find((x) => cn.endsWith(x.name) || x.name.endsWith('/' + cn.split('/').pop()));
      if (!c) {
        continue;
      }
      let prev = '';
      const msgT = (x) => (x.a.text || x.a.title || x.a.label || text(x)).trim();
      for (const x of walk(root)) {
        const fd = x.a['ui:field'];
        const own = x.a.text || x.a.HTML || (kids(x).length ? '' : text(x).trim());
        if (fd) {
          put(c.name + '.' + fd, own || prev);
        }
        if (!fd && own && /label|td|th|span|div|b|HTML/i.test(ln(x))) {
          prev = own;
        }
        void msgT;
      }
      const n = comp.get(c.name);
      if (n) {
        n.ui = f.path;
      }
    }
  }
  for (const [id, inf] of J.infos) {
    void id;
    for (const l of [
      inf.flds ? Object.entries(inf.flds).flatMap(([k, v]) => v.map((q) => [k, q.e])) : [],
      inf.muts.filter((m) => m.k === 'fld' && m.r?.k === 'this').map((m) => [m.q, m.a[0]]),
    ]) {
      for (const [k, e] of l) {
        if (e?.k === 'new' && (UI.test(e.o) || G.test(e.o))) {
          const s = (e.a || []).flatMap((x) => strs(x));
          const o = J.mIndex.get(id)?.o;
          if (s.length && o) {
            put(o + '.' + k, s[s.length - 1]);
          }
        }
      }
    }
    for (const x of inf.ext || []) {
      if (/^(setText|setTitle|setHTML|setLabel|setContents|setPlaceholder|setFieldLabel)$/.test(x.n) && x.recv?.e) {
        const s = strs(x.a[0]?.e);
        const e = x.recv.e;
        if (s.length === 1) {
          if (e.k === 'f') {
            put(e.o + '.' + e.n, s[0]);
          } else if (e.k === 'new') {
            e.lb ||= s[0];
          }
        }
      } else if (
        x.n === '<init>' &&
        /\/(form\/fields\/|grid\/ListGridField|data\/fields\/|DataSource\w*Field)/.test(x.o)
      ) {
        const s = x.a.map((y) => strs(y?.e)[0]).filter(Boolean);
        if (s.length >= 2) {
          put('#' + s[0], s[1]);
        }
      }
    }
  }
  const label = (e, o, d = 0) => {
    if (!e || d > 5) {
      return '';
    }
    if (e.k === 'f') {
      return ui[e.o + '.' + e.n] || e.n;
    }
    if (e.k === 'new') {
      return e.lb || strs((e.a || []).find((x) => strs(x).length)).pop() || S(e.o);
    }
    if (e.k === 'm' && e.r) {
      return label(e.r, o, d + 1);
    }
    if (e.k === 'x' && e.r) {
      return label(e.r, o, d + 1);
    }
    if (e.k === 'alt') {
      return label(e.a[0], o, d + 1);
    }
    if (e.k === 'this') {
      return '';
    }
    return '';
  };
  Object.assign(cx, { put, label });
}

/** 操作の発生元を求める処理を用意する。 */
function defineEvents(cx) {
  const { J, mNode, node, addVirtual, E } = cx;

  // イベント
  let en = 0;
  const evs = new Map();
  const evNode = (own, ty, lb, f, l, ids) => {
    const id = `f:${f}@${ty}:${l}:g${en++}`;
    node({
      id,
      k: 'event',
      gw: 1,
      n: `${EVN[ty] || ty + ' イベント'}${lb ? `「${lb}」` : ''}`,
      f,
      l,
      e: l,
      d: '',
      tag: '',
      ev: ty,
    });
    if (own) {
      E(own.id, id, 'has', l);
    }
    for (const i of ids) {
      const n = mNode.get(i);
      if (n) {
        E(id, n.id, 'call', l);
        evs.set(i, id);
        if (/lambda\$/.test(n.n)) {
          n.n = `${n.n.split('.lambda$')[0]}（${EVN[ty] || ty}${lb ? '「' + lb + '」' : ''}の処理）`;
          n.d = '';
        }
      }
    }
    return id;
  };
  // 1つの処理を複数の部品で共有するときは、イベントの発生元を調べる条件で、部品ごとに分ける
  const isP = (e, d = 0) =>
    !!e &&
    d < 5 &&
    ((e.k === 'p' && e.i !== undefined) ||
      (e.k === 'x' && /^(getSource|getTarget)$/.test(e.n) && isP(e.r, d + 1)) ||
      (e.k === 'cast' && isP(e.r, d + 1)));
  const fd = (e) =>
    e?.k === 'f' && (!e.r || e.r.k === 'this' || (e.r.k === 'f' && /^this\$/.test(e.r.n))) ? e.n : null;
  const ck = (e, F, d = 0) => {
    if (!e || d > 12) {
      return null;
    }
    if (e.k === 'not') {
      const x = ck(e.a, F, d + 1);
      return x === null ? null : !x;
    }
    if (e.k === 'and' || e.k === 'or') {
      const l = e.a.map((x) => ck(x, F, d + 1));
      const z = e.k === 'or';
      return l.includes(z) ? z : l.every((x) => x === !z) ? !z : null;
    }
    let a = null;
    let eq = true;
    if (e.k === 'cmp' && /^[!=]=$/.test(e.o)) {
      a = e.a;
      eq = e.o === '==';
    } else if (e.k === 'x' && e.n === 'equals') {
      a = [e.r, e.a[0]];
    }
    if (!a) {
      return null;
    }
    const f = isP(a[0]) ? fd(a[1]) : isP(a[1]) ? fd(a[0]) : null;
    return f ? (f === F) === eq : null;
  };
  const split = (id, F, lb) => {
    const inf = J.infos.get(id);
    const m = J.mIndex.get(id);
    const n0 = mNode.get(id);
    if (!F || !inf || !m || !n0) {
      return id;
    }
    let any = 0;
    const ok = (z) =>
      !(z.c || []).some((r) => {
        const v = ck(r.c || r, F);
        if (v !== null) {
          any = 1;
        }
        return v === false;
      });
    const sites = inf.sites.filter(ok);
    if (!any) {
      return id;
    }
    const nid = `${id}#${F}`;
    if (J.infos.has(nid)) {
      return nid;
    }
    const kept = new Set(sites.flatMap((z) => z.ids.map((i) => i + ':' + z.l)));
    const all = new Set(inf.sites.flatMap((z) => z.ids.map((i) => i + ':' + z.l)));
    const i2 = {
      ...inf,
      sites,
      calls: inf.calls.filter((c) => !all.has(c.id + ':' + c.l) || kept.has(c.id + ':' + c.l)),
    };
    for (const k of ['vals', 'ops', 'sqls', 'muts', 'ext', 'rets']) {
      if (Array.isArray(inf[k])) {
        i2[k] = inf[k].filter(ok);
      }
    }
    J.mIndex.set(nid, { ...m, id: nid });
    addVirtual(
      nid,
      {
        n: `${n0.n}（${lb || F}）`,
        g: n0.g,
        ly: n0.ly,
        f: n0.f,
        l: n0.l,
        e: n0.e,
        d: n0.d,
        sig: n0.sig,
        a: n0.a,
        sp: n0.id,
      },
      i2,
    );
    return nid;
  };
  Object.assign(cx, { evs, evNode, fd, split });
}

/** 操作と処理を対応付ける。 */
function collectEvents(cx) {
  const { J, mNode, hostNode, handlers, C, ui, strs, compOf, ownerOf, label, evNode, fd, split } = cx;

  for (const h of handlers.list) {
    const n = hostNode(h.id);
    const own = ownerOf(h.id);
    if (!n) {
      continue;
    }
    const lb = label(h.x.recv?.e, h.id) || strs(h.x.a[0]?.e)[0] || '';
    const F = fd(h.x.recv?.e);
    cx.evOf.set(
      h.x,
      evNode(
        own,
        h.ty,
        lb,
        n.f,
        h.x.l,
        h.ids.map((i) => split(i, F, lb)),
      ),
    );
  }
  for (const c of C.values()) {
    for (const m of c.methods) {
      const a = m.anns.find((x) => /uibinder\/client\/UiHandler$/.test(x.t));
      if (!a || !mNode.has(m.id)) {
        continue;
      }
      const ty = (/\/(\w+)Event;/.exec(m.d) || [])[1] || 'Click';
      for (const f of [].concat(a.a.value)) {
        const { f: file, l } = mNode.get(m.id);
        const ev = evNode(compOf(c.name), ty, ui[c.name + '.' + f] || f, file, l, [m.id]);
        cx.uiH.push({ o: c.name, field: f, id: m.id, ev, ty });
      }
    }
  }
  // メニューの項目
  for (const [id, inf] of J.infos) {
    for (const x of inf.ext || []) {
      if (
        (x.n === 'addItem' || (x.n === '<init>' && /MenuItem$/.test(x.o))) &&
        x.a.some((a) => a?.lam || (a?.e?.k === 'new' && C.has(a.e.o)))
      ) {
        const a = x.a.find((y) => y?.lam || (y?.e?.k === 'new' && C.has(y.e.o)));
        const ids = a.lam
          ? a.lam.ts.map((t) => t.id)
          : C.get(a.e.o)
              .methods.filter((z) => z.code && z.n === 'execute')
              .map((z) => z.id);
        const n = hostNode(id);
        if (ids.length && n) {
          cx.evOf.set(x, evNode(ownerOf(id), 'Click', strs(x.a[0]?.e)[0] || '', n.f, x.l, ids));
        }
      }
    }
  }
}

/** ds.xml の valueMap（選択肢）。 */
function valueMap(x) {
  const m = kids(x, 'valueMap')[0];
  const l = m && kids(m, 'value').map((v) => ({ v: v.a.ID ?? text(v).trim(), t: text(v).trim() || v.a.ID }));
  return l?.length ? l : undefined;
}

/** SmartGWT の DataSource を集める。 */
function collectDataSources(cx) {
  const { tables, mkTable, J, orm, node, hostNode, addVirtual, blank, C, http, navs, E, strs, put } = cx;

  // HTTP。先頭の GWT.getModuleBaseURL() などと、親のフォルダーへの相対パスは除く
  const urls = (v) => {
    const k = J.solve(v || {})
      .k.filter((z) => z[0] === 'S')
      .map((z) => z.slice(2));
    return [...new Set([...strs(v?.e), ...k])].map((u) =>
      u.replace(/^\{[^}]*\}\/*(?=[^/])/, '/').replace(/^\/?(\.\.?\/)+/, '/'),
    );
  };
  const rel = (u) => (u.startsWith('/') || /^https?:/.test(u) ? u : '/' + u);
  const dsOps = new Map();
  const DSN = { FETCH: 'GET', ADD: 'POST', UPDATE: 'POST', REMOVE: 'POST' };
  for (const [id, inf] of J.infos) {
    for (const x of inf.ext || []) {
      const n = hostNode(id);
      if (!n) {
        continue;
      }
      const o = J.mIndex.get(id)?.o;
      if (/http\/client\/RequestBuilder$/.test(x.o) && x.n === '<init>') {
        const m = x.a[0]?.e?.k === 's' ? x.a[0].e.n : null;
        const u = urls(x.a[1]).map(rel);
        http.push({ h: n.id, l: x.l, u, m, txt: 'RequestBuilder', rq: [], gwt: 1 });
      } else if (/FormPanel$/.test(x.o) && x.n === 'setAction') {
        http.push({ h: n.id, l: x.l, u: urls(x.a[0]).map(rel), m: 'POST', txt: 'FormPanel', rq: [], gwt: 1 });
      } else if (/Window(\$Location)?$/.test(x.o) && /^(open|assign|replace)$/.test(x.n)) {
        navs.push({ h: n.id, l: x.l, u: urls(x.a[0]).map(rel) });
      } else if (/RPCRequest$|RPCManager$/.test(x.o) && x.n === 'setActionURL') {
        http.push({ h: n.id, l: x.l, u: urls(x.a[0]).map(rel), m: null, txt: 'RPCRequest', rq: [], gwt: 1 });
      } else if (/^set(Data|Fetch|Add|Update|Remove|Fetch|Validate)?(Data)?URL$/.test(x.n) && /smartgwt/.test(x.o)) {
        const k =
          /^set(Fetch|Add|Update|Remove)DataURL$/.exec(x.n)?.[1].toUpperCase() || (x.recv?.op ? x.recv.op : 'ALL');
        const u = urls(x.a[0]).map(rel);
        if (u.length) {
          (dsOps.get(o) || dsOps.set(o, []).get(o)).push({ k, u, l: x.l, n });
        }
      }
    }
  }
  // DataSource を使う画面の操作
  const dsOf = (cn) => {
    const r = new Set();
    for (const c of C.values()) {
      if (c.name === cn || c.name.startsWith(cn + '$')) {
        for (const m of c.methods) {
          for (const k of J.infos.get(m.id)?.calls || []) {
            const o = J.mIndex.get(k.id)?.o;
            if (o && isSubX(C, o, /^com\/smartgwt\/client\/data\/\w*DataSource$/)) {
              r.add(o);
            }
          }
        }
      }
    }
    return [...r];
  };
  const WR = {
    saveData: ['ADD', 'UPDATE'],
    saveAllEdits: ['ADD', 'UPDATE'],
    saveEdits: ['ADD', 'UPDATE'],
    addData: ['ADD'],
    updateData: ['UPDATE'],
    removeData: ['REMOVE'],
    removeSelectedData: ['REMOVE'],
    fetchData: ['FETCH'],
    filterData: ['FETCH'],
    fetchRelatedData: ['FETCH'],
    invalidateCache: ['FETCH'],
    startEditingNew: null,
  };
  // サーバー側の定義（ds.xml）
  const dsx = new Map();
  for (const { f, root } of orm.xmls) {
    if (ln(root) === 'DataSource' && root.a.ID) {
      const d = root.a;
      const flds = [];
      for (const x of walk(root)) {
        if (ln(x) === 'field' && x.a.name) {
          flds.push(x);
          if (x.a.title) {
            put('#' + x.a.name, x.a.title);
          }
        }
      }
      const T = d.tableName || d.ID;
      const sql = /^(sql|hibernate|jpa)/i.test(d.serverType || '');
      const ops = {};
      for (const [k, op] of [
        ['fetch', 'R'],
        ['add', 'C'],
        ['update', 'U'],
        ['remove', 'D'],
      ]) {
        if (!sql) {
          continue;
        }
        // DDL とエンティティの定義がない場合は、項目の定義からテーブルを作成する
        if (/^sql/i.test(d.serverType) && !tables.has(T.toLowerCase())) {
          mkTable({
            name: T.toLowerCase(),
            schema: d.schema || '',
            comment: '',
            file: f.path,
            line: root.l,
            end: root.e,
            cols: flds
              .filter((x) => !x.a.customSQL && !x.a.includeFrom)
              .map((x) => ({
                n: (x.a.nativeName || x.a.name).toLowerCase(),
                ty: x.a.type || '',
                c: x.a.title || '',
                ...(x.a.primaryKey === 'true' ? { pk: 1 } : {}),
              })),
          });
        }
        const inf = blank();
        const b = [...walk(root)].find((x) => ln(x) === 'operationBinding' && x.a.operationType === k);
        const cs = b && kids(b, 'customSQL')[0];
        if (cs) {
          inf.sqls.push({
            v: { K: new Set(['S:' + text(cs).replace(/\$\w+(\.\w+)*/g, '?')]) },
            ar: [],
            c: [],
            l: cs.l,
            n: 'sql',
          });
        } else {
          inf.ops.push({ op, v: { K: new Set(['N:' + T]) }, l: root.l, n: k });
          if (op !== 'D') {
            for (const x of flds) {
              if (!x.a.customSQL && !x.a.includeFrom) {
                inf.cols.push({ t: T, c: x.a.nativeName || x.a.name, l: x.l, w: op === 'R' ? 0 : op });
              }
            }
          }
          if (/[CU]/.test(op)) {
            for (const x of flds) {
              if (!(op === 'C' && x.a.type === 'sequence')) {
                inf.vals.push({
                  t: T,
                  q: (x.a.nativeName || x.a.name).toLowerCase(),
                  op,
                  e: {
                    k: 'x',
                    o: 'com/smartgwt/client/widgets/form/DynamicForm',
                    n: 'getValue',
                    r: { k: 'x', o: 'sql', n: 'ds', r: null, a: [] },
                    a: [{ k: 'c', v: x.a.name }],
                  },
                  l: x.l,
                  c: [],
                  st: null,
                });
              }
            }
          }
        }
        const id = `ds:${d.ID}.${k}`;
        addVirtual(
          id,
          {
            n: `${d.ID}.${k}（DataSource）`,
            g: d.ID,
            ly: 'repository',
            f: f.path,
            l: root.l,
            e: root.e,
            d: '',
            sig: `<DataSource ID="${d.ID}" serverType="${d.serverType || ''}">`,
            a: [],
          },
          inf,
        );
        const an = node({
          id: `a:DS ${d.ID}.${k}`,
          k: 'api',
          n: `DS ${d.ID}.${k}`,
          m: 'DS',
          p: `${d.ID}.${k}`,
          f: f.path,
          l: root.l,
          e: root.e,
          d: '',
          a: [],
        });
        E(an.id, 'j:' + id, 'call', root.l);
        ops[k] = { a: an.id, v: id };
      }
      dsx.set(d.ID, ops);
      cx.dsf.set(d.ID, {
        api: ops.fetch?.a,
        fields: flds.map((x) => ({
          name: x.a.name,
          title: x.a.title,
          type: x.a.type || 'text',
          length: x.a.length,
          required: x.a.required === 'true' ? true : undefined,
          hidden: x.a.hidden === 'true' || x.a.type === 'sequence',
          options: valueMap(x),
        })),
      });
    }
  }
  Object.assign(cx, { dsOps, DSN, dsOf, WR, dsx });
}

/** サーバーへのリクエストを集め、結果をまとめる。 */
function collectRequests(cx) {
  const { J, hostNode, C, http, navs, ui, comp, E, strs, evs, dsOps, DSN, dsOf, WR, dsx } = cx;

  for (const [id, inf] of J.infos) {
    for (const x of inf.ext || []) {
      if (!(x.n in WR) || !/smartgwt/.test(x.o)) {
        continue;
      }
      const n = hostNode(id);
      const top = (J.mIndex.get(id)?.o || '').split('$')[0];
      if (!n || !WR[x.n]) {
        continue;
      }
      for (const d of dsOf(top)) {
        for (const q of dsOps.get(d) || []) {
          if (q.k === 'ALL' || WR[x.n].includes(q.k)) {
            http.push({
              h: n.id,
              l: x.l,
              u: q.u,
              m: q.k === 'ALL' ? (WR[x.n][0] === 'FETCH' ? 'GET' : null) : null,
              txt: x.n,
              rq: [],
              gwt: 1,
            });
          }
        }
      }
      const names = new Set();
      for (const c of C.values()) {
        if (c.name.split('$')[0] === top) {
          for (const m of c.methods) {
            for (const y of J.infos.get(m.id)?.ext || []) {
              if (/DataSource$/.test(y.o) && y.n === 'get') {
                strs(y.a[0]?.e).forEach((s) => names.add(s));
              }
            }
          }
        }
      }
      for (const nm of names) {
        for (const k of WR[x.n]) {
          const q = dsx.get(nm)?.[k.toLowerCase()];
          if (q) {
            E(n.id, q.a, 'http', x.l);
            inf.sites.push({ ids: [q.v], a: [], r: null, l: x.l, c: x.c });
          }
        }
      }
    }
  }
  for (const [cn, l] of dsOps) {
    if (
      ![...J.infos].some(([id, inf]) =>
        (inf.ext || []).some(
          (x) => x.n in WR && WR[x.n] && dsOf((J.mIndex.get(id)?.o || '').split('$')[0]).includes(cn),
        ),
      )
    ) {
      for (const q of l) {
        http.push({
          h: q.n.id,
          l: q.l,
          u: q.u,
          m: DSN[q.k] && q.k !== 'ALL' ? null : null,
          txt: 'DataSource',
          rq: [],
          gwt: 1,
        });
      }
    }
  }
  // JSNI など、対応付けできないもの
  return { http, navs, ui, evs, comp, draw: (asyncM) => gwtScreens({ ...cx, asyncM }) };
}
