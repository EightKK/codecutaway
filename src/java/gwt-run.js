// GWT・SmartGWT の画面の再現。部品を生成・設定・配置する処理を、命令から求めた式を使用して順にたどる。
import { parseDesc } from './classfile.js';
import { libCall, libInit } from './gwt-widgets.js';
import { bindUi } from './gwt-uibinder.js';

const MAX_STEPS = 40_000;
/** 画面の外の処理から1つの値を求めるときに、実行する処理の上限。 */
const MAX_LOOKUP = 2000;
const MAX_DEPTH = 26;
/** ライブラリーの処理のうち、受け取った値の内容をそのまま返すもの。 */
const SAME =
  /^(valueOf|toString|trim|strip|intValue|longValue|doubleValue|booleanValue|floatValue|shortValue|byteValue|charValue|toUpperCase|toLowerCase|format|fromString|fromTrustedString|fromSafeConstant|toSafeHtml|asString|htmlEscape|htmlEscapeAllowEntities|requireNonNull|checkNotNull|nullToEmpty|orElse|parseInt|parse|getTime|clone|copyValue|asWidget|asEditor|toArray|stream|iterator|listIterator|values|entrySet|keySet|collect|toList|unmodifiableList|asList|getList|of|ofNullable|sorted|distinct|parseStrict|toPlainString|abs|encode|decode|concat|replace|replaceAll|substring|getAsString)$/;
const EACH = /^(next|get|getFirst|getLast|first|last|elementAt|previous|remove|poll|peek)$/;
const VARY = /^(getRowCount|insertRow|getWidgetCount|getDOMRowCount|getItemCount|getTabCount|numRows)$/;

/** 条件式を、条件の一覧に表示する文字列にする。 */
export function condText(e, consts, d = 0) {
  if (!e || d > 7) {
    return '…';
  }
  const t = (x) => condText(x, consts, d + 1);
  const on = (x) => (!x || x.k === 'this' || (x.k === 'f' && /^this\$/.test(x.n)) ? '' : t(x) + '.');
  switch (e.k) {
    case 'c':
      return typeof e.v === 'string' ? `"${e.v}"` : String(e.v);
    case 'p':
      return e.n || `引数${e.i + 1}`;
    case 'this':
      return 'this';
    case 'f':
      return on(e.r) + e.n.replace(/^val\$/, '');
    case 's':
      return e.n;
    case 'm':
    case 'x': {
      const n = e.n || (/\.([\w$<>]+)\(/.exec(e.id?.[0] || '') || [])[1] || '';
      if (/^(valueOf|booleanValue|intValue|longValue)$/.test(n)) {
        return t(e.r || e.a[0]);
      }
      return `${on(e.r)}${n}(${(e.a || []).slice(0, 4).map(t).join(', ')})`;
    }
    case 'cmp':
      return `${t(e.a[0])} ${e.o} ${t(e.a[1])}`;
    case 'and':
    case 'or':
      return e.a
        .map((x) => (/^(and|or)$/.test(x?.k) ? `(${t(x)})` : t(x)))
        .join(e.k === 'and' ? ' && ' : ' || ')
        .slice(0, 180);
    case 'not':
      return `!${/^(cmp|and|or)$/.test(e.a?.k) ? `(${t(e.a)})` : t(e.a)}`;
    case 'calc':
      return e.a.map(t).join(` ${e.n} `);
    case 'cat':
      return '文字列';
    case 'new':
      return `new ${e.o.split(/[/$]/).pop()}`;
    case 'is':
      return `${t(e.r ?? e.a)} instanceof ${String(e.t ?? e.o ?? '')
        .split(/[/$]/)
        .pop()}`;
    default:
      return '…';
  }
}
/** 否定の条件を、元の条件と「満たさない」の組にする。 */
function polar(c) {
  if (c.k === 'not') {
    const p = polar(c.a);
    return { c: p.c, neg: !p.neg };
  }
  const o = c.k === 'cmp' && { '!=': '==', '>=': '<', '<=': '>' }[c.o];
  return o ? { c: { ...c, o }, neg: true } : { c, neg: false };
}
const loops = (c, d = 0) =>
  !!c &&
  d < 6 &&
  ((c.k === 'x' && /^(hasNext|hasMoreElements|hasPrevious)$/.test(c.n)) ||
    (c.k === 'alt' && !!c.phi) ||
    (/^(cmp|and|or|calc)$/.test(c.k) && c.a.some((x) => loops(x, d + 1))) ||
    (c.k === 'not' && loops(c.a, d + 1)));

const uiType = (t) => /^L.*;$/.test(t || '') && t.slice(1, -1);

/** 否定を除いた条件と、その文字列。同じ条件を繰り返し評価するため、結果を保存する。 */
const plain = new WeakMap();
function plainCond(c) {
  let r = plain.get(c);
  if (!r) {
    const p = polar(c);
    r = { p, base: condText(p.c) };
    plain.set(c, r);
  }
  return r;
}

export class Run {
  /** env：全画面に共通の情報（gwt-screen.js で作成する）。 */
  constructor(env) {
    Object.assign(this, {
      env,
      os: [],
      ids: new Map(),
      chains: [],
      byKey: new Map(),
      conds: [],
      mode: 'main',
      evt: null,
      steps: 0,
      limit: MAX_STEPS,
      depth: 0,
      stack: [],
      later: [],
      hs: [],
      dialogs: [],
      roots: new Map(),
      done: new Set(),
      statv: new Map(),
      deep: 0,
      // 値を求める処理を、途中で打ち切ったか
      cut: false,
      alts: new Set(),
      sym: new Map(),
      found: new Map(),
      n: 0,
      era: 0,
      eras: 0,
    });
  }

  // ---------- 式の値 ----------

  /** 式の値。分からない場合は undefined（null は返さない）。 */
  ev(e, fr, d = 0) {
    if (!e || d > 40) {
      this.cut ||= !!e;
      return undefined;
    }
    switch (e.k) {
      case 'c':
        return { c: e.v };
      case 'this':
        return fr.self ?? undefined;
      case 'p':
        return fr.arg(e.i) ?? undefined;
      case 'new':
        return this.create(e, fr);
      case 'lam':
        return { lam: e, fr };
      case 'cls':
        return { klass: e.o };
      case 'arr':
        return { arr: e.a.map((x) => this.ev(x, fr, d + 1)), ex: e.a, fr };
      case 'f':
        return this.field(this.ev(e.r, fr, d + 1), e, d) ?? undefined;
      case 's':
        return this.stat(e) ?? undefined;
      case 'm':
        return this.result(e, fr, d) ?? undefined;
      case 'x':
        return this.lib(e, fr, d) ?? undefined;
      case 'alt':
        return this.alt(e, fr, d) ?? undefined;
      case 'cat':
        return { tx: this.cat(e, fr, d) };
      case 'calc': {
        const [a, b] = e.a.map((x) => this.ev(x, fr, d + 1)?.c);
        if (typeof a !== 'number' || (e.a.length > 1 && typeof b !== 'number')) {
          return undefined;
        }
        const v = { '+': a + b, '-': e.a.length > 1 ? a - b : -a, '*': a * b, '/': a / b, '%': a % b }[e.n];
        return Number.isFinite(v) ? { c: e.n === '/' ? Math.trunc(v) : v } : undefined;
      }
      case 'cmp':
      case 'and':
      case 'or':
      case 'not': {
        const v = this.truth(e, fr, d + 1);
        return v === null ? undefined : { c: v ? 1 : 0 };
      }
      default:
        return undefined;
    }
  }

  create(e, fr) {
    const has = fr.memo.get(e);
    if (has) {
      return has;
    }
    if (/^java\/lang\/StringBu(ild|ff)er$/.test(e.o)) {
      // Java 8 以前のコンパイラーは、文字列の連結を StringBuilder の処理に変換する
      return { tx: this.join((e.sb || e.a || []).map((x) => this.textE(x, fr, this.ev(x, fr, 2)))) };
    }
    if (/^java\/util\/(Date|GregorianCalendar)$/.test(e.o)) {
      return e.a?.length === 1 ? this.ev(e.a[0], fr) : { now: 1 };
    }
    let v;
    if (/^java\/util\/\w*(List|Set|Vector|Queue|Deque|Stack|Collection)$/.test(e.o)) {
      v = { list: [], from: e.a?.length === 1 ? this.ev(e.a[0], fr) : null };
    } else if (/^java\/util\/\w*Map$/.test(e.o)) {
      v = { map: [] };
    } else if (/^java\//.test(e.o) || fr.sym) {
      return undefined;
    } else {
      v = this.make(e.o, fr);
    }
    fr.memo.set(e, v);
    if (fr.stat) {
      this.construct(v, e, fr);
    }
    return v;
  }
  /** 部品のインスタンス。lib は、最も近いライブラリーのクラスの名前。 */
  make(o, fr, l) {
    const { env } = this;
    const lib = env.libOf(o);
    return {
      o,
      cls: env.C.get(o) || null,
      lib: env.nameOf(lib),
      pkg: lib,
      sg: /^com\/smartgwt\//.test(lib),
      f: fr.file ?? 0,
      l: l || fr.line || 1,
      no: ++this.n,
      flds: new Map(),
      kids: [],
      p: {},
      st: {},
      c: [],
      hs: [],
      ev: [],
      at: this.conds.slice(),
      lp: this.looping(),
      era: this.era,
    };
  }
  construct(v, e, fr) {
    if (v.o === undefined) {
      return;
    }
    const a = (e.a || []).map((x) => this.ev(x, fr));
    if (v.cls && e.id) {
      this.call(e.id, v, a);
    } else if (!v.cls) {
      libInit(this, v, a, { a: e.a || [], l: v.l }, fr);
    }
  }

  field(r, e, d) {
    if (r?.d) {
      return this.prop(r, e.n);
    }
    if (r?.flds) {
      const v = r.flds.get(e.n);
      if (v !== undefined) {
        return v;
      }
      const f = this.env.fieldOf(r.cls, e.n);
      const inj = f && this.injected(r, f);
      if (inj) {
        return inj;
      }
      if (this.mode === 'main' && f && !r.loose) {
        return { c: /^[L[]/.test(f.d) ? null : 0 };
      }
    }
    return this.assigned(e.o, e.n, d);
  }
  /** DI で設定する部品は、クラスから作成する。 */
  injected(r, f) {
    if (!f.anns.some((a) => /\/Inject;?$/.test(a.t))) {
      return null;
    }
    return this.byType(uiType(f.d), (v) => r.flds.set(f.n, v));
  }
  byType(o, keep) {
    const { env } = this;
    const c = env.C.get(o);
    if (!o || !env.isUi(o) || (c && c.acc & 0x600) || this.depth > MAX_DEPTH) {
      return null;
    }
    const v = this.make(o, { file: env.fileOf(o), line: env.lineOf(o) });
    keep?.(v);
    const m = c?.methods.filter((x) => x.n === '<init>').sort((a, b) => a.d.length - b.d.length);
    const k = m?.find((x) => x.anns.some((a) => /\/Inject;?$/.test(a.t))) || m?.[0];
    if (k) {
      this.call(
        k.id,
        v,
        parseDesc(k.d).a.map((t) => this.byType(uiType(t)) || undefined),
      );
    } else if (!c) {
      libInit(this, v, [], { a: [], l: v.l }, { file: v.f });
    }
    return v;
  }
  /** 画面を組み立てる処理の外で設定するフィールドの値。設定する箇所から求める。 */
  assigned(o, n, d) {
    const key = `${o}.${n}`;
    if (this.found.has(key) || this.env.none.has(key)) {
      return this.found.get(key);
    }
    if (this.deep > 5 || d > 30) {
      this.cut = true;
      return undefined;
    }
    const back = this.enter();
    let v;
    for (const x of (this.env.sets.get(key) || []).slice(0, 4)) {
      const y = this.ev(x.e, this.symbolic(x.id), d + 1);
      if (y?.d || y?.tx) {
        v = y;
        break;
      }
    }
    this.keep(key, v);
    back();
    return v;
  }
  /** 画面の外の処理から値を求める。処理の件数は、画面を組み立てる処理とは別に数える。 */
  enter() {
    const { cut, steps, limit, over } = this;
    this.cut = false;
    if (!this.deep++) {
      this.limit = steps + MAX_LOOKUP;
    }
    return () => {
      if (!--this.deep) {
        Object.assign(this, { steps, limit, over });
      }
      this.cut ||= cut;
    };
  }
  /**
   * 求めた値を保存する。途中で打ち切った場合（this.cut）は、値がないことを保存しない。
   * 最後まで調べて値がない場合は、結果が画面によって変わらないため、すべての画面で共有する。
   * 処理の上限まで調べて値がない場合も、同じ結果になるため共有する。
   */
  keep(key, v) {
    if (v === undefined && (!this.cut || (this.deep === 1 && this.steps > this.limit))) {
      this.env.none.add(key);
    } else if (v !== undefined || this.deep === 1) {
      this.found.set(key, v);
    }
  }
  /** 呼び出し元が分からないメソッドの引数。呼び出す箇所から求める。 */
  passed(id, i) {
    const { env } = this;
    const api = env.callbacks.get(id);
    if (api) {
      return i === api.i ? env.dataOf(api.id) : undefined;
    }
    const key = `${id}#${i}`;
    if (this.found.has(key) || env.none.has(key)) {
      return this.found.get(key);
    }
    if (this.deep > 5) {
      this.cut = true;
      return undefined;
    }
    const back = this.enter();
    let v;
    for (const x of (env.callers.get(id) || []).slice(0, 6)) {
      if (x.id === id) {
        continue;
      }
      const y = this.ev(x.a[i], this.symbolic(x.id), 1);
      if (y?.d || y?.tx) {
        v = y;
        break;
      }
    }
    this.keep(key, v);
    back();
    return v;
  }
  symbolic(id) {
    if (!this.sym.has(id)) {
      this.sym.set(id, { ...this.frame(id, undefined, null), sym: 1 });
    }
    return this.sym.get(id);
  }

  stat(e) {
    const k = `${e.o}.${e.n}`;
    if (!this.statv.has(k)) {
      this.statv.set(k, { st: e.n, so: e.o });
      const x = this.env.J.statics.get(k);
      if (x) {
        const v = this.ev(x, { ...this.frame(`${e.o}.<clinit>()V`, undefined, []), stat: 1 });
        if (v !== undefined) {
          this.statv.set(k, v);
        }
      }
    }
    return this.statv.get(k);
  }

  prop(r, n) {
    return { d: { ...r.d, p: [...r.d.p, n] } };
  }

  /** プロジェクトのメソッドの戻り値。 */
  result(e, fr, d) {
    if (fr.ret.has(e)) {
      return fr.ret.get(e);
    }
    const { env } = this;
    const id = e.id[0];
    const m = env.J.mIndex.get(id);
    const args = () => e.a.map((x) => this.ev(x, fr, d + 1));
    const bundled = env.bundled(id, m);
    if (bundled) {
      return bundled.msg ? { tx: this.message(bundled.msg, args()) } : bundled;
    }
    const r = e.r ? this.ev(e.r, fr, d + 1) : undefined;
    if (r?.d) {
      return this.prop(r, env.propOf(id, m));
    }
    if (!m || (fr.sym && this.deep > 4)) {
      this.cut ||= !!m;
      return undefined;
    }
    const to = this.dispatch(e.id, r, fr);
    const { cut } = this;
    this.cut = false;
    const v = to && this.call(to, r, args());
    if (fr.sym ? v === undefined && !this.cut : v !== undefined) {
      fr.ret.set(e, v);
    }
    this.cut ||= cut;
    if (v !== undefined) {
      return v;
    }
    const p = !r && !m.code?.length ? null : env.propOf(id, m, 1);
    const t = !r && p && env.typed(m.o);
    return t ? { d: { ...t, p: [p] } } : undefined;
  }
  message(t, a) {
    const l = t.replace(/''/g, "'").split(/\{(\d+)(?:,[^}]*)?\}/);
    return this.join(l.map((x, i) => (i % 2 ? this.text(a[+x]) || { o: [] } : x)));
  }

  /** 実際に呼び出すメソッド。オーバーライドしている場合は、部品のクラスのメソッドを返す。 */
  dispatch(ids, r, fr) {
    const { mIndex } = this.env.J;
    const m = mIndex.get(ids[0]);
    if (!m) {
      return null;
    }
    if (r?.cls && !(m.acc & 8) && m.n !== '<init>') {
      const at = mIndex.get(fr.id);
      // super.メソッド() の呼び出し
      if (at && at.n === m.n && at.d === m.d && r === fr.self && at.o !== m.o) {
        return ids[0];
      }
      for (let c = r.cls; c; c = this.env.C.get(c.sup)) {
        const x = c.methods.find((z) => z.n === m.n && z.d === m.d && z.code);
        if (x) {
          return x.id;
        }
      }
    }
    return ids.find((i) => this.env.J.infos.has(i)) || null;
  }

  alt(e, fr, d) {
    if (e.c && !e.phi) {
      const t = this.truth(e.c, fr, d + 1);
      if (t !== null) {
        return this.ev(e.a[t ? 0 : 1], fr, d + 1);
      }
    }
    if (this.alts.has(e)) {
      this.cut = true;
      return undefined;
    }
    this.alts.add(e);
    const l = e.a.map((x) => this.ev(x, fr, d + 1)).filter((x) => x !== undefined);
    this.alts.delete(e);
    const w = [...new Set(l.filter((x) => x?.kids))];
    if (w.length > 1) {
      const c = e.c && polar(e.c);
      return {
        many: w.map((v, i) => [
          v,
          {
            key: `${fr.id}:${c ? condText(c.c) : `alt${w[0].no}`}`,
            t: c ? condText(i ? { k: 'not', a: e.c } : e.c) : `${v.o.split(/[/$]/).pop()} を表示`,
            i: i ? 1 + (c ? 0 : i - 1) : 0,
            f: v.f,
            l: w[0].l,
          },
        ]),
      };
    }
    return (
      l.find((x) => x.kids || x.d || (x.tx && typeof x.tx !== 'string')) ||
      l.find((x) => x.c !== null && x.c !== '') ||
      l[0]
    );
  }

  /** ライブラリーの処理の戻り値。 */
  lib(e, fr, d) {
    const { n } = e;
    const ev = (x) => this.ev(x, fr, d + 1);
    if (VARY.test(n)) {
      if (!fr.memo.has(e)) {
        const r = ev(e.r);
        fr.memo.set(e, r?.kids ? { c: r.rows ? r.rows.size : r.kids.length } : undefined);
      }
      return fr.memo.get(e);
    }
    const o = this.env.nameOf(e.o);
    if (o === 'GWT' && n === 'create') {
      const k = ev(e.a[0])?.klass;
      if (!fr.memo.has(e)) {
        fr.memo.set(e, (k && this.byType(k)) || { iface: k });
      }
      return fr.memo.get(e);
    }
    if (/^Root(Layout)?Panel$|^Viewport$/.test(o) && n === 'get') {
      const id = e.a[0] ? ev(e.a[0])?.c : '';
      return this.root(typeof id === 'string' ? id : '');
    }
    const r = e.r ? ev(e.r) : undefined;
    if (n === 'createAndBindUi') {
      if (!fr.memo.has(e)) {
        fr.memo.set(e, bindUi(this, ev(e.a[0]), e.o));
      }
      return fr.memo.get(e);
    }
    if (/^(getFlexCellFormatter|getCellFormatter|getRowFormatter|getColumnFormatter)$/.test(n) && r?.kids) {
      return { fmt: /Row/.test(n) ? 'row' : /Column/.test(n) ? 'col' : 'cell', of: r };
    }
    if (n === 'getElement' || (n === 'getStyle' && !r?.styleOf)) {
      return r?.kids ? { styleOf: r } : r;
    }
    if (n === 'getStyle') {
      return r;
    }
    if (o === 'DataSource' && n === 'get') {
      const id = ev(e.a[0])?.c;
      return typeof id === 'string' ? { ds: id } : undefined;
    }
    if (o === 'String' && n === 'format') {
      const l = ev(e.a.at(-1))?.arr || [];
      let i = 0;
      const t = ev(e.a[0])?.c;
      return typeof t === 'string'
        ? { tx: this.join(t.split(/(%[-\d.,]*[a-zA-Z])/).map((x, j) => (j % 2 ? this.text(l[i++]) || { o: [] } : x))) }
        : undefined;
    }
    if (r?.d) {
      if (/^(size|length|getLength|getTotalLength|getResultSize)$/.test(n)) {
        return this.prop(r, 'length');
      }
      if (EACH.test(n) || SAME.test(n)) {
        const k = n === 'get' && e.a[0] ? ev(e.a[0])?.c : null;
        return typeof k === 'string' ? this.prop(r, k) : r;
      }
      const k = e.a[0] && ev(e.a[0])?.c;
      const g = /^(?:get|is)([A-Z]\w*)$/.exec(n);
      return typeof k === 'string'
        ? this.prop(r, k)
        : g && !/^(Attribute|Data|Class|Value|Key)/.test(g[1])
          ? this.prop(r, g[1][0].toLowerCase() + g[1].slice(1))
          : /^get(Value|Key|Data)$/.test(n)
            ? r
            : undefined;
    }
    const items = r?.arr || r?.list || (r?.map && r.map.map((x) => x[1]));
    if (items) {
      if (n === 'size') {
        return { c: items.length };
      }
      if (n === 'keySet') {
        return { list: r.map.map((x) => x[0]) };
      }
      if (EACH.test(n)) {
        const i = e.a[0] ? ev(e.a[0]) : undefined;
        if (r.map && i) {
          return r.map.find((x) => x[0]?.c === i.c)?.[1];
        }
        if (!items.length && r.from) {
          return r.from.arr ? { all: r.from.arr } : r.from;
        }
        return typeof i?.c === 'number' && !loops(e.a[0]) ? items[i.c] : { all: items };
      }
      return SAME.test(n) ? r : undefined;
    }
    if (r?.all) {
      return SAME.test(n) ? r : undefined;
    }
    if (r?.img || n === 'createImage' || /^AbstractImagePrototype$/.test(o)) {
      const v = r?.img ? r : ev(e.a[0]);
      return v;
    }
    if (r?.kids) {
      if (r.lib === 'SafeHtmlBuilder') {
        return { tx: this.join(r.p.parts || []), html: 1 };
      }
      if (/^(getWidget|getMember|getItem|getField|getTab|getMenuItem|getSection|getColumn|getHeader)$/.test(n)) {
        const k = e.a.length === 1 ? ev(e.a[0])?.c : undefined;
        const c =
          typeof k === 'string'
            ? r.kids.find((x) => x.v.p?.name === k || x.v.p?.id === k)
            : r.kids[typeof k === 'number' ? k : 0];
        return c?.v;
      }
      if (/^(asWidget|getThis|asEditor)$/.test(n)) {
        return r;
      }
      if (/^get(Text|Title|HTML|Html|Caption|Name|FieldLabel)$/.test(n)) {
        const v = r.p[n === 'getName' ? 'name' : 'text'] ?? r.p.title;
        return v === undefined ? undefined : { tx: v };
      }
      return undefined;
    }
    if (SAME.test(n)) {
      const l = r === undefined && e.a.length ? e.a.map(ev) : [r];
      return /^(asList|of)$/.test(n) && l.length > 1 ? { list: l } : l.find((x) => x?.d || x?.tx) || l[0];
    }
    return undefined;
  }
  root(id) {
    if (!this.roots.has(id)) {
      const o = this.make('com/google/gwt/user/client/ui/RootPanel', {});
      o.p.id = id;
      o.at = [];
      this.roots.set(id, o);
    }
    return this.roots.get(id);
  }

  // ---------- 条件 ----------

  /** 条件が成立するか。分からない場合は null。 */
  truth(c, fr, d = 0) {
    if (!c || d > 12) {
      this.cut ||= !!c;
      return null;
    }
    if (c.k === 'not') {
      const v = this.truth(c.a, fr, d + 1);
      return v === null ? null : !v;
    }
    if (c.k === 'and' || c.k === 'or') {
      const z = c.k === 'or';
      let r = !z;
      for (const x of c.a) {
        const v = this.truth(x, fr, d + 1);
        if (v === z) {
          return z;
        }
        r = v === null ? null : r;
      }
      return r;
    }
    if (c.k === 'cmp') {
      const [a, b] = c.a.map((x) => this.ev(x, fr, d + 1));
      const eq = /^[!=]=$/.test(c.o);
      const nul = (x) => x && x.c === null;
      if (eq && (nul(a) || nul(b))) {
        const x = nul(a) ? b : a;
        if (!x || x.st) {
          return null;
        }
        return nul(x) === (c.o === '==');
      }
      if (eq && a?.st && b?.st) {
        return (a.st === b.st && a.so === b.so) === (c.o === '==');
      }
      if (a?.c === undefined || b?.c === undefined || typeof a.c === 'string') {
        return null;
      }
      const [x, y] = [Number(a.c), Number(b.c)];
      return { '==': x === y, '!=': x !== y, '<': x < y, '>=': x >= y, '>': x > y, '<=': x <= y }[c.o] ?? null;
    }
    if (c.k === 'x' && /^equals(IgnoreCase)?$/.test(c.n)) {
      const [a, b] = [this.ev(c.r, fr, d + 1), this.ev(c.a[0], fr, d + 1)];
      return typeof a?.c === 'string' && typeof b?.c === 'string' ? a.c === b.c : null;
    }
    return this.truthOf(this.ev(c, fr, d + 1));
  }

  /** 実行する条件の一覧。成立しない場合は false。 */
  region(l, fr) {
    let out = null;
    for (const r of l || []) {
      const { c } = r;
      if (!c) {
        continue;
      }
      if (c.k === 'case') {
        const v = this.ev(c.e, fr);
        const k = v?.c ?? v?.st;
        if (k !== undefined && k !== null) {
          if (c.v ? !c.v.some((x) => String(x) === String(k)) : c.x?.some((x) => String(x) === String(k))) {
            return false;
          }
          continue;
        }
        const t = condText(c.e);
        (out ||= []).push({
          key: `${fr.id}:case ${t}`,
          t: c.v ? `${t} = ${c.v.join('、')}` : `${t} がそれ以外`,
          f: fr.file,
          l: fr.line,
        });
        continue;
      }
      if (loops(c)) {
        (out ||= []).push({ loop: 1 });
        continue;
      }
      const t = this.truth(c, fr);
      if (t === false) {
        return false;
      }
      if (t === null) {
        const { p, base } = plainCond(c);
        (out ||= []).push({
          key: `${fr.id}:${base}`,
          t: p.neg ? condText(c) : base,
          f: fr.file,
          l: fr.line,
          neg: p.neg,
        });
      }
    }
    return out;
  }
  looping() {
    return this.conds.some((x) => x.loop);
  }
  truthOf(v) {
    return v?.c === 0 || v?.c === false ? false : v?.c === 1 || v?.c === true ? true : null;
  }
  /** ダイアログなどを開く処理。 */
  open(o) {
    if (o !== this.top && this.mode !== 'fill' && !this.dialogs.some((x) => x.o === o) && this.dialogs.length < 40) {
      this.dialogs.push({ o, evt: this.evt, w: this.conds.filter((c) => !c.loop) });
    }
  }

  /** 条件を、画面の「条件によって変わる表示」の番号にする。 */
  chain(c) {
    let g = this.byKey.get(c.key);
    if (!g) {
      g = { no: this.chains.length, c: [], d: c.d ?? 0, f: c.f ?? 0, l: c.l || 1, ...(c.sel ? { sel: 1 } : {}) };
      this.byKey.set(c.key, g);
      this.chains.push(g);
    }
    if (c.i !== undefined) {
      g.c[c.i] ??= c.t.slice(0, 200);
      return [g.no, c.i];
    }
    let i = g.c.indexOf(c.t.slice(0, 200));
    if (i < 0) {
      i = g.c.push(c.t.slice(0, 200)) - 1;
    }
    return [g.no, i];
  }

  // ---------- 文字列 ----------

  origin(o) {
    const k = JSON.stringify([o.k, o.a, o.u, o.p, o.t]);
    if (!this.ids.has(k)) {
      this.ids.set(k, this.os.length);
      this.os.push(o);
    }
    return { o: [this.ids.get(k)] };
  }
  /** 値を、画面に表示する文字列（取得元を含む）にする。 */
  text(v) {
    if (v === undefined || v === null || v.c === null) {
      return '';
    }
    if (v.tx !== undefined) {
      return v.tx;
    }
    if (v.d) {
      const { a, m, u, p, g } = v.d;
      return this.origin({ k: 'resp', m, u, a, p, ...(g ? { g } : {}) });
    }
    if (v.now) {
      return this.origin({ k: 'now', p: [], t: '' });
    }
    const l = v.all || (v.many && v.many.map((x) => x[0]));
    if (l) {
      return this.text(l[0]);
    }
    return v.c === undefined ? '' : typeof v.c === 'boolean' ? '' : String(v.c);
  }
  /** 値が決まらない式は、式の名前を表示する。 */
  textE(e, fr, v = this.ev(e, fr)) {
    const t = this.text(v);
    if (t !== '' || !e || v?.c !== undefined || v?.kids || v?.st || v?.img || this.env.isText(e)) {
      return t;
    }
    const n = this.nameOf(e);
    return n ? this.origin({ k: 'other', p: [], t: n }) : '';
  }
  nameOf(e, d = 0) {
    if (!e || d > 4) {
      return '';
    }
    if (e.k === 'f' || e.k === 'p') {
      return (e.n || '').replace(/^(val\$|this\$\d+)/, '');
    }
    if (e.k === 'm' || e.k === 'x') {
      const n = e.n || (/\.([\w$]+)\(/.exec(e.id?.[0] || '') || [])[1] || '';
      const g = /^(?:get|is)([A-Z]\w*)$/.exec(n);
      return g && !/^(Text|Value|HTML)$/.test(g[1])
        ? g[1][0].toLowerCase() + g[1].slice(1)
        : e.r || e.a?.[0]
          ? this.nameOf(e.r || e.a[0], d + 1)
          : '';
    }
    return e.k === 'alt' ? this.nameOf(e.a[0], d + 1) : '';
  }
  cat(e, fr, d) {
    let i = 0;
    const l = [];
    for (const c of e.r.split(/(\u0001)/)) {
      if (c === '\u0001') {
        const x = e.a[i++];
        l.push(this.textE(x, fr, this.ev(x, fr, d + 1)));
      } else {
        l.push(c);
      }
    }
    return this.join(l);
  }
  join(l) {
    const o = [];
    for (const x of l.flatMap((y) => (y?.x ? y.x : [y]))) {
      if (x === '' || x === undefined) {
        continue;
      }
      if (typeof x === 'string' && typeof o.at(-1) === 'string') {
        o[o.length - 1] += x;
      } else {
        o.push(x);
      }
    }
    return o.length === 0 ? '' : o.length === 1 ? o[0] : { x: o };
  }

  // ---------- 実行 ----------

  frame(id, self, args) {
    const o = this.env.J.mIndex.get(id)?.o || id.split('.')[0];
    const fr = { id, o, self, memo: new Map(), ret: new Map(), file: this.env.fileOf(o), line: 1 };
    fr.arg = (i) => {
      return args ? args[i] : this.passed(id, i);
    };
    return fr;
  }

  /** メソッドを実行し、戻り値を返す。 */
  call(id, self, args) {
    const info = this.env.J.infos.get(id);
    if (!info || this.depth > MAX_DEPTH || this.stack.filter((x) => x === id).length > 1) {
      this.cut ||= !!info;
      return undefined;
    }
    this.done.add(id);
    const fr = this.frame(id, self, args);
    const { conds } = this;
    this.depth++;
    this.stack.push(id);
    for (const s of this.env.seq(info)) {
      if (++this.steps > this.limit) {
        this.over = this.cut = true;
        break;
      }
      const c = this.region(s.x.c, fr);
      if (c === false) {
        continue;
      }
      fr.line = s.x.l || fr.line;
      if (c) {
        c.forEach((y) => (y.l = y.l && y.l > 1 ? y.l : fr.line));
      }
      this.conds = c ? [...conds, ...c] : conds;
      this[s.t](s.x, fr);
    }
    this.conds = conds;
    let out;
    for (const r of info.rets) {
      if (this.region(r.c, fr) === false) {
        continue;
      }
      const v = this.ev(r.e, fr);
      if (v !== undefined && (out === undefined || out.c === null || (v.kids && !out.kids))) {
        out = v;
      }
    }
    this.stack.pop();
    this.depth--;
    return out;
  }

  fld(x, fr) {
    const v = this.ev(x.e, fr) ?? undefined;
    if (v && fr.self?.flds) {
      this.setField(fr.self, x.n, v, fr.o);
    }
  }
  setField(o, n, v, cls) {
    o.flds.set(n, v);
    if (v.kids && !/\$/.test(n)) {
      v.key ??= `${cls || o.o}.${n}`;
    }
  }
  mut(x, fr) {
    const r = this.ev(x.r, fr);
    if (!r) {
      return;
    }
    const v = this.ev(x.a[0], fr) ?? undefined;
    if (x.k === 'fld' && r.flds) {
      if (v !== undefined && !(this.mode === 'fill' && r.flds.has(x.q))) {
        this.setField(r, x.q, v, x.r.k === 'this' ? fr.o : r.o);
      }
    } else if (x.k === 'add' && r.list && v !== undefined) {
      if (r.list.length < 500 && this.mode !== 'fill') {
        r.list.push(v);
      }
    } else if (x.k === 'all' && r.list) {
      const l = v?.arr || v?.list;
      if (l) {
        r.list.push(...l);
      } else {
        r.from ??= v;
      }
    } else if (x.k === 'put' && r.map && r.map.length < 500) {
      r.map.push([v, this.ev(x.a[1], fr)]);
    }
  }

  site(q, fr) {
    if (q.cb || q.lam || q.rpc) {
      return;
    }
    const { env } = this;
    const m = env.J.mIndex.get(q.ids[0]);
    const api = q.ids.map((i) => env.asyncM.get(i)).find(Boolean);
    if (api) {
      const d = env.dataOf(api.id);
      if (api.inst || !api.drop) {
        q.e && fr.ret.set(q.e, { req: d });
      } else {
        this.wait(this.ev(q.a.at(-1), fr), d);
      }
      return;
    }
    if (!m || env.bundled(q.ids[0], m)) {
      return;
    }
    const r = q.r ? this.ev(q.r, fr) : undefined;
    if (r?.d) {
      return;
    }
    const args = q.a.map((x) => this.ev(x, fr));
    if (m.n === '<init>') {
      if (r?.kids) {
        if (r !== fr.self) {
          r.l = fr.line;
          r.f = fr.file ?? r.f;
        }
        this.call(q.ids[0], r, args);
      }
      return;
    }
    const to = this.dispatch(q.ids, r, fr);
    if (!to) {
      return;
    }
    const v = this.call(to, r, args);
    if (q.e && v !== undefined) {
      fr.ret.set(q.e, v);
    }
  }
  /** 応答を受け取る処理は、画面を組み立てた後に実行する。 */
  wait(cb, d) {
    if (cb && this.later.length < 60) {
      this.later.push({ cb, d, evt: this.evt, era: this.era });
    }
  }

  ext(x, fr) {
    const args = x.a.map((a) => this.ev(a?.e, fr));
    const ax = { a: x.a.map((a) => a?.e), l: x.l, x };
    if (x.n === '<init>') {
      const o = x.recv?.self ? fr.self : this.ev(x.recv?.e, fr);
      if (o?.kids) {
        if (!x.recv?.self) {
          o.l = x.l || o.l;
          o.f = fr.file ?? o.f;
        }
        libInit(this, o, args, ax, fr);
      }
      return;
    }
    if (/^schedule(Deferred|Finally|Entry)?$/.test(x.n) && args[0] && (args[0].lam || args[0].cls)) {
      this.later.push({ cb: args[0], evt: this.evt, era: this.era });
      return;
    }
    const r = x.recv ? (x.recv.self ? fr.self : this.ev(x.recv.e, fr)) : undefined;
    if (r?.req) {
      if (x.n === 'fire' || x.n === 'to') {
        this.wait(args[0], r.req);
      } else if (x.e) {
        fr.ret.set(x.e, r);
      }
      return;
    }
    for (const o of r?.all || (r?.many ? r.many.map((y) => y[0]) : [r])) {
      if (o) {
        libCall(this, o, x.n, args, ax, fr);
      }
    }
  }

  /** イベントの処理や、応答を受け取る処理を実行する。 */
  invoke(h, re, args = []) {
    if (h?.mid) {
      this.call(h.mid, h.self, args);
    } else if (h?.lam) {
      const e = h.lam;
      if (!e.id) {
        return;
      }
      const cap = e.cap.map((x) => this.ev(x, h.fr));
      const self = e.inst ? cap.shift() : undefined;
      this.call(e.id, self, [...cap, ...args]);
    } else if (h?.cls) {
      const seen = new Set();
      for (let c = h.cls; c; c = this.env.C.get(c.sup)) {
        for (const m of c.methods) {
          if (m.code && !(m.acc & 0x1040) && re.test(m.n) && !seen.has(m.n)) {
            seen.add(m.n);
            this.call(m.id, h, args);
          }
        }
      }
    }
  }

  /** 応答を受け取る処理のうち、未実行のものを実行する。 */
  settle() {
    for (let i = 0; this.later.length && i < 80; i++) {
      const { cb, d, evt, era } = this.later.shift();
      const keep = [this.mode, this.evt, this.era];
      this.mode = evt ? 'event' : 'late';
      this.evt = evt;
      this.era = era;
      this.invoke(cb, /^(on(Success|ResponseReceived|Response|FulfilledRequest)|execute|run|callback)$/, d ? [d] : []);
      [this.mode, this.evt, this.era] = keep;
    }
  }
}
