// Spring Batch のジョブ・ステップの解析。
import { kids, ln, text, walk } from '../common/xml.js';
import { parseDesc, sigTypes } from './classfile.js';
import { cv, last } from './spring.js';

/** Spring Batch のビルダーに指定した内容を読み取る。 */
export function defineBatchOptions(cx) {
  const { C, mIndex, find, str, call, syn, setters } = cx;

  /** ビルダー、または設定用メソッドで指定した内容。 */
  const optsOf = (c) => {
    const m = new Map();
    const put = (n, a) => {
      if (!m.has(n)) {
        m.set(n, a);
      }
    };
    let ty = null;
    if (c.chain) {
      const { root, l } = c.chain;
      ty = root?.k === 'new' ? root.o : l[0]?.o;
      for (const x of l) {
        put(x.n, x.a);
      }
    } else if (c.xml) {
      ty = c.ext;
      for (const [n, v] of c.xml) {
        put(n, [v]);
      }
    } else if (c.ext) {
      ty = c.ext;
      for (const x of setters.get(c.e) || []) {
        put(x.n, x.a);
      }
      if (/Item(Reader|Writer)$/.test(ty)) {
        for (const a of c.e?.a || []) {
          if (str(a)) {
            put(/Jpa|Hibernate/.test(ty) ? 'queryString' : 'sql', [a]);
          } else if (clsE(a)) {
            put('rowMapper', [a]);
          } else if (a?.k === 'arr' || (a?.k === 'x' && /^(of|asList)$/.test(a.n))) {
            put('delegates', [a]);
          }
        }
      }
    }
    return { ty: last(ty || '').replace(/Builder$/, ''), m };
  };
  /** @Value で受け取るジョブパラメーター。 */
  const jp = (id) => {
    const m = mIndex.get(id);
    return m
      ? parseDesc(m.d).a.map((t, i) => {
          const v = m.pa?.[i]?.find((a) => /\/Value$/.test(a.t))?.a.value;
          const q =
            v && /(jobParameters|stepExecutionContext|jobExecutionContext)(?:\[\s*'?([\w.-]+)'?\s*\]|\.(\w+))/.exec(v);
          return q
            ? { k: 'ses', n: q[2] || q[3], lb: q[1] === 'jobParameters' ? 'ジョブパラメーター' : 'ステップの実行情報' }
            : null;
        })
      : [];
  };
  const sqlOn = (inf, sql, x) =>
    inf.sqls.push({ v: { K: new Set(['S:' + sql]) }, ar: [], c: [], n: 'sql', res: [], ...x });
  const row = () => ({ k: 'x', o: 'sql', n: 'batch', r: null, a: [] });
  const clsE = (e) => {
    e = cv(e);
    return e?.k === 'cls'
      ? e
      : e?.k === 'lam' || e?.k === 'new'
        ? e
        : e?.k === 'x' && /^newInstance$/.test(e.n)
          ? clsE(e.a[0])
          : null;
  };
  const mapE = (e, src) => {
    const m = new Map();
    const x = cv(e);
    if (x?.k === 'x' && /^(of|ofEntries)$/.test(x.n) && x.o === 'java/util/Map') {
      for (let i = 0; i + 1 < x.a.length; i += 2) {
        const k = str(x.a[i]);
        if (k) {
          m.set(k, [x.a[i + 1]]);
        }
      }
    }
    return m.size ? { pos: Object.fromEntries(m) } : x ? { src: src || x } : {};
  };
  const repoCall = (inf, rc, name, args, l) => {
    for (const c of rc) {
      const o = c.cls || c.ty;
      if (!o) {
        continue;
      }
      const m =
        find(o, name) ||
        (C.get(o)?.itf || []).map((i) => find(i, name)).find(Boolean) ||
        syn(o, name, args.length ? '(Ljava/lang/Object;)Ljava/lang/Object;' : '()Ljava/util/List;');
      if (!m) {
        continue;
      }
      call(inf, [m.id], args, null, l);
      return { k: 'm', id: [m.id], r: null, a: args };
    }
    return null;
  };
  Object.assign(cx, { optsOf, clsE, jp, sqlOn, row, mapE, repoCall });
}

/** バッチの読み込みを扱う。 */
export function defineReader(cx) {
  const {
    orm,
    C,
    mIndex,
    infos,
    lineOf,
    find,
    str,
    comps,
    list,
    call,
    lamCall,
    FILE,
    optsOf,
    clsE,
    jp,
    sqlOn,
    row,
    mapE,
    repoCall,
  } = cx;

  /** 読み込み。戻り値は、1件を表す式。 */
  const reader = (c, inf, l) => {
    if (c.cls) {
      const m = find(c.cls, 'read', 0) || find(c.cls, 'doRead', 0) || find(c.cls, 'mapRow');
      if (m) {
        call(inf, [m.id], [], c.e, l);
        return { k: 'm', id: [m.id], r: c.e, a: [] };
      }
      const im = [...infos].find(([id]) => mIndex.get(id)?.o === c.cls && mIndex.get(id)?.n === '<init>');
      const s = (im?.[1].ext || []).filter((x) => /^set[A-Z]/.test(x.n) && (x.recv?.self || x.recv?.e?.k === 'this'));
      if (s.length) {
        return reader(
          { xml: s.map((x) => [x.n[3].toLowerCase() + x.n.slice(4), x.a[0]?.e]), ext: C.get(c.cls).sup, host: im[0] },
          inf,
          l,
        );
      }
      return null;
    }
    if (c.lam) {
      const e = lamCall(c.lam, []);
      call(inf, [c.lam.id], e.a, e.r, l);
      return e;
    }
    const { ty, m } = optsOf(c);
    const hi = c.xml ? inf : infos.get(c.host) || inf;
    const hl = c.host ? lineOf(c.host) : l;
    const g = (n) => m.get(n)?.[0];
    const done = (r) => {
      if (hi !== inf && r) {
        hi.rets = [{ e: r, c: [] }];
        const ja = jp(c.host);
        const e = { k: 'm', id: [c.host], r: null, a: ja };
        call(inf, [c.host], ja, null, l);
        return e;
      }
      return r;
    };
    const params = () => {
      const p = m.get('parameterValues') || m.get('queryArguments');
      return p ? mapE(p[0]) : {};
    };
    const map = clsE(g('beanRowMapper')) || clsE(g('rowMapper')) || clsE(g('targetType')) || null;
    if (/^(JdbcCursor|JdbcPaging|StoredProcedure)ItemReader$/.test(ty)) {
      let sql = str(g('sql')) || (m.has('procedureName') ? `{call ${str(g('procedureName'))}()}` : null);
      const cl = (o) => {
        const s = str(o('selectClause'));
        const f = str(o('fromClause'));
        const w = str(o('whereClause'));
        return f
          ? `${/^\s*select/i.test(s || '') ? '' : 'select '}${s || '*'} ${/^\s*from/i.test(f) ? '' : 'from '}${f} ${w ? (/^\s*where/i.test(w) ? '' : 'where ') + w : ''}`
          : null;
      };
      if (!sql) {
        sql = cl(g);
      }
      if (!sql && m.has('queryProvider')) {
        for (const q of c.xml ? [g('queryProvider')] : comps(g('queryProvider'), c.host)) {
          const o = optsOf(q);
          sql = cl((n) => o.m.get(n)?.[0]);
          if (sql) {
            break;
          }
          if (q.chain) {
            const f = q.chain.root;
            for (const z of comps(f, q.host)) {
              const o2 = optsOf(z);
              sql ||= cl((n) => o2.m.get(n)?.[0]);
            }
          }
        }
      }
      if (!sql) {
        return null;
      }
      const r = row();
      sqlOn(hi, sql, { l: hl, res: [r], map, ...params() });
      return done(r);
    }
    if (/^(Jpa(Paging|Cursor)|Hibernate(Paging|Cursor))ItemReader$/.test(ty)) {
      const q = str(g('queryString'));
      const nq = str(g('queryName'));
      const r = row();
      if (q || nq) {
        hi.sqls.push({
          v: { K: new Set(['S:' + (q || nq)]) },
          ar: [],
          c: [],
          l: hl,
          n: 'createQuery',
          res: [r],
          hq: q ? 'hql' : 'named',
          pos: params().pos || {},
          src: params().src,
        });
        return done(r);
      }
      return null;
    }
    if (ty === 'RepositoryItemReader') {
      const o = c.xml ? [{ cls: g('repository')?.cls }] : comps(g('repository'), c.host);
      const n = str(g('methodName')) || 'findAll';
      const a = list(g('arguments'));
      const r = repoCall(hi, o, n, a, hl);
      return r ? done({ k: 'el', r }) : null;
    }
    if (/^MyBatis(Paging|Cursor)ItemReader$/.test(ty)) {
      const q = str(g('queryId'));
      if (!q) {
        return null;
      }
      const r = row();
      hi.ext.push({
        o: 'org/apache/ibatis/session/SqlSession',
        n: 'selectList',
        d: '(Ljava/lang/String;Ljava/lang/Object;)',
        a: [{ K: new Set(['S:' + q]) }, { e: g('parameterValues') }],
        l: hl,
        c: [],
        e: r,
      });
      return done({ k: 'el', r });
    }
    if (/^MongoI|^Mongo(Paging|Cursor)/.test(ty)) {
      const t = clsE(g('targetType'));
      const E = t && orm.ent.get(t.o);
      if (E) {
        hi.ops.push({ op: 'R', v: { K: new Set(['T:' + E.t]) }, l: hl, n: 'read', ra: 1 });
        return done({ k: 'x', o: 'org/jooq/DSLContext', n: 'selectFrom', r: null, a: [{ k: 'T', t: E.t }] });
      }
      return null;
    }
    if (/^(FlatFile|Json|StaxEvent|MultiResource)ItemReader$/.test(ty)) {
      if (hi !== inf) {
        call(inf, [c.host], jp(c.host), null, l);
      }
      if (ty === 'MultiResourceItemReader') {
        for (const q of c.xml ? [] : comps(g('delegate'), c.host)) {
          return reader(q, inf, l);
        }
      }
      const fm = g('fieldSetMapper');
      if (fm && !c.xml) {
        for (const q of comps(fm, c.host)) {
          const mm = q.cls && find(q.cls, 'mapFieldSet');
          if (mm) {
            call(inf, [mm.id], [FILE], q.e, l);
            return { k: 'm', id: [mm.id], r: q.e, a: [FILE] };
          }
          if (q.lam) {
            const e = lamCall(q.lam, [FILE]);
            call(inf, [q.lam.id], e.a, e.r, l);
            return e;
          }
        }
      }
      return FILE;
    }
    if (
      /^(SynchronizedItemStream|SingleItemPeekable|SynchronizedItem)\w*Reader$/.test(ty) &&
      m.has('delegate') &&
      !c.xml
    ) {
      for (const q of comps(g('delegate'), c.host)) {
        return reader(q, inf, l);
      }
    }
    if (/^(ListItemReader|IteratorItemReader)$/.test(ty)) {
      const e = c.e?.a?.[0];
      return e ? { k: 'el', r: e } : null;
    }
    return null;
  };
  cx.reader = reader;
}

/** バッチの加工と書き込みを扱う。 */
export function defineWriter(cx) {
  const { orm, mIndex, infos, lineOf, find, str, comps, list, call, wHost, lamCall, optsOf, jp, sqlOn, repoCall } = cx;

  const processor = (c, inf, item, l) => {
    if (c.cls) {
      const m = find(c.cls, 'process', 1);
      if (!m) {
        return item;
      }
      call(inf, [m.id], [item], c.e, l);
      return { k: 'm', id: [m.id], r: c.e, a: [item] };
    }
    if (c.lam) {
      const e = lamCall(c.lam, [item]);
      call(inf, [c.lam.id], e.a, e.r, l);
      return e;
    }
    const { ty, m } = optsOf(c);
    if (/^CompositeItemProcessor$/.test(ty)) {
      let x = item;
      for (const e of (m.get('delegates') || []).flatMap(list)) {
        for (const q of c.xml ? [e] : comps(e, c.host).slice(0, 1)) {
          x = processor(q, inf, x, l);
        }
      }
      return x;
    }
    return item;
  };
  const writer = (c, inf, item, l, oty) => {
    const chunk = { k: 'arr', a: [item || { k: '?' }] };
    if (c.cls) {
      const m = find(c.cls, 'write', 1);
      if (m) {
        call(inf, [m.id], [chunk], c.e, l);
      }
      return;
    }
    if (c.lam) {
      const e = lamCall(c.lam, [chunk]);
      call(inf, [c.lam.id], e.a, e.r, l);
      return;
    }
    const { ty, m } = optsOf(c);
    const own = !c.xml && c.host && infos.get(c.host) !== inf;
    const hi = own ? infos.get(c.host) : inf;
    const hl = c.host ? lineOf(c.host) : l;
    const g = (n) => m.get(n)?.[0];
    const np = own ? parseDesc(mIndex.get(c.host).d).a.length : 0;
    const P = own ? { k: 'p', i: np, n: '' } : item;
    const link = () => {
      if (own) {
        wHost.add(c.host);
      }
      if (own) {
        call(inf, [c.host], [...jp(c.host).slice(0, np), item], null, l);
      }
    };
    if (ty === 'JdbcBatchItemWriter') {
      const sql = str(g('sql'));
      if (sql) {
        const ps = g('itemSqlParameterSourceProvider');
        let src = P;
        const lm = ps && cv(ps);
        if (lm?.k === 'lam') {
          const e = lamCall(lm, [P]);
          src = e;
        }
        sqlOn(hi, sql, { l: hl, src });
        link();
      }
      return;
    }
    if (/^(Jpa|Hibernate)ItemWriter$/.test(ty)) {
      const sg = own && mIndex.get(c.host).sig;
      const o = (sg && sigTypes(sg.slice(sg.indexOf(')') + 1)).out[0]?.a?.[0]?.o) || oty;
      const E = o && orm.ent.get(o);
      if (E) {
        const v = { K: new Set(['T:' + E.t]) };
        hi.ops.push({ op: 'CU', v, l: hl, n: 'write' });
        hi.unk.push({ v, op: 'CU', l: hl, ent: 1 });
        hi.vals.push({ op: 'CU', l: hl, c: [], st: null, all: 1, e: P, t: [E.t] });
        link();
      }
      return;
    }
    if (ty === 'RepositoryItemWriter') {
      const o = c.xml ? [{ cls: g('repository')?.cls }] : comps(g('repository'), c.host);
      if (repoCall(hi, o, str(g('methodName')) || 'save', [P], hl)) {
        link();
      }
      return;
    }
    if (ty === 'MyBatisBatchItemWriter') {
      const q = str(g('statementId'));
      if (q) {
        hi.ext.push({
          o: 'org/apache/ibatis/session/SqlSession',
          n: 'update',
          d: '(Ljava/lang/String;Ljava/lang/Object;)',
          a: [{ K: new Set(['S:' + q]) }, { e: P }],
          l: hl,
          c: [],
          e: null,
        });
        link();
      }
      return;
    }
    if (ty === 'MongoItemWriter') {
      const E = oty && orm.ent.get(oty);
      if (E) {
        hi.ops.push({ op: 'CU', v: { K: new Set(['T:' + E.t]) }, l: hl, n: 'write' });
        hi.vals.push({ op: 'CU', l: hl, c: [], st: null, all: 1, e: P, t: [E.t] });
        link();
      }
      return;
    }
    if (/^(CompositeItemWriter|ClassifierCompositeItemWriter)$/.test(ty)) {
      for (const e of (m.get('delegates') || m.get('delegate') || []).flatMap(list)) {
        for (const q of c.xml ? [e] : comps(e, c.host)) {
          writer(q, inf, item, l, oty);
        }
      }
      return;
    }
    if (m.has('delegate') && !c.xml) {
      for (const q of comps(g('delegate'), c.host)) {
        writer(q, inf, item, l, oty);
      }
    }
  };
  Object.assign(cx, { processor, writer });
}

/** ステップを扱う。 */
export function defineStep(cx) {
  const {
    C,
    mIndex,
    infos,
    T1,
    lineOf,
    find,
    str,
    comps,
    list,
    call,
    lamCall,
    optsOf,
    clsE,
    reader,
    processor,
    writer,
  } = cx;

  const outTy = (c) => {
    if (c.cls) {
      const m = find(c.cls, 'process', 1);
      return m && T1(parseDesc(m.d).r);
    }
    if (c.lam) {
      const m = mIndex.get(c.lam.id);
      return m && T1(parseDesc(m.d).r);
    }
    return null;
  };
  const listen = (cs, inf, l) => {
    for (const c of cs) {
      if (!c.cls) {
        continue;
      }
      for (const m of C.get(c.cls).methods) {
        if (
          (/^(before|after|on)(Step|Job|Chunk|Read|Process|Write|SkipIn\w+|ReadError|ProcessError|WriteError|ChunkError)$/.test(
            m.n,
          ) ||
            m.anns.some((a) => /\/batch\/core\/annotation\//.test(a.t))) &&
          !(m.acc & 0x1040) &&
          m.code
        ) {
          call(inf, [m.id], [], c.e, l);
        }
      }
    }
  };
  const stepDone = new Set();
  /** ステップ。inf は、ビルダーを書いているメソッド。 */
  const step = (c, from) => {
    if (c.cls) {
      const m = find(c.cls, 'execute', 1) || find(c.cls, 'doExecute', 1);
      if (m) {
        call(from, [m.id], [], c.e, 1);
      }
      return;
    }
    if (!c.chain) {
      return;
    }
    const { root, l } = c.chain;
    const host = c.host;
    const inf = infos.get(host);
    if (!inf) {
      return;
    }
    if (inf !== from && from) {
      call(from, [host], [], null, from.bl || 1);
    }
    const isJob = l.some((x) => /\/job\//.test(x.o)) || /JobBuilder/.test(root?.o || '');
    if (isJob) {
      cx.job(c, null);
      return;
    }
    if (stepDone.has(c.e)) {
      return;
    }
    stepDone.add(c.e);
    const ln0 = lineOf(host);
    let item = null;
    let oty = null;
    const get = (n) =>
      l
        .filter((x) => x.n === n)
        .flatMap((x) => x.a)
        .flatMap((a) => list(a))
        .flatMap((a) => comps(a, host));
    for (const q of get('reader').slice(0, 1)) {
      item = reader(q, inf, ln0);
      const mm = q.cls && find(q.cls, 'read', 0);
      oty = mm ? T1(parseDesc(mm.d).r) : null;
      if (!oty && q.chain) {
        const { m } = optsOf(q);
        oty = clsE(m.get('beanRowMapper')?.[0])?.o || clsE(m.get('targetType')?.[0])?.o;
        const sg = q.host !== host && mIndex.get(q.host)?.sig;
        oty ||= sg ? sigTypes(sg.slice(sg.indexOf(')') + 1)).out[0]?.a?.[0]?.o : null;
      }
    }
    for (const q of get('processor').slice(0, 1)) {
      item = processor(q, inf, item || { k: '?' }, ln0);
      oty = outTy(q) || oty;
    }
    for (const q of get('writer')) {
      writer(q, inf, item, ln0, oty);
    }
    for (const q of get('tasklet')) {
      if (q.cls) {
        const m = find(q.cls, 'execute', 2);
        if (m) {
          call(inf, [m.id], [], q.e, ln0);
        }
      } else if (q.lam) {
        call(inf, [q.lam.id], lamCall(q.lam, []).a, lamCall(q.lam, []).r, ln0);
      } else if (q.ext || q.chain) {
        const { ty, m } = optsOf(q);
        if (/MethodInvokingTasklet/.test(ty)) {
          for (const t of comps(m.get('targetObject')?.[0], q.host)) {
            const mm = t.cls && find(t.cls, str(m.get('targetMethod')?.[0]) || '');
            if (mm) {
              call(inf, [mm.id], [], t.e, ln0);
            }
          }
        }
      }
    }
    listen(get('listener'), inf, ln0);
    for (const q of get('partitioner')) {
      const m = q.cls && find(q.cls, 'partition', 1);
      if (m) {
        call(inf, [m.id], [], q.e, ln0);
      }
    }
    for (const n of ['step', 'flow', 'job']) {
      for (const q of get(n)) {
        step(q, inf);
      }
    }
  };
  Object.assign(cx, { outTy, listen, step });
}

/** Java で定義したジョブを集める。 */
export function collectJobs(cx) {
  const { C, mIndex, infos, out, T1, lineOf, find, str, comps, list, call, listen, step } = cx;

  const jobDone = new Set();
  const job = (c, from) => {
    const { l } = c.chain;
    const host = c.host;
    const inf = infos.get(host);
    if (!inf) {
      return;
    }
    if (from && from !== inf) {
      call(from, [host], [], null, 1);
    }
    if (jobDone.has(c.e)) {
      return;
    }
    jobDone.add(c.e);
    for (const x of l) {
      if (/^(start|next|from|to|flow|on|split|add|decider|end)$/.test(x.n)) {
        for (const a of x.a.flatMap(list)) {
          if (a && a.k !== 'c') {
            for (const q of comps(a, host)) {
              const m = q.cls && find(q.cls, 'decide', 2);
              if (m) {
                call(inf, [m.id], [], q.e, lineOf(host));
              } else {
                step(q, inf);
              }
            }
          }
        }
      }
      if (x.n === 'listener') {
        listen(
          x.a.flatMap((a) => comps(a, host)),
          inf,
          lineOf(host),
        );
      }
    }
  };
  cx.job = job;
  const isRet = (m, t) => new RegExp('batch/core/(\\w+/)*' + t + '$').test(T1(parseDesc(m.d).r));
  const jobM = new Map();
  if ([...C.values()].some((c) => c.cp && c.methods.some((m) => /springframework\/batch\//.test(m.d)))) {
    for (const [id, inf] of [...infos]) {
      const m = mIndex.get(id);
      if (!m) {
        continue;
      }
      if (isRet(m, 'Job')) {
        for (const r of inf.rets) {
          for (const c of comps(r.e, id)) {
            if (!c.chain || c.host !== id) {
              continue;
            }
            const { root, l } = c.chain;
            const nm = /JobBuilder$/.test(root?.o || '')
              ? str(root.a?.[0])
              : str(l.find((x) => x.n === 'get')?.a[0]) || str(l.find((x) => /JobBuilder/.test(x.o))?.a?.[0]);
            job(c, null);
            jobM.set(id, nm || m.n);
            out.jobs.push({ n: nm && !nm.includes('{x}') ? nm : m.n, m });
          }
        }
      } else if (isRet(m, 'Step') || isRet(m, 'Flow')) {
        for (const r of inf.rets) {
          for (const c of comps(r.e, id)) {
            if (c.chain && c.host === id) {
              if (/\/flow\/|FlowBuilder/.test((c.chain.root?.o || '') + c.chain.l.map((x) => x.o).join())) {
                job(c, null);
              } else {
                step(c, null);
              }
            }
          }
        }
      }
    }
  }
  cx.jobM = jobM;
}

/** XML で定義したステップを扱う。 */
export function defineXmlSteps(cx) {
  const { orm, di, C } = cx;

  // XML で定義したジョブ
  const xg = new Map();
  const xf = new Map();
  cx.cur = null;
  for (const { f, root } of orm.xmls) {
    if (/^(beans|job)$/.test(ln(root))) {
      for (const x of walk(root)) {
        if (ln(x) === 'bean' && (x.a.id || x.a.name)) {
          const n = x.a.id || x.a.name;
          if (!xg.has(n)) {
            xg.set(n, x);
          }
          (xf.get(f) || xf.set(f, new Map()).get(f)).set(n, x);
        }
      }
    }
  }
  const xb = { get: (n) => xf.get(cx.cur)?.get(n) || xg.get(n) };
  const xcomp = (ref, d = 0) => {
    if (!ref || d > 6) {
      return null;
    }
    const x = typeof ref === 'string' ? xb.get(ref) : ref;
    const cn = (x?.a.class || '').replace(/\./g, '/') || (typeof ref === 'string' && di.byName?.get(ref)) || '';
    if (C.has(cn)) {
      return { cls: cn, e: { k: 'new', o: cn, a: [] } };
    }
    if (!x) {
      return null;
    }
    const xml = [];
    const V = (v) => ({ k: 'c', v });
    for (const p of kids(x)) {
      if (ln(p) !== 'property' && !(ln(p) === 'constructor-arg' && p.a.name)) {
        continue;
      }
      const rf = p.a.ref || kids(p, 'ref')[0]?.a.bean;
      const ib = kids(p, 'bean')[0];
      const ls = kids(p, 'list')[0];
      const v = p.a.value ?? (kids(p, 'value')[0] ? text(kids(p, 'value')[0]).trim() : null);
      if (p.a.name === 'rowMapper' || p.a.name === 'targetType') {
        const y = xcomp(ib || rf || '', d + 1);
        const mc =
          ib &&
          kids(ib).find((z) => /^(mappedClass|value|type)$/.test(z.a.name || '') || ln(z) === 'constructor-arg')?.a
            .value;
        xml.push([
          p.a.name,
          mc
            ? { k: 'cls', o: mc.replace(/\./g, '/') }
            : y?.cls
              ? y.e
              : v
                ? { k: 'cls', o: v.replace(/\./g, '/') }
                : null,
        ]);
      } else if (ls) {
        xml.push([
          p.a.name,
          {
            k: 'arr',
            a: kids(ls)
              .map((z) => xcomp(ln(z) === 'bean' ? z : z.a.bean, d + 1))
              .filter(Boolean),
          },
        ]);
      } else if (rf || ib) {
        const y = xcomp(ib || rf, d + 1);
        xml.push([
          p.a.name,
          p.a.name === 'delegate' || p.a.name === 'queryProvider' || p.a.name === 'repository' ? y : null,
        ]);
      } else {
        xml.push([p.a.name, V(v)]);
      }
    }
    return { ext: cn, xml };
  };
  cx.xcomp = xcomp;
}

/** XML で定義したジョブを集める。 */
export function collectXmlJobs(cx) {
  const {
    orm,
    blank,
    addVirtual,
    mIndex,
    infos,
    out,
    T1,
    find,
    call,
    wHost,
    usedLam,
    reader,
    processor,
    writer,
    outTy,
    listen,
    jobM,
    xcomp,
  } = cx;

  for (const { f, root } of orm.xmls) {
    for (const x of ((cx.cur = f), walk(root))) {
      if (ln(x) === 'job' && x.a.id && kids(x).some((z) => /^(step|flow|split|decision)$/.test(ln(z)))) {
        const inf = blank();
        const mid = 'batch:' + x.a.id;
        const steps = (p) => {
          for (const s of kids(p)) {
            if (/^(flow|split)$/.test(ln(s))) {
              steps(s);
              continue;
            }
            if (ln(s) === 'decision') {
              const c = xcomp(s.a.decider);
              const m = c?.cls && find(c.cls, 'decide', 2);
              if (m) {
                call(inf, [m.id], [], c.e, s.l);
              }
              continue;
            }
            if (ln(s) !== 'step') {
              continue;
            }
            const si = blank();
            const sid = `${mid}.${s.a.id}`;
            const tk = kids(s, 'tasklet')[0] || kids(s, 'partition')[0];
            const ck = (tk && kids(tk, 'chunk')[0]) || kids(s, 'chunk')[0];
            if (tk?.a.ref) {
              const c = xcomp(tk.a.ref);
              const m = c?.cls && find(c.cls, 'execute', 2);
              if (m) {
                call(si, [m.id], [], c.e, s.l);
              }
            }
            if (ck) {
              const sub = (k) => {
                const z = kids(ck, k)[0];
                return xcomp(ck.a[k] || (z && (kids(z, 'bean')[0] || kids(z, 'ref')[0]?.a.bean)) || '');
              };
              const r = sub('reader');
              const p2 = sub('processor');
              const w = sub('writer');
              let it = null;
              let oty = null;
              if (r) {
                it = reader(r, si, s.l);
                const mm = r.cls && find(r.cls, 'read', 0);
                oty = mm && T1(parseDesc(mm.d).r);
              }
              if (p2) {
                it = processor(p2, si, it || { k: '?' }, s.l);
                oty = outTy(p2) || oty;
              }
              if (w) {
                writer(w, si, it, s.l, oty);
              }
            }
            for (const z of walk(s)) {
              if (ln(z) === 'listener' && z.a.ref) {
                const c = xcomp(z.a.ref);
                if (c?.cls) {
                  listen([c], si, z.l);
                }
              }
            }
            addVirtual(
              sid,
              {
                n: `${x.a.id}.${s.a.id}（ステップ）`,
                g: x.a.id,
                ly: 'service',
                f: f.path,
                l: s.l,
                e: s.e || s.l,
                d: '',
                sig: `<step id="${s.a.id}">`,
                a: [],
              },
              si,
            );
            mIndex.set(sid, { id: sid, o: '', n: s.a.id, d: '()V', anns: [], lines: [] });
            call(inf, [sid], [], null, s.l);
          }
        };
        steps(x);
        addVirtual(
          mid,
          {
            n: `${x.a.id}（ジョブ）`,
            g: x.a.id,
            ly: 'controller',
            f: f.path,
            l: x.l,
            e: x.e || x.l,
            d: '',
            sig: `<job id="${x.a.id}">`,
            a: [],
          },
          inf,
        );
        const m = { id: mid, o: '', n: x.a.id, d: '()V', anns: [], lines: [] };
        mIndex.set(mid, m);
        out.jobs.push({ n: x.a.id, m });
        jobM.set(mid, x.a.id);
      }
    }
  }

  // ビルダーに渡したときの、値の分からない呼び出しを除く
  if (usedLam.size || wHost.size) {
    for (const inf of infos.values()) {
      inf.sites = inf.sites.filter(
        (x) => x.b || !((x.lam && x.ids.every((i) => usedLam.has(i))) || x.ids.every((i) => wHost.has(i))),
      );
    }
  }
}
