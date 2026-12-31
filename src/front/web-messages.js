// JSP・JSF・Thymeleaf の画面で参照する文言。文言のファイルの指定と、引数を反映する。
import { fill } from '../common/messages.js';
import { MESSAGE } from './web-tags.js';

/** 文言の引数を、カンマで分ける。括弧と引用符の中のカンマでは分けない。 */
function splitArgs(s) {
  const l = [''];
  let d = 0;
  let q = '';
  for (const c of s) {
    if (c === ',' && !d && !q) {
      l.push('');
      continue;
    }
    if (q ? c === q : /['"]/.test(c)) {
      q = q ? '' : c;
    } else if (!q) {
      d += /[({[]/.test(c) ? 1 : /[)}\]]/.test(c) ? -1 : 0;
    }
    l[l.length - 1] += c;
  }
  return l.map((x) => x.trim()).filter(Boolean);
}
/** 式で指定した引数。文字列と数値はそのまま、そのほかは {式} の形にする。 */
const argOf = (x) => {
  const s = /^(['"])([\s\S]*)\1$/.exec(x);
  return s ? s[2] : /^-?[\d.]+$/.test(x) || /^[$*]?\{/.test(x) ? x.replace(/^[$*](?=\{)/, '') : `{${x}}`;
};

/** 画面の中で宣言した、文言のファイルの名前。vars は変数の名前ごと、all は画面全体に適用する指定。 */
function declared(q) {
  if (!q.msgs) {
    q.msgs = { vars: new Map(), all: '' };
    for (const { n, a } of q.els) {
      if (/^(fmt:setbundle|f:loadbundle)$/i.test(n || '') && a.basename) {
        if (a.var) {
          q.msgs.vars.set(a.var, a.basename);
        } else {
          q.msgs.all ||= a.basename;
        }
      }
    }
  }
  return q.msgs;
}
/** 変数または別名で指定した、文言のファイルの名前。 */
const named = (cx, q, v) => declared(q).vars.get(v) || cx.msg.alias.get(v);

/** タグ x の位置で使用する、文言のファイルの名前。 */
export function bundleOf(cx, q, x) {
  const v = x?.a?.bundle?.replace(/^[$#%]?\{|\}$/g, '').trim();
  if (v) {
    return named(cx, q, v) || v;
  }
  for (let u = x?.up; u; u = u.up) {
    if (/^fmt:bundle$/i.test(u.n || '')) {
      return u.a.basename;
    }
    if (/^s:i18n$/i.test(u.n || '')) {
      return u.a.name;
    }
  }
  return declared(q).all;
}

/** 文言を表示するタグの文言。mix は、値を {式} の形で含む場合。文言がない場合は、既定の文言またはキーにする。 */
export function messageOf(cx, q, x) {
  const { a } = x;
  let k = a.key || a.code || a.name;
  if (!k) {
    return { t: a.text || (a.message ? `{${a.message.replace(/^[$#%]?\{|\}$/g, '')}}` : ''), mix: !!a.message };
  }
  for (let u = x.up; u; u = u.up) {
    if (/^fmt:bundle$/i.test(u.n || '') && u.a.prefix) {
      k = u.a.prefix + k;
      break;
    }
  }
  const t = cx.T(k, q, x);
  if (t === undefined) {
    return { t: a.text || k, mix: /\{/.test(a.text || k) };
  }
  const args = argsOf(cx, q, x);
  return { t: fill(t, args), mix: args.length > 0 };
}
/** 引数のタグの中に書いた内容。値を出力するタグは {式}、内容が分からないタグは {名前} の形にする。 */
const inner = (cx, q, y) =>
  q.els
    .slice(y.i + 1, y.end)
    .map((z) => {
      if (z.t !== undefined || !z.n?.includes(':')) {
        return z.t ?? '';
      }
      if (MESSAGE.test(z.n)) {
        return messageOf(cx, q, z).t;
      }
      const v = z.a.value || z.a.property || z.a.var || z.a.name || z.n.split(':')[1];
      return `{${v.replace(/^[$#%]?\{|\}$/g, '')}}`;
    })
    .join('')
    .trim();
/** 文言を表示するタグの引数。 */
function argsOf(cx, q, x) {
  const { a } = x;
  if (a.arguments) {
    const sep = a.argumentSeparator || ',';
    return (sep === ',' ? splitArgs(a.arguments) : a.arguments.split(sep)).map((s) => s.trim());
  }
  if (a.arg0 !== undefined) {
    return [0, 1, 2, 3, 4].map((i) => a[`arg${i}`]).filter((s) => s !== undefined);
  }
  const l = [];
  for (let i = x.i + 1; i < x.end; i++) {
    const y = q.els[i];
    if (/^(fmt:param|s:param|spring:argument)$/i.test(y.n || '')) {
      const v = y.a.value ?? inner(cx, q, y);
      // Struts 2 の値は式とみなす
      l.push(/^s:/i.test(y.n) && y.a.value !== undefined ? argOf(v.replace(/^%?\{([\s\S]*)\}$/, '$1')) : v);
    }
  }
  return l;
}

/** #{…} で参照する文言。Thymeleaf の #{キー(引数)}、JSF の #{変数.キー} と #{変数['キー']}。mix は、引数がある場合。該当しない場合は null。 */
export function refText(cx, q, e, jsf) {
  const s = e.trim();
  const ix = /^(\w+)\s*\[\s*(['"])(.+?)\2\s*\]$/.exec(s);
  const [, key, par] = ix ? [] : /^([\w.$-]+)\s*(?:\(([\s\S]*)\))?$/.exec(s) || [];
  if (!ix && !key) {
    return null;
  }
  const [v, k] = ix ? [ix[1], ix[3]] : [key.split('.')[0], key.split('.').slice(1).join('.')];
  const b = named(cx, q, v);
  let t;
  if (b && k) {
    t = cx.T(k, q, null, b) ?? k;
  } else {
    t = ix ? undefined : cx.T(key, q);
    // 変数の定義がない場合に限り、変数の名前を除いたキーで検索する
    if (t === undefined && k && !(jsf && (cx.msg.alias.size || declared(q).vars.size))) {
      t = cx.T(k, q);
    }
  }
  return t === undefined ? null : { t: fill(t, par ? splitArgs(par).map(argOf) : []), mix: !!par };
}
