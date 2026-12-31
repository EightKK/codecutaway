// 左右のペインと、列の幅の変更。
import { add, h } from './dom.js';
import { S } from './model.js';

// ---------- ペインの幅 ----------
const PW = 'codecutaway:pane';
try {
  for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(PW) || '{}'))) {
    if (/^([lr]w|cw[123]_)\w*$/.test(k) && v > 0) {
      S[k] = +v;
    }
  }
} catch {
  /* 保存できない環境 */
}

const keepW = () => {
  try {
    localStorage.setItem(
      PW,
      JSON.stringify(Object.fromEntries(Object.entries(S).filter(([k, v]) => /^([lr]w|cw[123]_)\w*$/.test(k) && v))),
    );
  } catch {
    /* 保存できない環境 */
  }
};
/** 表の左側に固定した列（1〜3列目）の幅を、見出しの右端で変更できるようにする。wrap は表の外枠、key は幅を保持する名前。 */
export function colGrips(wrap, key) {
  const ths = [
    wrap.querySelector('thead th'),
    wrap.querySelector('thead th.c2'),
    wrap.querySelector('thead th.c3'),
  ].filter(Boolean);
  const nm = (i) => `cw${i + 1}_${key}`;
  const put = (i, w) => {
    wrap.classList.toggle('w' + (i + 1), !!w);
    if (w) {
      wrap.style.setProperty(`--w${i + 1}`, w + 'px');
    } else {
      wrap.style.removeProperty(`--w${i + 1}`);
    }
  };
  const left = () => {
    let x = 0;
    ths.forEach((th, i) => {
      if (i) {
        wrap.style.setProperty('--c' + i, x + 'px');
      }
      x += th.offsetWidth;
    });
  };
  const lim = (i, w) =>
    Math.round(
      Math.max(
        100,
        Math.min(w, wrap.clientWidth - ths.reduce((a, t, j) => a + (j === i ? 0 : t.offsetWidth), 0) - 120),
      ),
    );
  ths.forEach((th, i) => {
    const to = (w) => {
      S[nm(i)] = lim(i, w);
      put(i, S[nm(i)]);
      left();
      g.setAttribute('aria-valuenow', th.offsetWidth);
      keepW();
    };
    const g = h('div', {
      cls: 'cgp',
      role: 'separator',
      tabindex: 0,
      'aria-orientation': 'vertical',
      'aria-valuenow': 0,
      'aria-label': `${i + 1} 列目の幅`,
      title: 'ドラッグで幅を変更、ダブルクリックで内容に合わせる',
      onpointerdown: (e) => {
        if (e.button) {
          return;
        }
        e.preventDefault();
        const x = e.clientX;
        const w = th.offsetWidth;
        const b = wrap.getBoundingClientRect();
        const ln = h('div', { cls: 'cgl', style: `left:${x}px;top:${b.top}px;height:${wrap.clientHeight}px` });
        let v = w;
        g.setPointerCapture(e.pointerId);
        g.classList.add('on');
        const mv = (m) => {
          v = lim(i, w + m.clientX - x);
          if (!ln.isConnected) {
            document.body.append(ln);
          }
          ln.style.left = x + v - w + 'px';
        };
        const up = (m) => {
          g.classList.remove('on');
          ln.remove();
          g.removeEventListener('pointermove', mv);
          g.removeEventListener('pointerup', up);
          g.removeEventListener('pointercancel', up);
          if (m.type === 'pointerup' && v !== w) {
            to(v);
          }
        };
        g.addEventListener('pointermove', mv);
        g.addEventListener('pointerup', up);
        g.addEventListener('pointercancel', up);
      },
      ondblclick: () => {
        put(i, 0);
        const l = [...wrap.querySelectorAll(i ? `tbody th.c${i + 1}` : 'tbody tr>th:first-child')];
        to(
          Math.max(
            th.offsetWidth,
            ...l.map((x) => Math.max(x.scrollWidth, ...[...x.children].map((y) => y.scrollWidth + 20)) + 12),
          ),
        );
      },
      onkeydown: (e) => {
        const d = { ArrowLeft: -20, ArrowRight: 20 }[e.key];
        if (!d) {
          return;
        }
        e.preventDefault();
        to(th.offsetWidth + d);
      },
    });
    th.append(g);
    put(i, S[nm(i)] || 0);
  });
  left();
  ths.forEach((th) => th.querySelector('.cgp').setAttribute('aria-valuenow', th.offsetWidth));
}

/** 左・中央・右のペインを並べ、境界で幅を変更できるようにする。lk は左の幅を保持する名前。右の幅は全タブで共通。end は変更後の処理。 */
export function layout(cls, l, c, r, lk, end) {
  const map = h('div', { cls });
  const set = (k, v) => {
    S[k] = v;
    const n = '--' + k.slice(0, 2);
    if (v) {
      map.style.setProperty(n, `min(${v}px, ${k[0] === 'l' ? 40 : 55}%)`);
    } else {
      map.style.removeProperty(n);
    }
  };
  const grip = (k, el, sg, other) => {
    const to = (w) =>
      set(
        k,
        Math.round(
          Math.max(
            180,
            Math.min(w, map.clientWidth * (sg > 0 ? 0.4 : 0.55), map.clientWidth - (other?.offsetWidth || 0) - 260),
          ),
        ),
      );
    const done = () => {
      g.setAttribute('aria-valuenow', el.offsetWidth);
      keepW();
      end?.();
    };
    const g = h('div', {
      cls: 'grip',
      role: 'separator',
      tabindex: 0,
      'aria-orientation': 'vertical',
      'aria-label': sg > 0 ? '左のペインの幅' : '右のペインの幅',
      title: 'ドラッグで幅を変更、ダブルクリックで元の幅に戻す',
      onpointerdown: (e) => {
        if (e.button) {
          return;
        }
        const w = el.offsetWidth;
        const x = e.clientX;
        g.setPointerCapture(e.pointerId);
        g.classList.add('on');
        const mv = (m) => to(w + (m.clientX - x) * sg);
        const up = () => {
          g.classList.remove('on');
          g.removeEventListener('pointermove', mv);
          g.removeEventListener('pointerup', up);
          g.removeEventListener('pointercancel', up);
          if (S[k] && el.offsetWidth !== w) {
            done();
          }
        };
        g.addEventListener('pointermove', mv);
        g.addEventListener('pointerup', up);
        g.addEventListener('pointercancel', up);
        e.preventDefault();
      },
      ondblclick: () => {
        set(k, 0);
        done();
      },
      onkeydown: (e) => {
        const d = { ArrowLeft: -20, ArrowRight: 20 }[e.key];
        if (!d) {
          return;
        }
        e.preventDefault();
        to(el.offsetWidth + d * sg);
        done();
      },
    });
    return g;
  };
  if (l && S[lk]) {
    set(lk, S[lk]);
  }
  if (r && S.rw) {
    set('rw', S.rw);
  }
  add(map, [l, l ? grip(lk, l, 1, r) : null, c, r ? grip('rw', r, -1, l) : null, r]);
  return map;
}
