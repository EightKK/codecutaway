// JSP のタグの、書き方の違いの吸収。接頭辞の違いと、ほかのタグ・属性値・スクリプトの中に書いたタグを扱う。

/** タグライブラリーの URI と、解析で使用する接頭辞。 */
const LIBS = [
  [/\/tags-(html|bean|logic|nested|tiles)(-el)?$/, null],
  [/\/struts-(html|bean|logic|nested|tiles)(-el)?\.tld$/, null],
  [/\/jstl\/core(_rt)?$|^jakarta\.tags\.core$|\/c\.tld$/, 'c'],
  [/\/jstl\/fmt(_rt)?$|^jakarta\.tags\.fmt$|\/fmt\.tld$/, 'fmt'],
  [/^\/?struts-tags$/, 's'],
  [/^\/?struts-dojo-tags$/, 'sx'],
  [/springframework\.org\/tags$/, 'spring'],
  [/springframework\.org\/tags\/form$/, 'form'],
  [/springframework\.org\/security\/tags$/, 'sec'],
  [/tiles\.apache\.org\/tags-tiles$/, 'tiles'],
  [/shiro\.apache\.org\/tags$/, 'shiro'],
  [/displaytag\.sf\.net/, 'display'],
];
/** 接頭辞を、解析で使用するものに統一する（html-el:text → html:text など）。 */
export function prefixes(src) {
  const map = new Map();
  const used = new Set();
  const at = (z, n) => new RegExp(`\\b${n}\\s*=\\s*["']([^"']*)`).exec(z)?.[1];
  for (const [z] of src.matchAll(/<%@\s*taglib\b[^%]*%>/g)) {
    const p = at(z, 'prefix');
    const u = at(z, 'uri');
    used.add(p);
    const hit = p && u && LIBS.map(([re, to]) => [re.exec(u), to]).find(([m]) => m);
    if (hit) {
      map.set(p, hit[1] || hit[0][1]);
    }
  }
  for (const [p, to] of map) {
    if (p === to || used.has(to)) {
      map.delete(p);
    }
  }
  if (!map.size) {
    return src;
  }
  const re = new RegExp(`(</?)(${[...map.keys()].map((p) => p.replace(/[^\w]/g, '\\$&')).join('|')}):`, 'g');
  return src.replace(re, (z, a, p) => `${a}${map.get(p)}:`);
}

/** 値を出力するタグ。 */
const VALUE = 'c:out|s:property|s:date|bean:write|nested:write|fmt:format\\w+|jsp:getProperty';
/** 文言を出力するタグ。 */
const MESSAGE = 's:text|[\\w-]+:message';
/** 条件と繰り返しのタグ。 */
const CONTROL =
  'c:(?:if|choose|when|otherwise|forEach|forTokens)|s:(?:if|elseif|else|iterator)|logic:\\w+|nested:(?:notEmpty|empty|equal|notEqual|present|notPresent|iterate)|sec:authorize|shiro:\\w+|spring:bind';
const ATTRS = `(?:"[^"]*"|'[^']*'|[^>"'])*?`;
const PRINT = new RegExp(`<(${VALUE}|${MESSAGE})\\b(${ATTRS})(?:/>|>(?:\\s*</\\1\\s*>)?)`, 'g');
/** 後の処理で URL にするタグと、その引数。 */
const KEEP = /^<\/?((c|s|spring|stripes|html|portlet):(url|rewrite|param|actionURL|renderURL|set)|html:link|s:a)\b/;
const OTHER = new RegExp(`<([\\w-]+:\\w+)\\b${ATTRS}(?:/>|>(?:[^<]*</\\1\\s*>)?)|</[\\w-]+:\\w+\\s*>`, 'g');
const CTRL = new RegExp(`</?(?:${CONTROL})\\b${ATTRS}>`, 'g');
const NESTED = new RegExp(`</?[a-zA-Z][\\w-]*:\\w+\\b${ATTRS}>`, 'y');
const HAS = new RegExp(`<(?:${VALUE}|${MESSAGE}|${CONTROL})\\b`);
const ANY = /<[a-zA-Z][\w-]*:\w/;
const URLS = /^(href|src|action|url|page|formaction|data-(url|href|action))$/i;
const nl = (z) => z.replace(/[^\n]/g, '');

/** 値を出力するタグを、{式} にする。文言は、属性値の中では #{キー} にする。 */
const printed = (s, msg) =>
  s.replace(PRINT, (z, t, a) => {
    const v = /\b(?:value|property|name|key|code)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    const m = Object.fromEntries(
      [...a.matchAll(v)].map((q) => [/^\w+/.exec(q[0])[0], (q[1] ?? q[2]).replace(/["'<>{}#$%]/g, '')]),
    );
    if (new RegExp(`^(?:${MESSAGE})$`).test(t)) {
      return `${msg}{${m.key ?? m.code ?? m.name ?? 'x'}}${nl(z)}`;
    }
    const e = m.value ?? ([m.name, m.property].filter(Boolean).join('.') || 'x');
    // ${…} の形にして、c:set・s:url で設定した変数の場合は、その値に置き換わるようにする
    return `\${${e}}${nl(z)}`;
  });

/** 条件で値が変わる属性。alt は、複数の値を登録して、その名前を返す処理。 */
function branches(v, name, alt) {
  const pick = (l, z) => {
    l = l.map((x) => x.replace(CTRL, '').trim());
    if (URLS.test(name)) {
      const f = [...new Set(l.filter(Boolean))];
      return (f.length > 1 ? alt(f) : f[0] || '') + nl(z);
    }
    return (/^(class|style)$/i.test(name) ? l.join(' ') : l.find(Boolean) || '') + nl(z);
  };
  const bodies = (z, re) => [...z.matchAll(re)].map((m) => m[2]);
  return v
    .replace(/<c:choose\b[^>]*>[\s\S]*?<\/c:choose\s*>/g, (z) =>
      pick(bodies(z, new RegExp(`<c:(when|otherwise)\\b${ATTRS}>([\\s\\S]*?)</c:\\1\\s*>`, 'g')), z),
    )
    .replace(
      new RegExp(
        `<s:if\\b${ATTRS}>[\\s\\S]*?</s:if\\s*>(?:\\s*<s:(elseif|else)\\b${ATTRS}>[\\s\\S]*?</s:\\1\\s*>)+`,
        'g',
      ),
      (z) => pick(bodies(z, new RegExp(`<s:(if|elseif|else)\\b${ATTRS}>([\\s\\S]*?)</s:\\1\\s*>`, 'g')), z),
    )
    .replace(CTRL, (z) => (/^(class|style)$/i.test(name) ? ' ' : '') + nl(z));
}

/** 出力する内容が分からないタグは、値の決まらない文字列にする。 */
const others = (v) =>
  v.replace(OTHER, (z, n) => {
    if (KEEP.test(z)) {
      return z;
    }
    const u = /:\w*url$/i.test(n || '') && /\b(?:value|href|path)\s*=\s*["']([^"']+)/.exec(z)?.[1];
    return (u || (n ? `{${n.replace(/\W/g, '_')}}` : '')) + nl(z);
  });

/** タグの終わり（> の次の位置）と、中に書かれたタグの有無を求める。対応が取れない場合は null。 */
function tagEnd(s, from, i) {
  let q = '';
  let nested = false;
  const max = Math.min(s.length, i + 20000);
  for (; i < max; i++) {
    const c = s[i];
    if (c === '<') {
      NESTED.lastIndex = i;
      const m = NESTED.exec(s);
      if (m) {
        nested = true;
        i += m[0].length - 1;
        continue;
      }
      if (!q) {
        return null;
      }
    } else if (q) {
      if (c === q) {
        q = '';
      }
    } else if (c === '"' || c === "'") {
      q = c;
    } else if (c === '>') {
      return { end: i + 1, nested };
    }
  }
  return null;
}

/** 1つのタグの中に書かれたタグを、値・文字列に置き換える。 */
function inner(z, alt) {
  let out = '';
  let i = 0;
  let bare = 0;
  const plain = (to) => {
    // 属性の指定自体を条件で変える書き方（<c:if …>checked</c:if>）
    out += printed(z.slice(bare, to), '').replace(CTRL, (y) => ' ' + nl(y));
  };
  while (i < z.length) {
    if (z[i] === '<' && i) {
      NESTED.lastIndex = i;
      const m = NESTED.exec(z);
      if (m) {
        i += m[0].length;
        continue;
      }
    }
    if (z[i] !== '"' && z[i] !== "'") {
      i++;
      continue;
    }
    const q = z[i];
    let e = i + 1;
    while (e < z.length && z[e] !== q) {
      NESTED.lastIndex = e;
      const m = z[e] === '<' ? NESTED.exec(z) : null;
      e += m ? m[0].length : 1;
    }
    plain(i);
    const v = z.slice(i + 1, e);
    const name = /([\w:.-]+)\s*=\s*$/.exec(z.slice(0, i))?.[1] || '';
    out += q + (ANY.test(v) ? others(branches(printed(v, '#'), name, alt)) : v) + (z[e] || '');
    i = e + 1;
    bare = i;
  }
  plain(z.length);
  return out;
}

/** ほかのタグの中とスクリプトの中に書いたタグを、値・文字列に置き換える。alt は、複数の値を登録する処理。 */
export function flatten(s, alt) {
  if (!ANY.test(s)) {
    return s;
  }
  let out = '';
  let p = 0;
  const re = /<([a-zA-Z][\w:.-]*)(?=[\s/>])/g;
  let m;
  while ((m = re.exec(s))) {
    const t = tagEnd(s, m.index, re.lastIndex);
    if (!t) {
      continue;
    }
    if (t.nested) {
      out += s.slice(p, m.index) + inner(s.slice(m.index, t.end), alt);
      p = t.end;
    }
    re.lastIndex = t.end;
    if (/^script$/i.test(m[1]) && s[t.end - 2] !== '/') {
      const e = s.slice(t.end).search(/<\/script/i);
      const to = e < 0 ? s.length : t.end + e;
      const c = s.slice(t.end, to);
      if (HAS.test(c)) {
        out += s.slice(p, t.end) + printed(c, '').replace(CTRL, nl);
        p = to;
      }
      re.lastIndex = to;
    }
  }
  return out + s.slice(p);
}
