// 行番号付きの小さな XML の解析。壊れた文書も、読める範囲で木にする。
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unent = (s) =>
  s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (z, h, d, n) =>
    h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : (ENT[n] ?? z),
  );

export function parseXml(text) {
  const root = { n: '#', a: {}, c: [], l: 1 };
  const st = [root];
  const nl = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
    nl.push(i + 1);
  }
  const line = (p) => {
    let a = 0;
    let b = nl.length - 1;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (nl[m] <= p) {
        a = m;
      } else {
        b = m - 1;
      }
    }
    return a + 1;
  };
  const re =
    /<!--([\s\S]*?)-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^>[]|\[[\s\S]*?\])*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.@-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>/g;
  let p = 0;
  let m;
  const txt = (s, at) => {
    if (s) {
      st[st.length - 1].c.push({ t: s, l: line(at) });
    }
  };
  while ((m = re.exec(text))) {
    if (m.index > p) {
      txt(unent(text.slice(p, m.index)), p);
    }
    p = re.lastIndex;
    if (m[2] !== undefined) {
      txt(m[2], m.index);
    } else if (m[3]) {
      for (let i = st.length - 1; i > 0; i--) {
        if (st[i].n === m[3]) {
          for (let k = st.length - 1; k >= i; k--) {
            st[k].e = line(m.index);
          }
          st.length = i;
          break;
        }
      }
    } else if (m[4]) {
      const x = { n: m[4], a: {}, c: [], l: line(m.index), e: line(m.index) };
      for (const q of (m[5] || '').matchAll(/([\w:.@-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) {
        x.a[q[1]] = unent(q[2] ?? q[3] ?? '');
      }
      st[st.length - 1].c.push(x);
      if (!m[6]) {
        st.push(x);
      }
    }
  }
  if (p < text.length) {
    txt(text.slice(p), p);
  }
  return root;
}

/** 名前空間の接頭辞を除いた名前。 */
export const ln = (x) => (x.n || '').replace(/^.*:/, '');

export const kids = (x, n) => x.c.filter((c) => c.n && (!n || ln(c) === n));

export function* walk(x) {
  for (const c of x.c || []) {
    if (c.n) {
      yield c;
      yield* walk(c);
    }
  }
}

export const text = (x) => x.c.map((c) => (c.t !== undefined ? c.t : text(c))).join('');
