// JSP のスクリプトレット（<% … %>）と、その中の Java の式の読み取り。画面の再現に使用する。
import { pathIn } from './web-path.js';

const CAST = /\((?:[A-Z]\w*(?:\.\w+)*|(?:\w+\.)+[A-Z]\w*|int|long|double|boolean)(?:<[^()]*>)?(?:\[\])?\)\s*(?=[\w(])/g;
const lower = (s) => (/^[A-Z]{2}/.test(s) ? s : s[0].toLowerCase() + s.slice(1));

/** Java の式を、画面の式（item.name など）と同じ書き方にする。 */
export function javaExpr(e) {
  return e
    .replace(CAST, '')
    .replace(
      /\b(?:request|req|session|application|pageContext)\s*\.\s*(?:getSession\(\w*\)\s*\.\s*)?get(?:Attribute|Parameter)\(\s*"?([\w.]+)"?\s*(?:,[^)]*)?\)/g,
      '$1',
    )
    .replace(/\.(?:get|is)([A-Z]\w*)\(\s*\)/g, (z, n) => '.' + lower(n))
    .replace(/\.(?:iterator|next|toString|trim|stream|intValue|longValue|values|entrySet)\(\s*\)/g, '')
    .replace(/\.get\(\s*"?(\w+)"?\s*\)/g, (z, k) => (/^(\d+|[a-z]|idx|index)$/.test(k) ? '' : '.' + k))
    .replace(/\.(?:size|length)\(\s*\)/g, '.length')
    .replace(/\.(\w+)\(\s*\)/g, '.$1');
}
/** スクリプトレットで出力する Java の式か。 */
export const isJava = (e) => /\.\w+\(|^\s*\(/.test(e) && !/^\s*(fn|#\w+)[:.]/.test(e);

/** スクリプトレットで宣言する変数と、値の取得元（変数の名前 → 項目のパス）。 */
export function scriptVars(q) {
  if (!q.svars) {
    const m = new Map();
    q.svars = m;
    const set = (n, e) => {
      if (/^\s*(new\b|null\b|["'\d]|true\b|false\b)/.test(e)) {
        return;
      }
      const p = pathIn(javaExpr(e.replace(CAST, '')).replace(/"[^"]*"/g, ' '));
      if (p.length && p[0] !== n) {
        m.set(n, m.has(p[0]) ? [...m.get(p[0]), ...p.slice(1)] : p);
      }
    };
    for (const { c } of q.h.scr || []) {
      for (const [, n, , e] of c.matchAll(
        /(?:^|[;{}(\s])(?:final\s+)?[A-Za-z][\w.]*(?:<[^;={}()]*>)?(?:\[\])?\s+(\w+)\s*(=(?!=)|:)\s*([^;{}]+)/g,
      )) {
        set(
          n,
          e.replace(/\)\s*$/, (z) => ((e.match(/\(/g) || []).length < (e.match(/\)/g) || []).length ? '' : z)),
        );
      }
    }
  }
  return q.svars;
}

/** 開始する文の種類。 */
export function headOf(t) {
  const m = /^(\}?\s*else\s+if|if|else|for|while)\b\s*(?:\(([\s\S]*)\))?\s*$/.exec(t);
  if (!m) {
    return { n: 'jsp:block', a: {} };
  }
  if (m[1] === 'for' || m[1] === 'while') {
    const each = /^(?:final\s+)?[\w.<>?,\s[\]]+\s+(\w+)\s*:\s*([\s\S]+)$/.exec(m[2] || '');
    return { n: 'jsp:each', a: each ? { var: each[1], items: javaExpr(each[2]) } : {} };
  }
  return { n: m[1] === 'if' ? 'jsp:if' : m[1] === 'else' ? 'jsp:else' : 'jsp:elseif', a: { test: m[2] || '' } };
}

/** 要素の一覧の中の、スクリプトレットの開始と終了を、入れ子の要素に変換する。対応が取れないものは無視する。 */
export function nest(l) {
  if (!l.some((x) => x.mark)) {
    return l;
  }
  const top = [];
  const st = [{ sub: top }];
  for (const x of l) {
    if (!x.mark) {
      st.at(-1).sub.push(x);
    } else if (!x.x) {
      const b = { ...headOf(x.t), l: x.l, up: x.up, sub: [] };
      st.at(-1).sub.push(b);
      st.push(b);
    } else if (st.length > 1) {
      st.pop();
    }
  }
  // 終了がない場合は、条件の対象の範囲が決まらないため、内容だけを残す
  while (st.length > 1) {
    const b = st.pop();
    b.n = 'jsp:block';
    b.a = {};
  }
  return top;
}
