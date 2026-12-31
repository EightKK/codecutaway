// ソースコードの表示。
import { crud } from './detail.js';
import { h, num } from './dom.js';
import { kd, title } from './kinds.js';
import { G, S } from './model.js';
import { sel } from './navigate.js';

const KW = {
  java: /\b(abstract|assert|boolean|break|byte|case|catch|char|class|const|continue|default|do|double|else|enum|extends|final|finally|float|for|if|implements|import|instanceof|int|interface|long|native|new|null|package|permits|private|protected|public|record|return|sealed|short|static|super|switch|synchronized|this|throw|throws|transient|true|false|try|var|void|volatile|while|yield)\b/g,
  ts: /\b(abstract|as|async|await|break|case|catch|class|const|continue|default|delete|do|else|enum|export|extends|false|finally|for|from|function|if|implements|import|in|instanceof|interface|keyof|let|new|null|of|readonly|return|satisfies|static|super|switch|this|throw|true|try|type|typeof|undefined|var|void|while|yield)\b/g,
  sql: /\b(add|all|alter|and|as|asc|begin|bigint|boolean|by|cascade|case|check|column|comment|constraint|create|date|default|delete|desc|distinct|else|end|exists|false|foreign|from|function|group|having|if|in|index|inner|insert|integer|into|is|join|key|language|left|like|limit|materialized|not|null|numeric|on|or|order|outer|primary|references|replace|returns|right|select|set|table|text|then|timestamptz|trigger|true|union|unique|update|using|values|varchar|view|when|where|with)\b/gi,
};
/** Python。三重引用符の文字列は、複数の行にまたがる。 */
const PK =
  /\b(False|None|True|and|as|assert|async|await|break|case|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|match|nonlocal|not|or|pass|raise|return|self|try|while|with|yield)\b/g;
function hlPy(line, st) {
  const o = [];
  let i = 0;
  const push = (t, c) => {
    if (t) {
      o.push(c ? h('span', { cls: c }, t) : t);
    }
  };
  const code = (t) => {
    let a = 0;
    for (const m of t.matchAll(PK)) {
      push(t.slice(a, m.index));
      push(m[0], 's-k');
      a = m.index + m[0].length;
    }
    push(t.slice(a));
  };
  const re = /#.*$|[rbfuRBFU]{0,2}(?:"""|''')|[rbfuRBFU]{0,2}(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g;
  while (i < line.length) {
    if (st.q) {
      const e = line.indexOf(st.q, i);
      if (e < 0) {
        push(line.slice(i), 's-s');
        return o;
      }
      push(line.slice(i, e + 3), 's-s');
      i = e + 3;
      st.q = '';
      continue;
    }
    re.lastIndex = i;
    const m = re.exec(line);
    if (!m) {
      code(line.slice(i));
      break;
    }
    code(line.slice(i, m.index));
    push(m[0], m[0][0] === '#' ? 's-c' : 's-s');
    i = m.index + m[0].length;
    if (/("""|''')$/.test(m[0]) && m[0].length < 6) {
      st.q = m[0].slice(-3);
    }
  }
  return o;
}

function hl(line, lang, st) {
  if (lang === 'py') {
    return hlPy(line, st);
  }
  const o = [];
  let i = 0;
  const push = (t, c) => {
    if (t) {
      o.push(c ? h('span', { cls: c }, t) : t);
    }
  };
  const code = (t) => {
    let a = 0;
    const re = KW[lang];
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(t))) {
      push(t.slice(a, m.index));
      push(m[0], 's-k');
      a = m.index + m[0].length;
    }
    push(t.slice(a));
  };
  const re =
    lang === 'sql'
      ? /--.*$|\/\*|'(?:[^']|'')*'/g
      : /\/\/.*$|\/\*|<!--.*?-->|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
  while (i < line.length) {
    if (st.c) {
      const e = line.indexOf('*/', i);
      if (e < 0) {
        push(line.slice(i), 's-c');
        return o;
      }
      push(line.slice(i, e + 2), 's-c');
      i = e + 2;
      st.c = false;
      continue;
    }
    re.lastIndex = i;
    const m = re.exec(line);
    if (!m) {
      code(line.slice(i));
      break;
    }
    code(line.slice(i, m.index));
    if (m[0] === '/*') {
      st.c = true;
      i = m.index;
      const e = line.indexOf('*/', i + 2);
      if (e < 0) {
        push(line.slice(i), 's-c');
        return o;
      }
      push(line.slice(i, e + 2), 's-c');
      st.c = false;
      i = e + 2;
      continue;
    }
    push(m[0], /^(\/\/|--|<!--)/.test(m[0]) ? 's-c' : 's-s');
    i = m.index + m[0].length;
  }
  return o;
}

/** 要素のソース。直前のアノテーションの行を含む。 */
export function srcText(n) {
  const t = G.r.files[n.f];
  if (!t) {
    return '';
  }
  const l = t.split('\n');
  let a = n.l - 1;
  while (a > 0 && /^\s*@\w/.test(l[a - 1])) {
    a--;
  }
  const z = l.slice(a, n.e);
  const ind = Math.min(...z.filter((x) => x.trim()).map((x) => /^\s*/.exec(x)[0].length));
  return z.map((x) => x.slice(ind)).join('\n');
}

export function source(n, b) {
  const ls = G.r.files[n.f].split('\n');
  const lang = /\.java$/.test(n.f) ? 'java' : /\.py$/.test(n.f) ? 'py' : /\.sql$/.test(n.f) ? 'sql' : 'ts';
  let a = 1;
  let z = ls.length;
  if (z > 3000) {
    a = Math.max(1, Math.min(n.l, S.line || n.l) - 40);
    z = Math.min(z, Math.max(n.e, S.line) + 40);
  }
  const to = new Map();
  for (const x of G.byFile.get(n.f) || []) {
    for (const e of G.out.get(x.id)) {
      if (e.k === 'has' || e.k === 'emit' || e.k === 'col') {
        continue;
      }
      const t = G.N.get(e.t);
      if (t.x || x.k === 'api') {
        continue;
      }
      const ps = e.k === 'db' && e.ls ? e.ls : [[e.l, e.op || '']];
      for (const [l, op] of ps) {
        const m = to.get(l) || to.set(l, new Map()).get(l);
        m.set(t.id, crud(op || (m.get(t.id) ?? '')) || '');
      }
    }
  }
  if (z - a + 1 < ls.length) {
    b.append(h('p', { cls: 'sub' }, `ファイルの一部（${num(a)}〜${num(z)}行目）を表示しています。`));
  }
  const st = { c: false };
  const s = h('div', { cls: 'src' });
  if (lang === 'py') {
    const q =
      ls
        .slice(0, a - 1)
        .join('\n')
        .match(/"""|'''/g) || [];
    if (q.length % 2) {
      st.q = q[q.length - 1];
    }
  }
  const whole = n.l === 1 && n.e >= ls.length;
  for (let i = a; i <= z; i++) {
    const t = to.get(i);
    s.append(
      h(
        'div',
        { cls: 'ln' + (!whole && i >= n.l && i <= n.e ? ' in' : '') + (i === S.line ? ' cur' : ''), 'data-l': i },
        h('span', { cls: 'no' }, i),
        h('span', null, hl(ls[i - 1], lang, st)),
        t
          ? [...t].slice(0, 4).map(([id, op]) => {
              const q = G.N.get(id);
              return h(
                'button',
                {
                  cls: 'to',
                  style: `border-left:3px solid var(--k-${kd(q)[1]})`,
                  title: `${kd(q)[0]}　${q.n}`,
                  onclick: () => sel(id),
                },
                (op ? op + ' ' : '') + title(q),
              );
            })
          : null,
      ),
    );
  }
  b.append(s);
  requestAnimationFrame(() => {
    const e = s.querySelector(`[data-l="${S.line || n.l}"]`);
    if (e) {
      b.scrollTop = Math.max(0, e.offsetTop - b.offsetTop - 60);
    }
  });
}
