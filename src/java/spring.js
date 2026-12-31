// Spring Batch、WebFlux の関数型ルーティング、HTTP クライアント、メッセージ、GraphQL、MyBatis-Plus、Querydsl の対応付け。
import { parseDesc, sigTypes } from './classfile.js';
import {
  collectJobs,
  collectXmlJobs,
  defineBatchOptions,
  defineReader,
  defineStep,
  defineWriter,
  defineXmlSteps,
} from './spring-batch.js';

const S = (o) => (o || '').split('/').pop().replace(/\$/g, '.');
export const last = (o) => S(o).split('.').pop();
export const cv = (e) => e;
const BT = /^org\/springframework\/batch\//;

/** 呼び出しの連結（ビルダー）を、呼び出しの一覧にする。 */
const chainOf = (e) => {
  const l = [];
  let x = e;
  for (let g = 0; x && x.k === 'x' && g < 120; g++) {
    l.unshift({ n: x.n, o: x.o, a: x.a || [] });
    x = x.r;
  }
  return { root: x, l };
};

export function prepareSpring({ J, orm, di, files, blank, addVirtual }) {
  const cx = { J, orm, di, files, blank, addVirtual };
  defineLookup(cx);
  collectBeans(cx);
  defineComponents(cx);
  defineBatchOptions(cx);
  defineReader(cx);
  defineWriter(cx);
  defineStep(cx);
  collectJobs(cx);
  defineXmlSteps(cx);
  collectXmlJobs(cx);
  collectRoutes(cx);
  collectClients(cx);
  collectDeclaredClients(cx);
  return finishSpring(cx);
}

/** クラスの検索と、文字列の取得を用意する。 */
function defineLookup(cx) {
  const { J } = cx;

  const C = J.classes;
  const { mIndex, infos } = J;
  const out = { jobs: [], routes: [], clients: [], pubs: [], gql: [] };
  const T1 = (t) => (t && t[0] === 'L' ? t.slice(1, -1) : '');
  const isSub = (n, re, g = 0) => {
    if (!n || g > 14) {
      return false;
    }
    if (typeof re === 'string' ? n === re : re.test(n)) {
      return true;
    }
    const c = C.get(n);
    return !!c && [c.sup, ...c.itf].some((x) => isSub(x, re, g + 1));
  };
  const lineOf = (id) => mIndex.get(id)?.lines?.[0]?.[1] || 1;
  const find = (cn, nm, n) => {
    for (let c = C.get(cn), g = 0; c && g < 14; c = C.get(c.sup), g++) {
      const l = c.methods.filter(
        (m) => m.n === nm && !(m.acc & 0x1040) && (n === undefined || parseDesc(m.d).a.length === n),
      );
      if (l.length) {
        return l[0];
      }
    }
    return null;
  };
  const str = (e, d = 0) => {
    if (!e || d > 6) {
      return null;
    }
    if (e.k === 'c') {
      return typeof e.v === 'string' ? e.v : null;
    }
    if (e.k === 's') {
      return str(J.statics.get(e.o + '.' + e.n), d + 1);
    }
    if (e.k === 'cat') {
      let i = 0;
      return [...e.r].map((c) => (c === '\u0001' ? (str(e.a[i++], d + 1) ?? '{x}') : c)).join('');
    }
    if (e.k === 'alt') {
      return str(e.a[0], d + 1);
    }
    if (e.k === 'f') {
      const f = C.get(e.o)?.fields.find((x) => x.n === e.n);
      const v = f?.anns.find((a) => /\/Value$/.test(a.t))?.a.value;
      if (v) {
        return String(v);
      }
      const ini = [
        ...new Set(
          [...infos]
            .filter(([id]) => mIndex.get(id)?.o === e.o)
            .flatMap(([, i]) => (Object.hasOwn(i.flds, e.n) ? i.flds[e.n] : []))
            .map((x) => x.e)
            .filter((x) => x?.k !== 'p'),
        ),
      ];
      return ini.length === 1 ? str(ini[0], d + 1) : null;
    }
    if (e.k === 'x' && /^(toString|formatted|strip|trim|stripIndent)$/.test(e.n)) {
      return str(e.r, d + 1);
    }
    return null;
  };
  Object.assign(cx, { C, mIndex, infos, out, T1, isSub, lineOf, find, str });
}

/** Bean の名前と型を集める。 */
function collectBeans(cx) {
  const { di, C, T1, isSub } = cx;

  // ---------- bean
  const beans = [];
  for (const c of C.values()) {
    for (const m of c.methods) {
      const a = m.anns?.find((x) => /\/annotation\/Bean$/.test(x.t));
      if (!a || m.spec) {
        continue;
      }
      const ns = [].concat(a.a.name ?? a.a.value ?? []);
      const g = m.sig ? sigTypes(m.sig.slice(m.sig.indexOf(')') + 1)).out[0] : null;
      beans.push({ ns: ns.length ? ns : [m.n], m, t: T1(parseDesc(m.d).r), ga: g?.a?.map((x) => x.o) || [] });
    }
  }
  for (const [n, c] of di.byName || []) {
    if (C.has(c)) {
      beans.push({ ns: [n], c, t: c, ga: [] });
    }
  }
  const kind = (t) => /(Reader|Writer|Processor|Tasklet|Step|Job|Flow|Partitioner|Decider)\w*$/.exec(last(t))?.[1];
  const fits = (b, t) =>
    b.t === t ||
    isSub(b.t, t) ||
    (!C.has(t) &&
      kind(t) &&
      (/^Item(Stream)?(Reader|Writer|Processor)$/.test(last(t)) || last(t) === 'Tasklet') &&
      (kind(b.t) === kind(t) ||
        (C.has(b.t) &&
          isSub(b.t, new RegExp('/' + (last(t) === 'ItemStreamReader' ? 'Item(Stream)?Reader' : last(t)) + '$')))));
  const byType = (t, names, ga) => {
    let l = beans.filter((b) => fits(b, t));
    const q = l.filter((b) => b.ns.some((n) => names.includes(n)));
    if (q.length) {
      return q.slice(0, 1);
    }
    if (ga?.length && l.length > 1) {
      const z = l.filter((b) => b.ga.join() === ga.join());
      if (z.length) {
        l = z;
      }
    }
    return l.length > 6 ? [] : l;
  };
  cx.byType = byType;
}

/** 式が表す部品（クラス・ラムダ・ビルダー）を求める。 */
function defineComponents(cx) {
  const { orm, C, mIndex, infos, T1, byType } = cx;

  /** 式が表す部品（クラス・ラムダ・ビルダー）を求める。host は、その部品を作成しているメソッド。 */
  const comps = (e, host, d = 0) => {
    e = cv(e);
    if (!e || d > 8) {
      return [];
    }
    const go = (x, h = host) => comps(x, h, d + 1);
    if (e.k === 'alt') {
      return e.a.flatMap((x) => go(x));
    }
    if (e.k === 'new') {
      if (C.has(e.o)) {
        return [{ cls: e.o, e, host }];
      }
      return [{ ext: e.o, e, host }];
    }
    if (e.k === 'lam') {
      return [{ lam: e, host }];
    }
    if (e.k === 'x') {
      const c = chainOf(e);
      return [{ chain: c, e, host }];
    }
    if (e.k === 'm') {
      const o = [];
      for (const id of e.id) {
        const m = mIndex.get(id);
        const inf = infos.get(id);
        if (!m || !inf) {
          continue;
        }
        const r = inf.rets.flatMap((x) => go(x.e, id));
        if (r.length) {
          o.push(...r);
        } else if (C.has(T1(parseDesc(m.d).r))) {
          o.push({ cls: T1(parseDesc(m.d).r), e, host: id });
        }
      }
      return o;
    }
    const pick = (t, ns, ga) =>
      byType(t, ns, ga).flatMap((b) =>
        b.c ? [{ cls: b.c, e: { k: 'new', o: b.c, a: [] }, host }] : go({ k: 'm', id: [b.m.id], r: null, a: [] }),
      );
    if (e.k === 'p') {
      const m = mIndex.get(host);
      if (!m) {
        return [];
      }
      const ds = parseDesc(m.d).a;
      const t = T1(ds[e.i]);
      const qf = m.pa?.[e.i]?.find((a) => /\/(Qualifier|Named)$/.test(a.t))?.a.value;
      const g = m.sig ? sigTypes(m.sig.slice(m.sig.indexOf('(') + 1, m.sig.indexOf(')'))).out[e.i] : null;
      const r = pick(
        t,
        [qf, m.pn?.[e.i], e.n].filter(Boolean),
        g?.a?.map((x) => x.o),
      );
      return r.length ? r : C.has(t) ? [{ cls: t, e, host }] : [{ ty: t, e, host }];
    }
    if (e.k === 'f') {
      const c = C.get(e.o);
      const f = c?.fields.find((x) => x.n === e.n);
      if (!f) {
        return [];
      }
      const t = T1(f.d);
      const ini = [...infos]
        .filter(([id]) => mIndex.get(id)?.o === e.o)
        .flatMap(([, i]) => (Object.hasOwn(i.flds, e.n) ? i.flds[e.n] : []))
        .map((x) => x.e)
        .filter((x) => x && x.k !== 'p' && x.k !== 'c');
      if (ini.length) {
        return ini.flatMap((x) => go(x));
      }
      const qf = f.anns.find((a) => /\/(Qualifier|Named|Resource)$/.test(a.t))?.a;
      const r = pick(
        t,
        [qf?.value, qf?.name, e.n].filter(Boolean),
        sigTypes(f.sig || f.d).out[0]?.a?.map((x) => x.o),
      );
      return r.length ? r : C.has(t) ? [{ cls: t, e, host }] : [{ ty: t, e, host }];
    }
    return [];
  };
  const list = (e) => {
    e = cv(e);
    if (!e) {
      return [];
    }
    if (e.k === 'arr') {
      return e.a.flatMap(list);
    }
    if (e.k === 'x' && /^(of|asList|singletonList|copyOf)$/.test(e.n)) {
      return e.a.flatMap(list);
    }
    return [e];
  };
  const call = (inf, ids, a, r, l) => {
    for (const id of ids) {
      inf.calls.push({ id, l });
    }
    inf.sites.push({ ids, a, r: r || null, l, c: [], b: 1 });
  };
  const wHost = new Set();
  const usedLam = new Set();
  const lamCall = (z, args) =>
    usedLam.add(z.id) && {
      k: 'm',
      id: [z.id],
      r: z.inst ? z.cap[0] || null : null,
      a: [...(z.cap || []).slice(z.inst ? 1 : 0), ...args],
    };
  const syn = (o, n, d) => {
    const id = o + '.' + n + d;
    let m = mIndex.get(id);
    if (!m && C.has(o) && orm.repo.has(o)) {
      m = { acc: 0x401, n, d, anns: [], lines: [], o, id, syn: 1 };
      C.get(o).methods.push(m);
      mIndex.set(id, m);
    }
    return m;
  };
  const setters = new Map();
  for (const [id, inf] of infos) {
    for (const x of inf.ext || []) {
      if (BT.test(x.o) && /^set[A-Z]/.test(x.n) && x.recv?.e) {
        (setters.get(x.recv.e) || setters.set(x.recv.e, []).get(x.recv.e)).push({
          n: x.n[3].toLowerCase() + x.n.slice(4),
          a: x.a.map((y) => y?.e),
          id,
        });
      }
    }
  }
  const FILE = { k: 'ses', n: '', lb: '入力ファイル' };
  Object.assign(cx, { comps, list, call, wHost, usedLam, lamCall, syn, setters, FILE });
}

/** 関数型のルーティングを集める。 */
function collectRoutes(cx) {
  const { mIndex, infos, str } = cx;

  // ---------- 関数型のルーティング、HTTP クライアント、メッセージの送信、ジョブの起動
  const VERB = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/;
  const RF =
    /\/function\/(server\/)?(RouterFunctions(\$Builder)?|RouterFunction|RequestPredicates|RequestPredicate|CoRouterFunctionDsl|RouterFunctionDsl)$/;
  const pre = new Map(); // ラムダ → 前に付けるパス
  const pred = (e, d = 0) => {
    e = cv(e);
    if (!e || d > 12 || e.k !== 'x' || e.n === 'negate') {
      return null;
    }
    if (e.n === 'and' && pred(e.r, d + 1)) {
      const a = pred(e.r, d + 1);
      const b = pred(e.a[0], d + 1);
      return { m: a.m || b?.m || null, p: a.p + (b?.p || '') };
    }
    if (VERB.test(e.n)) {
      return { m: e.n, p: str(e.a[0]) || '' };
    }
    if (e.n === 'path' || e.n === 'pathPrefix') {
      return { m: null, p: str(e.a[0]) || '' };
    }
    if (e.n === 'method') {
      return { m: cv(e.a[0])?.n || null, p: '' };
    }
    const a = pred(e.r, d + 1);
    const b = e.a.map((x) => pred(x, d + 1)).find(Boolean);
    return a || b ? { m: a?.m || b?.m, p: (a?.p || '') + (b && a ? b.p : a ? '' : b.p) } : null;
  };
  for (const [id, inf] of infos) {
    for (const x of inf.ext || []) {
      if (RF.test(x.o) && /^(path|nest)$/.test(x.n) && x.a.length >= 2) {
        const p = x.n === 'path' && x.a[0]?.e?.k !== 'x' ? str(x.a[0]?.e) : pred(x.a[0]?.e)?.p;
        const la = x.a[x.a.length - 1];
        if (p !== null) {
          for (const t of la?.lam?.ts || []) {
            pre.set(t.id, { p, up: id });
          }
        }
        if (p && la?.e?.k === 'm') {
          for (const i of la.e.id) {
            pre.set(i, { p, up: id });
          }
        }
      }
    }
  }
  const full = (id, p) => {
    let s = p || '';
    for (let g = 0, k = pre.get(id); k && g < 8; k = pre.get(k.up), g++) {
      s = k.p + '/' + s;
    }
    return ('/' + s).replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
  };
  const hs = (v) =>
    v?.lam?.ts?.length ? v.lam.ts : v?.e?.k === 'lam' && v.e.id ? [mIndex.get(v.e.id)].filter(Boolean) : [];
  const HTTP =
    /^org\/springframework\/web\/(client\/(RestTemplate|RestOperations|RestClient(\$\w+)?|AsyncRestTemplate)|reactive\/function\/client\/WebClient(\$\w+)?)$|^(java\/net\/http\/HttpRequest(\$Builder)?|okhttp3\/Request\$Builder)$/;
  Object.assign(cx, { VERB, RF, pred, full, hs, HTTP });
}

/** HTTP クライアント・メッセージ・ジョブの起動を集める。 */
function collectClients(cx) {
  const { infos, out, str, comps, call, jobM, VERB, RF, pred, full, hs, HTTP } = cx;

  for (const [id, inf] of infos) {
    for (const x of inf.ext || []) {
      if (RF.test(x.o)) {
        if (VERB.test(x.n) && /Builder$|Dsl$/.test(x.o) && x.a.length >= 2) {
          for (const h of hs(x.a[x.a.length - 1])) {
            out.routes.push({ m: x.n, p: full(id, str(x.a[0]?.e)), h, l: x.l });
          }
        } else if (/^(route|andRoute)$/.test(x.n) && x.a.length === 2) {
          const q = pred(x.a[0]?.e);
          if (q) {
            for (const h of hs(x.a[1])) {
              out.routes.push({ m: q.m || 'ANY', p: full(id, q.p), h, l: x.l });
            }
          }
        }
        continue;
      }
      if (HTTP.test(x.o)) {
        const n = x.n;
        let m = null;
        let u = null;
        const r0 = (e, d = 0) => {
          e = cv(e);
          if (!e || d > 8 || e.k !== 'x') {
            return null;
          }
          if (/^(get|post|put|patch|delete|head)$/.test(e.n) && !e.a?.length) {
            return e.n.toUpperCase();
          }
          if (e.n === 'method') {
            const q = cv(e.a[0]);
            return q?.k === 's' ? q.n : null;
          }
          return r0(e.r, d + 1);
        };
        if (/Rest(Template|Operations)$/.test(x.o)) {
          m = /^get/.test(n)
            ? 'GET'
            : /^post/.test(n)
              ? 'POST'
              : /^patch/.test(n)
                ? 'PATCH'
                : n === 'put'
                  ? 'PUT'
                  : n === 'delete'
                    ? 'DELETE'
                    : /^head/.test(n)
                      ? 'HEAD'
                      : n === 'exchange' || n === 'execute'
                        ? x.a[1]?.e?.k === 's'
                          ? x.a[1].e.n
                          : 'ANY'
                        : null;
          u = m && str(x.a[0]?.e);
          if (m && u === null && x.a[0]?.e?.k === 'x') {
            let z = x.a[0].e;
            let s = null;
            let tail = '';
            for (let g = 0; z?.k === 'x' && g < 20; g++) {
              if (/^(path|pathSegment)$/.test(z.n)) {
                tail = '/' + (str(z.a[0]) || '{x}') + tail;
              }
              if (/^(fromHttpUrl|fromUriString|fromPath|create|fromHttpRequest)$/.test(z.n)) {
                s = str(z.a[0]);
              }
              z = z.r;
            }
            if (s || tail) {
              u = (s || '') + tail;
            }
          }
        } else if (n === 'uri') {
          m = r0(x.recv?.e) || 'ANY';
          u = str(x.a[0]?.e);
          if (u === null && x.a[0]?.e?.k === 'x') {
            u = str(x.a[0].e.a?.[0]);
          }
        } else if (n === 'url') {
          u = str(x.a[0]?.e);
          m = 'ANY';
        }
        if (m && (u !== null || /^(uri|exchange|getFor\w+|postFor\w+|put|delete)$/.test(n))) {
          out.clients.push({ id, m, u, l: x.l });
        }
        continue;
      }
      if (
        /\/(KafkaTemplate|KafkaOperations|RabbitTemplate|AmqpTemplate|RabbitOperations|JmsTemplate|JmsOperations|StreamBridge|SqsTemplate|PubSubTemplate|ReactiveKafkaProducerTemplate|PulsarTemplate)$/.test(
          x.o,
        ) &&
        /^(send|convertAndSend|convertSendAndReceive|publish|sendDefault|sendAsync)\w*$/.test(x.n)
      ) {
        const l = x.a.map((a) => str(a?.e)).filter((s) => s !== null && s !== '');
        out.pubs.push({ id, ts: l.slice(0, /Rabbit|Amqp/.test(x.o) ? 2 : 1), arg: x.a[x.a.length - 1]?.e, l: x.l });
        continue;
      }
      if (
        /\/batch\/core\/(launch|job)\/.*(JobLauncher|JobOperator)$|\/batch\/core\/launch\/support\//.test(x.o) &&
        /^(run|start|startNextInstance|restart)$/.test(x.n)
      ) {
        const a = x.a[0]?.e;
        const nm = str(a);
        const l = nm
          ? [...jobM].filter(([, n]) => n === nm).map(([i]) => i)
          : comps(a, id)
              .filter((c) => c.chain && jobM.has(c.host))
              .map((c) => c.host);
        for (const j of new Set(l)) {
          call(inf, [j], [], null, x.l);
        }
      }
    }
  }
}

/** 宣言型の HTTP クライアントと GraphQL を集める。 */
function collectDeclaredClients(cx) {
  const { C, out, T1 } = cx;

  // 宣言型の HTTP クライアント
  const HX = {
    GetExchange: 'GET',
    PostExchange: 'POST',
    PutExchange: 'PUT',
    PatchExchange: 'PATCH',
    DeleteExchange: 'DELETE',
    HttpExchange: null,
  };
  const MP = {
    GetMapping: 'GET',
    PostMapping: 'POST',
    PutMapping: 'PUT',
    DeleteMapping: 'DELETE',
    PatchMapping: 'PATCH',
    RequestMapping: null,
  };
  for (const c of C.values()) {
    if (!(c.acc & 0x200)) {
      continue;
    }
    const fc = c.anns.find((a) => /\/FeignClient$/.test(a.t));
    const hx = c.anns.find((a) => /\/service\/annotation\/HttpExchange$/.test(a.t));
    for (const m of c.methods) {
      if (!(m.acc & 0x400)) {
        continue;
      }
      for (const a of m.anns) {
        const n = last(a.t);
        if (!(fc ? n in MP || n === 'RequestLine' : n in HX)) {
          continue;
        }
        const cm = fc && c.anns.find((z) => last(z.t) === 'RequestMapping');
        const p0 = fc
          ? (fc.a.path || '') + '/' + ([].concat(cm?.a.value ?? cm?.a.path ?? '')[0] || '')
          : hx?.a.url || hx?.a.value || '';
        const h = n === 'RequestLine' ? String(a.a.value || '').split(' ') : null;
        const p = h ? h[1] : [].concat(a.a.value ?? a.a.path ?? a.a.url ?? '')[0] || '';
        const ab = /^https?:/.test(p0) ? p0 : '/' + p0;
        out.clients.push({
          id: m.id,
          m: h ? h[0] : (fc ? MP[n] : HX[n]) || [].concat(a.a.method || 'ANY')[0],
          u: (ab + '/' + p).replace(/([^:])\/{2,}/g, '$1/').replace(/^\/\//, '/'),
          l: 0,
          svc: fc ? fc.a.name || fc.a.value || fc.a.url : '',
          base: fc?.a.url,
          decl: 1,
        });
      }
    }
  }
  // GraphQL
  for (const c of C.values()) {
    for (const m of c.methods) {
      for (const a of m.anns || []) {
        const n = last(a.t);
        if (
          /graphql\/data\/method\/annotation\//.test(a.t) &&
          /^(Query|Mutation|Subscription|Schema|Batch)Mapping$/.test(n)
        ) {
          const ty =
            a.a.typeName ||
            { QueryMapping: 'Query', MutationMapping: 'Mutation', SubscriptionMapping: 'Subscription' }[n] ||
            last(T1(parseDesc(m.d).a[0])) ||
            'Object';
          out.gql.push({ n: `${ty}.${a.a.name || a.a.field || a.a.value || m.n}`, m });
        } else if (/^com\/netflix\/graphql\/dgs\/Dgs(Query|Mutation|Subscription|Data)$/.test(a.t)) {
          out.gql.push({
            n: `${a.a.parentType || { DgsQuery: 'Query', DgsMutation: 'Mutation', DgsSubscription: 'Subscription' }[n] || 'Object'}.${a.a.field || m.n}`,
            m,
          });
        }
      }
    }
  }
}

/** MyBatis-Plus と Querydsl の条件を対応付け、結果をまとめる。 */
function finishSpring(cx) {
  const { orm, C, infos, out, T1 } = cx;

  // ---------- MyBatis-Plus の条件・Querydsl
  const Q = new Map();
  for (const c of C.values()) {
    if (/^com\/querydsl\/(core\/types\/dsl\/(EntityPathBase|BeanPath)|sql\/RelationalPathBase)$/.test(c.sup) && c.sig) {
      const e = sigTypes(c.sig).out[0]?.a?.[0]?.o;
      const E = orm.ent.get(e);
      if (E) {
        Q.set(c.name, E);
      }
    }
  }
  for (const [, inf] of infos) {
    for (const x of inf.ext || []) {
      if (/^com\/baomidou\/mybatisplus\//.test(x.o)) {
        const up = /Update/.test(x.o);
        if (up && x.n === 'set' && x.a.length >= 2) {
          const k = x.a.length === 3 ? 1 : 0;
          const g = x.a[k]?.e?.g;
          if (g) {
            inf.vals.push({ t: g.t, q: g.c, op: 'U', e: x.a[k + 1]?.e, l: x.l, c: x.c || [], st: null });
            inf.cols.push({ t: g.t, c: g.c, l: x.l, w: 'U' });
            (inf.mpT ||= new Set()).add(g.t);
          }
        }
        const ct = (e) => {
          for (let z = e, i = 0; z && i < 60; i++) {
            for (const a of z.a || []) {
              if (a?.g) {
                return a.g.t;
              }
            }
            z = z.r;
          }
          return null;
        };
        const op = /ChainWrapper$/.test(x.o)
          ? { update: 'U', remove: 'D', list: 'R', one: 'R', oneOpt: 'R', page: 'R', count: 'R', exists: 'R' }[x.n]
          : null;
        if (op) {
          const t = ct(x.recv?.e);
          if (t) {
            inf.ops.push({ op, v: { K: new Set(['T:' + t]) }, l: x.l, n: x.n, ra: op === 'R' ? 1 : 0 });
          }
        }
        for (const a of x.a) {
          if (a?.e?.g && x.n !== 'set') {
            inf.cols.push({ t: a.e.g.t, c: a.e.g.c, l: x.l, w: 0 });
          }
        }
      }
      if (Q.size && /^com\/querydsl\//.test(x.o)) {
        const E = x.a.map((a) => Q.get(T1(a?.t))).find(Boolean) || null;
        const op = {
          selectFrom: 'R',
          from: 'R',
          join: 'R',
          innerJoin: 'R',
          leftJoin: 'R',
          rightJoin: 'R',
          update: 'U',
          delete: 'D',
          insert: 'C',
        }[x.n];
        if (op && E) {
          inf.ops.push({ op, v: { K: new Set(['T:' + E.t]) }, l: x.l, n: x.n, ra: x.n === 'selectFrom' ? 1 : 0 });
        }
        for (const a of x.a) {
          const e = a?.e;
          if (e?.k === 'f' && Q.has(e.o)) {
            const F = Q.get(e.o);
            const c = F.cols.get(e.n);
            if (c) {
              const st = x.n === 'set' && a === x.a[0];
              const u = /Insert/.test(x.o) ? 'C' : 'U';
              inf.cols.push({ t: F.t, c, l: x.l, w: st ? u : 0 });
              if (st) {
                inf.vals.push({ t: F.t, q: c, op: u, e: x.a[1]?.e, l: x.l, c: x.c || [], st: null });
              }
            }
          }
        }
      }
    }
  }
  return out;
}

/** URL と API を、パスの区切りごとに比較する。 */
export function matchApi(eps, m, u) {
  const p = (u || '')
    .replace(/^\$\{[^}]*\}|^\{[^}]*\}(?=\/)|^(https?|lb):\/\/[^/]*/, '')
    .split(/[?#]/)[0]
    .replace(/\/{2,}/g, '/')
    .replace(/(.)\/$/, '$1');
  if (!p.startsWith('/') || p === '/') {
    return [];
  }
  const us = p.split('/').slice(1);
  const w = (s) => /[{*]/.test(s);
  const go = (a) => {
    let best = [];
    let bs = 0;
    for (const e of eps) {
      if (m !== 'ANY' && e.m !== 'ANY' && e.m !== m) {
        continue;
      }
      if (e.segs.length !== a.length) {
        continue;
      }
      let sc = 0;
      if (
        !a.every((s, i) => {
          if (s === e.segs[i]) {
            sc += 3;
            return true;
          }
          if (w(e.segs[i]) || w(s)) {
            sc += 1;
            return true;
          }
          return false;
        })
      ) {
        continue;
      }
      if (!a.some((s, i) => s === e.segs[i] && !w(s))) {
        continue;
      }
      if (sc > bs) {
        bs = sc;
        best = [e];
      } else if (sc === bs) {
        best.push(e);
      }
    }
    return best;
  };
  return go(us);
}
