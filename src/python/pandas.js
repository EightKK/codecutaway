// pandas の解析。読み込み元（SQL・テーブル・ファイル）、列の加工、出力先を求める。
// 表の型は、列の名前（cols。null は特定できないもの）と、読み込んだファイル（file）を持つ。
import { NEXT } from '../common/next.js';
import { F } from './ast.js';
import { Cn, SQ, TB, UNK, X, el, ix, last } from './common.js';
import { hook } from './db-common.js';

const KEEP =
  /^(query|dropna|fillna|sort_values|sort_index|reset_index|set_index|head|tail|copy|drop_duplicates|astype|sample|where|mask|reindex|replace|convert_dtypes|round|ffill|bfill|infer_objects|interpolate|clip|pipe|nlargest|nsmallest|filter|unstack|stack|set_axis|truncate|persist|compute|collect|lazy|transform|with_row_index|unique|to_pandas|to_polars|sort|limit|slice|resample|rolling|expanding|cache|toPandas|tz_localize|tz_convert|squeeze|explode|melt|pivot|pivot_table|transpose|T)$/;
const AGG = {
  sum: 'sum',
  mean: 'avg',
  avg: 'avg',
  average: 'avg',
  max: 'max',
  min: 'min',
  count: 'count',
  size: 'count',
  nunique: 'count',
  first: 'first',
  last: 'last',
  std: 'std',
  median: 'median',
  cumsum: 'sum',
  len: 'count',
};
export function pyPandas(P) {
  const cx = { P };
  defineFrames(cx);
  defineColumns(cx);
  defineFiles(cx);
  defineAccess(cx);
  defineChanges(cx);
  definePandasCalls(cx);
  defineMerge(cx);
}

/** 表と列の値を扱う処理を用意する。 */
function defineFrames(cx) {
  const { P } = cx;

  const { T, mk } = P;
  const S1 = (v) => (v ? P.str1(v) : null);
  const cs = () => P.cs();
  const push = P.push;
  const files = (P.fileT = new Map());
  const df = (cols, file) =>
    T.other('df', (cols ? cols.join('\u0001') : '*') + '|' + (file || ''), {
      cols: cols || null,
      file: file || null,
    });
  const SER = T.other('ser', '', {});
  const rowT = (t) => T.other('dfr', t.id, { d: t });
  const dfOf = (v) => {
    const l = v?.t.filter((x) => x.k === 'df') || [];
    if (l.length < 2) {
      return l[0];
    }
    const c = l.filter((x) => x.cols);
    const f = l.find((x) => x.file)?.file;
    return c.length ? df(P.uniq(c.flatMap((x) => x.cols)), f) : l[0];
  };
  const has = (v, ...k) => v?.t.some((x) => k.includes(x.k));
  P.dfT = df;
  const fcol = (f, c) => {
    const x = f && files.get(f);
    if (x && c && !x.cols.includes(c)) {
      x.cols.push(c);
    }
  };
  Object.assign(cx, { T, mk, S1, cs, push, files, df, SER, rowT, dfOf, has, fcol });
}

/** 列の値と、列の変更を扱う。 */
function defineColumns(cx) {
  const { P, mk, S1, cs, push, df, SER, dfOf, fcol } = cx;

  /** 列の値。 */
  const colV = (b, c, l, d = 0) => {
    if (b.dc?.has(c)) {
      return { ...b.dc.get(c), t: P.uni(b.dc.get(c).t, [SER]) };
    }
    if (b.bs?.length && d < 30) {
      const k = b.bs.filter((x) => {
        const y = dfOf(x);
        return x.dc?.has(c) || !y?.cols || y.cols.includes(c);
      });
      const z = k.find((x) => dfOf(x)?.cols?.includes(c) || x.dc?.has(c));
      const h = z ? [z] : k;
      if (h.length === 1) {
        return colV(h[0], c, l, d + 1);
      }
      if (h.length) {
        const v = h.map((x) => colV(x, c, l, d + 1));
        return mk({ k: 'alt', c: null, a: v.map((x) => x.e) }, [SER]);
      }
    }
    const t = dfOf(b) || b.t.find((x) => x.k === 'dfr')?.d;
    if (t?.file && !b.mut?.has(c) && !(t.der && t.der.includes(c))) {
      fcol(t.file, c);
      P.colr(t.file, c, l);
    }
    return mk({ k: 'f', o: '', n: c, r: b.e }, [SER]);
  };
  /** 列を変更した新しい表。sets は [列, 値] の一覧。 */
  const obj = (bases, sets, cols, n, file) => {
    const e = { k: 'new', o: 'java/util/HashMap', a: [] };
    for (const b of bases) {
      push('muts', { r: e, k: 'cp', q: b.cpq || dfOf(b)?.cols || 0, a: [b.e], l: n.l, c: [] });
    }
    for (const [c, v] of sets) {
      push('muts', { r: e, k: 'fld', q: c, a: [v.e], l: n.l, c: cs() });
    }
    void file;
    return mk(e, [df(cols, null)], {
      mut: new Set(sets.map((x) => x[0])),
      dc: new Map(sets),
      bs: bases.slice().reverse(),
    });
  };
  const names = (v) => {
    if (!v) {
      return null;
    }
    const l = v.items || (v.t.some((x) => x.k === 'str') ? [v] : null);
    if (!l) {
      return null;
    }
    const o = l.map(S1);
    return o.every((x) => x !== null) ? o : null;
  };
  /** ラムダ式を、その場で評価する。 */
  const inline = (v, args) => {
    const f = v?.t.find((x) => x.k === 'fn');
    if (!f) {
      return null;
    }
    if (!f.f.lam) {
      return P.callU([P.unit(f.f, f.b?.c, f.hu)], f.b ? v.self || null : null, args, new Map(), { l: P.curL || 1 });
    }
    const fr = P.fr();
    const keep = new Map(fr.env);
    f.f.ps.forEach((p, i) => {
      if (args[i]) {
        fr.env.set(p.n, args[i]);
      }
    });
    const r = P.ev(F(f.f.node, 'body'));
    fr.env = keep;
    return r;
  };
  const union = (a, b) => (a && b ? P.uniq([...a, ...b]) : null);
  Object.assign(cx, { colV, obj, names, inline, union });
}

/** 読み書きするファイルと、DB への出力を扱う。 */
function defineFiles(cx) {
  const { P, mk, S1, cs, push, files, SER, dfOf, has, colV, obj } = cx;

  /** 読み書きするファイル。名前の一部が実行時に決まる場合は、その部分を * とする。 */
  const file = (v, ext, op, l) => {
    if (v?.path) {
      v = v.path;
    }
    if (!v || has(v, 'cur')) {
      return null;
    }
    let s = P.strs(v)[0] || '';
    s = s
      .replace(/\u0002\d+\u0003|\{\?\}/g, '*')
      .replace(/\*+/g, '*')
      .replace(/^\.\//, '')
      .replace(/^\*\/(?=[^*])/, '')
      .trim();
    if (!s || s === '*') {
      const e = v.e;
      const nm = e.k === 'ses' ? e.n : e.k === 'f' ? e.n : e.k === 'p' ? e.n : '';
      s = nm && !/^(path|file|file_?path|filename|f|p|内容)$/.test(nm) ? `${nm}（ファイル）` : `*.${ext}`;
    }
    if (s.length > 90) {
      s = '…' + s.slice(-88);
    }
    if (!files.has(s)) {
      files.set(s, { n: s, cols: [], f: P.fr().m.path, l });
    }
    if (op) {
      P.op(s, op, l, op === 'R' ? {} : {});
    }
    return s;
  };
  P.fileOf = file;
  P.fileDefs = () =>
    [...files.values()].map((x) => ({
      name: x.n,
      comment: '',
      fl: 1,
      cols: x.cols.map((c) => ({ n: c, ty: '', c: '' })),
      fks: [],
      file: null,
      line: 1,
    }));
  const EXT = {
    read_csv: 'csv',
    read_excel: 'xlsx',
    read_parquet: 'parquet',
    read_json: 'json',
    read_table: 'txt',
    read_fwf: 'txt',
    read_pickle: 'pkl',
    read_feather: 'feather',
    scan_csv: 'csv',
    scan_parquet: 'parquet',
    read_xml: 'xml',
    read_html: 'html',
    to_csv: 'csv',
    to_excel: 'xlsx',
    to_parquet: 'parquet',
    to_json: 'json',
    to_pickle: 'pkl',
    to_feather: 'feather',
    to_html: 'html',
    write_csv: 'csv',
    write_parquet: 'parquet',
    write_excel: 'xlsx',
    to_markdown: 'md',
  };
  const sqlCols = (e) => (e?.k === 'nm' && e.names ? e.names.filter(Boolean) : null);
  const selNames = (s) => {
    const m = /^\s*select\s+(?:distinct\s+)?([\s\S]*?)\s+from\b/i.exec(s || '');
    if (!m || /\*/.test(m[1].replace(/count\s*\(\s*\*\s*\)/gi, ''))) {
      return null;
    }
    let d = 0;
    let c = '';
    const o = [];
    for (const x of m[1]) {
      if (x === '(') {
        d++;
      }
      if (x === ')') {
        d--;
      }
      if (x === ',' && !d) {
        o.push(c);
        c = '';
      } else {
        c += x;
      }
    }
    o.push(c);
    return o.map((z) => /(?:\bas\s+)?"?([^\s".]+)"?\s*$/i.exec(z.trim())?.[1] || '').filter(Boolean);
  };
  const write = (b, t, tb, n, l) => {
    // テーブル・ファイルへの出力
    const cols = t?.cols ? t.cols : null;
    const known = P.colsOf(tb);
    const real = (c) => known?.find((x) => x.toLowerCase() === c.toLowerCase()) || (known?.length ? null : c);
    if (cols) {
      let k = 0;
      for (const c of cols) {
        const q = real(c);
        if (!q) {
          continue;
        }
        k++;
        P.colr(tb, q, l, 'C');
        push('vals', { t: tb, q, op: 'C', e: colV(b, c, l).e, l, c: cs(), st: null });
      }
      if (k) {
        return;
      }
    }
    if (known?.length) {
      push('vals', { op: 'C', all: 1, pojo: 1, e: b.e, t: [tb], l, c: cs(), st: null });
      for (const c of known) {
        P.colr(tb, c, l, 'C', { arg: 0 });
      }
    } else {
      push('vals', { t: tb, q: '?', op: 'C', e: b.e, l, c: cs(), st: null });
    }
    void n;
  };
  const aggs = (b, g, A, n) => {
    // 集計
    const t = dfOf(g.b);
    const sets = g.k.map((k) => [k, colV(g.b, k, n.l)]);
    const one = (c, f) => {
      const v = c === null ? null : colV(g.b, c, n.l);
      const nm = typeof f === 'string' ? AGG[f] || f : null;
      return mk(nm ? SQ(nm, v ? [v.e] : []) : SQ('集計', v ? [v.e] : []), [SER]);
    };
    const fn = (v) => S1(v) || (v?.t.find((x) => x.k === 'ext') ? last(v.t.find((x) => x.k === 'ext').p) : null);
    void b;
    const a0 = A.a[0];
    if (a0?.kv) {
      for (const [c, v] of a0.kv) {
        if (typeof c === 'string') {
          sets.push([c, one(c, v.items ? fn(v.items[0]) : fn(v))]);
        }
      }
    }
    for (const [k, v] of A.kw) {
      if (v.items?.length === 2) {
        sets.push([k, one(S1(v.items[0]), fn(v.items[1]))]);
      } else if (v.t.some((x) => /NamedAgg/.test(x.p || ''))) {
        sets.push([k, one(null, null)]);
      }
    }
    if (!A.kw.size && !a0?.kv && g.c) {
      for (const c of g.c) {
        sets.push([c, one(c, a0 ? fn(a0) : 'sum')]);
      }
    }
    const full = A.kw.size || a0?.kv || g.c;
    return obj(full ? [] : [g.b], sets, full ? sets.map((x) => x[0]) : t?.cols || null, n, null);
  };
  Object.assign(cx, { file, EXT, sqlCols, selNames, write, aggs });
}

/** 列と行の参照を扱う。 */
function defineAccess(cx) {
  const { P, T, mk, df, SER, dfOf, has, colV, names } = cx;

  hook(P, 'attr', (b, a, n) => {
    if (has(b, 'dfr')) {
      const t = b.t.find((x) => x.k === 'dfr').d;
      if (/^(name|index|Index|values)$/.test(a) && !t.cols?.includes(a)) {
        return mk(SQ('行の番号'), [T.num]);
      }
      if (/^(get|to_dict|_asdict|items|isna|notna|tolist|dropna)$/.test(a)) {
        return null;
      }
      return colV(b, a, n.l);
    }
    if (has(b, 'df') && !has(b, 'inst')) {
      const t = dfOf(b);
      if (/^(loc|iloc|at|iat|T|style|values)$/.test(a)) {
        return a === 'values' ? mk(b.e, [...b.t, T.lst([])], { items: undefined, vals: 1 }) : { ...b };
      }
      if (a === 'columns') {
        return mk(SQ('列名'), [T.lst([T.str])], { dfc: b });
      }
      if (a === 'index') {
        return mk(SQ('行の番号'), [SER]);
      }
      if (a === 'empty') {
        return mk({ k: 'x', o: 'java/util/Collection', n: 'isEmpty', r: b.e, a: [] }, [T.bool]);
      }
      if (/^(shape|dtypes|size|plot|write)$/.test(a)) {
        return mk(SQ('表の大きさ'), [T.num]);
      }
      if (n.p?.t === 'call' && n.fn === 'function') {
        return null;
      }
      if (t.cols?.includes(a) || b.mut?.has(a)) {
        return colV(b, a, n.l);
      }
      return null;
    }
    if (has(b, 'ser')) {
      if (/^(str|dt|cat|values|array|iloc|loc|at|iat|date|year|month|day|hour|minute|index)$/.test(a)) {
        return /^(date|year|month|day|hour|minute)$/.test(a) ? mk(b.e, [SER]) : b;
      }
      if (a === 'empty') {
        return mk({ k: 'x', o: 'java/util/Collection', n: 'isEmpty', r: b.e, a: [] }, [T.bool]);
      }
    }
    if (has(b, 'gb') && !(n.p?.t === 'call' && n.fn === 'function')) {
      const g = b.g;
      if (g) {
        return mk(b.e, [T.other('gb', '', {})], { g: { ...g, c: [a] } });
      }
    }
    return null;
  });
  hook(P, 'getItem', (b, n, s) => {
    if (!has(b, 'df', 'dfr', 'gb', 'ser') || has(b, 'inst')) {
      if (b.dfc) {
        return b;
      }
      return null;
    }
    if (has(b, 'ser') && !has(b, 'df', 'dfr')) {
      s.forEach((x) => (x.t === 'slice' ? x.c.forEach(P.ev) : P.ev(x)));
      return b;
    }
    if (s[0]?.t === 'slice' && s.length === 1) {
      s[0].c.forEach(P.ev);
      return b;
    }
    const loc = s.length === 2;
    if (loc) {
      if (s[0].t !== 'slice') {
        P.ev(s[0]);
      }
      s = [s[1]];
      if (s[0].t === 'slice') {
        return { ...b };
      }
    }
    const k = P.ev(s[0]);
    if (has(b, 'gb')) {
      const c = names(k);
      return mk(b.e, b.t, { g: { ...b.g, c: c || null } });
    }
    if (k.e.k === 'c' && typeof k.e.v === 'string') {
      return colV(b, k.e.v, n.l);
    }
    const l = names(k);
    const t = dfOf(b);
    if (l && t && k.items) {
      for (const c of l) {
        colV(b, c, n.l);
      }
      return mk(b.e, [df(l, t.file)], { mut: b.mut, dc: b.dc, bs: b.bs });
    }
    if (has(b, 'dfr')) {
      return mk({ k: 'f', o: '', n: '…', r: b.e }, [SER]);
    }
    return { ...b };
  });
}

/** 列への代入と演算を扱う。 */
function defineChanges(cx) {
  const { P, T, mk, cs, push, df, SER, dfOf, has, colV, names } = cx;

  hook(P, 'setItem', (b, k, v, n, s) => {
    if (!has(b, 'df', 'dfr') || has(b, 'inst')) {
      return null;
    }
    if (s.length === 2) {
      k = P.ev(s[1]);
    }
    const l = names(k);
    if (!l) {
      return true;
    }
    for (const c of l) {
      const x = { r: b.e, k: 'fld', q: c, a: [v.e], l: n.l, c: cs() };
      const M = P.fr().inf.muts;
      if (!x.c.length) {
        for (let i = M.length - 1; i >= 0; i--) {
          if (M[i].r === b.e && M[i].k === 'fld' && M[i].q === c) {
            M.splice(i, 1);
          }
        }
      }
      push('muts', x);
      (b.mut ||= new Set()).add(c);
      (b.dc ||= new Map()).set(c, mk(v.e, v.t));
    }
    if (has(b, 'df')) {
      const t = dfOf(b);
      if (t.cols) {
        b.t = [df(P.uniq([...t.cols, ...l]), t.file)];
      }
    }
    return true;
  });
  hook(P, 'setCtl', (b, a, v, n) => {
    if (a === 'columns' && has(b, 'df')) {
      const l = names(v);
      const t = dfOf(b);
      if (l) {
        if (t.cols && t.cols.length === l.length) {
          t.cols.forEach((c, i) => {
            if (c !== l[i]) {
              push('muts', { r: b.e, k: 'fld', q: l[i], a: [{ k: 'f', o: '', n: c, r: b.e }], l: n.l, c: [] });
            }
          });
        }
        b.t = [df(l, null)];
      }
      return true;
    }
    return null;
  });
  hook(P, 'bin', (o, a, b) =>
    has(a, 'ser') || has(b, 'ser')
      ? mk(
          o === '&' || o === '|'
            ? { k: o === '&' ? 'and' : 'or', a: [a.e, b.e] }
            : o === '+' &&
                (a.t.some((x) => x.k === 'str') ||
                  b.t.some((x) => x.k === 'str') ||
                  a.e.k === 'cat' ||
                  (a.e.k === 'c' && typeof a.e.v === 'string') ||
                  (b.e.k === 'c' && typeof b.e.v === 'string'))
              ? P.cat(a.e, b.e)
              : { k: 'calc', n: o, a: [a.e, b.e] },
          [SER],
        )
      : null,
  );
  hook(P, 'unary', (o, v) =>
    has(v, 'ser', 'df') ? mk(o === '~' ? { k: 'not', a: v.e } : { k: 'calc', n: o || '-', a: [v.e] }, [SER]) : null,
  );
  hook(P, 'compare', (o, a, b) => {
    if (!has(a, 'ser') && !has(b, 'ser')) {
      return null;
    }
    const k = { '==': '==', '!=': '!=', '<': '<', '>': '>', '<=': '<=', '>=': '>=' }[o];
    return k ? mk({ k: 'cmp', o: k, a: [a.e, b.e] }, [SER]) : null;
  });
  hook(P, 'elOf', (v) => {
    if (has(v, 'dfr')) {
      return mk(SQ('列名'), [T.str]);
    }
    if (has(v, 'df')) {
      return v.vals ? mk(v.e, [SER]) : mk(SQ('列名'), [T.str]);
    }
    if (has(v, 'ser')) {
      return mk(v.e, []);
    }
    if (has(v, 'gb')) {
      return P.tup([
        mk(v.g?.k.length === 1 ? colV(v.g.b, v.g.k[0], 1).e : SQ('集計の単位'), []),
        v.g ? { ...v.g.b } : mk(v.e, [df(null)]),
      ]);
    }
    return null;
  });
}

/** pandas の関数とメソッドの呼び出しを扱う。 */
function definePandasCalls(cx) {
  const { P, T, mk, S1, cs, push, df, SER, rowT, dfOf, has, fcol, colV, names, inline, file, aggs } = cx;

  hook(P, 'call', (c, b, name, A, n) => {
    const l = n.l;
    const a0 = A.a[0];
    const ex = c.t.find((x) => x.k === 'ext');
    const p = ex?.p || '';
    const ln = last(p);
    P.curL = l;
    if (ex && /^(pandas|polars|dask\.dataframe|modin|awswrangler)\b/.test(p)) {
      {
        const handled = callPandasLibrary(cx, ln, a0, A, l, n);
        if (handled !== NEXT) {
          return handled;
        }
      }
    }
    if (ex && /^numpy\b/.test(p)) {
      if (ln === 'where' && A.a[2]) {
        return mk({ k: 'alt', c: a0.e, a: [A.a[1].e, A.a[2].e] }, [SER]);
      }
      if (ln === 'select' && a0?.items && A.a[1]?.items) {
        let e = (A.a[2] || A.kw.get('default'))?.e || Cn(0);
        for (let i = a0.items.length - 1; i >= 0; i--) {
          e = { k: 'alt', c: a0.items[i].e, a: [A.a[1].items[i]?.e || UNK, e] };
        }
        return mk(e, [SER]);
      }
      if (A.a.some((x) => has(x, 'ser'))) {
        return mk(
          SQ(
            ln,
            A.a.map((x) => x.e),
          ),
          [SER],
        );
      }
      return null;
    }
    if (ex && /^csv\.(reader|DictReader|writer|DictWriter)$/.test(p) && a0) {
      const r = /eader$/.test(ln);
      const f = file(a0, 'csv', r ? 'R' : 'C', l);
      if (!f) {
        return null;
      }
      if (r) {
        const cn = names(A.kw.get('fieldnames'));
        cn?.forEach((x) => fcol(f, x));
        return mk(P.rowE(f), [T.lst([])], { el: mk(P.rowE(f), [rowT(df(cn, f))]) });
      }
      const cn = names(A.kw.get('fieldnames') || A.a[1]);
      cn?.forEach((x) => {
        fcol(f, x);
        P.colr(f, x, l, 'C');
      });
      return mk(UNK, [T.other('csvw', f, { f })]);
    }
    if (b && has(b, 'csvw')) {
      const f = b.t.find((x) => x.k === 'csvw').f;
      const v = /rows$/.test(name) && a0 ? P.el(a0) : a0;
      if (v?.kv) {
        for (const [k, x] of v.kv) {
          if (typeof k === 'string') {
            fcol(f, k);
            P.colr(f, k, l, 'C');
            push('vals', { t: f, q: k, op: 'C', e: x.e, l, c: cs(), st: null });
          }
        }
      }
      return mk(UNK);
    }
    if (!b || !has(b, 'df', 'ser', 'gb', 'dfr') || has(b, 'inst')) {
      return null;
    }
    if (has(b, 'gb')) {
      const g = b.g;
      if (!g) {
        return mk(b.e, [df(null)]);
      }
      if (/^(agg|aggregate)$/.test(name)) {
        return aggs(b, g, A, n);
      }
      if (name === 'transform' && g.c?.length === 1) {
        return mk(SQ(AGG[S1(a0)] || '集計', [colV(g.b, g.c[0], l).e]), [SER]);
      }
      if (AGG[name]) {
        if (/^cum/.test(name) && g.c?.length === 1) {
          return mk(SQ('sum', [colV(g.b, g.c[0], l).e]), [SER]);
        }
        return aggs(b, g, { a: [mk(Cn(name === 'size' ? 'count' : name), [T.str])], kw: new Map(), ks: [] }, n);
      }
      if (/^(apply|pipe)$/.test(name) && a0) {
        const r = inline(a0, [{ ...g.b }]);
        return r && has(r, 'df') ? r : mk(r?.e || g.b.e, [df(null)]);
      }
      return b;
    }
    const t = dfOf(b);
    if (t) {
      {
        const handled = callFrameMethod(cx, name, a0, A, l, t, b, n);
        if (handled !== NEXT) {
          return handled;
        }
      }
    }
    if (has(b, 'dfr')) {
      if (name === 'get' && a0) {
        const k = S1(a0);
        return k ? colV(b, k, l) : mk(UNK);
      }
      if (/^(to_dict|_asdict|dropna|copy)$/.test(name)) {
        const d = b.t.find((x) => x.k === 'dfr').d;
        return mk(b.e, [T.dct([])], d.cols ? { kv: new Map(d.cols.map((x) => [x, mk(colV(b, x, l).e, [])])) } : {});
      }
      return null;
    }
    // 列
    if (/^(fillna|combine_first)$/.test(name) && a0) {
      return mk(SQ('coalesce', [b.e, a0.e]), [SER]);
    }
    if (name === 'map' || name === 'apply' || name === 'transform') {
      if (a0?.kv) {
        return mk({ k: 'alt', c: null, a: [...a0.kv.values()].map((v) => v.e) }, [SER]);
      }
      const r = a0 && inline(a0, [mk(b.e, [])]);
      return mk(r?.e || SQ(S1(a0) || '変換', [b.e]), [SER]);
    }
    if (name === 'isin' && a0) {
      return mk({ k: 'x', o: 'java/util/List', n: 'contains', r: a0.e, a: [b.e] }, [SER]);
    }
    if (/^(isna|isnull)$/.test(name)) {
      return mk({ k: 'cmp', o: '==', a: [b.e, Cn(null)] }, [SER]);
    }
    if (/^(notna|notnull)$/.test(name)) {
      return mk({ k: 'cmp', o: '!=', a: [b.e, Cn(null)] }, [SER]);
    }
    if (AGG[name] && !/^(first|last)$/.test(name)) {
      return mk(SQ(AGG[name], [b.e]), [SER]);
    }
    if (/^(tolist|to_list|unique|items|to_numpy)$/.test(name)) {
      return mk(b.e, [T.lst([])], { el: mk(b.e, []) });
    }
    if (name === 'to_frame') {
      return mk(b.e, [df(null)]);
    }
    if (/^(mul|div|add|sub|floordiv|mod|pow)$/.test(name) && a0) {
      return mk(
        {
          k: 'calc',
          n: { mul: '*', div: '/', add: '+', sub: '-', floordiv: '//', mod: '%', pow: '**' }[name],
          a: [b.e, a0.e],
        },
        [SER],
      );
    }
    if (/^(strip|upper|lower)$/.test(name)) {
      return mk(
        {
          k: 'x',
          o: 'java/lang/String',
          n: { strip: 'strip', upper: 'toUpperCase', lower: 'toLowerCase' }[name],
          r: b.e,
          a: [],
        },
        [SER],
      );
    }
    if (
      /^(replace|zfill|slice|extract|contains|startswith|endswith|between|eq|ne|gt|lt|ge|le|shift|diff|rank|cat|len|split)$/.test(
        name,
      )
    ) {
      const o = { eq: '==', ne: '!=', gt: '>', lt: '<', ge: '>=', le: '<=' }[name];
      return mk(
        o && a0 ? { k: 'cmp', o, a: [b.e, a0.e] } : { k: 'x', o: 'py/Series', n: name, r: b.e, a: A.a.map((x) => x.e) },
        [SER],
      );
    }
    return mk(b.e, [SER]);
  });
}

/** 表と列のメソッドの呼び出しを扱う。 */
function callFrameMethod(cx, name, a0, A, l, t, b, n) {
  const { S1, P, mk, write, T, file, EXT, names, fcol, push, colV, cs, obj, df, inline, rowT, SER, union, dfOf } = cx;

  if (name === 'to_sql') {
    const nm = S1(a0 || A.kw.get('name')) || (a0 ? P.strs(a0).find((x) => /^[\w.]+$/.test(x)) : null);
    const l0 = a0 || A.kw.get('name');
    const ts = nm ? [nm] : l0 ? P.strs(l0).filter((x) => /^[\w.]+$/.test(x)) : [];
    const rp = S1(A.kw.get('if_exists') || A.a[3]) === 'replace';
    if (!ts.length) {
      (P.sqlUn ||= []).push({ u: P.fr().u, l, k: 'table' });
      return mk(UNK);
    }
    const sch = S1(A.kw.get('schema'));
    for (const x0 of ts) {
      const x = sch && !x0.includes('.') ? `${sch}.${x0}` : x0;
      const tb = P.tableNm(x) || x0;
      if (!P.tableNm(x)) {
        const z = (P.newT ||= new Map()).get(tb) || { n: tb, cols: [], f: P.fr().m.path, l };
        P.newT.set(tb, z);
        for (const q of t.cols || []) {
          if (!z.cols.includes(q)) {
            z.cols.push(q);
          }
        }
      }
      P.op(tb, rp ? 'CD' : 'C', l, ts.length > 1 ? { guess: 1 } : {});
      write(b, t, tb, n, l);
    }
    return mk(UNK);
  }
  if (/^(to|write)_(csv|excel|parquet|json|pickle|feather|html|markdown)$/.test(name)) {
    const q = a0 || A.kw.get('path_or_buf') || A.kw.get('excel_writer') || A.kw.get('path');
    if (!q) {
      return mk(b.e, [T.str]);
    }
    const f = file(q, EXT[name] || 'dat', 'C', l);
    if (f) {
      const cn = names(A.kw.get('columns')) || t.cols;
      if (cn) {
        for (const x of cn) {
          fcol(f, x);
          P.colr(f, x, l, 'C');
          push('vals', { t: f, q: x, op: 'C', e: colV(b, x, l).e, l, c: cs(), st: null });
        }
      }
    }
    return mk(UNK);
  }
  if (name === 'groupby' || name === 'group_by') {
    const k = names(a0 || A.kw.get('by')) || [];
    k.forEach((c) => colV(b, c, l));
    return mk(b.e, [T.other('gb', '', {})], { g: { b: { ...b }, k, c: null } });
  }
  if (name === 'merge' || name === 'join') {
    return a0 ? cx.merge(b, a0, A, n) : b;
  }
  if (name === 'rename') {
    const m = A.kw.get('columns') || a0;
    if (!m?.kv) {
      return b;
    }
    const s = [];
    const mp = new Map();
    for (const [k, v] of m.kv) {
      const x = S1(v);
      if (typeof k === 'string' && x) {
        mp.set(k, x);
        s.push([x, colV(b, k, l)]);
      }
    }
    const r = obj([b], s, t.cols ? t.cols.map((x) => mp.get(x) || x) : null, n, t.file);
    if (A.kw.get('inplace')?.e.v === true) {
      Object.assign(b, r);
    }
    return r;
  }
  if (name === 'drop') {
    const d = names(A.kw.get('columns')) || (A.kw.get('axis')?.e.v === 1 || A.a[1]?.e.v === 1 ? names(a0) : null);
    return d && t.cols
      ? mk(
          b.e,
          [
            df(
              t.cols.filter((x) => !d.includes(x)),
              t.file,
            ),
          ],
          { mut: b.mut, dc: b.dc, bs: b.bs },
        )
      : b;
  }
  if (name === 'assign' || name === 'with_columns') {
    const s = [];
    for (const [k, v] of A.kw) {
      s.push([k, v.t.some((x) => x.k === 'fn') ? inline(v, [{ ...b }]) || v : v]);
    }
    return obj([b], s, t.cols ? P.uniq([...t.cols, ...s.map((x) => x[0])]) : null, n, t.file);
  }
  if (name === 'apply' || name === 'map' || name === 'applymap') {
    if (!a0) {
      return b;
    }
    const r = inline(a0, [mk(b.e, [rowT(t)], { mut: b.mut, dc: b.dc, bs: b.bs })]);
    return r && (r.items || r.t.some((x) => x.k === 'dfr'))
      ? mk(r.e, [r.t.some((x) => x.k === 'dfr') ? df(null, t.file) : SER], { items: r.items })
      : mk(r?.e || UNK, [SER]);
  }
  if (name === 'pipe' && a0) {
    return P.apply(a0, null, null, { a: [b, ...A.a.slice(1)], kw: A.kw, ks: [] }, n);
  }
  if (name === 'iterrows') {
    return mk(b.e, [T.lst([])], {
      el: P.tup([mk(SQ('行の番号'), [T.num]), mk(b.e, [rowT(t)], { mut: b.mut, dc: b.dc, bs: b.bs })]),
    });
  }
  if (/^(itertuples|iter_rows|to_records)$/.test(name)) {
    const r = mk(b.e, [rowT(t)], { mut: b.mut, dc: b.dc, bs: b.bs });
    if (t.cols) {
      r.items = t.cols.map((x) => mk(colV(b, x, l).e, []));
    }
    return mk(b.e, [T.lst([])], { el: r });
  }
  if (name === 'to_dict' || name === 'to_dicts') {
    const kv = t.cols ? new Map(t.cols.map((x) => [x, mk(colV(b, x, l).e, [])])) : null;
    const r = mk(b.e, [T.dct([])], kv ? { kv } : {});
    return mk(b.e, [T.lst([T.dct([])])], { el: r });
  }
  if (name === 'tolist' || name === 'to_numpy') {
    const r = mk(b.e, [], t.cols ? { items: t.cols.map((x) => mk(colV(b, x, l).e, [])) } : {});
    return mk(b.e, [T.lst([])], { el: r });
  }
  if (name === 'insert' && A.a[2]) {
    P.setItem(b, A.a[1], A.a[2], n, [null]);
    return mk(UNK);
  }
  if (name === 'append' && a0) {
    return mk({ k: 'alt', c: null, a: [b.e, a0.e] }, [df(union(t.cols, dfOf(a0)?.cols || null), t.file)]);
  }
  if (AGG[name]) {
    return mk(SQ(AGG[name], [b.e]), [SER]);
  }
  if (/^(isna|isnull|notna|duplicated|isin|any|all|info|describe|equals|memory_usage)$/.test(name)) {
    return mk(b.e, [SER]);
  }
  if (/^(pivot|pivot_table|melt|stack|unstack|explode|resample)$/.test(name)) {
    const r = mk(b.e, [df(null, t.file)]);
    return name === 'pivot_table' && A.kw.has('values') ? r : r;
  }
  if (A.kw.get('inplace')?.e.v === true) {
    return mk(UNK);
  }
  if (KEEP.test(name)) {
    return mk(
      b.e,
      b.t.filter((x) => x.k === 'df'),
      { mut: b.mut, dc: b.dc && new Map(b.dc), bs: b.bs },
    );
  }
  if (name === 'select') {
    const c1 = A.a.length ? (a0.items ? names(a0) : A.a.map(S1).every(Boolean) ? A.a.map(S1) : null) : null;
    return mk(b.e, [df(c1, t.file)]);
  }
  return mk(b.e, [df(null, t.file)]);
}

/** pandas などのライブラリーの関数の呼び出しを扱う。 */
function callPandasLibrary(cx, ln, a0, A, l, n) {
  const { P, mk, df, T, sqlCols, selNames, file, EXT, names, fcol, obj, has, SER, dfOf, S1 } = cx;

  if (/^read_(sql|sql_query|database|database_uri|sql_table)$/.test(ln) && (a0 || A.kw.size)) {
    const q = a0 || A.kw.get('sql') || A.kw.get('query') || A.kw.get('table_name');
    const s = q && P.strs(q);
    const tn = ln === 'read_sql_table' || (s?.length === 1 && /^[\w.]+$/.test(s[0]) && P.tableNm(s[0]));
    if (tn && s?.[0]) {
      const sch = ln === 'read_sql_table' && S1(A.kw.get('schema'));
      const t = P.tableNm(sch ? `${sch}.${s[0]}` : s[0]) || s[0];
      P.op(t, 'R', l, { ra: 1 });
      return mk(P.rowE(t), [df(P.colsOf(t) || null)]);
    }
    const pv = A.kw.get('params') || A.a[3] || null;
    const sa = q?.t.find((x) => x.k === 'sa');
    if (sa) {
      const r = P.apply(mk(UNK), mk(UNK, [T.cur]), 'execute', { a: [q], kw: new Map(), ks: [] }, n);
      void r;
      const v = P.call(mk(UNK), mk(UNK, [T.cur]), 'execute', { a: [q], kw: new Map(), ks: [] }, n);
      return mk(v?.e || q.e, [df(null)]);
    }
    const r = P.call(mk(UNK), mk(UNK, [T.cur]), 'execute', { a: pv ? [q, pv] : [q], kw: new Map(), ks: [] }, n);
    const cols = r && (sqlCols(r.e) || (s && P.isSql(s[0]) ? selNames(s[0]) : null));
    return mk(r?.e || UNK, [df(cols)], { sqlr: r?.sqlr });
  }
  if (/^(read_|scan_)/.test(ln)) {
    const f = file(
      a0 || A.kw.get('filepath_or_buffer') || A.kw.get('path') || A.kw.get('io'),
      EXT[ln] || 'dat',
      'R',
      l,
    );
    if (!f) {
      return mk(UNK, [df(null)]);
    }
    const u = names(A.kw.get('usecols')) || names(A.kw.get('names')) || names(A.kw.get('columns'));
    const extra = [...(A.kw.get('dtype')?.kv?.keys() || []), ...(names(A.kw.get('parse_dates')) || [])].filter(
      (x) => typeof x === 'string',
    );
    for (const x of [...(u || []), ...extra]) {
      fcol(f, x);
      P.colr(f, x, l);
    }
    return mk(P.rowE(f), [df(u, f)]);
  }
  if (/^(DataFrame|from_dict|from_records)$/.test(ln)) {
    const d = a0 || A.kw.get('data');
    const cn = names(A.kw.get('columns'));
    if (!d) {
      return obj([], [], cn || [], n);
    }
    if (has(d, 'df')) {
      return d;
    }
    if (d.kv?.size && !d.items) {
      const s = [...d.kv].filter(([k]) => typeof k === 'string').map(([k, v]) => [k, has(v, 'ser') ? v : P.el(v)]);
      return obj(
        [],
        s,
        s.map((x) => x[0]),
        n,
      );
    }
    const r = P.el(d);
    if (cn) {
      return obj(
        [],
        cn.map((k, i) => [
          k,
          r.items?.[i] ||
            mk(r.t.some((x) => x.k === 'row' || x.k === 'tup') || !r.kv ? ix(i, r.e) : { k: 'f', o: '', n: k, r: r.e }),
        ]),
        cn,
        n,
      );
    }
    const ks = r.kv ? [...r.kv.keys()].filter((k) => typeof k === 'string') : null;
    const it = r.t.flatMap((x) => (x.k === 'dmp' ? x.of : [x])).find((x) => x.k === 'inst');
    return mk(r.e, [df(ks || (it ? [...(P.modelOf(it.c)?.cols.keys() || P.fieldsOf(it.c))] : null))]);
  }
  if (ln === 'Series') {
    return mk(a0 ? P.el(a0).e : UNK, [SER]);
  }
  if (ln === 'concat') {
    const L = a0?.items || [];
    if (!L.length) {
      return mk(a0 ? el(a0.e) : UNK, [df(null)]);
    }
    const ax = A.kw.get('axis')?.e.v === 1;
    const ts = L.map(dfOf);
    const cols = ts.reduce((x, t) => (x && t?.cols ? P.uniq([...x, ...t.cols]) : null), []);
    return ax
      ? obj(L, [], cols, n)
      : mk(L.length === 1 ? L[0].e : { k: 'alt', c: null, a: L.map((x) => x.e) }, [
          df(cols, ts.find((t) => t?.file)?.file),
        ]);
  }
  if (ln === 'merge' && a0 && A.a[1]) {
    return cx.merge(a0, A.a[1], A, n);
  }
  if (/^to_(datetime|numeric|timedelta)$/.test(ln) && a0) {
    return { ...a0, t: [SER] };
  }
  if (ln === 'ExcelWriter') {
    return mk(UNK, [T.xi('pandas.ExcelWriter')], { path: a0 });
  }
  if (/^(isna|isnull|notna|notnull)$/.test(ln) && a0) {
    return mk(P.neg(P.truth(mk(a0.e))), [SER]);
  }
  if (
    /^(date_range|Timestamp|Timedelta|cut|qcut|NamedAgg|get_dummies|melt|pivot_table|crosstab|json_normalize|when|col|lit)$/.test(
      ln,
    )
  ) {
    return mk(ln === 'col' && a0 ? { k: 'f', o: '', n: S1(a0) || '', r: UNK } : a0?.e || SQ(ln), [
      ln === 'json_normalize' || ln === 'melt' || ln === 'pivot_table' ? df(null) : SER,
    ]);
  }
  return null;
}

/** 結合と、ファイルを開く処理を扱う。 */
function defineMerge(cx) {
  const { P, dfOf, has, colV, obj, names, union } = cx;

  const merge = (a, b, A, n) => {
    const x = dfOf(a);
    const y = dfOf(b);
    for (const k of ['on', 'left_on', 'right_on']) {
      for (const c of names(A.kw.get(k)) || []) {
        if (k !== 'right_on') {
          colV(a, c, n.l);
        }
        if (k !== 'left_on' && has(b, 'df')) {
          colV(b, c, n.l);
        }
      }
    }
    return obj(
      [{ ...b, cpq: x?.cols && y?.cols ? y.cols.filter((c) => !x.cols.includes(c)) : null }, a],
      [],
      union(x?.cols, y?.cols),
      n,
      x?.file,
    );
  };
  cx.merge = merge;
  hook(P, 'enter', (v) => (v.path && v.t.some((x) => /ExcelWriter|open/.test(x.p || '')) ? v : null));
  void X;
  void TB;
}
