// MyBatis の XML・Spring Data・Hibernate と、テーブルの対応付け。
import { kids, ln, parseXml, walk } from '../common/xml.js';
import { parseDesc } from './classfile.js';
import { hqlToSql } from './hql.js';
import { S, uncap } from './orm.js';
import { sqlSelect } from '../sql/assigns.js';

// ---------- 式の組み立て ----------
const J = 'org/jooq/DSLContext';
const X = (n, r, a) => ({ k: 'x', o: J, n, r, a });
const Q = (t, c) => ({ k: 'q', t, c });
const TB = (t) => ({ k: 'T', t });
const rowOf = (t, w) => {
  const r = X('selectFrom', null, [TB(t)]);
  return w?.length ? X('where', r, w) : r;
};

/** クエリのパラメーターを、式に置き換える。 */
export const binder = (get) => {
  const f = (e) => {
    if (!e || typeof e !== 'object') {
      return e;
    }
    if (Array.isArray(e)) {
      return e.map(f);
    }
    if (e.k === 'P') {
      return get(e.n) || { k: 'x', o: 'sql', n: `引数${e.n}`, r: null, a: [] };
    }
    const o = { ...e };
    for (const k of ['a', 'r', 'c']) {
      if (o[k] && typeof o[k] === 'object') {
        o[k] = f(o[k]);
      }
    }
    return o;
  };
  return f;
};

export const propOf = (r, path) => path.split('.').reduce((x, n) => ({ k: 'f', o: '', n, r: x }), r);

/** 引数の参照。@Param の名前、引数名、単独の引数の属性の順に探す。 */
function argOf(m, D) {
  const ps = D.a.map((t, i) => ({
    i,
    t,
    n: (m.pa?.[i] || []).map((a) => (/\/Param$/.test(a.t) ? a.a.value : null)).find(Boolean) || m.pn?.[i] || '',
    ex: (m.pa?.[i] || []).some((a) => /\/Param$/.test(a.t)),
  }));
  const P = (x) => ({ k: 'p', i: x.i, n: x.n });
  return (name) => {
    if (typeof name === 'number') {
      return ps[name - 1] ? P(ps[name - 1]) : null;
    }
    const [h, ...r] = String(name).split('.');
    const one = ps.length === 1 && !ps[0].ex ? ps[0] : null;
    const pr =
      one && /^(\[|Ljava\/lang\/(?!Object;)|[BCDFIJSZ]$|Ljava\/(math|time)\/|Ljava\/util\/(Date|UUID))/.test(one.t);
    const hit =
      ps.find((x) => x.n === h && (x.ex || ps.length > 1)) ||
      (/^(param|arg)(\d+)$/.test(h) ? ps[+h.replace(/\D/g, '') - (h[0] === 'p' ? 1 : 0)] : null);
    if (hit) {
      return r.length ? propOf(P(hit), r.join('.')) : P(hit);
    }
    if (one) {
      return pr || /^(_parameter|value|list|collection|array)$/.test(name) ? P(one) : propOf(P(one), name);
    }
    return null;
  };
}

// ---------- MyBatis・iBATIS の SQL ----------
/** 動的 SQL を、1つの SQL にまとめる。条件が付く引数には、その条件を記録する。 */
function flatten(st, frags, ib, pick) {
  const params = [];
  const it = new Map();
  let depth = 0;
  const sub = (s, cs) =>
    s.replace(
      ib ? /#([\w.[\]]+)(?::[^#\n]*)?#|\$([\w.[\]]+)\$/g : /#\{\s*([^},\s]+)[^}]*\}|\$\{\s*([^}]+?)\s*\}/g,
      (z, a, b) => {
        if (b) {
          return props[b] ?? '{?}';
        }
        params.push({ n: a.replace(/\[\]|\[\d+\]/g, ''), c: cs, it: it.get(a.split(/[.[]/)[0]) });
        return '?';
      },
    );
  let props = {};
  const inner = (x, cs) =>
    x.c
      .map((c) => (c.t !== undefined ? sub(/\bcriterion\.condition\b/.test(c.t) ? '1 = 1' : c.t, cs) : el(c, cs)))
      .join(' ');
  const el = (x, cs) => {
    const n = ln(x);
    const a = x.a;
    if (++depth > 400) {
      return '';
    }
    const pre = a.prepend ? ` ${a.prepend} ` : '';
    switch (n) {
      case 'if':
      case 'when':
        return inner(x, [...cs, a.test]);
      case 'choose': {
        const k = kids(x);
        const h = k[pick % Math.max(1, k.length)];
        const neg = ln(h || {}) === 'otherwise' ? k.filter((z) => z !== h).map((z) => `not(${z.a.test})`) : [];
        return h ? inner(h, [...cs, ...(h.a?.test ? [h.a.test] : neg)]) : '';
      }
      case 'otherwise':
        return inner(x, cs);
      case 'where':
      case 'dynamic': {
        const s = inner(x, cs)
          .trim()
          .replace(/^((and|or)\b|,)\s*/i, '');
        const p = n === 'where' ? 'where' : a.prepend || '';
        return s ? ` ${p} ${s} ` : '';
      }
      case 'set':
        return ` set ${inner(x, cs).trim().replace(/,\s*$/, '').replace(/^\s*,/, '')} `;
      case 'trim': {
        let s = inner(x, cs).trim();
        for (const o of (a.prefixOverrides || '')
          .split('|')
          .map((z) => z.trim())
          .filter(Boolean)) {
          if (s.toLowerCase().startsWith(o.toLowerCase())) {
            s = s.slice(o.length);
            break;
          }
        }
        for (const o of (a.suffixOverrides || '')
          .split('|')
          .map((z) => z.trim())
          .filter(Boolean)) {
          if (s.toLowerCase().endsWith(o.toLowerCase())) {
            s = s.slice(0, -o.length);
            break;
          }
        }
        return s ? ` ${a.prefix || ''} ${s} ${a.suffix || ''} ` : '';
      }
      case 'foreach': {
        if (a.item) {
          it.set(a.item, a.collection || 'list');
        }
        const s = ` ${a.open || ''} ${inner(x, cs)} ${a.close || ''} `;
        return s;
      }
      case 'iterate':
        return `${pre} ${a.open || ''} ${inner(x, cs)} ${a.close || ''} `;
      case 'include': {
        const f = frags(a.refid);
        if (!f) {
          return ' ';
        }
        const keep = props;
        props = { ...props, ...Object.fromEntries(kids(x, 'property').map((p) => [p.a.name, p.a.value])) };
        const s = inner(f, cs);
        props = keep;
        return s;
      }
      case 'bind':
        return ' ';
      case 'selectKey':
        return ' ';
      case 'isNotNull':
      case 'isNotEmpty':
      case 'isPropertyAvailable':
      case 'isParameterPresent':
        return pre + inner(x, [...cs, a.property ? `${a.property} != null` : '']);
      case 'isNull':
      case 'isEmpty':
      case 'isNotPropertyAvailable':
        return pre + inner(x, [...cs, a.property ? `${a.property} == null` : '']);
      case 'isEqual':
      case 'isNotEqual':
      case 'isGreaterThan':
      case 'isGreaterEqual':
      case 'isLessThan':
      case 'isLessEqual':
        return (
          pre +
          inner(x, [
            ...cs,
            `${a.property} ${{ isEqual: '==', isNotEqual: '!=', isGreaterThan: '>', isGreaterEqual: '>=', isLessThan: '<', isLessEqual: '<=' }[n]} ${a.compareProperty || `'${a.compareValue}'`}`,
          ])
        );
      default:
        return pre + inner(x, cs);
    }
  };
  const sql = inner(st, [])
    .replace(/\b(where)\s+(and|or)\b/gi, '$1')
    .replace(/,\s*(where\b|\)|$)/gi, ' $1')
    .replace(/\s+/g, ' ')
    .trim();
  return { sql, params };
}

/** OGNL の条件を、条件の式にする。 */
function ognl(t, arg) {
  const p = (s) => {
    s = s.trim();
    const n = /^not\((.*)\)$/s.exec(s);
    if (n) {
      return { k: 'not', a: p(n[1]) };
    }
    for (const [re, k] of [
      [/\s+or\s+|\s*\|\|\s*/i, 'or'],
      [/\s+and\s+|\s*&&\s*/i, 'and'],
    ]) {
      if (!/[()]/.test(s)) {
        const l = s.split(re);
        if (l.length > 1) {
          return { k, a: l.map(p) };
        }
      }
    }
    const m = /^([\w.]+)\s*(==|!=|>=|<=|>|<|eq|neq)\s*(.+)$/.exec(s);
    if (m) {
      const v = m[3].trim();
      const o = { eq: '==', neq: '!=' }[m[2]] || m[2];
      const y =
        v === 'null'
          ? { k: 'c', v: null }
          : /^'.*'(\.toString\(\))?$|^".*"$/.test(v)
            ? { k: 'c', v: v.replace(/\.toString\(\)$/, '').slice(1, -1) }
            : /^-?\d+(\.\d+)?$/.test(v)
              ? { k: 'c', v: +v }
              : arg(v);
      const x = arg(m[1]);
      if (x && y) {
        return { k: 'cmp', o, a: [x, y] };
      }
    }
    return { k: 'x', o: 'sql', n: s, r: null, a: [] };
  };
  return p(t);
}

export const blank = () => ({
  vals: [],
  sites: [],
  rets: [],
  muts: [],
  cws: [],
  unk: [],
  calls: [],
  ops: [],
  cols: [],
  sqls: [],
  events: [],
  ext: [],
  flds: Object.create(null),
  with: false,
});

export function linkOrm(orm, Jv, colsOf, api) {
  const cx = { orm, Jv, colsOf, api };
  collectXmlSql(cx);
  defineResultMaps(cx);
  defineStatements(cx);
  defineSpringData(cx);
  linkMappers(cx);
  return finishOrm(cx);
}

/** XML の SQL を集める。 */
function collectXmlSql(cx) {
  const { orm, Jv, colsOf, api } = cx;

  const { infos } = Jv;

  const { addVirtual, srcLine, issue } = api;
  const stm = new Map();
  const frag = new Map();
  const rmap = new Map();
  const xf = new Map();
  /** SELECT の戻り値を表す式。 */
  const selRow = (sql, get, map) => {
    const r = sqlSelect(sql, colsOf);
    if (!r) {
      return null;
    }
    const b = binder((n) => get(n, r.nm));
    return { k: 'nm', r: b(r.r), names: r.names, map: map || null, t: r.t, jd: 1 };
  };
  const conds = (l, arg) => l.filter(Boolean).map((t) => ({ c: ognl(t, arg) }));
  const addSql = (inf, sql, params, arg, l, ret, map) => {
    const get = (n) => {
      const p = params[n - 1];
      return p ? (p.n !== undefined ? p.e || arg(p.n) : arg(p)) : null;
    };
    inf.sqls.push({
      v: { K: new Set(['S:' + sql]) },
      ar: params.map((p, i) => get(i + 1)),
      pc: params.map((p) => (p.c?.length ? conds(p.c, arg) : null)),
      c: [],
      l,
      n: 'sql',
    });
    if (ret) {
      const e = selRow(sql, get, map);
      if (e) {
        inf.rets.push({ e, c: [] });
      }
    }
  };
  // XML の SQL を集める
  for (const { f, root } of orm.xmls) {
    const nr = ln(root);
    const ns = root.a.namespace || '';
    if (nr !== 'mapper' && nr !== 'sqlMap') {
      continue;
    }
    const ib = nr === 'sqlMap';
    for (const x of kids(root)) {
      const n = ln(x);
      const id = x.a.id;
      const full = ns ? ns + '.' + id : id;
      if (n === 'sql') {
        frag.set(full, x);
      } else if (n === 'resultMap') {
        rmap.set(full, x);
      } else if (/^(select|insert|update|delete|statement|procedure)$/.test(n) && id) {
        const k = stm.get(full);
        if (k && x.a.databaseId && !k[0].x.a.databaseId) {
          continue;
        }
        if (k) {
          k.push({ f, x, ns, ib, n });
        } else {
          stm.set(full, [{ f, x, ns, ib, n }]);
        }
      }
    }
  }
  Object.assign(cx, { infos, addVirtual, srcLine, issue, stm, frag, rmap, xf, selRow, addSql });
}

/** resultMap と、関連の検索を扱う。 */
function defineResultMaps(cx) {
  const { rmap } = cx;

  const mapOf = (s, seen = 0) => {
    const id = s.x.a.resultMap;
    const get = (n) => rmap.get(n.includes('.') ? n : s.ns ? s.ns + '.' + n : n) || rmap.get(n);
    const o = {};
    const go = (r, pre, d) => {
      if (!r || d > 6) {
        return;
      }
      if (r.a.extends) {
        go(get(r.a.extends), pre, d + 1);
      }
      for (const x of walkFlat(r)) {
        const c = x.a.column;
        if (x.a.property && c && /^(id|result|idArg|arg)$/.test(ln(x))) {
          o[pre + x.a.property] = (r.a.columnPrefix || '') + c;
        } else if (/^(association|collection)$/.test(ln(x)) && x.a.property) {
          if (x.a.resultMap) {
            go(get(x.a.resultMap), pre + x.a.property + '.', d + 1);
          } else {
            go(x, pre + x.a.property + '.', d + 1);
          }
        }
      }
    };
    if (id) {
      go(get(id), '', seen);
    }
    return id ? o : null;
  };
  function* walkFlat(r) {
    for (const x of kids(r)) {
      if (ln(x) === 'constructor' || ln(x) === 'discriminator') {
        yield* kids(x);
      } else {
        yield x;
      }
    }
  }
  /** resultMap の association・collection の select 属性から呼び出す SQL。 */
  const nest = [];
  const nests = (s) => {
    const get = (n) => rmap.get(n.includes('.') ? n : s.ns ? s.ns + '.' + n : n) || rmap.get(n);
    const seen = new Set();
    const out = [];
    const go = (r) => {
      if (!r || seen.has(r)) {
        return;
      }
      seen.add(r);
      if (r.a.extends) {
        go(get(r.a.extends));
      }
      for (const x of walkFlat(r)) {
        if (x.a.select) {
          out.push({ q: x.a.select.includes('.') || !s.ns ? x.a.select : s.ns + '.' + x.a.select, l: x.l });
        }
        if (x.a.resultMap) {
          go(get(x.a.resultMap));
        }
        if (/^(association|collection|case)$/.test(ln(x))) {
          go(x);
        }
      }
    };
    if (s.x.a.resultMap) {
      go(get(s.x.a.resultMap));
    }
    return out;
  };
  const vid = (full) => 'sql:' + full;
  Object.assign(cx, { mapOf, nest, nests, vid });
}

/** SQL を、呼び出し先のメソッドとして登録する。 */
function defineStatements(cx) {
  const { addVirtual, stm, frag, xf, selRow, addSql, mapOf, nest, nests, vid } = cx;

  /** 1つの SQL を、呼び出し先のメソッドとして登録する。引数は1つのオブジェクト、または名前付きの引数。 */
  const define = (full, meth) => {
    const l = stm.get(full);
    const id = vid(full);
    if (!l) {
      return null;
    }
    if (xf.has(id)) {
      return id;
    }
    xf.set(id, 1);
    const s0 = l[0];
    const cls = s0.ns.replace(/\./g, '/');
    const D = meth ? parseDesc(meth.d) : { a: ['Ljava/lang/Object;'] };
    const arg = argOf(meth || {}, D);
    const inf = blank();
    for (const s of l) {
      const frags = (r) => frag.get(r.includes('.') && frag.has(r) ? r : (s.ns ? s.ns + '.' : '') + r) || frag.get(r);
      const wide = Math.min(
        4,
        Math.max(1, ...[...walk(s.x)].filter((z) => ln(z) === 'choose').map((z) => kids(z).length)),
      );
      const map = mapOf(s);
      const seen = new Set();
      for (const z of nests(s)) {
        nest.push({ inf, q: z.q, l: z.l });
      }
      for (let k = 0; k < wide; k++) {
        const r = flatten(s.x, frags, s.ib, k);
        if (!r.sql || seen.has(r.sql)) {
          continue;
        }
        seen.add(r.sql);
        const ps = r.params.map((p) => ({
          ...p,
          e:
            p.it !== undefined
              ? ((c) => {
                  const b = { k: 'el', r: c || arg('list') };
                  const q = p.n.split('.').slice(1).join('.');
                  return q ? propOf(b, q) : b;
                })(arg(p.it))
              : null,
        }));
        addSql(inf, r.sql, ps, arg, s.x.l, s.n === 'select' || s.n === 'statement', map);
      }
      for (const q of kids(s.x, 'selectKey')) {
        const r = flatten(q, frags, s.ib, 0);
        if (/\bfrom\b/i.test(r.sql) && !/\bdual\b|sysdummy/i.test(r.sql)) {
          addSql(inf, r.sql, r.params, arg, q.l);
        }
        const e = selRow(r.sql, () => null);
        const kp = (q.a.keyProperty || '').split(',')[0];
        if (kp) {
          inf.muts.push({
            r: { k: 'p', i: 0, n: '' },
            k: 'fld',
            q: kp,
            a: [e ? { k: 'sel', i: 0, r: e } : { k: 'x', o: J, n: 'nextval', r: null, a: [] }],
            l: q.l,
            c: [],
          });
        }
      }
    }
    const nm = (cls.split('/').pop() || '') + (cls ? '.' : '') + s0.x.a.id;
    addVirtual(
      id,
      {
        n: nm + '（SQL）',
        g: s0.ns || s0.f.path.split('/').pop(),
        ly: 'repository',
        f: s0.f.path,
        l: s0.x.l,
        e: s0.x.e,
        d: '',
        sig: `<${s0.n} id="${s0.x.a.id}">`,
        a: s0.x.a.statementType ? ['statementType=' + s0.x.a.statementType] : [],
      },
      inf,
    );
    return id;
  };
  cx.define = define;
}

/** Spring Data のメソッド名から、テーブルの操作を求める。 */
function defineSpringData(cx) {
  const { orm, issue, selRow } = cx;

  function springData(inf, m, D, arg, E, l, rp) {
    const q = m.anns.find((a) => /\/repository\/(query\/)?Query$|\/jpa\/repository\/(Native)?Query$/.test(a.t));
    const P = (i) => ({ k: 'p', i, n: m.pn?.[i] || '' });
    const nq = !q && E ? orm.named.get(E.en + '.' + m.n) : null;
    const text0 = q ? [].concat(q.a.value ?? '').join(' ') : nq?.q;
    if (text0) {
      const nat = q ? q.a.nativeQuery || /NativeQuery$|jdbc\/repository/.test(q.t) : nq.nat;
      const h = runQuery(inf, text0, nat, E, (n) => arg(n), l, orm);
      const sq = nat ? text0.replace(/:#\{#?([\w.]+)\}/g, ':$1').replace(/\?(\d+)/g, ':p__$1') : h?.sql;
      if (sq && /^\s*(select|with)\b/i.test(sq)) {
        let e = null;
        try {
          e = selRow(sq, (n, nm) => {
            const k = nat ? nm?.[n] : h.params[n - 1];
            return k === undefined || k === null ? null : arg(/^p__\d+$/.test(k) ? +String(k).slice(3) : k);
          });
        } catch {
          /* 戻り値の式を作れない */
        }
        if (e) {
          e.jd = 0;
          inf.rets.push({ e, c: [] });
        }
      }
      return;
    }
    if (!E) {
      issue('table', `リポジトリの対象のエンティティを特定できません: ${S(m.o)}`, { id: 'j:' + m.id });
      return;
    }
    const T = { K: new Set(['T:' + E.t]) };
    const op = (o) => inf.ops.push({ op: o, v: T, l, n: m.n, ra: o === 'R' ? 1 : 0 });
    const idc = E.id || 'id';
    const n = m.n;
    if (/^(lambdaQuery|lambdaUpdate|query|update|ktQuery|ktUpdate)$/.test(n) && !D.a.length) {
      return;
    }
    if (rp.mp && n === 'update' && D.a.length > 1) {
      op('U');
      inf.unkMp = 1;
      return;
    }
    if (
      /^(save|saveAll|saveAndFlush|saveAllAndFlush|saveBatch|saveOrUpdate|saveOrUpdateBatch|insert|insertAll|insertBatch|update|updateById|updateBatchById|insertOrUpdate|persist|merge)$/.test(
        n,
      )
    ) {
      const o =
        /^insert(All|Batch)?$|^persist$/.test(n) || (rp.mp && /^save(Batch)?$/.test(n))
          ? 'C'
          : /^update/.test(n)
            ? 'U'
            : 'CU';
      op(o);
      inf.unk.push({ v: T, op: o, l, ent: 1 });
      const e = /All|Batch/.test(n) ? { k: 'el', r: P(0) } : P(0);
      inf.vals.push({ op: o, l, c: [], st: null, all: 1, e, t: [E.t] });
      inf.rets.push({ e: P(0), c: [] });
      const sn = new Set([E]);
      const cas = (F) => {
        for (const p of F.props) {
          if (/ALL|PERSIST|MERGE|all|save/.test(p.cas || '')) {
            const t = orm.ent.get(p.to);
            if (t && !sn.has(t)) {
              sn.add(t);
              inf.ops.push({ op: 'CU', v: { K: new Set(['T:' + t.t]) }, l, n, guess: 1 });
              cas(t);
            }
          }
        }
      };
      cas(E);
      return;
    }
    if (/^(delete|remove)/.test(n)) {
      op('D');
      if (!rp.mp && !/InBatch$/.test(n)) {
        for (const p of E.props) {
          if (p.jt && !p.mb) {
            inf.ops.push({ op: 'D', v: { K: new Set(['N:' + p.jt]) }, l, n, guess: 1 });
          }
        }
      }
      return;
    }
    if (/^flush$/.test(n)) {
      return;
    }
    if (/^(findById|getById|getOne|getReferenceById|selectById|existsById|getOptById)$/.test(n)) {
      op('R');
      inf.rets.push({ e: rowOf(E.t, [{ k: 'cmp', o: '==', a: [Q(E.t, idc), P(0)] }]), c: [] });
      return;
    }
    op('R');
    if (/^count|^exists/.test(n)) {
      return;
    }
    const by = /By([A-Z].*)$/.exec(n);
    const w = [];
    if (by) {
      let i = 0;
      const s = by[1].replace(/OrderBy.*$/, '');
      for (const part of s.split(/(?<=[a-z0-9])(?:And|Or)(?=[A-Z])/)) {
        const pm =
          /^(.*?)(IsNotNull|NotNull|IsNull|Null|GreaterThanEqual|GreaterThan|LessThanEqual|LessThan|After|Before|Between|NotLike|Like|StartingWith|EndingWith|Containing|Contains|NotIn|In|Not|True|False|IgnoreCase|Is|Equals)*$/.exec(
            part,
          );
        const c =
          E.cols.get(uncap(pm[1])) ||
          E.props.find(
            (p) =>
              p.p.replace(/\./g, '').toLowerCase() === pm[1].toLowerCase() ||
              p.p.toLowerCase() + 'id' === pm[1].toLowerCase(),
          )?.c;
        const o = pm[2] || '';
        if (!c) {
          i++;
          continue;
        }
        inf.cols.push({ t: E.t, c, l, w: 0 });
        const x = Q(E.t, c);
        w.push(
          /Null/.test(o)
            ? { k: 'cmp', o: /Not/.test(o) ? '!=' : '==', a: [x, { k: 'c', v: null }] }
            : /^(True|False)$/.test(o)
              ? { k: 'cmp', o: '==', a: [x, { k: 'c', v: o === 'True' }] }
              : /In$/.test(o)
                ? X(o === 'In' ? 'in' : 'notIn', x, [P(i++)])
                : {
                    k: 'cmp',
                    o:
                      {
                        Not: '!=',
                        GreaterThan: '>',
                        After: '>',
                        GreaterThanEqual: '>=',
                        LessThan: '<',
                        Before: '<',
                        LessThanEqual: '<=',
                      }[o] || '==',
                    a: [x, P(i++)],
                  },
        );
        if (o === 'Between') {
          i++;
        }
      }
    }
    inf.rets.push({ e: rowOf(E.t, w), c: [] });
  }
  cx.springData = springData;
}

/** Mapper のインターフェースと SQL を対応付ける。 */
function linkMappers(cx) {
  const { orm, Jv, infos, srcLine, issue, stm, addSql, nest, define, springData } = cx;

  // Mapper のインターフェース
  const ANN = /^org\/apache\/ibatis\/annotations\/(Select|Insert|Update|Delete)(\$List)?$/;
  for (const c of Jv.classes.values()) {
    if (!(c.acc & 0x200) && !orm.repo.has(c.name)) {
      continue;
    }
    const ns = c.name.replace(/[/$]/g, '.');
    const rp = orm.repo.get(c.name);
    const E = rp?.e && orm.ent.get(rp.e);
    for (const m of c.methods) {
      if (!(m.acc & 0x400) || infos.has(m.id)) {
        continue;
      }
      const D = parseDesc(m.d);
      const arg = argOf(m, D);
      const full = ns + '.' + m.n;
      const l = srcLine(m);
      const inf = blank();
      let hit = 0;
      if (stm.has(full)) {
        const id = define(full, m);
        const ps = D.a.map((t, i) => ({ k: 'p', i, n: m.pn?.[i] || '' }));
        inf.calls.push({ id, l });
        inf.sites.push({ ids: [id], a: ps, r: null, l, c: [] });
        inf.rets.push({ e: { k: 'm', id: [id], r: null, a: ps }, c: [] });
        hit = 1;
      }
      for (const a of m.anns) {
        if (!ANN.test(a.t)) {
          continue;
        }
        hit = 1;
        const s = []
          .concat(a.a.value || [])
          .map((z) => (typeof z === 'string' ? z : ''))
          .join(' ');
        const x = /^\s*<script>/.test(s) ? kids(parseXml(s))[0] : { n: 'x', a: {}, c: [{ t: s }] };
        const r = flatten(x, () => null, false, 0);
        const rs = m.anns.find((z) => /annotations\/Results$/.test(z.t));
        const map = rs
          ? Object.fromEntries(
              []
                .concat(rs.a.value || [])
                .filter((z) => z.a?.property && z.a.column)
                .map((z) => [z.a.property, z.a.column]),
            )
          : null;
        const ps = r.params.map((p) => ({
          ...p,
          e: p.it !== undefined ? propOf({ k: 'el', r: arg(p.it) }, p.n.split('.').slice(1).join('.') || '') : null,
        }));
        addSql(inf, r.sql, ps, arg, l, /Select/.test(a.t), map);
      }
      for (const a of m.anns) {
        if (/annotations\/Results$/.test(a.t)) {
          for (const z of [].concat(a.a.value || [])) {
            for (const y of [z.a?.many, z.a?.one]) {
              if (y?.a?.select) {
                nest.push({ inf, q: y.a.select.includes('.') ? y.a.select : ns + '.' + y.a.select, l });
              }
            }
          }
        }
      }
      if (rp) {
        hit = 1;
        springData(inf, m, D, arg, E, l, rp);
      }
      if (hit) {
        infos.set(m.id, inf);
      } else if (/Mapper$|Dao$/.test(c.name) && [...stm.keys()].some((k) => k.startsWith(ns + '.'))) {
        issue('sql', `Mapper の SQL が見つかりません: ${full}`, { id: 'j:' + m.id });
      }
    }
  }
  for (let i = 0; i < nest.length && i < 5000; i++) {
    const { inf, q, l } = nest[i];
    const k = q.lastIndexOf('.');
    const c = Jv.classes.get(q.slice(0, k).replace(/\./g, '/'));
    const m = c?.methods.find((z) => z.n === q.slice(k + 1) && infos.has(z.id));
    const id = stm.has(q) ? define(q, null) : m?.id;
    if (id && !inf.calls.some((z) => z.id === id)) {
      inf.calls.push({ id, l });
      inf.sites.push({ ids: [id], a: [], r: null, l, c: [] });
    }
  }
}

/** 結果をまとめる。 */
function finishOrm(cx) {
  const { stm, selRow, vid, define } = cx;

  return { stm, define, vid, selRow, blank };
}

/** HQL または SQL を、解析対象の SQL として登録する。 */
function runQuery(inf, q, nat, E, arg, l, orm) {
  if (nat) {
    inf.sqls.push({
      v: { K: new Set(['S:' + q.replace(/:#\{#?([\w.]+)\}/g, ':$1').replace(/\?(\d+)/g, ':p__$1')]) },
      by: (n) => arg(/^p__\d+$/.test(n) ? +n.slice(3) : n),
      ar: [],
      c: [],
      l,
      n: 'sql',
    });
    return q;
  }
  const h = hqlToSql(q, orm, E);
  if (!h) {
    inf.sqls.push({ v: { K: new Set(['S:' + q]) }, ar: [], c: [], l, n: 'hql' });
    return null;
  }
  inf.sqls.push({ v: { K: new Set(['S:' + h.sql]) }, ar: h.params.map((p) => arg(p)), c: [], l, n: 'hql' });
  return h;
}
