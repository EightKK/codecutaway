// 解析したソースのスタイルの、再現した画面への適用。

/** 括弧の対応を考慮して、sep（, または空白など）で分割する位置を求める。 */
function splitTop(s, sep) {
  const o = [];
  let d = 0;
  let q = '';
  let p = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      q = c === q ? '' : q;
    } else if (c === '"' || c === "'") {
      q = c;
    } else if (c === '(' || c === '[') {
      d++;
    } else if (c === ')' || c === ']') {
      d--;
    } else if (!d && sep.includes(c)) {
      o.push(s.slice(p, i));
      p = i + 1;
    }
  }
  o.push(s.slice(p));
  return o;
}

const MARK = /:deep\(|::v-deep\(|:slotted\(|:global\(/;
/** :deep() などの Vue だけの書き方は、ブラウザーが読み取れるように、目印のクラスに置き換える。 */
export function vueSelectors(css) {
  let s = css.replace(/(::v-deep|>>>|\/deep\/)(?!\()/g, ' .__deep ');
  for (let m = MARK.exec(s); m; m = MARK.exec(s)) {
    const a = m.index + m[0].length;
    let d = 1;
    let i = a;
    for (; i < s.length && d; i++) {
      d += s[i] === '(' ? 1 : s[i] === ')' ? -1 : 0;
    }
    const kind = m[0].includes('deep') ? '.__deep' : m[0].includes('slotted') ? '.__slotted' : '.__global';
    s = `${s.slice(0, m.index)} ${kind} ${s.slice(a, i - 1)}${s.slice(i)}`;
  }
  return s;
}

/** scoped のスタイルの対象を、部品の要素に限定する。attr は部品の番号を表す属性。 */
export function scopeSelector(sel, attr) {
  return splitTop(sel, ',')
    .map((s) => {
      s = s.trim();
      const g = /^(.*?)\s*\.__(global|slotted)\s+(.*)$/.exec(s);
      if (g) {
        return `${g[1]} ${g[3]}`.trim();
      }
      const d = s.indexOf('.__deep');
      const head = (d < 0 ? s : s.slice(0, d)).trim();
      const tail = d < 0 ? '' : ' ' + s.slice(d + 7).trim();
      if (!head) {
        return `[${attr}]${tail}`;
      }
      const last = splitTop(head, ' >+~').at(-1);
      const at = head.length - last.length;
      const p = splitTop(last, ':')[0].length;
      return `${head.slice(0, at + p)}[${attr}]${head.slice(at + p)}${tail}`;
    })
    .join(', ');
}

/** スタイルを追加する。scope を指定した場合は、部品の要素だけを対象にする。 */
export function addStyle(doc, css, scope) {
  const e = doc.createElement('style');
  e.textContent = scope ? vueSelectors(css) : css;
  doc.head.append(e);
  if (!scope || !e.sheet) {
    return;
  }
  const walk = (rules) => {
    for (const r of rules) {
      if (r.selectorText) {
        try {
          r.selectorText = scopeSelector(r.selectorText, scope);
        } catch {
          /* 変更できない書き方は、元のまま使用する */
        }
      } else if (r.cssRules && !/^@(-\w+-)?keyframes/.test(r.cssText)) {
        walk(r.cssRules);
      }
    }
  };
  walk(e.sheet.cssRules);
}

const SIDE = {
  t: ['top'],
  b: ['bottom'],
  s: ['left'],
  l: ['left'],
  e: ['right'],
  r: ['right'],
  x: ['left', 'right'],
  y: ['top', 'bottom'],
  a: [''],
  '': [''],
};
const JUSTIFY = {
  start: 'flex-start',
  end: 'flex-end',
  center: 'center',
  'space-between': 'space-between',
  between: 'space-between',
  'space-around': 'space-around',
  'space-evenly': 'space-evenly',
  baseline: 'baseline',
  stretch: 'stretch',
};
const TEXT = {
  h1: 96,
  h2: 60,
  h3: 48,
  h4: 34,
  h5: 24,
  h6: 20,
  'subtitle-1': 16,
  'subtitle-2': 14,
  'body-1': 16,
  'body-2': 14,
  button: 14,
  caption: 12,
  overline: 12,
  xs: 12,
  sm: 14,
  base: 16,
  lg: 18,
  xl: 20,
  '2xl': 24,
  '3xl': 30,
  'headline-large': 32,
  'headline-medium': 28,
  'headline-small': 24,
  'title-large': 22,
  'title-medium': 16,
  'title-small': 14,
  'body-large': 16,
  'body-medium': 14,
  'body-small': 12,
  'label-large': 14,
  'label-medium': 12,
  'label-small': 11,
};
/** 余白や文字の大きさを表す共通のクラス（pa-2、text-caption など）の内容。該当しない場合は空文字。 */
export function utility(c, colors) {
  let m = /^(m|p)([tbselrxya]?)-(auto|n?\d{1,2})$/.exec(c);
  if (m) {
    const v = m[3] === 'auto' ? 'auto' : `${parseInt(m[3].replace('n', '-'), 10) * 4}px`;
    const k = m[1] === 'm' ? 'margin' : 'padding';
    return SIDE[m[2]].map((s) => `${k}${s && '-' + s}:${v}`).join(';');
  }
  m = /^(?:ga|gap)-(\d{1,2})$/.exec(c);
  if (m) {
    return `gap:${m[1] * 4}px`;
  }
  m = /^d-(none|flex|inline|block|inline-flex|inline-block|grid)$/.exec(c);
  if (m || /^(flex|grid|hidden|block|inline-flex|inline-block)$/.test(c)) {
    return `display:${m ? m[1] : c === 'hidden' ? 'none' : c}`;
  }
  if (/^text-(white|black)$/.test(c)) {
    return `color:${c.slice(5)}`;
  }
  m = /^flex-(column|row|col|wrap|nowrap|row-reverse|column-reverse)$/.exec(c);
  if (m) {
    return /wrap/.test(m[1]) ? `flex-wrap:${m[1]}` : `flex-direction:${m[1] === 'col' ? 'column' : m[1]}`;
  }
  if (/^flex-(1-1|1|grow-1|fill|1-1-100)$/.test(c)) {
    return 'flex:1 1 auto';
  }
  m = /^flex-(grow|shrink)-(0|1)$/.exec(c);
  if (m) {
    return `flex-${m[1]}:${m[2]}`;
  }
  m = /^(justify|align|items|align-self)-(.+)$/.exec(c);
  if (m && JUSTIFY[m[2]]) {
    return `${{ justify: 'justify-content', align: 'align-items', items: 'align-items' }[m[1]] || 'align-self'}:${JUSTIFY[m[2]]}`;
  }
  m = /^text-(left|right|center|start|end)$/.exec(c);
  if (m) {
    return `text-align:${m[1]}`;
  }
  m = /^(?:text-)?(.+)$/.exec(c);
  if (/^text-/.test(c) && TEXT[m[1]]) {
    return `font-size:${TEXT[m[1]]}px${m[1] === 'overline' ? ';text-transform:uppercase' : ''}`;
  }
  if (/^text-(no-wrap|nowrap)$/.test(c)) {
    return 'white-space:nowrap';
  }
  if (c === 'text-truncate' || c === 'truncate') {
    return 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
  }
  if (/^text-(medium-emphasis|disabled|secondary-emphasis)$/.test(c)) {
    return 'opacity:.6';
  }
  m = /^(text|bg)-(.+)$/.exec(c);
  if (m && colors.has(m[2])) {
    return m[1] === 'text'
      ? `color:rgb(var(--v-theme-${m[2]}))`
      : `background:rgb(var(--v-theme-${m[2]}));color:rgb(var(--v-theme-on-${m[2]},var(--v-theme-on-surface)))`;
  }
  m = /^font-(?:weight-)?(bold|medium|regular|normal|light|semibold)$/.exec(c);
  if (m) {
    return `font-weight:${{ bold: 700, medium: 500, regular: 400, normal: 400, light: 300, semibold: 600 }[m[1]]}`;
  }
  m = /^(w|h)-(\d+|full|auto|screen)$/.exec(c);
  if (m) {
    const v = { full: '100%', auto: 'auto', screen: m[1] === 'w' ? '100vw' : '100vh' }[m[2]];
    return `${m[1] === 'w' ? 'width' : 'height'}:${v || (m[2] % 25 ? m[2] * 4 + 'px' : m[2] + '%')}`;
  }
  m = /^rounded(?:-(\w+))?$/.exec(c);
  if (m) {
    const v = { 0: 0, sm: 2, lg: 8, xl: 24, pill: 9999, full: 9999, circle: 9999 }[m[1] ?? ''] ?? 4;
    return `border-radius:${v}px`;
  }
  m = /^(position|overflow|float)-(\w+)$/.exec(c);
  return m ? `${m[1]}:${m[2]}` : c === 'border' ? 'border:1px solid rgb(var(--v-theme-on-surface) / 14%)' : '';
}

const WIDTHS = { sm: 600, md: 960, lg: 1280, xl: 1920 };
/** 画面の幅によって表示を切り替えるクラス（d-md-flex など）の、最小の幅と内容。 */
export function responsive(c) {
  const m = /^d-(sm|md|lg|xl)-(none|flex|inline|block|inline-flex|inline-block|grid)$/.exec(c);
  return m ? { min: WIDTHS[m[1]], css: `display:${m[2]}` } : null;
}

const LIGHT = {
  background: '#ffffff',
  surface: '#ffffff',
  'surface-variant': '#e7e9ec',
  primary: '#1867c0',
  secondary: '#48a9a6',
  error: '#b00020',
  info: '#2196f3',
  success: '#4caf50',
  warning: '#fb8c00',
};
const rgb = (c) => {
  const m = /^#([\da-f]{6}|[\da-f]{3})$/i.exec(String(c).trim());
  if (!m) {
    return null;
  }
  const x = m[1].length === 3 ? [...m[1]].map((z) => z + z).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16));
};
/** テーマの色。文字の色の指定がない場合は、背景の明るさから決める。{ css, names } を返す。 */
export function themeOf(ui) {
  const all = { ...LIGHT, ...(ui?.colors || {}) };
  const l = Object.entries(all)
    .map(([k, v]) => [k, rgb(v)])
    .filter(([, v]) => v);
  const names = new Map(l);
  for (const [k, v] of l) {
    if (!k.startsWith('on-') && !names.has('on-' + k)) {
      names.set('on-' + k, (v[0] * 299 + v[1] * 587 + v[2] * 114) / 1000 > 150 ? [31, 38, 46] : [255, 255, 255]);
    }
  }
  return {
    css: `:root{${[...names].map(([k, v]) => `--v-theme-${k}:${v.join(' ')}`).join(';')}}`,
    names,
  };
}
