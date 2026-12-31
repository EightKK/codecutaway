// JSP・JSF のタグライブラリーのタグと、HTML の要素の対応。

/** 独自のタグに対応する、HTML の要素の名前と種類。 */
const TAGS = [
  [/^(form|sf|html|s|stripes|h):form$/, 'form'],
  [/:(textarea|inputtextarea|editor|texteditor)$/, 'textarea'],
  [
    /:(select|combobox|doubleselect|updownselect|optiontransferselect|inputtransferselect|autocompleter|select(one|many)(menu|listbox)|selectcheckboxmenu)$/,
    'select',
  ],
  [/:(option|selectitem)$/, 'option'],
  [
    /:(checkbox|checkboxes|checkboxlist|multibox|select(booleancheckbox|manycheckbox)|toggleswitch)$/,
    'input',
    'checkbox',
  ],
  [/:(radio|radiobutton|radiobuttons|selectoneradio|selectonebutton)$/, 'input', 'radio'],
  [/:(submit|image)$/, 'input', 'submit'],
  [/:(reset)$/, 'input', 'reset'],
  [/:(button|commandbutton)$/, 'button'],
  [/:(password|inputsecret)$/, 'input', 'password'],
  [/:(file|inputfile|fileupload)$/, 'input', 'file'],
  [/:(hidden|inputhidden)$/, 'input', 'hidden'],
  [/:(datetimepicker|timepicker|datepicker|calendar|datefield)$/, 'input', 'date'],
  [/:(textfield|input|text|inputtext|inputnumber|inputmask|autocomplete|spinner)$/, 'input', 'text'],
  [/:(label|outputlabel)$/, 'label'],
  [/^(s:a|sx:a|html:link|stripes:link|link:to|[hp]:(link|outputlink|commandlink))$/, 'a'],
  [/^(html:html|sx:div|[hp]:panelgroup|p:(outputpanel|toolbar|toolbargroup))$/, 'div'],
  [/^(html:img|[hp]:graphicimage)$/, 'img'],
  [/^h:body$/, 'body'],
];
/** 用途が分かっているタグライブラリーの接頭辞。これ以外は、タグの名前から種類を推定する。 */
const KNOWN =
  /^(c|fmt|fn|x|sql|jsp|tiles|bean|logic|nested|s|sx|html|form|sf|spring|stripes|display|decorator|page|sitemesh|sec|security|shiro|h|f|ui|cc|p|th|layout|portlet|v|xsl|o|svg):/;
const GUESS = [
  [/(textarea|memo)/, 'textarea'],
  [/(hidden)/, 'input', 'hidden'],
  [/(password)/, 'input', 'password'],
  [/(check(box)?)/, 'input', 'checkbox'],
  [/(radio)/, 'input', 'radio'],
  [/(select|combo|pulldown|dropdown|listbox|codelist)/, 'select'],
  [/(date|calendar)/, 'input', 'date'],
  [/(file)/, 'input', 'file'],
  [/(button|submit|btn)/, 'button'],
  [/(input|field|textbox|text|number|amount)/, 'input', 'text'],
  [/(link|anchor)/, 'a'],
  [/(label)/, 'label'],
];
/** 文言を出力するタグ。JSF のエラーの表示（h:message など）は除く。 */
export const MESSAGE = /^(s:text|(?![hp]:)[\w-]+:message)$/i;
/** タグに対応する HTML の要素。[要素の名前, 種類, 推定か] を返す。 */
export function tagOf(n) {
  const t = TAGS.find(([re]) => re.test(n));
  if (t) {
    return [t[1], t[2] || ''];
  }
  if (KNOWN.test(n) || !n.includes(':')) {
    return null;
  }
  const g = GUESS.find(([re]) => re.test(n.slice(n.indexOf(':') + 1)));
  return g ? [g[1], g[2] || '', true] : null;
}
/** 名前から入力欄と推定するタグの、項目を表す属性。 */
export function guessField(n, a) {
  const t = tagOf(n);
  if (!t?.[2] || !/^(input|select|textarea)$/.test(t[0])) {
    return null;
  }
  const nm = a.name || a.property || a.path || a.field || a.id;
  return nm ? { n: nm, ty: t[1] || t[0] } : null;
}

/** JSF の入力欄の、項目の名前と種類。 */
export function jsfField(n, a) {
  const t =
    /^[hp]:(input|select|calendar|datepicker|password|autocomplete|spinner|texteditor|toggleswitch|fileupload)/.test(n)
      ? tagOf(n)
      : null;
  if (!t || /^(submit|reset)$/.test(t[1])) {
    return null;
  }
  const v = /([\w$]+)\s*\]?\s*\}\s*$/.exec(a.value || '');
  const nm = a.id || v?.[1];
  return nm ? { n: nm, ty: t[1] || t[0] } : null;
}

/** spring:bind で対応付けた項目の名前。フォームのオブジェクトの名前は除く。 */
export function bound(x) {
  const at = (y) => (y.a.path || '').replace(/^\{[^}]*\}\.?/, '');
  const l = [at(x)];
  let form = false;
  for (let u = x.up; u; u = u.up) {
    form ||= /^(form|sf):form$/i.test(u.n);
    if (/^spring:nestedpath$/i.test(u.n)) {
      l.unshift(at(u));
    }
  }
  const p = l.join('.').split('.').filter(Boolean);
  return form || p.length < 2 ? p : p.slice(1);
}

/** 固定の選択肢（Struts 2 の #{'1':'保留','2':'解除'}、{'A','B'}）。 */
export function fixedList(v) {
  const m = /^\s*(?:%\{)?\s*(#?)\{([\s\S]*?)\}\s*\}?\s*$/.exec(v || '');
  if (!m || !/['"]|^\s*\d/.test(m[2])) {
    return null;
  }
  const un = (s) => s.trim().replace(/^['"]|['"]$/g, '');
  const l = m[2].match(/(?:'[^']*'|"[^"]*"|[^,'"])+/g) || [];
  return l.map((x) => {
    const p = /^\s*('[^']*'|"[^"]*"|[^:'"]+)\s*:\s*([\s\S]+)$/.exec(x);
    return p ? { v: un(p[1]), t: un(p[2]) } : { v: un(x), t: un(x) };
  });
}

// ---------- タグファイルの入力欄

/** タグに対応する、タグファイル（WEB-INF/tags の .tag）の画面。 */
export function tagPage(cx, q, n) {
  const [prefix, name] = (n || '').split(':');
  const dir = name && q.h.tags?.dirs.get(prefix);
  const p = dir && ['.tag', '.tagx'].map((x) => cx.findPage(`${dir}/${name}${x}`, q.f.path)).find(Boolean);
  return (p && cx.P.get(p)) || null;
}
/** タグの属性から求めた、入力欄の項目名。 */
export const tagLabel = (get) =>
  ['label', 'title', 'caption', 'labelText', 'text', 'name', 'path', 'property', 'id']
    .map(get)
    .find((v) => typeof v === 'string' && v && !/[{}]/.test(v)) || '';
/** タグファイルの入力欄を、タグを使用している箇所の項目とする。tag は、タグファイルの画面。 */
export const tagField = (tag, z, lb) =>
  !z.lb || /[{}]/.test(z.lb) || tag.h.tags.attrs.includes(z.lb) ? { ...z, lb } : z;
/** タグファイルを使用する箇所の、送信する項目。項目の名前は、タグの属性の値にする。 */
export function tagFields(cx, q, x, d = 0) {
  const tag = d < 4 ? tagPage(cx, q, x.n) : null;
  if (!tag) {
    return [];
  }
  const set = (v) => v?.replace(/\{\s*(\w+)\s*\}/g, (z, k) => x.a[k] ?? (tag.h.tags.attrs.includes(k) ? '' : z));
  const lb = tagLabel((k) => x.a[k]);
  const at = { f: q.f.path, l: x.l };
  const own = tag.fields.map((z) => ({ ...tagField(tag, z, lb), n: set(z.n), v: set(z.v), ...at }));
  const inner = tag.els.flatMap((y) =>
    y.n?.includes(':')
      ? tagFields(cx, tag, { ...y, a: Object.fromEntries(Object.entries(y.a).map(([k, v]) => [k, set(v)])) }, d + 1)
      : [],
  );
  return [...own, ...inner.map((z) => ({ ...z, ...at }))];
}
