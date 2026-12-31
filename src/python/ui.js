// Python の入口と画面。FastAPI・Flask・Django・AWS Lambda・コマンド・定期処理と、Flet・Streamlit・テンプレートの画面を対応付ける。
import { F } from './ast.js';
import { hook } from './db-common.js';
import { defineDjangoBuiltins, defineDjangoUrls, defineDjangoViews, defineEntries } from './ui-django.js';
import { defineDecorators, defineParameters, defineRequestBody, defineRouting } from './ui-routes.js';
import { defineArguments, defineCallbacks, defineFlet, defineStreamlit } from './ui-widgets.js';

export const HTTP = /^(get|post|put|patch|delete|head|options)$/;
export const join = (...l) => ('/' + l.filter(Boolean).join('/')).replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1');
export const ACT = {
  list: ['GET', ''],
  create: ['POST', ''],
  retrieve: ['GET', '{pk}'],
  update: ['PUT', '{pk}'],
  partial_update: ['PATCH', '{pk}'],
  destroy: ['DELETE', '{pk}'],
};
/** 字下げで構造を表す YAML のうち、設定ファイルで使われる範囲を読み取る。 */
export function miniYaml(t) {
  const L = t
    .split('\n')
    .map((x) => x.replace(/\s+#.*$|^\s*#.*$/, '').replace(/\s+$/, ''))
    .filter((x) => x.trim() && !/^---/.test(x));
  let i = 0;
  const ind = (s) => /^ */.exec(s)[0].length;
  const sc = (s) => {
    s = s.trim().replace(/^!\w+(\.\w+)?\s*/, '');
    return /^(['"]).*\1$/.test(s) ? s.slice(1, -1) : s;
  };
  const go = (d) => {
    if (i >= L.length) {
      return '';
    }
    if (/^\s*-(\s|$)/.test(L[i])) {
      const o = [];
      while (i < L.length && ind(L[i]) === d && /^\s*-(\s|$)/.test(L[i])) {
        const r = L[i].slice(d + 1);
        if (!r.trim()) {
          i++;
          o.push(i < L.length && ind(L[i]) > d ? go(ind(L[i])) : '');
        } else if (/^\s*[\w.$/{}-]+:(\s|$)/.test(r)) {
          const k = d + 1 + ind(r);
          L[i] = ' '.repeat(k) + r.trim();
          o.push(go(k));
        } else {
          o.push(sc(r));
          i++;
        }
      }
      return o;
    }
    const o = {};
    while (i < L.length && ind(L[i]) === d) {
      const m = /^\s*(?:"([^"]+)"|'([^']+)'|([^:\s][^:]*(?::[^:\s][^:]*)*)):(?:\s+(.*))?$/.exec(L[i]);
      if (!m) {
        i++;
        continue;
      }
      const k = (m[1] ?? m[2] ?? m[3]).trim();
      i++;
      if (m[4] && !/^(!\w+|[|>][-+]?)$/.test(m[4])) {
        o[k] = sc(m[4]);
        while (i < L.length && ind(L[i]) > d) {
          i++;
        }
      } else if (i < L.length && (ind(L[i]) > d || (ind(L[i]) === d && /^\s*-/.test(L[i])))) {
        o[k] = go(ind(L[i]));
      } else {
        o[k] = '';
      }
    }
    return o;
  };
  try {
    return L.length ? go(ind(L[0])) : {};
  } catch {
    return {};
  }
}

export function pyUi(P) {
  const cx = { P };
  defineBasics(cx);
  defineRouting(cx);
  defineDecorators(cx);
  defineParameters(cx);
  defineRequestBody(cx);
  defineDjangoViews(cx);
  defineDjangoBuiltins(cx);
  defineDjangoUrls(cx);
  defineEntries(cx);
  defineArguments(cx);
  defineFlet(cx);
  defineStreamlit(cx);
  defineCallbacks(cx);
}

/** 共通の処理と、結果の入れ物を用意する。 */
function defineBasics(cx) {
  const { P } = cx;

  const { T, mk, Tx, strOf } = P;
  const S1 = (v) => (v ? P.str1(v) : null);
  const kwN = (m, c, k) => {
    const x = (F(c, 'arguments')?.c || []).find((y) => y.t === 'keyword_argument' && Tx(m, F(y, 'name')) === k);
    return x ? F(x, 'value') : null;
  };
  const posN = (c) => (F(c, 'arguments')?.c || []).filter((x) => x.t !== 'keyword_argument');
  const fnT = (m, c) => (c?.t === 'call' ? Tx(m, F(c, 'function')) : '');
  cx.ep = 0;
  const live = () => P.emit && !P.fr().dry;
  P.evs = [];
  P.btns = [];
  P.navs = [];
  P.ctls = new Set();
  P.views = [];
  P.pubs = [];
  P.titles = new Map();
  const fresh = () => {
    for (const r of P.routers || []) {
      Object.assign(r, { routes: [], kids: [], par: 0, deps: [] });
    }
  };
  hook(P, 'begin', () => {
    cx.ep++;
    fresh();
    P.evs = [];
    P.btns = [];
    P.navs = [];
    P.views = [];
    P.pubs = [];
    P.flet = new Set();
    P.sts = new Set();
  });
  const pathOf = (s) =>
    (s || '')
      .replace(/<(?:[^:<>]+:)?(\w+)>/g, '{$1}')
      .replace(/\{(\w+):[^}]*\}/g, '{$1}')
      .replace(/\u0002\d+\u0003|\{\?\}/g, '{x}');
  Object.assign(cx, { T, mk, Tx, strOf, S1, kwN, posN, fnT, live, pathOf });
}
