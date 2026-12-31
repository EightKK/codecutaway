// FreeMarker のテンプレートの、JSP のタグへの置き換え。行の位置は変えない。

/** FreeMarker の構文を含むファイルか。SiteMesh のデコレーターのように、拡張子が .jsp の場合もある。 */
export const isFtl = (s) =>
  /<#(--|include|if|list|assign|macro|import|ftl|escape|compress|switch|foreach)\b|<#--|<@\w+(\.\w+)*[\s/>]|\[#(ftl|if|list|include|assign)\b/.test(
    s,
  );

const nl = (z) => z.replace(/[^\n]/g, '');
/** 式から、FreeMarker だけの書き方（組み込みの処理・既定値・値の有無の判定）を除く。 */
function expr(e) {
  return e
    .replace(/"/g, "'")
    .replace(/(!?)\s*(\([^()]*\)|[\w.]+(?:\[[^\]]*\])?)\s*(?:\?\?|\?(?:exists|has_content|is_\w+))/g, (z, n, x) =>
      n ? `empty ${x.replace(/^\(|\)$/g, '')}` : `not empty ${x.replace(/^\(|\)$/g, '')}`,
    )
    .replace(/([\w.]+)\?size\b/g, 'fn:length($1)')
    .replace(/\?\w+(\([^()]*\))?/g, '')
    .replace(/([\w)\]])!(?!=)('[^']*'|[\w.]+)?/g, '$1')
    .replace(/^\((\w[\w.]*)\)$/, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
const attr = (v) => v.replace(/[<>]/g, (c) => (c === '<' ? ' lt ' : ' gt ')).replace(/ {2,}/g, ' ');
/** 属性値の中の式。文字列だけの場合は、その文字列。 */
function valueOf(e) {
  const t = e.trim();
  const m = /^(["'])([\s\S]*)\1$/.exec(t);
  if (m && !m[2].includes(m[1])) {
    return m[2].replace(/\$\{([^{}]*)\}/g, (z, x) => `\${${expr(x)}}`).replace(/"/g, "'");
  }
  return /^(true|false|-?\d+)$/.test(t) ? t : `\${${attr(expr(t))}}`;
}

/** 指示の終わり（閉じる記号の位置）。文字列とかっこの中の記号は除く。 */
function endOf(s, i, close) {
  let q = '';
  let d = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '\\') {
        i++;
      } else if (c === q) {
        q = '';
      }
    } else if (c === '"' || c === "'") {
      q = c;
    } else if (/[([{]/.test(c)) {
      d++;
    } else if (c === close && d <= 0) {
      return i;
    } else if (/[)\]}]/.test(c)) {
      d--;
    }
  }
  return -1;
}
/** マクロの引数。名前のない引数は、順番に "0" からの名前で返す。 */
function argsOf(s) {
  const o = {};
  let n = 0;
  let i = 0;
  while (i < s.length) {
    if (/\s|,/.test(s[i])) {
      i++;
      continue;
    }
    const k = /^([\w-]+)\s*=\s*(?!=)/.exec(s.slice(i));
    if (k) {
      i += k[0].length;
    }
    const from = i;
    let q = '';
    let d = 0;
    for (; i < s.length; i++) {
      const c = s[i];
      if (q) {
        q = c === q ? '' : q;
      } else if (/["']/.test(c)) {
        q = c;
      } else if (/[([{]/.test(c)) {
        d++;
      } else if (/[)\]}]/.test(c)) {
        d--;
      } else if (/\s|,/.test(c) && d <= 0) {
        break;
      }
    }
    if (i === from) {
      i++;
      continue;
    }
    o[k ? k[1] : n++] = s.slice(from, i);
  }
  return o;
}

/** Spring の FreeMarker 用のマクロ（spring.ftl）と、JSP のタグの対応。 */
const SPRING = {
  formInput: 'form:input',
  formPasswordInput: 'form:password',
  formHiddenInput: 'form:hidden',
  formTextarea: 'form:textarea',
  formSingleSelect: 'form:select',
  formMultiSelect: 'form:select',
  formCheckbox: 'form:checkbox',
  formCheckboxes: 'form:checkboxes',
  formRadioButtons: 'form:radiobuttons',
};
function springTag(name, a, form) {
  const g = (k, i) => a[k] ?? a[i];
  if (/^(message|messageText)$/.test(name)) {
    return `<spring:message code="${valueOf(g('code', 0) || '')}"/>`;
  }
  if (name === 'url') {
    return `<c:url value="${valueOf(g('relativeUrl', 0) || '')}"/>`;
  }
  const t = SPRING[name];
  if (!t) {
    return '';
  }
  const path = valueOf(g('path', 0) || '').replace(/^\w+\./, '');
  const list = /Select|Checkboxes|Radio/.test(name) ? g('options', 1) : '';
  form.add(t);
  return `<${t} path="${path}"${list ? ` items="${valueOf(list)}"` : ''}/>`;
}

/** JSP のタグに置き換える。ctx.decor は、共通のレイアウト（SiteMesh のデコレーター）か。 */
export function fromFtl(src, ctx = {}) {
  let s = src
    .replace(/<%--[\s\S]*?--%>/g, nl)
    .replace(/(<#--[\s\S]*?-->)|(\[#--[\s\S]*?--\])/g, nl)
    .replace(/<#noparse>[\s\S]*?<\/#noparse>|<#function\b[\s\S]*?<\/#function>/g, nl);
  const sq = /\[#(ftl|if|list|include|assign|macro)\b/.test(s);
  const out = [];
  const open = [];
  const form = new Set();
  const tick = (z, t) => out.push(t + nl(z));
  const re = sq ? /\[(\/?)([#@])([\w.]*)|\$\{/g : /<(\/?)([#@])([\w.]*)|\$\{/g;
  let p = 0;
  let m;
  while ((m = re.exec(s))) {
    out.push(s.slice(p, m.index));
    if (m[0] === '${') {
      const e = endOf(s, re.lastIndex, '}');
      if (e < 0) {
        p = m.index;
        break;
      }
      const x = expr(s.slice(re.lastIndex, e));
      const part = ctx.decor && /^(?:page\.)?(body|title|head)$/.exec(x);
      tick(s.slice(m.index, e + 1), part ? `<decorator:${part[1]}/>` : `\${${attr(x).replace(/[{}]/g, '')}}`);
      re.lastIndex = p = e + 1;
      continue;
    }
    const e = endOf(s, re.lastIndex, sq ? ']' : '>');
    if (e < 0) {
      p = m.index;
      break;
    }
    const z = s.slice(m.index, e + 1);
    const self = /\/$/.test(s.slice(re.lastIndex, e));
    const arg = s.slice(re.lastIndex, e).replace(/\/$/, '').trim();
    tick(z, m[2] === '#' ? directive(m[3], m[1], arg, open, s, e + 1) : macro(m[3], m[1], arg, self, open, form));
    re.lastIndex = p = e + 1;
  }
  out.push(s.slice(p));
  return out.join('');
}

/** <#…> の指示。 */
function directive(n, end, arg, open, s, at) {
  const top = open[open.length - 1];
  const test = (e) => ` test="\${${attr(expr(e.replace(/^\(([\s\S]*)\)$/, (z, x) => (/[()]/.test(x) ? z : x))))}}"`;
  if (end) {
    const i = open.map((o) => o.n).lastIndexOf(n);
    if (i < 0) {
      return '';
    }
    const l = open.splice(i);
    return l
      .reverse()
      .map((o) => o.end)
      .join('');
  }
  switch (n) {
    case 'if':
      if (chained(s, at)) {
        open.push({ n, alt: 1, end: '</c:when></c:choose>' });
        return `<c:choose><c:when${test(arg)}>`;
      }
      open.push({ n, end: '</c:if>' });
      return `<c:if${test(arg)}>`;
    case 'elseif':
      return top?.alt ? `</c:when><c:when${test(arg)}>` : '';
    case 'else':
      if (!top?.alt) {
        return '';
      }
      top.end = '</c:otherwise></c:choose>';
      return '</c:when><c:otherwise>';
    case 'switch':
      open.push({ n, on: arg, end: '</c:choose>' });
      return '<c:choose>';
    case 'case':
    case 'default': {
      if (top?.n !== 'switch') {
        return '';
      }
      const close = top.end.replace('</c:choose>', '');
      const t = n === 'case' ? 'c:when' : 'c:otherwise';
      top.end = `</${t}></c:choose>`;
      return `${close}<${t}${n === 'case' ? test(`${top.on} == ${arg}`) : ''}>`;
    }
    case 'list': {
      const m = /^([\s\S]+?)\s+as\s+(\w+)(?:\s*,\s*(\w+))?$/.exec(arg);
      open.push({ n, items: arg, end: m ? '</c:forEach>' : '' });
      return m ? `<c:forEach items="\${${attr(expr(m[1]))}}" var="${m[3] || m[2]}">` : '';
    }
    case 'items': {
      const l = open.findLast((o) => o.n === 'list');
      open.push({ n, end: '</c:forEach>' });
      return `<c:forEach items="\${${attr(expr(l?.items || ''))}}" var="${/^as\s+(\w+)/.exec(arg)?.[1] || 'item'}">`;
    }
    case 'foreach': {
      const m = /^(\w+)\s+in\s+([\s\S]+)$/.exec(arg);
      open.push({ n, end: '</c:forEach>' });
      return `<c:forEach items="\${${attr(expr(m?.[2] || ''))}}" var="${m?.[1] || 'item'}">`;
    }
    case 'include':
    case 'include_page': {
      const f = /^(["'])(.*?)\1/.exec(arg);
      return f && !/[${]/.test(f[2]) ? `<%@ include file="${f[2].replace(/^\*\//, '')}"%>` : '';
    }
    case 'import': {
      const f = /^(["'])(.*?)\1\s+as\s+(\w+)/.exec(arg);
      return f ? `<%@ taglib prefix="ftl.${f[3]}" file="${f[2]}"%>` : '';
    }
    case 'assign':
    case 'local':
    case 'global': {
      const m = /^(\w+)\s*=\s*(["'][^"'<>]*["'])$/.exec(arg);
      if (m) {
        return `<c:set var="${m[1]}" value="${valueOf(m[2])}"/>`;
      }
      if (/^\w+(\s+in\s+\w+)?$/.test(arg)) {
        open.push({ n, end: '</c:set>' });
        return `<c:set var="${/^\w+/.exec(arg)[0]}">`;
      }
      return '';
    }
    case 'macro': {
      const [, name, rest] = /^["']?(\w+)["']?\s*([\s\S]*)$/.exec(arg) || [];
      open.push({ n, end: '</ftl:macro>' });
      const l = Object.entries(argsOf((rest || '').replace(/^\(|\)$/g, '')));
      const names = l.map(([k, v]) => (/^\d+$/.test(k) ? v : k)).filter((k) => /^\w+$/.test(k));
      return `<ftl:macro name="${name || ''}" args="${names.join(' ')}">`;
    }
    case 'nested':
      return '<jsp:doBody/>';
    default:
      return '';
  }
}
/** この後に、同じ条件の <#elseif> または <#else> があるか。 */
function chained(s, at) {
  const re = /[<[](\/?)#(if|elseif|else|list|switch)\b/g;
  re.lastIndex = at;
  let d = 0;
  for (let m; (m = re.exec(s));) {
    if (m[1]) {
      if (d-- === 0) {
        return false;
      }
    } else if (m[2].startsWith('else')) {
      if (d === 0) {
        return true;
      }
    } else {
      d++;
    }
  }
  return false;
}

/** <@…> のマクロ・タグ。 */
function macro(n, end, arg, self, open, form) {
  const [p, t] = n.includes('.') ? n.split('.') : ['', n];
  if (end) {
    for (let i = open.length - 1; i >= 0; i--) {
      if (open[i].tag && (!n || open[i].tag === n)) {
        const [o] = open.splice(i, 1);
        return o.end;
      }
    }
    return '';
  }
  const a = argsOf(arg);
  if (/^spring/i.test(p)) {
    if (!self) {
      open.push({ tag: n, end: '' });
    }
    return springTag(t, a, form);
  }
  const tag = `${p || 'ftl'}:${t}`.replace(/^ftl:/, 'ftl:');
  const l = Object.entries(a).map(([k, v]) => ` ${/^\d+$/.test(k) ? `arg${k}` : k}="${valueOf(v)}"`);
  if (!self) {
    open.push({ tag: n, end: `</${tag}>` });
  }
  return `<${tag}${l.join('')}${self ? '/' : ''}>`;
}
