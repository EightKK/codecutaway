// API を呼び出す画面の操作（ボタンなど）と処理。API から呼び出し元を逆にたどり、利用者の操作または画面の処理を起点として求める。
const NOTCALL = new Set(['has', 'child', 'nav', 'emit']);
const UNIT = new Set(['page', 'comp', 'module']);
/** 関数を渡して後で実行する処理の、実行する時期。 */
const WHEN = [
  [
    /^(watch|watchEffect|watchDebounced|watchThrottled|watchPostEffect|watchSyncEffect|watchOnce|whenever|until)$/,
    '値の変更時',
  ],
  [/^(onMounted|onBeforeMount|onActivated|onServerPrefetch|tryOnMounted|onNuxtReady)$/, '画面の表示時'],
  [/^(onUnmounted|onBeforeUnmount|onDeactivated|onScopeDispose|tryOnUnmounted)$/, '画面を閉じるとき'],
  [/^(onBeforeRouteLeave|onBeforeRouteUpdate)$/, '画面の移動時'],
  [/^(setInterval|useIntervalFn|useTimeoutPoll|useInterval)$/, '一定の間隔'],
  [/^(setTimeout|useTimeoutFn)$/, '一定時間の経過後'],
  [/^(addEventListener|useEventListener|onKeyStroke|onClickOutside|useMagicKeys)$/, 'キー操作などの発生時'],
  [/^(useAsyncData|useLazyAsyncData|useFetch|useLazyFetch)$/, '画面の表示時'],
];
export const TRIG =
  /^(watch\w*|whenever|until|on(Before)?(Mount|Unmount)(ed)?|onMounted|onUnmounted|on(De)?[Aa]ctivated|onServerPrefetch|onScopeDispose|tryOn\w+|onNuxtReady|onBeforeRoute\w+|set(Interval|Timeout)|useIntervalFn|useInterval|useTimeout\w*|addEventListener|useEventListener|onKeyStroke|onClickOutside|useMagicKeys|use(Lazy)?(AsyncData|Fetch))$/;

const when = (n) => WHEN.find(([re]) => re.test(n))?.[1];
/** 部品を使用している画面。 */
function pagesUp(G, id) {
  const m = (G.pup ??= new Map());
  if (m.has(id)) {
    return m.get(id);
  }
  const s = new Set([id]);
  const q = [id];
  const o = [];
  while (q.length) {
    const x = q.pop();
    if (G.N.get(x)?.k === 'page') {
      o.push(x);
      continue;
    }
    for (const e of G.inn.get(x) || []) {
      if ((e.k === 'child' || e.k === 'has') && !s.has(e.s)) {
        s.add(e.s);
        q.push(e.s);
      }
    }
  }
  m.set(id, o);
  return o;
}

/**
 * 起点の一覧。
 * ev：画面の操作（画面の処理の場合は null）、t：表示名、own：起点がある部品・画面、l：行、path：起点から API までの [要素, 呼び出しの行]、pages：画面の ID、c：推定を含む
 */
export function callersOf(G, id) {
  const M = (G.clr ??= new Map());
  if (M.has(id)) {
    return M.get(id);
  }
  const nx = new Map([[id, null]]);
  const q = [id];
  const out = [];
  const N = (x) => G.N.get(x);
  const chain = (e) => {
    const p = [];
    let c = 0;
    for (let x = e; x; x = nx.get(x.t)) {
      p.push([N(x.s), x.l, x.k]);
      if (x.c) {
        c = 1;
      }
    }
    return { p, c };
  };
  const trig = (p) => {
    for (const [n, l] of p) {
      let b = null;
      for (const r of N('f:' + n.f)?.tr || []) {
        if (l >= r[0] && l <= r[1] && (!b || r[1] - r[0] <= b[1] - b[0])) {
          b = r;
        }
      }
      const t = b && when(b[2]);
      if (t) {
        return t;
      }
    }
    return '';
  };
  const pgs = (own, p) => {
    const a = pagesUp(G, own);
    const last = p.filter(([n]) => n.k === 'event').pop();
    if (!last || last[0] === p[0][0]) {
      return a;
    }
    const b = pagesUp(G, last[0].id);
    const z = a.filter((x) => b.includes(x));
    return z.length ? z : b;
  };
  for (let i = 0; i < q.length; i++) {
    const x = q[i];
    const ev = N(x).k === 'event';
    for (const e of G.inn.get(x) || []) {
      const s = N(e.s);
      if (!s || (ev ? e.k !== 'emit' : NOTCALL.has(e.k)) || s.k === 'api') {
        continue;
      }
      if (UNIT.has(s.k)) {
        const { p, c } = chain({ ...e });
        const vue = /\.vue$/.test(s.f || '');
        const t =
          e.tw === 'watch'
            ? '値の変更時'
            : trig(p) ||
              (s.k === 'module'
                ? e.k === 'ref'
                  ? '呼び出し元を特定できない処理'
                  : 'モジュールの読み込み時'
                : !vue && e.k === 'http'
                  ? '画面のリンク・スクリプト'
                  : e.k === 'ref'
                    ? '画面の処理'
                    : '画面の表示時');
        out.push({ ev: null, t, own: s, l: e.l, path: p, pages: pgs(s.id, p), c });
        continue;
      }
      if (nx.has(e.s) || !['func', 'event', 'method'].includes(s.k)) {
        continue;
      }
      nx.set(e.s, e);
      if (s.k === 'event' && !(G.inn.get(s.id) || []).some((z) => z.k === 'emit')) {
        const { p, c } = chain(e);
        const own = (G.inn.get(s.id) || []).find((z) => z.k === 'has');
        out.push({ ev: s, t: s.n, own: own ? N(own.s) : s, l: s.l, path: p, pages: pgs(s.id, p), c });
      } else {
        q.push(e.s);
      }
    }
  }
  const seen = new Set();
  const r = out
    .filter((o) => {
      const k = [o.own.id, o.ev?.id || o.t, o.ev ? '' : o.path[1]?.[0].id || o.l].join('\n');
      if (seen.has(k)) {
        return false;
      }
      seen.add(k);
      return true;
    })
    .sort((a, b) => (a.ev ? 0 : 1) - (b.ev ? 0 : 1) || (a.own.f < b.own.f ? -1 : a.own.f > b.own.f ? 1 : a.l - b.l));
  M.set(id, r);
  return r;
}

/** 起点から API までに通る関数の名前。 */
export const viaText = (o) =>
  o.path
    .slice(o.ev || UNIT.has(o.path[0][0].k) ? 1 : 0)
    .map(([n]) => (n.k === 'event' ? n.n : n.n.split(/[(#]/)[0].split('.').pop() + '()'))
    .join(' → ');
