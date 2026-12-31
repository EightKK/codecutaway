// 値と条件を、画面に表示する文にする。
import { NEXT } from '../common/next.js';
import { EMP, S, WHEN, cv, fixed, jq } from './common.js';
import { libCollection, libConvert, libFramework, libSql, libText, libTime } from './library.js';

/** 値と条件を、画面に表示する文にするメソッド。 */
export const textMethods = {
  // ---------- 表示用の文字列 ----------
  nm(t, c) {
    return this.names ? this.names(t, c) : t + '.' + c;
  },

  rq(e) {
    const h = this.map && this.map(e.s, e.p.join('.'));
    if (h) {
      return h;
    }
    return null;
  },

  /** 式を、深さ lm までの文字列にする。それより深い部分は、番号付きの目印に置き換えて返す。map はリクエストの項目を画面の入力に置き換える対応。 */
  peek(e, map, lm = 2, asCond = false) {
    const keep = [this.mk, this.lm, this.map];
    this.mk = { l: [], k: new Map() };
    this.lm = lm;
    this.map = map || null;
    try {
      const s = (asCond && this.cond(e)) || this.tx(e);
      return { s, l: this.mk.l };
    } finally {
      [this.mk, this.lm, this.map] = keep;
    }
  },

  /** 目印。短い式と、分けられない式はそのまま表示するため空を返す。 */
  fold(e) {
    const y = cv(e);
    if (
      !y ||
      !['alt', 'calc', 'm', 'x', 'and', 'or', 'not', 'cmp', 'cat', 'acc', 'f', 'arr', 'mp', 'case', 'is'].includes(e.k)
    ) {
      return '';
    }
    const mk = this.mk;
    this.mk = null;
    const t = this.tx(e, 1);
    this.mk = mk;
    if (t.length <= 28 && !t.includes('…')) {
      return t;
    }
    let i = mk.k.get(t);
    if (i === undefined) {
      i = mk.l.length;
      mk.k.set(t, i);
      mk.l.push(e);
    }
    return `\uE000${i}\uE001`;
  },

  tx(e, d = 0) {
    if (!e) {
      return '';
    }
    if (this.mk && d > this.lm) {
      const z = this.fold(e);
      if (z) {
        return z;
      }
    }
    if (d > 7) {
      return '…';
    }
    const s = (x) => this.tx(x, d + 1);
    switch (e.k) {
      case 'c':
        return e.v === null
          ? e.mb
            ? 'NULL（後から設定する場合がある）'
            : 'NULL'
          : typeof e.v === 'string'
            ? `「${e.v}」`
            : String(e.v);
      case 's':
        if (e.o === 'java/math/BigDecimal') {
          return { __proto__: null, ZERO: '0', ONE: '1', TEN: '10' }[e.n] || e.n;
        }
        if (e.o === 'java/lang/Boolean') {
          return e.n.toLowerCase();
        }
        return e.j ? `${e.j}（${e.n}）` : S(e.o).split('.').pop() + '.' + e.n;
      case 'req': {
        const h = this.rq(e);
        return h ? h.x : 'リクエストの' + (e.p.join('.') || '内容');
      }
      case 'q':
        return e.t ? this.nm(e.t, e.c) : e.c;
      case 'ctx':
        return '処理中の利用者などの情報';
      case 'now':
        return '現在日時';
      case 'gen':
        return `生成した${e.n}`;
      case 'T':
        return e.t;
      case 'cls':
        return S(e.o);
      case 'par':
        return e.n || '引数';
      case 'this':
        return 'this';
      case 'copy':
        return 'コピー元の行の値';
      case '?':
        return e.more ? 'ほか' : e.none ? '該当なし' : '不明';
      case 'arr':
        return this.enums(e.a) || (e.a.length ? e.a.map(s).join('、') : '空の一覧');
      case 'mp':
        return e.e.length ? e.e.map((z) => s(z[0]) + '→' + s(z[1])).join('、') : '空の一覧';
      case 'f':
        return e.r.k === 'this' ? e.n : s(e.r) + '.' + e.n;
      case 'new':
        return S(e.o);
      case 'obj':
        return e.o === 'rec' ? '新しい行' : e.id || e.a ? S(e.o) : '一覧';
      case 'row':
        return `${(e.tb.length ? e.tb : [e.all || '検索結果']).join('・')} の検索結果`;
      case 'lam':
        return this.lt(e, EMP, d);
      case 'coll':
        return e.n;
      case 'calc':
        return e.a.length === 1
          ? e.n + s(e.a[0])
          : e.n === 'cmp'
            ? `${s(e.a[0])} と ${s(e.a[1])} の比較`
            : `(${s(e.a[0])} ${e.n} ${s(e.a[1])})`;
      case 'alt': {
        const ng = this.guard(e, d);
        if (ng) {
          return ng;
        }
        const es = !e.c && this.enums(e.a, 1);
        if (es) {
          return es;
        }
        const l = e.c ? [] : [...new Set(e.a.map(s))];
        const t = e.c
          ? `${WHEN(this.cond(e.c, d + 1) || '条件')} ${s(e.a[0])}、それ以外は ${s(e.a[1])}`
          : l.join(' または ');
        return d > 0 && (e.c || l.length > 1) ? `（${t}）` : t;
      }
      case 'ses':
        return `${e.lb || 'セッション'}の ${e.n || '内容'}`;
      case 'wid':
        return e.rec ? `画面で選択した行の ${e.n}` : `画面の「${e.n}」`;
      case 'loop':
        return '直前までの値';
      case 'acc': {
        const z = cv(e.i);
        const n = e.a.every((x) => cv(x).k === 'c');
        const zero = (z.k === 'c' && z.v === 0) || (z.k === 's' && z.n === 'ZERO');
        const l = [...new Set(e.a.map(s))].join('、');
        return n
          ? `${s(e.i)} に ${l} を繰り返し加算した値`
          : zero || z.k === '?'
            ? `${l} の${e.sum ? '合計' : '累計'}`
            : `${s(e.i)} に ${l} を累計した値`;
      }
      case 'cat': {
        let i = 0;
        return (
          '「' +
          [...e.r]
            .map((c) => {
              if (c !== '\u0001') {
                return c;
              }
              const z = cv(e.a[i++]);
              return z?.k === 'c' && z.v !== null ? z.v : '{' + s(z) + '}';
            })
            .join('') +
          '」'
        );
      }
      case 'm':
        if (/\.valueOf\(Ljava\/lang\/String;\)/.test(e.id) && e.a.length === 1) {
          return this.tx(e.a[0], d);
        }
        if (/\.equals\(Ljava\/lang\/Object;\)Z$/.test(e.id) && e.r && e.a.length === 1) {
          return `${s(e.r)} = ${s(e.a[0])}`;
        }
        if (e.v && !e.a.length) {
          const t = this.tx(e.v, d + 1);
          if (t.length < 260) {
            return t;
          }
        }
        return e.v && ['alt', 'cat', 'calc', 'x'].includes(e.v.k) && d < 2 && this.tx(e.v, 4).length < 60
          ? this.tx(e.v, d + 1)
          : (this.mk ? '' : this.mres(e, d)) ||
              `${S(e.id.split('.')[0]).split('.').pop()}.${e.id.split('.')[1]?.split('(')[0]}(${e.a
                .map(s)
                .join('、')
                .slice(0, this.mk ? 1e6 : 160)})`;
      case 'x':
        return this.xt(e, d);
      case 'not':
      case 'cmp':
      case 'and':
      case 'or':
      case 'is':
      case 'case':
        return this.cond(e, d);
      default:
        return '不明';
    }
  },

  /** 「X がない場合は NULL、それ以外は X」のような、NULL の確認だけの条件は省略する。 */
  guard(e, d) {
    if (!e.c || e.a.length !== 2) {
      return '';
    }
    let c = cv(e.c);
    let neg = 0;
    while (c?.k === 'not') {
      c = cv(c.a);
      neg ^= 1;
    }
    const nul = (x) => {
      const y = cv(x);
      return y?.k === 'c' && (y.v === null || y.v === '');
    };
    let t = null;
    let em = '';
    if (c?.k === 'or' && c.a.length === 2) {
      const g = c.a.map((x) => this.guard({ k: 'alt', c: x, a: e.a }, d));
      if (g[0] && g[1] && !neg) {
        return g[1].length > g[0].length ? g[1] : g[0];
      }
      return '';
    }
    if (c?.k === 'cmp' && c.a?.length === 2 && cv(c.a[1])?.k === 'c' && cv(c.a[1]).v === null) {
      t = c.a[0];
      if (c.o === '!=') {
        neg ^= 1;
      }
    } else if (c?.k === 'x' && c.a.length <= 1 && /^(isNull|isBlank|isEmpty)$/.test(c.n)) {
      t = c.r || c.a[0];
      em = c.n === 'isNull' ? '' : '空';
    } else if (c?.k === 'x' && /^(nonNull|isNotNull|hasText|hasLength|isNotBlank|isNotEmpty)$/.test(c.n)) {
      t = c.r || c.a[0];
      neg ^= 1;
      em = /ull/.test(c.n) ? '' : '空';
    } else if (c?.k === 'is') {
      const [y, n] = neg ? [e.a[1], e.a[0]] : e.a;
      const x = this.tx(c.a, 2);
      const v = this.tx(y, d);
      return x.length > 2 && v.includes(x) && (nul(n) || (v === x && cv(n)?.k === 'new')) ? v : '';
    } else {
      return '';
    }
    const [y, n] = neg ? [e.a[1], e.a[0]] : e.a;
    if (!t || !nul(y)) {
      return '';
    }
    const x = this.tx(t, 2);
    const v = this.tx(n, d);
    if (!x || x.length < 3 || !v.includes(x) || x === '…') {
      return '';
    }
    return em && v.replace(/（前後の空白を除去）$/, '') === x ? `${v}（空の場合は NULL）` : v;
  },

  /** 同じ区分の値が並ぶ場合は、区分の名前と最初の値だけを表示する。 */
  enums(l, or) {
    const y = l.map(cv);
    if (this.mk || y.length < 5 || !y.every((x) => x.k === 's' && x.o === y[0].o)) {
      return '';
    }
    const n = (x) => x.j || x.n;
    return `${S(y[0].o).split('.').pop()} の${or ? 'いずれか' : '区分値'}（${y.slice(0, 3).map(n).join('・')} ほか ${y.length - 3} 件）`;
  },

  /** 内容を特定できないメソッドの結果。説明がある場合と、行・項目の名前を渡す場合は、短く表示する。 */
  mres(e, d) {
    const nm = `${S(e.id.split('.')[0]).split('.').pop()}.${e.id.split('.')[1]?.split('(')[0]}`;
    const L = [...(e.r ? [e.r] : []), ...e.a].map(cv);
    const k = L.findIndex((x) => x.k === 'c' && typeof x.v === 'string');
    const w = L.find((x) => x.k === 'row');
    if (w && k >= 0 && L.length <= 3) {
      const c = L[k].v.toLowerCase();
      const t = [...(w.tb || []), w.all].find((z) => z && this.v.tc?.[z]?.includes(c));
      if (t) {
        return this.nm(t, c);
      }
      return `${this.tx(w, d + 1)}の「${L[k].v}」`;
    }
    const doc = this.docOf(e.id);
    if (doc) {
      const a = e.a.map((x) => this.tx(x, d + 1)).join('、');
      return a.length < 40 && d < 2 ? `${nm}(${a})（${doc}）` : `${nm} の結果（${doc}）`;
    }
    if (d > 1) {
      const a = e.a.map((x) => this.tx(x, d + 1)).join('、');
      if (a.length > 60) {
        return `${nm}(…)`;
      }
    }
    return '';
  },

  /** メソッドの説明の最初の文。長い式の代わりに表示する。 */
  docOf(id) {
    if (!this.doc) {
      return '';
    }
    let t = this.docs.get(id);
    if (t === undefined) {
      const d = this.doc(id) || '';
      const q = /@return\s+([^\n@]+)/.exec(d)?.[1] || '';
      const f = (z) =>
        z
          .replace(/\{@\w+\s+([^}]*)\}/g, '$1')
          .replace(/<[^>]+>/g, '')
          .split(/。|\n|（/)[0]
          .trim();
      t = [f(d), f(q)].find((z) => z.length > 2 && z.length <= 32 && /[^\x00-\x7f]/.test(z)) || '';
      this.docs.set(id, t);
    }
    return t;
  },

  /** 標準の処理とよく使われるライブラリーの呼び出しを、日本語の表現にする。 */
  lib(e, d) {
    const lx = { self: this, e, d };
    let handled = libFramework(lx);
    if (handled !== NEXT) {
      return handled;
    }
    handled = libConvert(lx);
    if (handled !== NEXT) {
      return handled;
    }
    handled = libText(lx);
    if (handled !== NEXT) {
      return handled;
    }
    handled = libTime(lx);
    if (handled !== NEXT) {
      return handled;
    }
    handled = libCollection(lx);
    if (handled !== NEXT) {
      return handled;
    }
    return libSql(lx);
  },

  /** 関数（ラムダ式）の内容。短く書けない場合は、メソッドの名前にする。 */
  lt(l, c, d) {
    l = cv(l);
    if (l.k === 'lam' && l.g) {
      return this.nm(l.g[0], l.g[1]);
    }
    const y = d < 5 ? this.apply(l, [c, EMP], 3) : null;
    if (y && cv(y).k !== '?' && !cv(y).none) {
      const t = this.cond(y, d + 2) || this.tx(y, d + 2);
      if (t && t.length < 90 && !/該当なし|不明/.test(t)) {
        return t;
      }
    }
    return l.id && /lambda\$/.test(l.id)
      ? `${S(l.id.split('.')[0]).split('.').pop()} の処理`
      : l.o
        ? `${S(l.o).split('.').pop()}.${l.n}`
        : '処理';
  },

  xt(e, d) {
    if (/^(anyMatch|allMatch|noneMatch)$/.test(e.n) && e.r && cv(e.a[0])?.k === 'lam') {
      const c = this.lt(e.a[0], this.content(e.r), d);
      const r = this.tx(e.r, d + 1);
      return {
        anyMatch: `${r} に「${c}」を満たすものがある`,
        allMatch: `${r} のすべてが「${c}」を満たす`,
        noneMatch: `${r} に「${c}」を満たすものがない`,
      }[e.n];
    }
    const s = (x) => this.tx(x, d + 1);
    const r = e.r ? s(e.r) : '';
    const a = e.a;
    const a0 = a[0] ? s(a[0]) : '';
    if (e.o === 'sql' && !/^(max|min|sum|avg|count|coalesce)$/.test(e.n)) {
      return /[^\x00-\x7f]/.test(e.n)
        ? e.n
        : a.length === 2 && /^\W+$/.test(e.n)
          ? `${a0} ${e.n} ${s(a[1])}`
          : {
              __proto__: null,
              upper: `${a0}（大文字に変換）`,
              lower: `${a0}（小文字に変換）`,
              trim: `${a0}（前後の空白を除去）`,
              btrim: `${a0}（前後の空白を除去）`,
              least: `（${a.map(s).join(' と ')} の最小値）`,
              greatest: `（${a.map(s).join(' と ')} の最大値）`,
            }[e.n] || `${e.n}(${a.map(s).join('、')})`;
    }
    const ar = {
      __proto__: null,
      add: '＋',
      plus: '＋',
      subtract: '－',
      minus: '－',
      multiply: '×',
      times: '×',
      mul: '×',
      sub: '－',
      divide: '÷',
      div: '÷',
    }[e.n];
    if (ar && e.r) {
      return `(${r} ${ar} ${a0})`;
    }
    if (
      /^(strip|trim|stripLeading|stripTrailing|toString|name|stripTrailingZeros|normalize|truncatedTo|toInstant|toLocalDate|setScale|toUpperCase|toLowerCase)$/.test(
        e.n,
      ) &&
      e.r
    ) {
      return ['toString', 'name', 'stripTrailingZeros'].includes(e.n)
        ? /^(StringBuilder|StringBuffer)$/.test(r)
          ? '組み立てた文字列'
          : r
        : /^(strip|trim)/.test(e.n)
          ? d > 1
            ? r
            : `${r}（前後の空白を除去）`
          : `${r}（${{ __proto__: null, setScale: '桁数を調整', truncatedTo: '端数を切捨て', toUpperCase: '大文字に変換', toLowerCase: '小文字に変換', toLocalDate: '日付に変換', toInstant: '日時に変換' }[e.n] || e.n}）`;
    }
    if (e.n === 'length' && e.r && (e.o === '[' || e.o === 'java/lang/String')) {
      return `${r} の長さ`;
    }
    if (/^(count|fetchCount|selectCount|counting|size)$/.test(e.n)) {
      return `${e.tb?.length ? e.tb.join('・') + ' の' : r ? r + ' の' : ''}件数`;
    }
    if (e.n === 'fetchExists') {
      return `${(e.tb || []).join('・')} に該当する行があるか`;
    }
    const ag = { __proto__: null, max: '最大値', min: '最小値', sum: '合計', avg: '平均' }[e.n];
    if (ag && (a0 || r)) {
      return e.r && a0 && !jq(e.o) ? `（${r} と ${a0} の${ag}）` : `${a0 || r} の${ag}`;
    }
    if (/^(coalesce|nvl|ifnull)$/.test(e.n)) {
      return (
        a
          .flatMap((x) => (cv(x).k === 'arr' ? cv(x).a : [x]))
          .map(s)
          .join('（NULL の場合は ') +
        '）'.repeat(Math.max(0, a.flatMap((x) => (cv(x).k === 'arr' ? cv(x).a : [x])).length - 1))
      );
    }
    if (/^(noCondition|trueCondition)$/.test(e.n)) {
      return '条件なし';
    }
    const c = this.cond(e, d, true);
    if (c) {
      return c;
    }
    if (/^(ofInstant|atZone|atZoneSameInstant|toLocalDateTime|withZoneSameInstant)$/.test(e.n)) {
      return r && !/^(LocalDate|LocalDateTime|ZonedDateTime)$/.test(r) ? r : a0 || r;
    }
    if (e.n === 'ofPattern') {
      return a0;
    }
    if (e.n === 'format' && e.r && a.length === 1) {
      return `${r}（書式 ${a0.replace(/[「」]/g, '')}）`;
    }
    if (e.n === 'format' && !e.r && a.length > 1) {
      return `${a
        .slice(1)
        .map((x) => s(x))
        .join('、')}（書式 ${a0.replace(/[「」]/g, '')}）`;
    }
    if (e.n === 'signum' || e.n === 'compareTo') {
      return r;
    }
    {
      const z = this.lib(e, d);
      if (z) {
        return z;
      }
    }
    return `${e.r ? r + '.' : S(e.o) + '.'}${e.n}(${a
      .map(s)
      .join('、')
      .slice(0, this.mk ? 1e6 : 160)})`;
  },

  cond(e, d = 0, only) {
    e = e?.k === 'm' && e.v && ['cmp', 'and', 'or', 'not', 'case', 'is'].includes(e.v.k) ? e.v : e;
    const s = (x) => this.tx(x, d + 1);
    const j = (l, w) =>
      l
        .map((x) => {
          const t = this.cond(x, d + 1) || s(x);
          return / または | かつ /.test(t) && l.length > 1 ? `（${t}）` : t;
        })
        .filter(Boolean)
        .join(w);
    if (this.mk && e && d > this.lm + 1) {
      const z = this.fold(e);
      if (z) {
        return z;
      }
    }
    if (!e || d > 8) {
      return '…';
    }
    const NEG = { '==': '!=', '!=': '==', '<': '>=', '>=': '<', '>': '<=', '<=': '>' };
    const SY = { '==': '=', '!=': '≠', '<': '<', '>=': '≧', '>': '>', '<=': '≦' };
    switch (e.k) {
      case 'and':
        return j(
          e.a.filter((x) => fixed(x) !== true),
          ' かつ ',
        );
      case 'or':
        return j(
          e.a.filter((x) => fixed(x) !== false),
          ' または ',
        );
      case 'not': {
        const x = e.a?.k === 'm' && e.a.v ? e.a.v : e.a;
        if (x.k === 'cmp') {
          return this.cond({ ...x, o: NEG[x.o] }, d);
        }
        if (x.k === 'not') {
          return this.cond(x.a, d);
        }
        if (x.k === 'and' || x.k === 'or') {
          return this.cond({ k: x.k === 'and' ? 'or' : 'and', a: x.a.map((z) => ({ k: 'not', a: z })) }, d);
        }
        const N = this.pred(x, d, true);
        return N || `${s(e.a)} ではない`;
      }
      case 'cmp': {
        if (!e.a) {
          return '';
        }
        let [x, y] = e.a.map(cv);
        let o = e.o;
        if (
          y.k === 'c' &&
          (y.v === 0 || y.v === false) &&
          (o === '==' || o === '!=') &&
          ['cmp', 'and', 'or', 'not', 'is', 'case'].includes(x.k)
        ) {
          return this.cond(o === '==' ? { k: 'not', a: x } : x, d);
        }
        if (
          y.k === 'c' &&
          y.v === 0 &&
          x.k === 'alt' &&
          x.a.every((z) => cv(z).k === 'c' && (cv(z).v === 0 || cv(z).v === 1))
        ) {
          return `判定用の変数が ${o === '==' ? 'false' : 'true'}`;
        }
        if (y.k === 'c' && y.v === 0 && x.k === 'x') {
          if (x.n === 'signum') {
            return `${s(x.r)} ${SY[o]} 0`;
          }
          if (/^(compareTo|compare)$/.test(x.n)) {
            return `${s(x.r || x.a[0])} ${SY[o]} ${s(x.r ? x.a[0] : x.a[1])}`;
          }
        }
        if (y.k === 'c' && y.v === null) {
          return `${s(x)} が${o === '==' ? 'ない' : 'ある'}`;
        }
        return `${s(x)} ${SY[o]} ${s(y)}`;
      }
      case 'is':
        return `${s(e.a)} が ${S(e.o)}`;
      case 'case':
        return e.v
          ? `${s(e.e)} が ${e.v.map((v) => this.cn(v)).join('・')}`
          : `${s(e.e)} が ${(e.x || []).map((v) => this.cn(v)).join('・')} 以外`;
      case 'x':
        return this.pred(e, d, false) || (only ? '' : s(e));
      default:
        return only ? '' : s(e);
    }
  },

  cn(v) {
    return String(v);
  },

  pred(e, d, neg) {
    if (e.k !== 'x') {
      return '';
    }
    const s = (x) => this.tx(x, d + 1);
    const r = e.r ? s(e.r) : '';
    const a = e.a.flatMap((x) => (cv(x).k === 'arr' ? cv(x).a : [x]));
    const l = a.map(s);
    const P = (x, y) => (neg ? y : x);
    {
      const q = cv(e.a[0]);
      if (/^(eq|equal|in)$/.test(e.n) && r && q?.k === 'x' && q.n === 'any' && q.a.length) {
        return P(`${r} が ${q.a.map(s).join('・')} のいずれか`, `${r} が ${q.a.map(s).join('・')} 以外`);
      }
    }
    if (e.n === 'fetchExists') {
      return `${(e.tb || []).join('・') || '条件'} に該当する行が${neg ? 'ない' : 'ある'}`;
    }
    switch (e.n) {
      case 'equals':
      case 'eq':
      case 'equal':
      case 'equalsIgnoreCase':
      case 'isEqual':
        return a.length
          ? e.r
            ? P(`${r} = ${l[0]}`, `${r} ≠ ${l[0]}`)
            : P(`${l[0]} = ${l[1]}`, `${l[0]} ≠ ${l[1]}`)
          : '';
      case 'ne':
      case 'notEqual':
        return P(`${r} ≠ ${l[0]}`, `${r} = ${l[0]}`);
      case 'isNull':
        return P(`${r || l[0]} がない`, `${r || l[0]} がある`);
      case 'isNotNull':
      case 'nonNull':
        return P(`${r || l[0]} がある`, `${r || l[0]} がない`);
      case 'isEmpty':
      case 'isBlank':
        return P(`${r} が空`, `${r} が空でない`);
      case 'isPresent':
        return P(`${r} がある`, `${r} がない`);
      case 'in':
        return P(`${r} が ${l.join('・')} のいずれか`, `${r} が ${l.join('・')} 以外`);
      case 'notIn':
        return P(`${r} が ${l.join('・')} 以外`, `${r} が ${l.join('・')} のいずれか`);
      case 'contains':
      case 'containsKey':
        {
          const q = e.r && cv(e.r);
          const L =
            q &&
            !q.c &&
            ['alt', 'arr'].includes(q.k) &&
            q.a.length > 1 &&
            q.a.every((x) => ['c', 's'].includes(cv(x).k))
              ? [...new Set(q.a.map(s))]
              : null;
          if (L) {
            const t = L.length > 8 ? L.slice(0, 5).join('・') + ` ほか ${L.length - 5} 件` : L.join('・');
            return P(`${l[0]} が ${t} のいずれか`, `${l[0]} が ${t} 以外`);
          }
        }
        return P(`${r} に ${l[0]} を含む`, `${r} に ${l[0]} を含まない`);
      case 'gt':
      case 'greaterThan':
      case 'isAfter':
        return P(`${r} > ${l[0]}`, `${r} ≦ ${l[0]}`);
      case 'ge':
      case 'greaterOrEqual':
        return P(`${r} ≧ ${l[0]}`, `${r} < ${l[0]}`);
      case 'lt':
      case 'lessThan':
      case 'isBefore':
        return P(`${r} < ${l[0]}`, `${r} ≧ ${l[0]}`);
      case 'le':
      case 'lessOrEqual':
        return P(`${r} ≦ ${l[0]}`, `${r} > ${l[0]}`);
      case 'and':
        return neg || !e.r ? '' : `${r} かつ ${l.join(' かつ ')}`;
      case 'or':
        return neg || !e.r ? '' : `（${r} または ${l.join(' または ')}）`;
      case 'isTrue':
        return P(r, `${r} ではない`);
      case 'isFalse':
        return P(`${r} ではない`, r);
      case 'containsAll':
        return P(`${r} に ${l[0]} をすべて含む`, `${r} に ${l[0]} の一部を含まない`);
      case 'startsWith':
        return e.r ? P(`${r} が ${l[0]} で始まる`, `${r} が ${l[0]} で始まらない`) : '';
      case 'endsWith':
        return e.r ? P(`${r} が ${l[0]} で終わる`, `${r} が ${l[0]} で終わらない`) : '';
      case 'matches':
        return l.length === 1 && e.r
          ? P(`${r} が形式 ${l[0]} に一致する`, `${r} が形式 ${l[0]} に一致しない`)
          : !l.length && e.r
            ? P(`${r} に一致する`, `${r} に一致しない`)
            : '';
      case 'hasText':
      case 'hasLength':
      case 'isNotBlank':
      case 'isNotEmpty':
        return P(`${l[0] || r} が空でない`, `${l[0] || r} が空`);
      case 'parseBoolean':
        return neg ? `${l[0]} ではない` : l[0];
      default:
        return '';
    }
  },

  /** 値の取得元。 */
  srcs(e, out = [], d = 0, seen = new Set()) {
    if (!e || seen.has(e) || d > 14) {
      return out;
    }
    seen.add(e);
    const add = (o) => {
      const k = o.k + '|' + (o.t || '');
      if (!out.some((z) => z.k + '|' + (z.t || '') === k)) {
        out.push(o);
      }
    };
    const go = (x) => this.srcs(x, out, d + 1, seen);
    if (e.db && e.k !== 'q') {
      add({ k: 'db', t: (e.tb || []).join('・'), w: e.w });
    }
    switch (e.k) {
      case 'c':
      case 's':
        add({ k: 'const', t: this.tx(e) });
        break;
      case 'now':
        add({ k: 'now', t: '' });
        break;
      case 'gen':
        add({ k: 'gen', t: e.n });
        break;
      case 'req': {
        const h = this.rq(e);
        if (h) {
          h.s.forEach(add);
        } else {
          add({ k: 'req', t: e.p.join('.'), s: e.s });
        }
        break;
      }
      case 'q':
        add(
          e.gen
            ? { k: 'gen', t: '採番した ' + e.t + '.' + e.c, col: e.t + '.' + e.c }
            : { k: e.ins ? 'gen' : 'db', t: e.t ? e.t + '.' + e.c : e.c, col: e.t + '.' + e.c, w: e.w },
        );
        break;
      case 'copy':
        add({ k: 'db', t: e.t || '', w: e.w });
        break;
      case 'row':
        add({ k: 'db', t: (e.tb.length ? e.tb : [e.all]).filter(Boolean).join('・'), w: e.w });
        break;
      case 'lam':
      case 'cls':
      case 'coll':
        break;
      case 'T':
        add({ k: 'db', t: e.t });
        break;
      case 'mp':
        e.e.forEach((z) => {
          go(z[1]);
        });
        break;
      case 'm':
        if (e.v) {
          go(e.v);
        } else {
          const n = out.length;
          e.a.forEach(go);
          if (out.length === n) {
            add({ k: 'app', t: this.tx(e) });
          }
        }
        break;
      case 'x':
        if (e.o === 'sql' && /^引数\d+$/.test(e.n)) {
          add({ k: 'un', t: '不明' });
          break;
        }
        if (/(^|\/)(security|jwt|oauth2|shiro|auth0|keycloak)\//.test(e.o || '')) {
          const t = this.lib(e, 0);
          if (t.startsWith('ログイン利用者')) {
            add({ k: 'app', t });
            break;
          }
        }
        if (e.tb?.length) {
          add({ k: 'db', t: e.tb.join('・'), w: e.w });
        }
        {
          const n = out.length;
          if (
            e.r &&
            !/^(write(ValueAsString|ValueAsBytes)|toJson(Str|String|Tree)?|toJSONString|valueToTree|readValue|readTree|convertValue|treeToValue)$/.test(
              e.n,
            )
          ) {
            go(e.r);
          }
          for (const z of e.a) {
            if (cv(z)?.k === 'lam') {
              const y = this.apply(z, [e.r ? this.content(e.r) : EMP, EMP], 3);
              if (y && cv(y).k !== '?') {
                go(y);
              }
            } else {
              go(z);
            }
          }
          if (out.length === n && !e.tb?.length) {
            add({ k: 'app', t: this.tx(e) });
          }
        }
        break;
      case 'ctx':
        add({ k: 'app', t: this.tx(e) });
        break;
      case 'f': {
        let z = e;
        while (z.k === 'f') {
          z = cv(z.r);
        }
        if (['this', 's', 'ctx'].includes(z.k)) {
          add({ k: 'app', t: this.tx(e) });
        } else {
          go(e.r);
        }
        break;
      }
      case 'calc':
      case 'arr':
      case 'new':
      case 'cat':
        e.a.forEach(go);
        break;
      case 'acc':
        go(e.i);
        e.a.forEach(go);
        break;
      case 'loop':
        break;
      case 'ses':
        add({
          k: e.lb === '入力ファイル' ? 'file' : 'app',
          t: e.n ? `${e.lb || 'セッション'}の ${e.n}` : e.lb || 'セッション',
        });
        break;
      case 'wid':
        add({ k: e.rec ? 'resp' : 'input', t: e.n, ...(e.wk ? { wk: e.wk } : {}) });
        break;
      case 'alt':
        e.a.forEach(go);
        break;
      case 'obj':
        if (e.a?.length && !/^java\//.test(e.o)) {
          e.a.forEach(go);
          break;
        }
        {
          const c = this.content(e);
          if (c !== e && c.k !== 'obj') {
            go(c);
          }
          break;
        }
      case 'cmp':
      case 'and':
      case 'or':
        e.a.forEach(go);
        break;
      case 'not':
        go(e.a);
        break;
      case 'this':
        add({ k: 'app', t: '' });
        break;
      case '?':
        if (e.none) {
          break;
        }
      // falls through
      default:
        add({ k: 'un', t: e.k === 'par' ? e.n || '' : '' });
    }
    return out;
  },
};
