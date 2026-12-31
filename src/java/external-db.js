// JDBC・JPA・MyBatis のメソッドの呼び出しの解析。
import { NEXT } from '../common/next.js';
import { U } from './merge.js';
import { C, CRIT, D, EM, EMQ, EM_OP, EXT, JDBC, R, UP } from './ops.js';

/** JDBC・JdbcTemplate の呼び出しを扱う。 */
export function externalJdbc(ex) {
  const { r, a, recv, d, res, info, mx, nowCs, opt, C_ } = ex;

  if (EXT.test(r.o) || opt.extra?.test(r.o)) {
    const x = { o: r.o, n: r.n, d: r.d, a, recv, l: mx.line, c: nowCs(), e: null, sq: mx.cx.sq++ };
    info.ext.push(x);
    return { ...res, xt: x };
  }
  const isStr = (i) => d.a[i] === 'Ljava/lang/String;';
  const sqlEnt = (v, ar, x = {}) => {
    const q = { v, ar, c: nowCs(), l: mx.line, n: r.n, res: [], ...x };
    info.sqls.push(q);
    return q;
  };
  const arr1 = (l) => l.flatMap((x) => (x?.e?.k === 'arr' ? x.e.a : [x?.e]));
  if (JDBC.test(r.o)) {
    const i = d.a.indexOf('Ljava/lang/String;');
    if (i >= 0 && /^(query|update|execute|batchUpdate|prepareStatement|prepareCall|addBatch|sql|nativeSQL)/.test(r.n)) {
      const q = sqlEnt(
        a[i],
        arr1(a.slice(i + 1).filter((x) => !x?.lam && !/RowMapper|ResultSetExtractor|Class;/.test(x?.t || ''))),
        {
          src: a[i + 1]?.e,
          map: a
            .slice(i + 1)
            .find(
              (x) =>
                x?.lam ||
                x?.cl ||
                /RowMapper|Extractor|CallbackHandler/.test(x?.t || '') ||
                (x?.e?.k === 'new' && C_.has(x.e.o)),
            )?.e,
        },
      );
      if (/^(prepare|sql$)/.test(r.n)) {
        q.pos = {};
        return { t: d.r, qs: q };
      }
      return { t: d.r, qs: q, qr: q.res };
    }
    if (recv?.qs) {
      const q = recv.qs;
      if (/^set[A-Z]/.test(r.n) && d.a.length >= 2 && q.pos) {
        const k = a[0]?.e?.v;
        if (k !== undefined) {
          (q.pos[k] ||= []).push(a[1]?.e);
        }
        return res;
      }
      if (/^param(Source|s)$/.test(r.n) && a.length) {
        if (a.length === 1 && a[0]?.e?.k !== 'arr') {
          q.src = a[0]?.e;
        } else {
          q.ar.push(...arr1(a));
        }
        return { t: d.r, qs: q, eo: recv.e };
      }
      if (/^bind(Value)?$/.test(r.n) && a.length === 2) {
        (q.pos ||= {})[a[0]?.e?.v] = [a[1]?.e];
        return { t: d.r, qs: q, eo: recv.e };
      }
      if (r.n === 'param' && a.length) {
        if (a.length === 1) {
          q.ar.push(a[0]?.e);
        } else {
          q.pos[a[0]?.e?.v] = [a[1]?.e];
        }
        return { t: d.r, qs: q, eo: recv.e };
      }
      if (
        /^(executeQuery|query|getResultSet|getGeneratedKeys|list|single|optional|stream|singleValue|singleColumn|fetch|all|one|first|then|rowsUpdated|map|mapProperties|mapValue|filter)$/.test(
          r.n,
        )
      ) {
        if (a[0]?.cl) {
          q.map = a[0].e;
        }
        if (a[0]?.lam) {
          q.map = a[0].e;
        }
        return { t: d.r, qs: q, qr: q.res };
      }
    }
    if (/SimpleJdbcInsert/.test(r.o)) {
      if (r.n === 'withTableName') {
        return {
          t: d.r,
          K: a[0]?.K ? new Set([...a[0].K].map((z) => 'N:' + z.slice(2))) : undefined,
          V: a[0]?.V,
          eo: { k: 'c', v: a[0]?.e?.v },
        };
      }
      if (/^(using|with|include)/.test(r.n)) {
        return { t: d.r, K: recv?.K, V: recv?.V, eo: recv?.e };
      }
      if (/^execute/.test(r.n) && recv) {
        info.ops.push({ op: C, v: recv, l: mx.line, n: r.n });
        info.vals.push({
          op: 'C',
          all: 1,
          e: a[0]?.e,
          tv: { K: recv.K, V: recv.V },
          t: [],
          l: mx.line,
          c: nowCs(),
          st: null,
          pojo: 1,
        });
        return res;
      }
    }
    if (/SimpleJdbcCall/.test(r.o)) {
      if (/^with(Procedure|Function)Name$/.test(r.n)) {
        sqlEnt(a[0]?.K ? { K: new Set([...a[0].K].map((z) => 'S:{call ' + z.slice(2) + '()}')) } : a[0] || U, []);
        return { t: d.r, eo: recv?.e };
      }
    }
    if (/ParameterSource$/.test(r.o) && r.n === 'addValue' && recv?.e) {
      info.muts.push({ r: recv.e, k: 'put', a: [a[0]?.e, a[1]?.e], l: mx.line, c: nowCs() });
      return { t: d.r, eo: recv.e };
    }
  }
  Object.assign(ex, { isStr, sqlEnt, arr1 });
  return NEXT;
}

/** JPA・Hibernate の呼び出しを扱う。 */
export function externalJpa(ex) {
  const { r, a, recv } = ex;

  if (r.n === 'toArray' && /^java\/util\//.test(r.o) && a[0]?.e?.k === 'arr' && !a[0].e.a.length && recv?.e) {
    a[0].e.a.push({ k: 'x', o: 'java/util/List', n: 'get', r: recv.e, a: [{ k: 'c', v: 0 }] });
  }
  if (EM.test(r.o) || CRIT.test(r.o) || EMQ.test(r.o)) {
    {
      const handled = jpaCall(ex);
      if (handled !== NEXT) {
        return handled;
      }
    }
  }

  return NEXT;
}

/** EntityManager・Criteria・Query の呼び出しを扱う。 */
function jpaCall(ex) {
  const { a, r, isStr, sqlEnt, d, recv, arr1, info, mx, entOf, nowCs, res } = ex;

  const cls = a.find((x) => x?.cl)?.cl;
  const T = (E) => ({
    k: 'x',
    o: 'org/jooq/DSLContext',
    n: 'selectFrom',
    r: null,
    a: [{ k: 'T', t: E.t, ...(E.tv ? { tv: E.tv } : {}) }],
  });
  const byId = (E, v) =>
    E.id && v
      ? {
          k: 'x',
          o: 'org/jooq/DSLContext',
          n: 'where',
          r: T(E),
          a: [{ k: 'cmp', o: '==', a: [{ k: 'q', t: E.t, c: E.id }, v] }],
        }
      : T(E);
  if (
    /^create(Query|SelectionQuery|MutationQuery|NativeQuery|SQLQuery|NamedQuery|NamedSelectionQuery|StoredProcedureQuery|NamedStoredProcedureQuery)$/.test(
      r.n,
    ) ||
    r.n === 'getNamedQuery'
  ) {
    if (isStr(0)) {
      const kind = /Native|SQL/.test(r.n)
        ? 'sql'
        : /Named/.test(r.n)
          ? 'named'
          : /StoredProcedure/.test(r.n)
            ? 'proc'
            : 'hql';
      const q = sqlEnt(a[0], [], { hq: kind, pos: {}, cls });
      return { t: d.r, qs: q };
    }
    if (a[0]?.cu) {
      return { t: d.r, K: a[0].K, eo: a[0].e };
    }
    return { t: d.r, K: a[0]?.K, V: a[0]?.V, eo: a[0]?.e };
  }
  if (EMQ.test(r.o) && recv?.qs) {
    const q = recv.qs;
    if (
      /^setParameter(List)?$|^set(Long|Integer|String|Date|Entity|BigDecimal|Boolean|Timestamp|Big\w+|Double)$/.test(
        r.n,
      ) &&
      a.length >= 2
    ) {
      const k = a[0]?.e?.v;
      if (k !== undefined) {
        const kk = typeof k === 'number' && q.zero === undefined && k === 0 ? ((q.zero = 1), 0) : k;
        (q.pos[kk] ||= []).push(a[1]?.e);
      }
      return { t: d.r, qs: q, eo: recv.e };
    }
    if (r.n === 'setProperties') {
      q.src = a[0]?.e;
      return { t: d.r, qs: q, eo: recv.e };
    }
    if (
      /^(getResultList|getSingleResult|getSingleResultOrNull|getResultStream|list|uniqueResult|uniqueResultOptional|stream|iterate|scroll|getFirstResult)$/.test(
        r.n,
      )
    ) {
      return { t: d.r, qr: q.res };
    }
    return { t: d.r, qs: q, eo: recv.e };
  }
  if (
    /Template|Operations|DaoSupport/.test(r.o) &&
    /^(find|findByNamedParam|findByNamedQuery|findByNamedQueryAndNamedParam|bulkUpdate|iterate|executeFind)$/.test(
      r.n,
    ) &&
    isStr(0)
  ) {
    const q = sqlEnt(a[0], arr1(a.slice(1)), { hq: /NamedQuery/.test(r.n) ? 'named' : 'hql', pos: {} });
    if (/NamedParam/.test(r.n)) {
      const ks = arr1([a[1]]);
      const vs = arr1([a[2]]);
      ks.forEach((k, i) => {
        if (k?.k === 'c') {
          q.pos[k.v] = [vs[i]];
        }
      });
    }
    return { t: d.r, qr: q.res };
  }
  if (CRIT.test(r.o)) {
    const o = /Update$/.test(r.o) ? UP : /Delete$/.test(r.o) ? D : R;
    if (r.n === 'from' && a[0]) {
      info.ops.push({ op: o, v: a[0], l: mx.line, n: r.n, ra: o === R ? 1 : 0 });
      if (recv) {
        recv.cu = a[0].K;
      }
      return { t: d.r, K: a[0].K, V: a[0].V, eo: cls && entOf.has(cls) ? T(entOf.get(cls)) : undefined };
    }
    if (r.n === 'set' && recv && a.length === 2) {
      const E = [...entOf.values()].find((x) => recv.cu?.has('T:' + x.t));
      const nm = a[0]?.pp || a[0]?.e?.v;
      const c = E?.cols.get(nm);
      if (c) {
        info.vals.push({ t: E.t, q: c, op: UP, e: a[1]?.e, l: mx.line, c: nowCs(), st: null });
        info.cols.push({ t: E.t, c, l: mx.line, w: UP });
      }
      return { t: d.r, cu: recv.cu, K: recv.K, eo: recv.e };
    }
    return { t: d.r, K: recv?.K, cu: recv?.cu, eo: recv?.e };
  }
  const op = EM_OP[r.n];
  if (op && a.length && EM.test(r.o)) {
    const i = isStr(0) && a.length > 1 ? 1 : 0;
    const x = a[i];
    const sn =
      isStr(0) &&
      a[0]?.e?.v &&
      [...entOf.values()].find((E) => E.en === a[0].e.v || E.cls.replace(/[/$]/g, '.') === a[0].e.v);
    info.ops.push({
      op,
      v: sn ? { K: new Set(['T:' + sn.t]) } : x || U,
      l: mx.line,
      n: r.n,
      ra: op === 'R' ? 1 : 0,
      em: 1,
    });
    if (/[CU]/.test(op)) {
      info.vals.push({
        op,
        all: 1,
        e: x?.e,
        t: [...(x?.K || [])].filter((z) => z[0] === 'T').map((z) => z.slice(2)),
        tv: x,
        l: mx.line,
        c: nowCs(),
        st: null,
      });
      info.unk.push({ v: x || U, op, l: mx.line, ent: 1 });
      return { ...res, K: x?.K, V: x?.V, rec: 1, lo: 1, eo: x?.e };
    }
    if (op === 'R') {
      const E = sn || (cls && entOf.get(cls));
      return {
        ...res,
        K: x?.K,
        V: x?.V,
        rec: 1,
        lo: 1,
        eo: E ? byId(E, a[i + 1]?.e) : x && (x.K || x.V) ? T({ t: '', tv: { K: x.K, V: x.V } }) : undefined,
      };
    }
    return res;
  }
  if (
    /^(setMaxResults|setFirstResult|add|addOrder|setProjection|list|uniqueResult|getResultList|getSingleResult|setHint|setLockMode|setFetchMode|createAlias)$/.test(
      r.n,
    )
  ) {
    return { t: d.r, K: recv?.K, V: recv?.V, eo: recv?.e };
  }

  return NEXT;
}
