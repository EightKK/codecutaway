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
