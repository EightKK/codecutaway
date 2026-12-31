// シーケンス図。呼び出しの順序を、ソースの行の順にたどって描く。
import { crud, detail, relRow } from './detail.js';
import { h, num } from './dom.js';
import { base, both, file2, jp, kd, sub, title } from './kinds.js';
import { layout } from './layout.js';
import { G, S, closure, gidOf } from './model.js';
import { sel, setPanes } from './navigate.js';
import { save } from './save.js';
import { around, cbKey, enterTx, inTemplate, proceeds, steps, txHow, txLabel } from './transaction.js';
import { exOf, opIn, uses } from './updates.js';

const OPN = { C: '登録', R: '参照', U: '更新', D: '削除' };
const START = new Set(['api', 'method', 'event', 'func']);
export const canSeq = (n) => !!n && START.has(n.k);

/** テーブルの操作につながる要素。 */
const dbReach = () =>
  (G.dbr ??= (() => {
    const s = new Set();
    const q = [];
    for (const e of G.r.edges) {
      if (e.k === 'db' && !s.has(e.s)) {
        s.add(e.s);
        q.push(e.s);
      }
    }
    while (q.length) {
      for (const e of G.inn.get(q.pop())) {
        if (/^(call|http|ref|pub|aop)$/.test(e.k) && !s.has(e.s)) {
          s.add(e.s);
          q.push(e.s);
        }
      }
    }
    return s;
  })());

/** 図の内容。at は操作で開閉した箇所、opt は表示の条件。 */
export function seqModel(rootId, opt, at = new Map()) {
  const mx = { rootId, opt, at };
  seqParts(mx);
  seqMessages(mx);
  return seqOrder(mx);
}

/** 参加する要素と、呼び出しの並びを求める処理を準備する。 */
function seqParts(mx) {
  const { opt } = mx;

  const P = new Map();
  mx.rows = 0;
  mx.over = false;
  const seen = new Set();
  const LIM = opt.lim || 300;
  const part = (key, label, id, kind) => {
    let p = P.get(key);
    if (!p) {
      P.set(key, (p = { key, label, id, kind, i: P.size }));
    }
    return p;
  };
  const pOf = (n) => {
    if (n.k === 'table' || n.k === 'view') {
      return opt.tb ? part(n.id, both(n), n.id, 'table') : part('DB', 'データベース', null, 'table');
    }
    const g = G.N.get(gidOf(n.id)) || n;
    return part(
      g.id,
      g.k === 'class' || g.syn ? g.n : g.title ? `${g.title}（${base(g.f)}）` : g.f ? file2(g.f) : g.n,
      g.id,
      kd(n)[1],
    );
  };
  const show = (n) => !n.x && !opt.hide?.has(gidOf(n.id));
  /** 要素から出る呼び出しを、行の順に並べる。 */
  const calls = (n, wrap = [], cbs = null) => {
    const o = [];
    let i = 0;
    for (const e of G.out.get(n.id)) {
      if (e.c && !S.guess) {
        continue;
      }
      const t = G.N.get(e.t);
      i++;
      if (e.k === 'db') {
        const eo = opIn(mx.ex, e);
        if (!eo) {
          continue;
        }
        if (opt.hide?.has(opt.tb ? e.t : 'DB')) {
          continue;
        }
        const by = new Map();
        for (const [l, op] of e.ls?.length ? e.ls : [[e.l, e.op]]) {
          by.set(l, (by.get(l) || '') + [...op].filter((x) => eo.includes(x)).join(''));
        }
        for (const [l, op] of by) {
          if (op) {
            o.push({
              l,
              i,
              t,
              op: crud(op),
              lk: op.includes('R') ? mx.ex?.l?.get(n.id + '|' + e.t) : null,
              e: mx.ex?.s.has(n.id + '|' + e.t) ? { ...e, c: 0 } : e,
            });
          }
        }
      } else if (e.k === 'aop') {
        if (!proceeds().has(e.t) && show(t) && (!opt.db || dbReach().has(e.t))) {
          o.push({ l: -1, i, t, e });
        }
      } else if (
        /^(call|http|ref|pub)$/.test(e.k) &&
        show(t) &&
        (!opt.db ||
          dbReach().has(e.t) ||
          (wrap.length && proceeds().has(e.t)) ||
          n.cb?.some((c) => c[0] === e.l && c[1] === e.t))
      ) {
        o.push({ l: e.l || 0, i, t, e });
      }
    }
    if (wrap.length) {
      for (const l of n.pc || []) {
        const w = wrap[wrap.length - 1];
        o.push({ l, i: 0, t: w.n, e: { k: 'call', c: 0 }, pr: 1, cbs: w.cbs });
      }
    }
    return steps(n, o, cbs);
  };
  /** 行を含む分岐・繰り返し（外側から順に）。 */
  const chain = (n, l, ctx, c, rg) => {
    const o = [];
    const pre = rg ? n.id : '';
    const inr = (a, z) => !rg || (a >= rg[0] && z <= rg[1]);
    const tt = opt.tx && !ctx && inTemplate(n, l);
    if (tt && (!rg || inr(...tt))) {
      o.push({ bi: pre + 't' + tt[0], k: 'T', t: `（${txHow(n, 1)}）`, br: 0, w: tt[1] - tt[0] + 0.5 });
    }
    if (opt.fr) {
      (n.bl || []).forEach((b, bi) => {
        if (b[0] === 'L') {
          if (l >= b[2] && l <= b[3] && inr(b[2], b[3])) {
            o.push({ bi: pre + bi, k: 'L', t: b[1], br: 0, w: b[3] - b[2] });
          }
        } else {
          b[1].some(
            (r, br) =>
              l >= r[1] &&
              l <= r[2] &&
              inr(r[1], r[2]) &&
              o.push({
                bi: pre + bi,
                k: 'A',
                t: r[0] + ['', '　→ 処理を終了', '　→ 次の繰り返しに進む', '　→ 繰り返しを終了'][r[3] || 0],
                br,
                w: r[2] - r[1],
                n: b[1].length,
              }),
          );
        }
      });
    }
    o.sort((a, b) => b.w - a.w || (a.bi > b.bi ? 1 : -1));
    return c?.ow ? [...o, ...chain(c.ow, c.ol, ctx || o.some((x) => x.k === 'T'), null, c.rg)] : o;
  };
  const lab = (n) => (n.k === 'method' || n.k === 'func' ? n.n.split('.').pop() : title(n));
  Object.assign(mx, { P, seen, LIM, part, pOf, show, calls, chain, lab });
}

/** 呼び出しを、メッセージと枠に変換する。 */
function seqMessages(mx) {
  const { rootId, opt, at, seen, LIM, part, pOf, show, calls, chain, lab } = mx;

  const kids = (n, key, d, stack, env = { ctx: null, wrap: [] }) => {
    const top = { it: [] };
    const st = [];
    const from = pOf(n);
    for (const c of calls(n, env.wrap, env.cbs)) {
      if (mx.rows >= LIM) {
        mx.over = true;
        break;
      }
      let tn = n;
      let tt = inTemplate(n, c.l);
      if (!tt && c.ow) {
        tn = c.ow;
        tt = inTemplate(tn, c.ol);
      }
      const ch = c.l > 0 ? chain(n, c.l, env.ctx, c) : [];
      let cx = env.ctx;
      if (!cx && tt) {
        const k = tn.id + tt[0];
        cx = tts.get(k) || tts.set(k, { n: tn, r: 0, p: 'REQUIRED', i: '', tp: 1 }).get(k);
      }
      let i = 0;
      while (i < st.length && i < ch.length && st[i].bi === ch[i].bi) {
        if (st[i].cur.br !== ch[i].br) {
          break;
        }
        i++;
      }
      if (i < st.length && i < ch.length && st[i].bi === ch[i].bi) {
        st.length = i + 1;
        st[i].cur = { br: ch[i].br, t: ch[i].t, it: [] };
        st[i].f.br.push(st[i].cur);
        i++;
      } else {
        st.length = i;
      }
      for (; i < ch.length; i++) {
        const cur = { br: ch[i].br, t: ch[i].t, it: [] };
        const f = { fr: ch[i].k, br: [cur] };
        (i ? st[i - 1].cur : top).it.push(f);
        st.push({ bi: ch[i].bi, f, cur });
      }
      const to = st.length ? st[st.length - 1].cur : top;
      for (const m of msg(n, from, c, key, d, stack, { ctx: cx, wrap: env.wrap })) {
        to.it.push(m);
      }
    }
    return top.it;
  };
  const tts = new Map();
  const msg = (n, from, c, key, d, stack, env = { ctx: null, wrap: [] }) => {
    const k = `${key}>${c.t.id}:${c.ol ?? c.l}`;
    const e = c.e;
    const on = c.ow || n;
    const ol = c.ol ?? c.l;
    if (c.op !== undefined) {
      mx.rows++;
      return [
        {
          key: k,
          from: from.i,
          to: pOf(c.t).i,
          t: `${both(c.t)}を${c.lk && opt.tx ? (c.lk === 's' ? '共有ロックして' : 'ロックして') : ''}${[...c.op].map((x) => OPN[x]).join('・')}`,
          lk: opt.tx ? c.lk : null,
          id: c.t.id,
          g: e.c,
          at: [on.id, ol],
          db: 1,
        },
      ];
    }
    let ts = [c.t];
    let pre = e.k === 'aop' ? '（AOP）' : e.k === 'ref' ? '（引数で渡す）' : '';
    if (c.t.k === 'api') {
      ts = G.out
        .get(c.t.id)
        .filter((x) => x.k === 'call')
        .map((x) => G.N.get(x.t));
      if (!ts.length) {
        mx.rows++;
        const x = part(
          'X' + (/^https?:\/\/[^/]+/.exec(c.t.p)?.[0] || ''),
          /^https?:\/\/([^/]+)/.exec(c.t.p)?.[1] || '外部のAPI',
          c.t.id,
          'api',
        );
        return [{ key: k, from: from.i, to: x.i, t: title(c.t), id: c.t.id, g: e.c, at: [on.id, ol] }];
      }
    }
    return ts.map((t0) => {
      // AOP が囲む処理は、AOP の処理の中の呼び出し（proceed）として表示する
      let t = t0;
      let wrap = env.wrap;
      let ao = 0;
      const w = c.pr ? [] : around(t0);
      if (w.length && show(w[0])) {
        wrap = [...wrap, { n: t0, cbs: c.cbs }];
        t = w[0];
        ao = 1;
      }
      const en = ao ? { ctx: env.ctx } : enterTx(t, env.ctx, c.pr || c.t.k === 'api' ? null : on, (x) => x);
      const env2 = {
        ctx: en.ctx,
        wrap: ao || (!c.pr && t.k === 'method' && proceeds().has(t.id)) ? wrap : [],
        cbs: ao ? null : c.cbs,
      };
      mx.rows++;
      const p = pOf(t);
      const kk = ts.length > 1 ? k + '|' + t.id : k;
      const m = {
        key: kk,
        from: from.i,
        to: p.i,
        t: pre + (c.t.k === 'api' ? title(c.t) : lab(t0)),
        jp: ao ? `${lab(t)}（AOP）` : c.t.k === 'api' ? lab(t) : jp(t),
        id: t.id,
        g: e.c,
        at: [on.id, ol],
        as: e.k === 'pub' ? 1 : 0,
      };
      const fin = () => (en.start && opt.tx ? { fr: 'T', br: [{ t: txLabel(en.start), it: [m] }] } : m);
      const has = calls(t, env2.wrap, env2.cbs).length > 0;
      if (stack.has(t.id)) {
        if (has) {
          m.rec = 1;
        }
        return m;
      }
      if (!has) {
        return fin();
      }
      const sk = t.id + cbKey(env2.cbs);
      const rep = seen.has(sk);
      const op = at.has(kk) ? at.get(kk) : d < opt.depth && !rep;
      m.can = 1;
      m.open = op;
      if (rep && !op) {
        m.rep = 1;
      }
      if (op) {
        seen.add(sk);
        stack.add(t.id);
        m.it = kids(t, kk, d + 1, stack, env2);
        stack.delete(t.id);
      }
      return fin();
    });
  };
  const n = G.N.get(rootId);
  const ex = exOf(rootId);
  mx.ex = ex;
  mx.it = [];
  const act = (label) => part('ACTOR', label, null, 'actor');
  if (n.k === 'event') {
    const a = act('利用者');
    const p = pOf(n);
    mx.rows++;
    mx.it = [
      { key: 'r', from: a.i, to: p.i, t: title(n), id: n.id, at: [n.id, n.l], it: kids(n, 'r', 1, new Set([n.id])) },
    ];
  } else if (n.k === 'api') {
    const a = act('呼び出し元');
    mx.it = msg(n, a, { t: n, l: n.l, e: { k: 'http', c: 0 } }, 'r', 0, new Set());
  } else {
    const a = act(n.en || '呼び出し元');
    mx.it = msg(n, a, { t: n, l: n.l, e: { k: 'call', c: 0 } }, 'r', 0, new Set());
  }
}

/** 参加する要素の並び順を決める。 */
function seqOrder(mx) {
  const { P } = mx;

  // テーブルは右端にまとめる
  const Q = [...P.values()].sort((a, b) => (a.kind === 'table') - (b.kind === 'table') || a.i - b.i);
  const to = new Map(Q.map((p, i) => [p.i, i]));
  const mv = (l) => {
    for (const x of l) {
      if (x.fr) {
        x.br.forEach((b) => mv(b.it));
      } else {
        x.from = to.get(x.from);
        x.to = to.get(x.to);
        if (x.it) {
          mv(x.it);
        }
      }
    }
  };
  mv(mx.it);
  Q.forEach((p, i) => {
    p.i = i;
  });
  return { P: Q, it: mx.it, rows: mx.rows, over: mx.over };
}

/** Mermaid 形式の文字列。 */
export function mermaid(m, name) {
  const esc = (s) =>
    String(s)
      .replace(/#/g, '#35;')
      .replace(/;/g, (x, i, z) => (z.slice(i - 3, i) === '#35' ? ';' : '#59;'))
      .replace(/[\r\n]+/g, ' ')
      .replace(/</g, '#lt;')
      .replace(/>/g, '#gt;')
      .replace(/\bend\b/g, 'e#110;d')
      .replace(/%%/g, '%#37;');
  const o = ['sequenceDiagram', `  %% ${name.replace(/[\r\n]+/g, ' ')}`];
  const id = (i) => 'P' + i;
  for (const p of m.P) {
    o.push(`  ${p.kind === 'actor' ? 'actor' : 'participant'} ${id(p.i)} as ${esc(p.label)}`);
  }
  const w = (it, d) => {
    const s = '  '.repeat(d);
    for (const x of it) {
      if (x.fr) {
        const many = x.br.length > 1;
        x.br.forEach((b, i) => {
          o.push(
            `${s}${x.fr === 'T' ? 'critical' : x.fr === 'L' ? 'loop' : many ? (i ? 'else' : 'alt') : 'opt'} ${(x.fr === 'T' ? 'トランザクション ' : '') + esc(b.t) || '―'}`,
          );
          w(b.it, d + 1);
        });
        o.push(s + 'end');
        continue;
      }
      const note = (x.g ? '（推定）' : '') + (x.rep ? '（内容は前出）' : x.rec ? '（再帰）' : '');
      o.push(`${s}${id(x.from)}${x.as ? '-)' : '->>'}${id(x.to)}: ${esc(x.t + note)}`);
      if (x.it?.length) {
        o.push(`${s}activate ${id(x.to)}`);
        w(x.it, d);
        o.push(`${s}deactivate ${id(x.to)}`);
      }
    }
  };
  w(m.it, 1);
  return o.join('\n') + '\n';
}

const LW = 192;
const RH = 34;
const X0 = 98;
export function seqTab(bodyEl, focus) {
  const sx = { bodyEl, focus };
  if (seqChoose(sx)) {
    return;
  }
  seqTools(sx);
  seqDraw(sx);
}

/** シーケンス図の対象を決める。 */
function seqChoose(sx) {
  const { bodyEl, focus } = sx;

  S.sq ??= { depth: 4, tb: false, fr: true, db: true, hide: new Set(), at: new Map(), id: null };
  const q = S.sq;
  let n = G.N.get(q.id) || null;
  const re = () => seqTab(bodyEl, focus);
  const set = (id) => {
    q.id = id;
    q.at = new Map();
    q.hide = new Set();
    if (focus) {
      focus(id);
      return;
    }
    S.sel = id;
    re();
  };
  const cen = h('div', { cls: 'center' });
  const det = h('div', { cls: 'detail' });
  bodyEl.replaceChildren(layout('map two', null, cen, det, null));
  setPanes(cen, det);
  // 画面・部品・クラスなどを選択している場合は、対象の操作・メソッドを選択する
  if (!canSeq(n)) {
    let l = [];
    if (n && ['table', 'view', 'col'].includes(n.k)) {
      l = [...closure([n.id], -1).keys()]
        .map((i) => G.N.get(i))
        .filter((x) => x.k === 'api' && uses(x.id, n.k === 'col' ? n.t : n.id))
        .slice(0, 300);
    } else if (n) {
      const ids = n.syn ? G.mem.get(n.id) : [...closure([n.id], 1, true, (x) => G.N.get(x).k === 'api').keys()];
      l = ids
        .map((i) => G.N.get(i))
        .filter((x) => canSeq(x) && !x.x && G.end.has(x.id) && (n.syn || x.k === 'event'))
        .slice(0, 300);
    }
    cen.append(
      h(
        'div',
        { cls: 'full' },
        h(
          'h2',
          null,
          n && l.length
            ? `${title(n)}：シーケンス図の対象を選択してください。`
            : 'シーケンス図の対象を選択してください。',
        ),
        l.length
          ? h(
              'ul',
              { cls: 'rel card' },
              l.map((x) => relRow(x, sub(x), set)),
            )
          : h(
              'p',
              null,
              '構造図で API・メソッド・画面の操作・関数を選択し、詳細の「シーケンス図」を選択すると表示します。上の検索欄から要素を検索することもできます。',
            ),
      ),
    );
    detail();
    return true;
  }
  Object.assign(sx, { q, n, re, cen });
  return false;
}

/** 操作欄を表示する。 */
function seqTools(sx) {
  const { q, n, re } = sx;

  const opt = { depth: q.depth, tb: q.tb, fr: q.fr, db: q.db, tx: (q.tx ??= true), hide: q.hide };
  sx.m = seqModel(n.id, opt, q.at);
  const only = q.db && !dbReach().has(n.id);
  if (only) {
    sx.m = seqModel(n.id, { ...opt, db: false }, q.at);
  }
  const txt = () => mermaid(sx.m, `${G.r.name} ${title(n)}`);
  const chk = (k, t, dis) =>
    h(
      'label',
      null,
      h('input', {
        type: 'checkbox',
        checked: q[k],
        disabled: !!dis,
        onchange: (e) => {
          q[k] = e.target.checked;
          re();
        },
      }),
      t,
    );
  const cp = h(
    'button',
    {
      cls: 'btn',
      onclick: async () => {
        const t = txt();
        try {
          await navigator.clipboard.writeText(t);
        } catch {
          const a = h('textarea', { style: 'position:fixed;opacity:0' });
          a.value = t;
          document.body.append(a);
          a.select();
          document.execCommand('copy');
          a.remove();
        }
        cp.textContent = 'コピーしました';
        setTimeout(() => {
          cp.textContent = 'Mermaid形式でコピー';
        }, 1800);
      },
    },
    'Mermaid形式でコピー',
  );
  const bar = h(
    'div',
    { cls: 'bar' },
    h(
      'label',
      null,
      '呼び出しの階層',
      h(
        'select',
        {
          onchange: (e) => {
            q.depth = +e.target.value;
            q.at = new Map();
            re();
          },
        },
        [1, 2, 3, 4, 5, 6, 8, 12].map((v) => h('option', { value: v, selected: q.depth === v }, v)),
      ),
    ),
    chk('db', 'テーブルの操作につながる処理のみ', only),
    chk('fr', '条件・繰り返し'),
    chk('tx', 'トランザクション・ロック'),
    chk('tb', 'テーブルごとに表示'),
    h(
      'label',
      null,
      h('input', {
        type: 'checkbox',
        checked: S.guess,
        onchange: (e) => {
          S.guess = e.target.checked;
          re();
        },
      }),
      '推定を含む',
    ),
    q.hide.size
      ? h(
          'button',
          {
            cls: 'btn',
            onclick: () => {
              q.hide = new Set();
              re();
            },
          },
          `非表示を解除（${num(q.hide.size)}）`,
        )
      : null,
    cp,
    h(
      'button',
      {
        cls: 'btn',
        onclick: () =>
          save(
            new Blob([txt()], { type: 'text/plain' }),
            `${title(n)
              .replace(/[\\/:*?"<>|\s]+/g, '_')
              .replace(/^_+/, '')}.mmd`,
          ),
      },
      'Mermaid形式で保存',
    ),
  );
  Object.assign(sx, { only, bar });
}

/** シーケンス図を描画する。 */
function seqDraw(sx) {
  const { q, re, cen, only, bar } = sx;

  const cv = h('div', { cls: 'canvas' });
  cen.append(bar, cv);
  const keep = seqTab.keep;
  seqTab.keep = null;
  if (sx.m.over) {
    bar.append(
      h(
        'span',
        { cls: 'sub' },
        `先頭の ${num(300)} 件を表示しています。階層を減らすか、不要なクラスを非表示にしてください。`,
      ),
    );
  }
  if (only) {
    bar.append(h('span', { cls: 'sub' }, 'テーブルの操作がないため、すべての呼び出しを表示しています。'));
  }
  const X = (i) => X0 + i * LW;
  const bd = h('div', { cls: 'sqb' });
  const hd = h('div', { cls: 'sqh' });
  let y = 24;
  const lines = [];
  const bars = [];
  const act = new Map();
  for (const p of sx.m.P) {
    hd.append(
      h(
        'div',
        { cls: 'sqp', style: `--c:var(--k-${p.kind === 'actor' ? 'oth' : p.kind});left:${X(p.i) - 88}px` },
        h('button', { cls: 'nm', title: p.label, disabled: !p.id, onclick: () => p.id && sel(p.id) }, p.label),
        p.i > 1 || (p.i && p.key === 'DB')
          ? h(
              'button',
              {
                cls: 'cl',
                title: '非表示',
                'aria-label': `${p.label}を非表示`,
                onclick: () => {
                  q.hide.add(p.key);
                  re();
                },
              },
              '×',
            )
          : null,
      ),
    );
  }
  const span = (it, r) => {
    for (const x of it) {
      if (x.fr) {
        x.br.forEach((b) => span(b.it, r));
      } else {
        r[0] = Math.min(r[0], x.from, x.to);
        r[1] = Math.max(r[1], x.from, x.to);
        if (x.from === x.to) {
          r[2] = Math.max(r[2], x.from);
        }
        if (x.it) {
          span(x.it, r);
        }
      }
    }
    return r;
  };
  const off = (i) => (act.get(i) || 0) * 5;
  const draw = (it, dep) => {
    for (const x of it) {
      if (x.fr) {
        y += 12;
        const r = span(
          x.br.flatMap((b) => b.it),
          [999, 0, -1],
        );
        const l = X(r[0]) - 74 + dep * 7;
        const w = X(r[1]) + (r[2] === r[1] ? 176 : 84) - dep * 5 - l;
        const y0 = y;
        const el = h('div', { cls: 'sqf ' + ({ L: 'lp', T: 'tr' }[x.fr] || 'al') });
        bd.append(el);
        x.br.forEach((b, i) => {
          el.append(
            h(
              'div',
              { cls: 'ft' + (i ? ' b' : ''), style: `top:${y - y0}px`, title: b.t },
              h('b', null, { L: '繰り返し', T: 'トランザクション' }[x.fr] || '条件'),
              h('span', null, b.t),
            ),
          );
          y += 20;
          draw(b.it, dep + 1);
          if (i < x.br.length - 1) {
            y += 12;
          }
        });
        el.style.cssText = `left:${l}px;top:${y0}px;width:${w}px;height:${y - y0 + 10}px`;
        y += 14;
        continue;
      }
      const a = X(x.from) + (x.from <= x.to ? off(x.from) : -off(x.from));
      const self = x.from === x.to;
      const right = x.to > x.from;
      const z = self ? a : X(x.to) + (right ? -off(x.to) : off(x.to));
      y += RH;
      const y1 = y;
      lines.push(
        h('path', {
          cls: 'sql' + (x.g ? ' g' : '') + (x.as ? ' as' : ''),
          'marker-end': 'url(#sqa)',
          d: self ? `M${a} ${y - 6}h26v12H${a + 8}` : `M${a} ${y}H${z + (right ? -8 : 8)}`,
        }),
      );
      const lb = h(
        'div',
        {
          cls: 'sqm',
          'data-id': x.id,
          style: self ? `left:${a + 32}px;top:${y - 12}px` : `left:${Math.min(a, z) + 10}px;top:${y - 20}px`,
        },
        x.can
          ? h(
              'button',
              {
                cls: 'tg',
                'aria-expanded': x.open ? 'true' : 'false',
                'aria-label': x.open ? '内容を閉じる' : '内容を開く',
                title: x.open ? '内容を閉じる' : '内容を開く',
                onclick: () => {
                  q.at.set(x.key, !x.open);
                  seqTab.keep = [cv.scrollLeft, cv.scrollTop];
                  re();
                },
              },
              x.open ? '−' : '+',
            )
          : null,
        h(
          'button',
          {
            cls: 'lb',
            title: [x.t, x.jp, G.N.get(x.at[0])?.f ? `${G.N.get(x.at[0]).f}:${x.at[1]}` : '']
              .filter(Boolean)
              .join('\n'),
            onclick: () => sel(x.id),
          },
          x.t,
          x.jp ? h('small', null, x.jp) : null,
        ),
        x.g ? h('span', { cls: 'gs' }, '推定') : null,
        x.rep ? h('small', null, '（内容は前出）') : x.rec ? h('small', null, '（再帰）') : null,
      );
      bd.append(lb);
      if (self) {
        y += 6;
      }
      if (x.it?.length) {
        const lv = act.get(x.to) || 0;
        act.set(x.to, lv + 1);
        draw(x.it, dep);
        act.set(x.to, lv);
        bars.push(
          h('div', { cls: 'sqx', style: `left:${X(x.to) - 5 + lv * 5}px;top:${y1 - 2}px;height:${y - y1 + 12}px` }),
        );
        y += 6;
      }
    }
  };
  draw(sx.m.it, 0);
  const W = X(sx.m.P.length - 1) + 360;
  const H = y + 40;
  bd.style.cssText = `width:${W}px;height:${H}px`;
  hd.style.width = W + 'px';
  bd.prepend(
    ...sx.m.P.map((p) => h('div', { cls: 'sqv', style: `left:${X(p.i)}px;height:${H}px` })),
    ...bars,
    h(
      'svg',
      { width: W, height: H },
      h(
        'defs',
        null,
        h(
          'marker',
          {
            id: 'sqa',
            viewBox: '0 0 8 8',
            refX: 0,
            refY: 4,
            markerWidth: 8,
            markerHeight: 8,
            markerUnits: 'userSpaceOnUse',
            orient: 'auto',
          },
          h('path', { d: 'M0 0L8 4L0 8z', cls: 'sqt' }),
        ),
      ),
      lines,
    ),
  );
  cv.append(hd, bd);
  if (keep) {
    cv.scrollLeft = keep[0];
    cv.scrollTop = keep[1];
  }
  detail();
}
