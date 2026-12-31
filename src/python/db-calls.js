// DB アクセスのメソッドの呼び出しと、トランザクションの解析。
import { NEXT } from '../common/next.js';
import { F } from './ast.js';
import { Cn, Qc, SQ, TB, UNK, X, el, ix, last, req } from './common.js';
import { EXE, SQLRE, hook } from './db-common.js';

/** DB アクセスのライブラリーの呼び出しを扱う。 */
export function defineDbCalls(cx) {
  const { P, T, mk, op, model, scanModel, eq, fkCol, cascade, saT, with_ } = cx;

  hook(P, 'call', (c, b, name, A, n) => {
    const l = n.l;
    const a0 = A.a[0];
    const fr = P.fr();
    const proj = c.t.some((x) => x.k === 'fn');
    const ex = c.t.find((x) => x.k === 'ext');
    const p = ex?.p || '';
    const ln = last(p);
    P.curL = l;
    if (b?.cas && !proj && /^(select|delete|update|insert)$/.test(name)) {
      const [o, pm, r] = b.cas;
      const R = scanModel(r.m);
      const M = model(pm);
      const f = r.rv || fkCol(R, M, { m: pm });
      const s = cx.stmtOf(name, [mk(TB(R.t), [T.cls(r.m)])], A);
      return f && name !== 'insert'
        ? with_(s, saT(s), X('where', s.e, [eq(Qc(R.t, f), { k: 'g', t: M.t, c: M.pk, r: o.e, p: M.pk })]), null, {
            w: [eq(Qc(R.t, f), { k: 'g', t: M.t, c: M.pk, r: o.e, p: M.pk })],
          })
        : s;
    }
    if (b?.cas && !proj && /^(append|add|extend|remove|clear|insert)$/.test(name)) {
      if (/^(remove|clear)$/.test(name)) {
        if (b.jt) {
          op(b.jt, 'D', l);
        }
      } else {
        for (const v of name === 'extend' ? a0?.items || [] : [A.a[A.a.length - 1]]) {
          if (v) {
            cascade(b.cas[0], b.cas[1], b.cas[2], v, n);
          }
        }
      }
      return mk(UNK);
    }
    if (b && !proj) {
      {
        const handled = callOnValue(cx, b, name, A, n, l, a0, c, fr);
        if (handled !== NEXT) {
          return handled;
        }
      }
    }
    if (ex) {
      {
        const handled = callDbLibrary(cx, p, a0, fr, A, n, ln, l);
        if (handled !== NEXT) {
          return handled;
        }
      }
    }
    if (c.t.some((x) => x.k === 'smk')) {
      return mk({ k: 'ses', n: '', lb: 'DBセッション' }, [T.cur]);
    }
    if (c.t.some((x) => x.k === 'cur') && !name) {
      return mk(c.e, [T.cur]);
    }
    return null;
  });
}

/** DB アクセスのライブラリーの関数の呼び出しを扱う。 */
function callDbLibrary(cx, p, a0, fr, A, n, ln, l) {
  const { P, mk, T, S1, saT, doSql, scanModel, mstart, ranQ, djM, authUser, op, model, rowE, Tx } = cx;

  if (/(Model|Base)\.__init__$/.test(p) && a0?.e.k === 'this' && fr.u.sc) {
    return P.initSelf(fr.u.sc, A, n) || mk(UNK);
  }
  if (/^sqlalchemy|^sqlmodel|SQLAlchemy\.\w+$|^flask_sqlalchemy|^databases/.test(p)) {
    if (/^(select|insert|update|delete)$/.test(ln)) {
      return cx.stmtOf(ln, A.a, A);
    }
    if (ln === 'text' && a0) {
      return { ...a0, bpx: 1 };
    }
    if (/^(and_|or_)$/.test(ln)) {
      return mk({ k: ln.slice(0, -1), a: A.a.map((x) => x.e) }, [T.cnd]);
    }
    if (ln === 'not_') {
      return mk({ k: 'not', a: a0?.e }, [T.cnd]);
    }
    if (ln === 'case') {
      return mk(cx.caseE(A), [T.cnd]);
    }
    if (/^(desc|asc|cast|type_coerce|distinct|label|col|literal|bindparam|nullslast|nullsfirst)$/.test(ln) && a0) {
      return ln === 'bindparam' ? mk(SQ(S1(a0) || '引数'), []) : a0;
    }
    if (
      /^(joinedload|selectinload|subqueryload|contains_eager|lazyload|load_only|noload|raiseload|defer|undefer|with_loader_criteria|immediateload)$/.test(
        ln,
      )
    ) {
      return mk(UNK, [T.xi(p)], { rel: A.a.flatMap((x) => x.t.filter((y) => y.k === 'rel')) });
    }
    if (ln === 'exists' && a0) {
      const s = saT(a0);
      if (s) {
        return a0;
      }
    }
    if (ln === 'aliased' && a0) {
      return a0;
    }
    if (/^(sessionmaker|async_sessionmaker|scoped_session)$/.test(ln)) {
      return mk({ k: 'ses', n: '', lb: 'DBセッション' }, [T.other('smk', '', {})]);
    }
    if (
      /^(create_engine|create_async_engine|Session|AsyncSession|engine_from_config|Database|async_session)$/.test(ln)
    ) {
      return mk({ k: 'ses', n: '', lb: 'DB接続' }, [T.cur]);
    }
    if (/^Table$/.test(ln) && a0) {
      const t = P.tableKey(S1(a0), S1(A.kw.get('schema')) || '');
      if (t) {
        return mk(TB(t), [T.tbl(t)]);
      }
    }
    if (/func\.\w+$/.test(p)) {
      return ln === 'now' || /^current_/.test(ln)
        ? mk({ k: 'x', o: 'java/time/LocalDateTime', n: 'now', r: null, a: [] }, [T.cnd])
        : mk(
            SQ(
              ln,
              A.a.map((x) => x.e),
            ),
            [T.cnd],
          );
    }
    if (/^SQLAlchemy$/.test(ln)) {
      return mk(UNK, [T.xi('flask_sqlalchemy.SQLAlchemy')]);
    }
  }
  if (
    /(^|\.)(connect|create_pool|ConnectionPool|AsyncConnectionPool|SimpleConnectionPool|ThreadedConnectionPool|connection|makedsn|AsyncConnection\.connect|Connection\.connect)$/.test(
      p,
    ) &&
    /^(psycopg|sqlite3|oracledb|cx_Oracle|ibm_db|asyncpg|aiosqlite|pymysql|MySQLdb|mysql|pyodbc|duckdb|aiomysql|pg8000|snowflake|django\.db|databases)/.test(
      p,
    )
  ) {
    return mk({ k: 'ses', n: '', lb: 'DB接続' }, [T.cur]);
  }
  if (/^psycopg2?\.(sql\.)?/.test(p) && /^(SQL|Identifier|Literal|Composed)$/.test(ln) && a0) {
    return { ...a0, sq: 1, t: [T.str] };
  }
  if (/^(execute_values|execute_batch)$/.test(ln) && A.a[1]) {
    return doSql(A.a[1], A.a[2], 1, n) || mk(UNK);
  }
  if (/^(duckdb)\.(sql|query|execute)$/.test(p) && a0) {
    return doSql(a0, A.a[1], 0, n) || mk(UNK);
  }
  if (/^ibm_db\./.test(p)) {
    if (ln === 'exec_immediate' && A.a[1]) {
      return doSql(A.a[1], null, 0, n) || mk(UNK);
    }
    if (ln === 'prepare' && A.a[1]) {
      return { ...A.a[1], prep: 1, t: [T.other('stm', '', {})], sv: A.a[1] };
    }
    if (ln === 'execute' && a0?.sv) {
      a0.last = doSql(a0.sv, A.a[1], 0, n);
      return mk(UNK);
    }
    if (/^fetch_/.test(ln) && a0) {
      return a0.last ? mk(el(a0.last.e), [T.row]) : a0.sqlr ? mk(el(a0.e), [T.row]) : mk(UNK, [T.row]);
    }
    if (/^(connect|pconnect)$/.test(ln)) {
      return mk(UNK, [T.cur]);
    }
    if (ln === 'commit') {
      (fr.inf.cm ||= []).push(l);
      return mk(UNK);
    }
  }
  if (/^(django|tortoise|rest_framework)/.test(p)) {
    if (ln === 'Q') {
      return mk(UNK, [T.other('Q', '', {})], { Q: { k: 'kw', l: [...A.kw] } });
    }
    if (ln === 'F' && a0) {
      return mk(SQ(S1(a0) || ''), [T.num], { F: S1(a0) || '' });
    }
    if (
      /^(Sum|Count|Avg|Max|Min|Coalesce|Concat|Lower|Upper|ExpressionWrapper|Func|Value|OuterRef|Subquery|Exists|Case|When|Cast|Trunc\w*|Extract\w*|Length|Abs|Round)$/.test(
        ln,
      )
    ) {
      return mk(
        SQ(
          { Sum: 'sum', Count: 'count', Avg: 'avg', Max: 'max', Min: 'min', Coalesce: 'coalesce' }[ln] || ln,
          A.a.map((x) => x.e),
        ),
        [T.num],
        {
          agn: { Sum: 'sum', Count: 'count', Avg: 'avg', Max: 'max', Min: 'min' }[ln] || ln,
          ag: A.a.map((x) => (S1(x) && ln !== 'Value' ? { ...x, F: S1(x) } : x)),
          ...(ln === 'Value' && a0 ? { e: a0.e, agn: null } : {}),
        },
      );
    }
    if (/^get_(object|list)_or_404$/.test(ln) && a0) {
      const A1 = { a: A.a.slice(1), kw: A.kw, ks: A.ks };
      let b1 = a0;
      let m = a0.t.find((x) => x.k === 'cls' && scanModel(x.c)?.t)?.c;
      if (m) {
        b1 = mk(mstart(m), [T.mgr(m)]);
      } else {
        m = a0.t.find((x) => x.k === 'mgr' || x.k === 'dj')?.m;
      }
      if (m) {
        return ln.includes('list') ? ranQ(djM(b1, m, 'filter', A1, n), n) : djM(b1, m, 'get', A1, n);
      }
    }
    if (ln === 'get_user_model') {
      const u = authUser();
      u.used = u.pseudo ? 1 : 0;
      return mk({ k: 'cls', o: u.own }, [T.cls(u)]);
    }
    if (ln === 'atomic') {
      return mk(UNK, [T.other('atm', '', {})]);
    }
    if (ln === 'in_transaction') {
      return mk(UNK, [T.cur], { bg: 1 });
    }
    if (/^(on_commit|run_after)$/.test(ln)) {
      return null;
    }
    if (/^authenticate$/.test(ln)) {
      const u = authUser();
      u.used = u.pseudo ? 1 : 0;
      op(model(u).t, 'R', l);
      return mk(el(rowE(model(u).t)), [T.inst(u, 'db')]);
    }
    if (/auth\.models\.User\.objects\./.test(p)) {
      const u = authUser();
      return djM(mk(mstart(u), [T.mgr(u)]), u, ln, A, n);
    }
    if (/connections?\.cursor$/.test(p) || /connections?$/.test(p)) {
      return mk(UNK, [T.cur]);
    }
  }
  if (/^aiosql\.from_(path|str)$/.test(p) && a0) {
    return mk(UNK, [T.other('aio', S1(a0) || Tx(fr.m, F(n, 'arguments')).slice(0, 80), { d: P.strs(a0)[0] })]);
  }

  return NEXT;
}

/** 接続・セッション・検索の式など、DB アクセスの値に対するメソッドの呼び出しを扱う。 */
function callOnValue(cx, b, name, A, n, l, a0, c, fr) {
  const { saT, saChain, runQ, P, mk, T, djM, Qstart, joinT, scanModel, eq, model, QS, mstart, entOf, with_ } = cx;

  const s = saT(b);
  if (s) {
    const v = saChain(b, s, name, A, n);
    if (v) {
      return v;
    }
    if (/^(execute|exec|stream)$/.test(name)) {
      return runQ(b, n);
    }
  }
  if (
    b.last &&
    /^(fetch\w*|all|first|one|one_or_none|scalar\w*|mappings|dictfetchall|df|to_df|arrow|unique|keys)$/.test(name)
  ) {
    const r = P.rowsM(b.last, name, A, n);
    if (r) {
      return r;
    }
    if (name === 'df' || name === 'to_df') {
      return mk(b.last.e, [T.other('df', '', {})]);
    }
  }
  const rw = b.t.some((x) => x.k === 'rows') && P.rowsM(b, name, A, n);
  if (rw) {
    return rw;
  }
  if (b.t.some((x) => x.k === 'res')) {
    if (/^(scalar\w*|first|one|fetchone|inserted_primary_key)$/.test(name) && b.ins) {
      return mk({ k: 'x', o: 'org/jooq/DSLContext', n: 'nextval', r: null, a: [] }, [T.num]);
    }
    return b;
  }
  const g = b.t.find((x) => x.k === 'mgr' || x.k === 'dj');
  if (g) {
    const v = djM(b, g.m, name, A, n);
    if (v) {
      return v;
    }
  }
  const tb = b.t.find((x) => x.k === 'tbl');
  if (tb && /^(insert|update|delete|select|join|outerjoin|alias)$/.test(name)) {
    if (name === 'alias') {
      return b;
    }
    if (/join/.test(name)) {
      const q = Qstart([b], 's');
      return joinT(q, saT(q), A, 'join');
    }
    return cx.stmtOf(name, [b], A);
  }
  const it = b.t.find((x) => x.k === 'inst');
  const ct = b.t.find((x) => x.k === 'cls');
  if (it) {
    {
      const handled = callOnInstance(cx, it, name, b, n, l, A, a0, c);
      if (handled !== NEXT) {
        return handled;
      }
    }
  }
  if (ct) {
    const M = scanModel(ct.c);
    if (M?.t && M.kind === 'to' && QS.test(name)) {
      return djM(mk(mstart(ct.c), [T.mgr(ct.c)]), ct.c, name, A, n);
    }
    if (M?.t && name === 'from_orm') {
      return a0 || mk(UNK);
    }
    if (
      /^(model_validate|parse_obj|from_orm|validate|construct|model_construct|from_dict|parse_raw|model_validate_json|_make)$/.test(
        name,
      ) &&
      a0
    ) {
      const v = P.construct0(
        ct.c,
        {
          a: [],
          kw: new Map([
            ...(a0.kv ? [...a0.kv].filter(([k]) => typeof k === 'string') : []),
            ...(A.kw.get('update')?.kv || []),
          ]),
          ks: a0.kv?.size && !a0.kv.sp ? [] : [a0],
        },
        n,
      );
      return v;
    }
  }
  if (/^(paginate|first_or_404|one_or_404)$/.test(name) && a0 && saT(a0)) {
    const r = runQ(a0, n);
    return name === 'paginate'
      ? mk(r.e, [T.lst(r.t[0].l[0] || [])])
      : P.rowsM({ ...r, t: [T.rows(r.t[0].l, 0, 'o')] }, 'first', A, n);
  }
  if (name === 'get_or_404' && a0 && A.a[1]) {
    const z = entOf(a0);
    if (z.m) {
      const q = Qstart([a0], 'q');
      return P.rowsM(
        runQ(with_(q, saT(q), X('where', q.e, [eq(Qc(z.tb, model(z.m).pk), A.a[1].e)])), n),
        'first',
        A,
        n,
      );
    }
  }
  // セッション・カーソル
  const sess =
    !it &&
    !b.t.some(
      (x) =>
        /^(lst|dct|str|df|ser|gb|tup)$/.test(x.k) ||
        (x.k === 'ext' && /^(pandas|polars|awswrangler|numpy|os|re|json|subprocess|streamlit)\b/.test(x.p)),
    ) &&
    !b.items &&
    !b.kv;
  if (sess) {
    {
      const handled = callOnSession(cx, a0, name, n, A, b, fr, l);
      if (handled !== NEXT) {
        return handled;
      }
    }
  }
  if (b.t.some((x) => x.k === 'aio')) {
    return cx.aio(b, name, A, n);
  }

  return NEXT;
}

/** モデルのインスタンスのメソッドの呼び出しを扱う。 */
function callOnInstance(cx, it, name, b, n, l, A, a0, c) {
  const {
    scanModel,
    save,
    op,
    push,
    eq,
    cs,
    mk,
    S1,
    writeAll,
    P,
    T,
    metaM,
    model,
    vdata,
    formSave,
    isMgr,
    mgrOf,
    QS,
    djM,
    rowE,
  } = cx;

  const M = scanModel(it.c);
  if (M?.t) {
    if (/^(save|asave)$/.test(name) && M.kind !== 'sa') {
      return save(b, it.c, n);
    }
    if (/^(delete|adelete)$/.test(name) && M.kind !== 'sa') {
      op(M.t, 'D', l);
      push('qr', {
        l,
        r: X('where', X('deleteFrom', null, [TB(M.t)]), [
          eq(Qc(M.t, M.pk), { k: 'g', t: M.t, c: M.pk, r: b.e, p: M.pk }),
        ]),
        a: [],
        n: 'fetch',
        c: cs(),
      });
      return mk(UNK);
    }
    if (/^(refresh_from_db|fetch_related|arefresh_from_db)$/.test(name)) {
      op(M.t, 'R', l);
      for (const v of A.a) {
        const s1 = S1(v);
        const r = s1 && M.rel.get(s1);
        if (r && scanModel(r.m)?.t) {
          op(r.m.model.t, 'R', l);
        }
      }
      return mk(UNK);
    }
    if (name === 'update_from_dict' && a0) {
      writeAll(b, a0, n);
      return b;
    }
    if (name === 'set_password' && M.cols.has('password')) {
      P.setCol(b, it, 'password', mk(SQ('ハッシュ化した値', a0 ? [a0.e] : []), [T.str]), n);
      return mk(UNK);
    }
    if (/^(sqlmodel_update)$/.test(name) && a0) {
      writeAll(b, a0, n);
      return b;
    }
    if (/^(get_\w+_display)$/.test(name)) {
      return c;
    }
  }
  if (P.isForm(it.c)) {
    if (name === 'save') {
      if (A.kw.get('commit')?.e.v === false || a0?.e.v === false) {
        const m = metaM(it.c);
        if (m && !P.findM(it.c, 'save')) {
          return cx.consM(m, model(m), { a: [], kw: new Map(), ks: [vdata(it.c, null, n)] }, n);
        }
      }
      const cr = P.findM(it.c, 'create');
      const up = P.findM(it.c, 'update');
      const ins = b.kwv?.has('instance') || b.pos0;
      if (cr || up) {
        const out = [];
        const d = vdata(it.c, A, n);
        const f = ins ? up : cr;
        if (!f) {
          return formSave(b, it.c, n, ins ? 'U' : 'C', A);
        }
        out.push(
          P.callU([P.unit(f, it.c)], b, ins ? [b.kwv?.get('instance') || b.pos0 || mk(UNK), d] : [d], new Map(), n),
        );
        return out[0];
      }
      const r = formSave(b, it.c, n, null, A);
      if (r) {
        return r;
      }
    }
    if (/^(is_valid|full_clean)$/.test(name)) {
      for (const [k, f] of it.c.fn) {
        if (/^(clean|validate)(_|$)/.test(k)) {
          P.callU([P.unit(f, it.c)], b, [mk(req('body'), [T.dct([])])], new Map(), n);
        }
      }
      return mk(SQ('入力内容のチェック結果'), [T.bool]);
    }
  }
  const mg = isMgr(it.c) && mgrOf(it.c);
  if (mg && QS.test(name)) {
    return djM(mk(rowE(model(mg).t), [T.mgr(mg)]), mg, name, A, n);
  }

  return NEXT;
}

/** セッション・カーソルのメソッドの呼び出しを扱う。 */
function callOnSession(cx, a0, name, n, A, b, fr, l) {
  const {
    saT,
    runQ,
    P,
    mk,
    T,
    Qstart,
    isP,
    doSql,
    Tx,
    scanModel,
    save,
    entOf,
    op,
    setV,
    valsOf,
    model,
    push,
    eq,
    cs,
    with_,
    TXM,
    S1,
    runSql,
  } = cx;

  if (a0 && EXE.test(name)) {
    const q = saT(a0);
    if (q) {
      const r = runQ(a0, n, A.a[1] || A.kw.get('params'));
      b.last = r.t.some((x) => x.k === 'rows') ? r : null;
      return r.t.some((x) => x.k === 'rows') &&
        /^(scalar|scalars|scalar_one|scalar_one_or_none|stream_scalars)$/.test(name)
        ? P.rowsM(r, name.replace('stream_', ''), A, n)
        : r.t.some((x) => x.k === 'rows') && name === 'exec'
          ? mk(r.e, [T.rows(r.t[0].l, r.t[0].l.length > 1 ? 1 : 0, 'q')])
          : r;
    }
    if (
      name === 'query' &&
      a0.t.some((x) => /^(cls|col|cnd|tbl)$/.test(x.k)) &&
      A.a.every((x) => !x.t.some((y) => y.k === 'str'))
    ) {
      return Qstart(A.a, 'q');
    }
    if (
      !/^(select|insert|update|delete|query|sql|raw|exec|scalar|fetch)$/.test(name) ||
      P.strs(a0).some((x) => SQLRE.test(x) && /\s/.test(x.trim()))
    ) {
      const pos = /^(fetch|fetchrow|fetchval)$/.test(name) || (name === 'execute' && A.a.length > 2);
      const pv =
        pos && A.a.length > 1
          ? A.st
            ? A.st
            : P.tup(A.a.slice(1))
          : A.a[1] ||
            A.kw.get('params') ||
            A.kw.get('parameters') ||
            A.kw.get('values') ||
            A.kw.get('vars') ||
            (a0.bp ? a0.bp : null);
      const many =
        /many$/.test(name) ||
        (pv?.items?.length && pv.items.every((x) => x.kv || x.t.some((y) => y.k === 'dct'))) ||
        (pv && name === 'execute' && pv.t.some((x) => x.k === 'lst' && x.l.some((y) => y.k === 'dct')));
      const pin = pos && isP(A.st || {}) ? A.st : pv;
      const r = doSql(a0, pin, many, n);
      if (r) {
        b.last = r;
        if (/^(fetchrow|fetchval|fetch_one|fetch_val|scalar|scalar_one)$/.test(name)) {
          return P.rowsM(r, name, A, n) || r;
        }
        if (/^(fetch|fetch_all)$/.test(name)) {
          return mk(r.e, [T.lst([T.row])]);
        }
        return r;
      }
      if (
        /^(execute|executemany|exec_driver_sql)$/.test(name) &&
        (b.t.some((x) => x.k === 'cur') || /cur|conn|sess|db|engine/i.test(Tx(fr.m, F(F(n, 'function'), 'object'))))
      ) {
        if (
          P.emit &&
          !fr.dry &&
          !P.strs(a0).some((x) =>
            /^\s*(create|alter|drop|set|begin|commit|vacuum|analyze|show|pragma|grant|copy|comment|lock|use|explain|reset|listen|notify)\b/i.test(
              x,
            ),
          )
        ) {
          (P.sqlUn ||= []).push({ u: fr.u, l });
        }
        return mk(UNK, [T.cur]);
      }
    }
  }
  if (name === 'add' || name === 'merge') {
    if (a0) {
      const m = a0.t.find((x) => x.k === 'inst' && scanModel(x.c)?.t);
      if (m && m.o !== 'db') {
        save(a0, m.c, n, m.o === 'new' ? 'new' : name === 'add' ? 'add' : '');
        return name === 'merge' ? a0 : mk(UNK);
      }
      if (m) {
        return name === 'merge' ? a0 : mk(UNK);
      }
    }
  }
  if (/^(add_all|bulk_save_objects)$/.test(name) && a0) {
    const v = P.el(a0);
    const m = v.t.find((x) => x.k === 'inst' && scanModel(x.c)?.t);
    if (m) {
      save(v, m.c, n, 'new');
      return mk(UNK);
    }
  }
  if (/^bulk_(insert|update)_mappings$/.test(name) && A.a[1]) {
    const z = entOf(a0);
    if (z.tb) {
      const o = name.includes('insert') ? 'C' : 'U';
      op(z.tb, o, l);
      setV(z.tb, o, valsOf(P.el(A.a[1]), z.tb), [], l);
      return mk(UNK);
    }
  }
  if (name === 'delete' && a0) {
    const m = a0.t.find((x) => x.k === 'inst' && scanModel(x.c)?.t);
    if (m) {
      const M = model(m.c);
      op(M.t, 'D', l);
      push('qr', {
        l,
        r: X('where', X('deleteFrom', null, [TB(M.t)]), [
          eq(Qc(M.t, M.pk), { k: 'g', t: M.t, c: M.pk, r: a0.e, p: M.pk }),
        ]),
        a: [],
        n: 'fetch',
        c: cs(),
      });
      return mk(UNK);
    }
  }
  if (/^(get|get_one)$/.test(name) && a0 && A.a[1]) {
    const z = entOf(a0);
    if (z.m) {
      const q = Qstart([a0], 'q');
      return P.rowsM(
        runQ(
          with_(
            q,
            saT(q),
            X('where', q.e, [eq(Qc(z.tb, model(z.m).pk), A.a[1].kv ? [...A.a[1].kv.values()][0]?.e || UNK : A.a[1].e)]),
          ),
          n,
        ),
        'first',
        A,
        n,
      );
    }
  }
  if (name === 'refresh' && a0) {
    const m = a0.t.find((x) => x.k === 'inst' && scanModel(x.c)?.t);
    if (m) {
      op(model(m.c).t, 'R', l);
      return mk(UNK);
    }
  }
  if (name === 'commit') {
    (fr.inf.cm ||= []).push(l);
    return mk(UNK);
  }
  if (TXM.test(name)) {
    return /^begin/.test(name) ? { ...b, bg: 1 } : name === 'close' ? mk(UNK) : b;
  }
  if (
    /^(cursor|connect|connection|begin|session|acquire|transaction|get_bind|execution_options|raw_connection|connection_context|getconn|get_connection|cursor_factory|options|mappings)$/.test(
      name,
    ) &&
    (b.t.some((x) => /^(cur|xi)$/.test(x.k)) || name === 'cursor')
  ) {
    return mk({ k: 'ses', n: '', lb: 'DB接続' }, [T.cur], { bg: /^(begin|transaction)$/.test(name) });
  }
  if (/^(callproc|call_proc)$/.test(name) && a0) {
    const s = S1(a0);
    if (s) {
      b.last = runSql([`select ${s}(${(A.a[1]?.items || []).map(() => '?').join(', ')})`], A.a[1], 0, n);
      return b.last;
    }
  }

  return NEXT;
}

/** 文の組み立てと、aiosql を扱う。 */
export function defineStatements(cx) {
  const { P, T, mk, authUser, Qstart, runSql, entOf, valsOf } = cx;

  hook(P, 'attr', (b, a) => {
    const t = b.t.find((x) => x.k === 'ext');
    if (!t) {
      return null;
    }
    const p = t.p + '.' + a;
    if (/^django\.contrib\.auth\.models\.User$/.test(p)) {
      const u = authUser();
      if (u.pseudo) {
        u.used = 1;
      }
      return mk({ k: 'cls', o: u.own }, [T.cls(u)]);
    }
    if (/^django\.db\.connections?$/.test(p)) {
      return mk(UNK, [T.cur]);
    }
    return null;
  });
  const caseE = (A) => {
    let e = A.kw.get('else_')?.e || Cn(null);
    for (const x of A.a.slice().reverse()) {
      if (x.items?.length === 2) {
        e = { k: 'alt', c: x.items[0].e, a: [x.items[1].e, e] };
      }
    }
    return e;
  };
  cx.caseE = caseE;
  const stmtOf = (k, l, A) => {
    if (k === 'select') {
      return Qstart(l.length && l[0].items && !l[0].t.some((x) => /^(cls|col)$/.test(x.k)) ? l[0].items : l, 's');
    }
    const z = l[0] && entOf(l[0]);
    if (!z?.tb) {
      return mk(UNK);
    }
    const o = { insert: 'C', update: 'U', delete: 'D' }[k];
    const e = o === 'C' ? X('insertInto', null, [TB(z.tb)]) : X(o === 'U' ? 'update' : 'deleteFrom', null, [TB(z.tb)]);
    return mk(e, [T.sa({ op: o, ts: [z.tb], l: [], x: 's', en: [] })], {
      q: { ent: [], w: [], ...(A.kw.has('values') ? { vals: valsOf(A.kw.get('values'), z.tb) } : {}) },
    });
  };
  cx.stmtOf = stmtOf;
  /** aiosql：SQL ファイルに名前を付けて定義した SQL。 */
  const aio = (b, name, A, n) => {
    if (!P.aioQ) {
      P.aioQ = new Map();
      for (const f of P.others) {
        if (/\.sql$/.test(f.path)) {
          for (const m of f.text.matchAll(
            /^--\s*name\s*:\s*([\w-]+)([\^<!$*#]*)[^\n]*\n([\s\S]*?)(?=^--\s*name\s*:|(?![\s\S]))/gm,
          )) {
            P.aioQ.set(m[1].replace(/-/g, '_'), {
              o: m[2],
              s: m[3].replace(/^\s*--[^\n]*\n/gm, '').replace(/;\s*$/, ''),
            });
          }
        }
      }
    }
    const q = P.aioQ.get(name);
    if (!q) {
      return null;
    }
    const pv = A.kw.size
      ? mk(UNK, [], { kv: new Map(A.kw) })
      : A.a[1]
        ? A.a[1].kv
          ? A.a[1]
          : P.tup(A.a.slice(1))
        : null;
    const r = runSql([q.s], pv, /\*!/.test(q.o), n);
    return q.o === '^' || q.o === '<!'
      ? mk(el(r.e), [T.row])
      : q.o === '$'
        ? mk(ix(0, r.e), [])
        : mk(r.e, [T.lst([T.row])]);
  };
  cx.aio = aio;
}

/** モデルの生成を扱う。 */
export function defineModelCreate(cx) {
  const {
    P,
    T,
    mk,
    cs,
    push,
    op,
    model,
    scanModel,
    rowE,
    fkCol,
    isMgr,
    mgrOf,
    QS,
    mstart,
    cascade,
    Fe,
    djM,
    save,
    formSave,
  } = cx;

  const initSelf = (sc, A, n) => {
    const M = scanModel(sc);
    if (!M?.cols.size) {
      return null;
    }
    const b = mk({ k: 'this' }, [T.inst(sc, 'new')]);
    for (const [k, v] of A.kw) {
      P.setCol(b, b.t[0], k, v, n);
    }
    return mk(UNK);
  };
  P.initSelf = initSelf;
  hook(P, 'superCall', (sc, cls, name, A, n) => {
    if (!sc) {
      return null;
    }
    if (name === '__init__') {
      return initSelf(sc, A, n);
    }
    const M = scanModel(sc);
    const b = mk({ k: 'this' }, [T.inst(sc)]);
    if (M?.t && M.kind !== 'sa') {
      if (name === 'save') {
        return save(b, sc, n, '');
      }
      if (name === 'delete') {
        op(M.t, 'D', n.l, { guess: 1 });
        return mk(UNK);
      }
      if (M.kind === 'to' && QS.test(name)) {
        return djM(mk(mstart(sc), [T.mgr(sc)]), sc, name, A, n);
      }
    }
    if (isMgr(sc)) {
      const m = mgrOf(sc);
      if (m && QS.test(name)) {
        return djM(mk(rowE(model(m).t), [T.mgr(m)]), m, name, A, n);
      }
    }
    if (P.isForm(sc) && /^(save|create|update)$/.test(name)) {
      return formSave(b, sc, n, { create: 'C', update: 'U' }[name], A);
    }
    return null;
  });
  const ctor0 = P.construct;
  void ctor0;
  hook(P, 'construct', (c, A, n) => {
    if (isMgr(c) || !P.isForm(c)) {
      const M = scanModel(c);
      if (M && M.cols.size) {
        const v = consM(c, M, A, n);
        return v;
      }
      return null;
    }
    const e = { k: 'new', o: c.own, a: [] };
    const f = P.findM(c, '__init__');
    if (f) {
      P.callU([P.unit(f, c)], mk(e, [T.inst(c, 'new')]), null, null, n, { A });
    }
    const p0 = A.a[0] && P.extBase(c, /Serializer$/) && !(A.a[0].e.k === 'c' && A.a[0].e.v === null) ? A.a[0] : null;
    return mk(e, [T.inst(c, 'new')], { kwv: A.kw, pos0: p0 });
  });
  /** モデルの生成。引数の値を、カラムの値として記録する。 */
  const consM = (c, M, A, n) => {
    const f = P.findM(c, '__init__');
    if (f && !c.data) {
      const u = P.unit(f, c);
      const e = { k: 'new', o: c.own, a: [], id: u.id };
      P.fr().line = n.l;
      const a = P.bind(u, A);
      push('calls', { id: u.id, l: n.l });
      e.a = a.map((v) => v.e);
      push('sites', { ids: [u.id], a: e.a, r: e, l: n.l, c: cs() });
      return mk(e, [T.inst(c, 'new')], { kwv: A.kw });
    }
    const e = { k: 'new', o: c.own, a: [], id: P.synth(c) };
    const o = mk(e, [T.inst(c, 'new')], { kwv: new Map(A.kw) });
    for (const [k, v] of A.kw) {
      const x = M.cols.get(k);
      const r = M.rel.get(k);
      if (x && M.t) {
        push('muts', { r: e, k: 'set', t: M.t, q: x.c, p: k, a: [v.e], l: n.l, c: [] });
      } else if (M.t && r && !r.many && scanModel(r.m) && fkCol(M, scanModel(r.m), r)) {
        push('muts', { r: e, k: 'set', t: M.t, q: fkCol(M, scanModel(r.m), r), p: k, a: [Fe(c, v)], l: n.l, c: [] });
      } else {
        push('muts', { r: e, k: 'fld', q: k, a: [v.e], l: n.l, c: [] });
        if (r?.many && M.t && v.items) {
          for (const x of v.items) {
            cascade(o, c, r, x, n);
          }
        }
      }
    }
    for (const d of A.ks) {
      if (!d.kv?.size || d.kv.sp) {
        const from = [d, ...(d.kv?.sp || [])]
          .flatMap((x) => x.t)
          .flatMap((x) =>
            x.k === 'dmp'
              ? x.fs
                ? [
                    {
                      k: 'inst',
                      c: { own: '', at: new Map(), bases: [], bx: [], fn: new Map(), sub: new Map(), av: new Map() },
                    },
                  ]
                : x.of
              : [x],
          )
          .find((x) => x.k === 'inst');
        push('muts', {
          r: e,
          k: 'cp',
          q: from && !P.modelOf(from.c)?.t ? P.dumpF(d.t, from.c) : 0,
          a: [d.e],
          l: n.l,
          c: [],
        });
        if (from) {
          for (const k of P.dumpF(d.t, from.c)) {
            if (M.cols.has(k)) {
              o.kwv.set(k, mk(UNK));
            } else {
              const r = M.rel.get(k);
              const R = r && !r.many && scanModel(r.m);
              const fk = R && fkCol(M, R, r);
              if (fk && M.t) {
                o.kwv.set(k, mk(UNK));
                push('muts', {
                  r: e,
                  k: 'set',
                  t: M.t,
                  q: fk,
                  p: k,
                  a: [{ k: 'g', t: R.t, c: R.pk, r: { k: 'f', o: '', n: k, r: d.e }, p: R.pk }],
                  l: n.l,
                  c: [],
                });
              }
            }
          }
        }
      }
    }
    return o;
  };
  cx.consM = consM;
}

/** トランザクションを扱う。 */
export function defineTransactions(cx) {
  const { P, T, Tx } = cx;

  // ---------- トランザクション ----------
  const TXT = /(\.begin(_nested)?|\.transaction|\batomic|in_transaction|\.begin)\s*\(/;
  const mark = (n) => {
    (P.fr().inf.tw ||= []).push([n.l, n.e]);
  };
  hook(P, 'enter', (v, n, a) => {
    const t = Tx(P.fr().m, a).replace(/\s+as\s+\w+$/, '');
    if (
      v.t.some((x) => x.k === 'atm') ||
      (TXT.test(t + (/\batomic$/.test(t) ? '(' : '')) && (v.bg || v.t.some((x) => x.k === 'cur' || x.k === 'xi')))
    ) {
      mark(n);
      return v.t.some((x) => x.k === 'atm') ? v : { ...v, t: [T.cur] };
    }
    const cm = v.t.find((x) => x.k === 'cm');
    if (cm && (cm.u.inf.cm?.length || cm.u.inf.tw?.length)) {
      mark(n);
    }
    if (v.t.some((x) => x.k === 'cur')) {
      if (/^(self\.)?\w*(conn|con|connection|db)\w*$/i.test(t) || /(psycopg\w*|sqlite3)\.connect\(/.test(t)) {
        mark(n);
      }
      return v;
    }
    const i = v.t.find((x) => x.k === 'inst');
    if (i) {
      const q = P.findM(i.c, '__exit__') || P.findM(i.c, '__aexit__');
      if (q && /\bcommit\s*\(/.test(Tx(q.m, q.node))) {
        mark(n);
      } else if (P.classes && /unit_?of_?work|uow/i.test(i.c.n)) {
        mark(n);
      }
    }
    return null;
  });
}
