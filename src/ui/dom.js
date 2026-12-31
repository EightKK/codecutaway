// HTML の要素の作成と、共通の小さな処理。

export const PRISTINE = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
export const $ = (id) => document.getElementById(id);
export const h = (tag, props, ...kids) => {
  const e =
    tag === 'svg' || SVG.has(tag)
      ? document.createElementNS('http://www.w3.org/2000/svg', tag)
      : document.createElement(tag);
  for (const k in props || {}) {
    const v = props[k];
    if (v == null || v === false) {
      continue;
    }
    if (k.startsWith('on')) {
      e.addEventListener(k.slice(2), v);
    } else if (k === 'style') {
      e.style.cssText = v;
    } else if (k === 'value') {
      e.value = v;
    } else if (k === 'checked') {
      e.checked = v;
    } else {
      e.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v);
    }
  }
  if (props?.placeholder) {
    e.style.setProperty('--pl', phw(props.placeholder));
  }
  add(e, kids);
  if (tag === 'td' && e.classList.contains('m')) {
    e.style.setProperty('--mw', wordLength(e.textContent));
  }
  return e;
};
/** 途中で改行しない文字数。長い単語は、複数の行に分けて表示できるようにする。 */
const WORD_MAX = 16;
const wordLength = (t) => Math.min(WORD_MAX, Math.max(0, ...t.split(/\s+/).map((x) => x.length)));
/** 入力欄の案内文が見切れない幅。 */
const phw = (t) => [...t].reduce((a, c) => a + (c < '\u0100' ? 0.7 : 1), 0).toFixed(1) + 'em';
const SVG = new Set(['path', 'g', 'text', 'defs', 'marker', 'rect']);
export const add = (e, kids) => {
  for (const c of kids) {
    if (c == null || c === false) {
      continue;
    }
    if (Array.isArray(c)) {
      add(e, c);
    } else {
      e.append(c instanceof Node ? c : String(c));
    }
  }
};
/**
 * 左側の一覧を作り直した後に、スクロールの位置を戻す。位置は q.ly に保存する。
 * 選択中の行（.on）が表示範囲の外にある場合だけ、行が見える位置までスクロールする。
 */
export function keepScroll(ls, q) {
  ls.scrollTop = q.ly || 0;
  const on = ls.querySelector('.on');
  if (on) {
    const a = ls.getBoundingClientRect();
    const b = on.getBoundingClientRect();
    if (b.bottom <= a.top || b.top >= a.bottom) {
      ls.scrollTop += (b.top + b.bottom - a.top - a.bottom) / 2;
    } else {
      ls.scrollTop += Math.min(0, b.top - a.top) + Math.max(0, b.bottom - a.bottom);
    }
  }
  q.ly = ls.scrollTop;
  ls.addEventListener('scroll', () => {
    q.ly = ls.scrollTop;
  });
}
export const num = (n) => n.toLocaleString('ja-JP');
export const app = $('app');

// ---------- 埋め込みデータ ----------
export const b64 = (s) => {
  const b = atob(s);
  const u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) {
    u[i] = b.charCodeAt(i);
  }
  return u;
};
export const gunzip = async (u) =>
  new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
export const asset = (id) => gunzip(b64($(id).textContent));
