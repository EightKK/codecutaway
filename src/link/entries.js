// API・定期処理・メッセージの受信など、処理の入口の登録。
import { parseDesc } from '../java/classfile.js';
import { pointcutMatch, serverEntries } from '../java/server.js';
import { matchApi } from '../java/spring.js';
import { hostOf, isExternal } from '../common/host.js';
import { condText } from './conditions.js';
import { ENTRY, MAPS, annName, simple } from './common.js';
import { pyLinks } from '../python/link.js';

const CONDS = ['params', 'headers', 'consumes', 'produces'];

/** API と起点を登録する準備をする。 */
export function prepareEntries(cx) {
  const { by, classes, C } = cx;

  // API、起点、AOP、イベント
  cx.pyUrl = () => null;
  const stat = { api: 0, apiG: 0 };
  const pyStat = {};
  const eps = [];
  const advices = [];
  const listeners = [];
  const ctx = (() => {
    for (const f of by(/(^|\/)application[^/]*\.(ya?ml|properties)$/)) {
      const m = /context-path\s*[:=]\s*["']?(\/[^\s"']+)/.exec(f.text);
      if (m) {
        return m[1]
          .replace(
            /\$\{spring\.application\.name(?::([^}]*))?\}/,
            (z, d) =>
              /application:\s*\n(?:\s+#[^\n]*\n)*\s+name:\s*["']?([\w-]+)|spring\.application\.name\s*=\s*(\S+)/
                .exec(f.text)
                ?.slice(1)
                .find(Boolean) ||
              d ||
              '{x}',
          )
          .replace(/\$\{[^}:]*:([^}]*)\}/, '$1')
          .replace(/\/$/, '');
      }
    }
    return '';
  })();
  const arr = (x) => (x == null ? [] : [].concat(x));
  // @AnonymousGetMapping のような、独自のアノテーションに付けた対応
  const metaMap = new Map();
  for (const c of classes) {
    if (c.acc & 0x2000) {
      const x = c.anns.find((a) => /\/web\/bind\/annotation\/\w*Mapping$/.test(a.t));
      if (x) {
        metaMap.set(c.name, x);
      }
    }
  }
  const metaCtl = new Set(
    classes
      .filter((c) => c.acc & 0x2000 && c.anns.some((a) => /\/(RestController|Controller)$/.test(a.t)))
      .map((c) => c.name),
  );
  const mapOf = (anns) => {
    for (const a0 of anns) {
      const mt = metaMap.get(a0.t);
      const a = mt ? { ...mt, a: { ...mt.a, ...a0.a } } : a0;
      const n = annName(a);
      if (n in MAPS) {
        const ps = arr(a.a.value ?? a.a.path);
        return {
          ms: MAPS[n] ? [MAPS[n]] : arr(a.a.method),
          ps: ps.length ? ps : [''],
          cond: Object.fromEntries(CONDS.map((k) => [k, arr(a.a[k])])),
        };
      }
    }
    return null;
  };
  const supers = (c, acc = []) => {
    for (const s of [c.sup, ...c.itf]) {
      if (C.has(s)) {
        acc.push(C.get(s));
        supers(C.get(s), acc);
      }
    }
    return acc;
  };
  Object.assign(cx, { stat, pyStat, eps, advices, listeners, ctx, arr, metaCtl, mapOf, supers });
}

/** Controller・AOP・定期処理を集める。 */
export function collectControllers(cx) {
  const { classes, mNode, advices, listeners, arr, metaCtl, mapOf, supers } = cx;

  const maps = [];
  for (const c of classes) {
    const up = supers(c);
    const ctl = c.anns.some((a) => /\/(RestController|Controller)$/.test(a.t) || metaCtl.has(a.t));
    const cm = mapOf(c.anns) || up.map((u) => mapOf(u.anns)).find(Boolean) || { ms: [], ps: [''] };
    for (const m of c.methods) {
      const n = mNode.get(m.id);
      if (!n || m.mt) {
        continue;
      }
      if (ctl) {
        let mm = mapOf(m.anns);
        if (!mm) {
          for (const u of up) {
            const q = u.methods.find((x) => x.n === m.n && x.d === m.d);
            if (q && (mm = mapOf(q.anns))) {
              break;
            }
          }
        }
        if (mm) {
          for (const a of cm.ps) {
            for (const b of mm.ps) {
              for (const h of mm.ms.length ? mm.ms : cm.ms.length ? cm.ms : ['ANY']) {
                const p = ('/' + a + '/' + b).replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
                maps.push({ m, n, h, p, cond: condOf(cm.cond, mm.cond) });
              }
            }
          }
        }
      }
      for (const a of m.anns) {
        const e = ENTRY[annName(a)];
        if (e) {
          n.en = e;
          if (/^(Event|TransactionalEvent|ApplicationModule)Listener$/.test(annName(a))) {
            const ty = arr(a.a.value ?? a.a.classes).map((x) => x.replace(/^L|;$/g, ''));
            listeners.push({
              ty: ty.length
                ? ty
                : parseDesc(m.d)
                    .a.slice(0, 1)
                    .map((x) => x.slice(1, -1)),
              n,
            });
            if (ty.some((x) => /Application(Ready|Started)Event$/.test(x))) {
              n.en = '起動時';
            }
          }
        }
      }
      if (m.n === 'main' && m.d === '([Ljava/lang/String;)V') {
        n.en = '起動時';
      }
      if (c.anns.some((a) => a.t.endsWith('/Aspect'))) {
        for (const a of m.anns) {
          if (/\/(Around|Before|After|AfterReturning|AfterThrowing)$/.test(a.t)) {
            advices.push({ n, pc: a.a.value || a.a.pointcut || '', m });
          }
        }
      }
    }
  }
  addMappings(cx, maps);
}

/** メソッドの条件。クラスの params と headers は追加し、consumes と produces はメソッドの指定を優先する。 */
const condOf = (c, m) => ({
  params: [...(c?.params || []), ...m.params],
  headers: [...(c?.headers || []), ...m.headers],
  consumes: m.consumes.length ? m.consumes : c?.consumes || [],
  produces: m.produces.length ? m.produces : c?.produces || [],
});

/** Controller の API を登録する。URL と HTTP メソッドが同じ処理が複数ある場合は、条件ごとに分ける。 */
function addMappings(cx, maps) {
  const { edges, node, eps } = cx;

  const same = new Map();
  for (const x of maps) {
    const k = `${x.h} ${x.p}`;
    (same.get(k) || same.set(k, []).get(k)).push(x);
  }
  for (const { m, n, h, p, cond } of maps) {
    const l = same.get(`${h} ${p}`);
    const split = new Set(l.map((x) => condText(x.cond))).size > 1;
    const name = `${h} ${p}${split ? condText(cond) : ''}`;
    const id = `a:${name}`;
    const an = node({
      id,
      k: 'api',
      n: name,
      m: h,
      p,
      f: n.f,
      l: n.l,
      e: n.e,
      d: n.d.split('\n')[0],
      a: n.a,
    });
    eps.push({ mid: m.id, meth: m, m: h, p, segs: p.split('/').slice(1), an, ...(split ? { cond } : {}) });
    edges.push({ s: id, t: n.id, k: 'call', l: n.l });
  }
}

/** 設定ファイルとフレームワークで定義した API を登録する。 */
export function addDeclaredApis(cx) {
  const { edges, node, issue, guard, classes, orm, di, J, mNode, J2, eps, advices } = cx;

  const addApi = (h, p, m, o = {}) => {
    const q = o.q ? `?${o.q[0] ? o.q[0] + '=' : ''}${o.q[1]}` : '';
    const id = `a:${h} ${p}${q}`;
    const n = m && mNode.get(m.id);
    const an = node({
      id,
      k: 'api',
      n: `${h} ${p}${q}`,
      m: h,
      p,
      f: n?.f || o.f || null,
      l: n?.l || o.l || 1,
      e: n?.e || o.l || 1,
      d: (n?.d || '').split('\n')[0],
      a: n?.a || [],
    });
    if (m) {
      if (!eps.some((e) => e.an === an && e.mid === m.id)) {
        edges.push({ s: id, t: n.id, k: 'call', l: n.l });
      }
      n.ly = 'controller';
    }
    if (!eps.some((e) => e.an === an && e.mid === m?.id)) {
      eps.push({
        mid: m?.id,
        meth: m,
        m: h,
        p,
        segs: p.split('/').slice(1),
        an,
        q: o.q,
        args: o.args,
        argx: o.argx,
        th: o.th,
        form: o.form,
        dflt: o.dflt,
        gen: o.gen,
      });
    }
    return id;
  };
  const SE = guard(
    'サーバー側の入口',
    {
      conf: { prefix: [], suffix: [], tiles: new Map(), adv: [], pointcuts: new Map(), ext1: '.do', ext2: '.action' },
      navs: [],
      asyncM: new Map(),
      beans: new Map(),
    },
    () => serverEntries({ di, classes, J, orm, files: cx.files, mNode, addApi, node, edges, issue, hostNode: J2 }),
  );
  for (const a of SE.conf.adv || []) {
    if (a.n) {
      advices.push(a);
    }
  }
  Object.assign(cx, { addApi, SE });
}

/** Python の API・画面・処理を登録する。 */
export function addPythonEntries(cx) {
  const { edges, nIdx, node, issue, guard, mNode, pyStat, eps, SE } = cx;

  if (cx.PY) {
    const names = guard('Python の画面と API', new Map(), () =>
      pyLinks({
        P: cx.PY,
        routes: cx.pyRoutes,
        node,
        nIdx,
        edges,
        mNode,
        issue,
        stat: pyStat,
        addEp: (r, n) => {
          const id = `a:${r.m} ${r.p}`;
          const an = node({
            id,
            k: 'api',
            n: `${r.m} ${r.p}`,
            m: r.m,
            p: r.p,
            f: n.f,
            l: n.l,
            e: n.e,
            d: r.d || n.d.split('\n')[0],
            a: n.a,
          });
          eps.push({
            mid: r.u.id,
            meth: { n: r.u.f.n, d: r.u.id.slice(r.u.id.indexOf('(')) },
            m: r.m,
            p: r.p,
            segs: r.p.split('/').slice(1),
            an,
            argx: r.lam || r.u.virt ? [] : cx.PY.argx(r),
          });
          edges.push({ s: id, t: n.id, k: 'call', l: n.l });
          return id;
        },
      }),
    );
    cx.pyUrl = (n) => {
      const p = names.get(n) ?? names.get(n.replace(/^\./, '')) ?? null;
      return p;
    };
    for (const v of cx.PY.navs) {
      const n = mNode.get(v.u.id);
      if (!n || v.u.m.test) {
        continue;
      }
      let to = v.to;
      if (to[0] === '\u0004') {
        to = cx.pyUrl(to.slice(1));
        if (!to) {
          continue;
        }
      }
      SE.navs.push({
        s: n.id,
        to: v.rd ? 'redirect:' + (/^(\/|https?:)/.test(to) ? to : cx.pyUrl(to) || '/' + to) : to,
        l: v.l,
        view: v.rd ? 0 : 1,
      });
    }
  }
}

/** バッチ・ルーティング・ほかのサービスの呼び出しを登録する。 */
export function addSpringEntries(cx) {
  const { edges, nIdx, node, issue, J, host, mNode, J2, SP, eps, addApi } = cx;

  // バッチのジョブ、関数型のルーティング、GraphQL
  for (const j of SP.jobs) {
    if (mNode.has(j.m.id)) {
      const id = addApi('JOB', j.n, j.m, { args: parseDesc(j.m.d).a.map(() => null) });
      nIdx.get(id).jb = 1;
    }
  }
  for (const r of SP.routes) {
    const m = J.mIndex.get(host(r.h.id)) && mNode.has(r.h.id) ? r.h : J.mIndex.get(host(r.h.id));
    if (m && mNode.has(m.id)) {
      addApi(r.m, r.p, m, { argx: parseDesc(m.d).a.map(() => ['', '']) });
    }
  }
  for (const g of SP.gql) {
    if (mNode.has(g.m.id)) {
      addApi('GQL', g.n, g.m, {
        argx: parseDesc(g.m.d).a.map((t, i) => {
          const a = (g.m.pa?.[i] || []).find((z) => /\/(Argument|InputArgument)$/.test(z.t));
          return a || !g.m.pa?.[i]?.length ? ['body', a?.a.value || a?.a.name || g.m.pn?.[i] || ''] : null;
        }),
      });
    }
  }
  // ほかのサービスの呼び出し
  {
    const seen = new Set();
    for (const c of SP.clients) {
      const n = J2(c.id);
      if (!n) {
        continue;
      }
      if (c.u === null) {
        issue('url', `リクエスト先の URL を特定できません: ${n.n}`, { id: n.id, f: n.f, l: c.l || n.l });
        continue;
      }
      // 「http://order-service/」のように「.」を含まないホストは、読み込んだほかのサービスの場合がある
      const ext =
        isExternal(c.u, cx.cfg.hosts) && /\./.test(hostOf(c.u)) && !/\.(local|internal|svc)(:|$)/.test(hostOf(c.u));
      const r = ext ? [] : matchApi(eps, c.m, c.u).filter((e) => e.mid !== c.id);
      let ts = r.map((e) => e.an.id);
      if (!ts.length) {
        const u = c.u.replace(/^\{x\}(?=\/)/, '');
        const hs = /^((?:https?|lb):\/\/[^/]*)(.*)$/.exec(u);
        const p =
          (hs ? hs[1] : c.svc ? c.svc + ':' : '') + (hs ? hs[2] : u).split(/[?#]/)[0].replace(/\{[^}]*\}/g, (z) => z);
        if (!p || !/[a-z]/i.test(p.replace(/\{[^}]*\}/g, ''))) {
          issue('url', `リクエスト先の URL を特定できません: ${c.u}`, { id: n.id, f: n.f, l: c.l || n.l });
          continue;
        }
        const id = `a:EXT ${c.m} ${p}`;
        node({
          id,
          k: 'api',
          n: `${c.m} ${p}`,
          m: c.m,
          p,
          f: null,
          l: 1,
          e: 1,
          d: '外部のサービスの API。',
          a: [],
          xt: 1,
        });
        ts = [id];
      }
      for (const t of ts) {
        const k = n.id + t;
        if (seen.has(k)) {
          continue;
        }
        seen.add(k);
        edges.push({ s: n.id, t, k: 'http', l: c.l || n.l, c: ts.length > 1 ? 1 : 0 });
      }
    }
  }
}

/** RPC と AOP を対応付ける。 */
export function linkAspects(cx) {
  const { edges, nIdx, issue, guard, classes, orm, C, mNode, GW, advices, supers, SE } = cx;

  const rpcs = (SE.rpc || [])
    .map(([id, m]) => ({
      an: { id },
      mid: m.id,
      meth: m,
      argx: parseDesc(m.d).a.map((t, i) => ['body', m.pn?.[i] || `arg${i}`]),
    }))
    .concat(
      GW
        ? [...nIdx.values()]
            .filter((n) => n.k === 'api' && n.m === 'DS')
            .map((n) => ({ an: n, mid: 'ds:' + n.p, meth: { d: '()V' }, args: [] }))
        : [],
    );
  const beanNames = new Map();
  for (const [k, b] of SE.beans) {
    if (b.c) {
      (beanNames.get(b.c) || beanNames.set(b.c, []).get(b.c)).push(k);
    }
  }
  for (const c of classes) {
    if (c.anns.some((a) => /\/(Component|Service|Repository|Controller|RestController|Named)$/.test(a.t))) {
      const v = c.anns
        .map((a) => (/\/(Component|Service|Repository|Controller|RestController|Named)$/.test(a.t) ? a.a.value : null))
        .find((x) => typeof x === 'string' && x);
      const n = simple(c.name);
      (beanNames.get(c.name) || beanNames.set(c.name, []).get(c.name)).push(v || n[0].toLowerCase() + n.slice(1));
    }
  }
  const superRe = (c, re) => {
    for (const u of supers(c)) {
      if (re.test(u.name.replace(/[/$]/g, '.'))) {
        return true;
      }
    }
    for (let k = c; k; k = C.get(k.sup)) {
      if ([k.sup, ...k.itf].some((i) => i && re.test(i.replace(/[/$]/g, '.')))) {
        return true;
      }
    }
    return false;
  };
  for (const a of advices) {
    const pf = guard('AOP の対象', null, () =>
      pointcutMatch(a.pc, SE.conf.pointcuts, superRe, (c) => beanNames.get(c.name) || []),
    );
    if (pf) {
      const spring = (c) => beanNames.has(c.name) || c.anns.length || orm.repo.has(c.name);
      let hit = 0;
      for (const c of classes) {
        if (C.get(c.name) !== c || c.anns.some((x) => x.t.endsWith('/Aspect')) || !spring(c)) {
          continue;
        }
        for (const m of c.methods) {
          const n = mNode.get(m.id);
          if (n && n !== a.n && !/^</.test(m.n) && !(m.acc & 0x2) && pf(c, m)) {
            hit++;
            edges.push({ s: n.id, t: a.n.id, k: 'aop', l: n.l });
          }
        }
      }
      if (hit || !/@(annotation|within)\(/.test(a.pc)) {
        if (!hit) {
          issue('aop', `AOP の対象のメソッドがありません: ${a.pc}`, { id: a.n.id, f: a.n.f, l: a.n.l });
        }
        continue;
      }
    }
    const ps = [];
    for (const q of a.pc.matchAll(/@(annotation|within)\(([^)]+)\)/g)) {
      let t = q[2].trim();
      if (!t.includes('.')) {
        const i2 = a.m.pn?.indexOf(t) ?? -1;
        if (i2 >= 0) {
          t = parseDesc(a.m.d).a[i2].slice(1, -1);
        }
      }
      ps.push([q[1], t.replace(/\./g, '/')]);
    }
    if (!ps.length) {
      issue('aop', `AOP の対象を特定できません: ${a.pc}`, { id: a.n.id, f: a.n.f, l: a.n.l });
      continue;
    }
    for (const c of classes) {
      for (const m of c.methods) {
        const n = mNode.get(m.id);
        if (
          n &&
          n !== a.n &&
          ps.some(([k, t]) =>
            (k === 'annotation' ? m.anns : c.anns).some((x) => x.t === t || x.t.replace(/\$/g, '/') === t),
          )
        ) {
          edges.push({ s: n.id, t: a.n.id, k: 'aop', l: n.l });
        }
      }
    }
  }
  cx.rpcs = rpcs;
}

/** イベントとメッセージの送信と受信を対応付ける。 */
export function linkMessages(cx) {
  const { edges, classes, J, mNode, J2, SP, listeners, arr } = cx;

  for (const [id, inf] of J.infos) {
    for (const e of inf.events) {
      const n = J2(id);
      const t = e.t?.slice(1, -1);
      if (n) {
        for (const l of listeners) {
          if (l.ty.includes(t)) {
            edges.push({ s: n.id, t: l.n.id, k: 'pub', l: e.l });
          }
        }
      }
    }
  }

  // メッセージの送信と受信
  {
    const lis = [];
    for (const c of classes) {
      for (const m of c.methods) {
        for (const a of m.anns) {
          if (/^(Kafka|Rabbit|Jms|Sqs|Pulsar)Listener$/.test(annName(a)) && mNode.has(m.id)) {
            for (const t of arr(a.a.topics ?? a.a.queues ?? a.a.destination ?? a.a.queueNames ?? a.a.value)) {
              lis.push([typeof t === 'string' ? t : t?.a?.value || t?.a?.name || '', mNode.get(m.id)]);
            }
          }
        }
      }
    }
    for (const p of SP.pubs) {
      const n = J2(p.id);
      if (n) {
        for (const [t, l] of lis) {
          if (t && p.ts.includes(t)) {
            edges.push({ s: n.id, t: l.id, k: 'pub', l: p.l });
          }
        }
      }
    }
  }
}
