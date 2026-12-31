// 差分比較。保存した解析結果（HTML）と現在の解析結果を比べる。
import { crud } from './detail.js';
import { num } from './dom.js';
import { both, jp, title } from './kinds.js';
import { closure, withG } from './model.js';
import { bodyText, codeText } from './code-text.js';
import { annotation } from './strip.js';
import { ctxText, exOf, opIn, opNm, updatesOf, uses, wtText } from './updates.js';

export const ST = { add: '追加', del: '削除', chg: '変更', aff: '影響あり' };
export const KINDS = [
  ['page', '画面・操作'],
  ['api', 'API'],
  ['fn', 'メソッド・関数'],
  ['rest', 'クラス・部品の定義'],
  ['tb', 'テーブル・ビュー'],
  ['crud', 'カラムの操作'],
  ['val', '更新内容'],
  ['aff', '影響を受ける画面・API'],
];
export const NOTE = {
  page: '画面、部品と、画面の操作（クリックなど）の追加・削除です。',
  api: 'API の追加・削除と、処理するメソッドの変更です。',
  fn: '宣言、処理の内容、呼び出し先の変更です。コメント、空白、改行だけの変更は含みません。',
  rest: 'メソッド・関数以外の部分（フィールド、定数、アノテーション、画面のテンプレートなど）の変更です。',
  tb: 'カラム、型、既定値、制約、論理名、インデックス、トリガー、ビューの参照元の変更です。',
  crud: 'API・定期処理ごとに、操作するカラムの増減を表示します。C 登録、R 参照、U 更新、D 削除。',
  val: 'API・定期処理ごとに、カラムに設定する値、条件、対象の行の変更を表示します。',
  aff: '追加・変更したメソッド・関数を呼び出している画面・API・定期処理です。削除したメソッドの呼び出し元も含みます。',
};

const linesOf = (g) => {
  const c = new Map();
  return (f) => {
    let l = c.get(f);
    if (!l) {
      c.set(f, (l = (g.r.files[f] ?? '').split('\n')));
    }
    return l;
  };
};
/** 解析結果 A（比較元）と B（現在）の差分。step は進捗の表示。 */
export async function compare(A, B, step) {
  const cx = { A, B, step };
  await compareMethods(cx);
  await compareUnits(cx);
  await compareTables(cx);
  await compareValues(cx);
  return await compareReach(cx);
}

/** メソッド・関数を比較する。 */
async function compareMethods(cx) {
  const { A, B, step } = cx;

  const D = Object.fromEntries(KINDS.map(([k]) => [k, []]));
  const la = linesOf(A);
  const lb = linesOf(B);
  const src = Object.keys(A.r.files).length > 0 && Object.keys(B.r.files).length > 0;
  const put = (k, s, o) => D[k].push({ s, ...o });
  const txt = (l, n) =>
    l(n.f)
      .slice(n.l - 1, n.e)
      .join('\n');
  const has = (g, n) => src && g.r.files[n.f] !== undefined;
  // メソッド・関数
  await step('メソッド・関数を比較しています。');
  const isF = (n) => n.k === 'method' || n.k === 'func';
  const pick = (g) => new Map(g.r.nodes.filter(isF).map((n) => [n.id, n]));
  const fa = pick(A);
  const fb = pick(B);
  const ren = new Map();
  {
    const gone = new Map();
    const nu = new Map();
    for (const [i, n] of fa) {
      if (!fb.has(i)) {
        const k = n.k + (n.g || n.f) + '\n' + n.n;
        (gone.get(k) || gone.set(k, []).get(k)).push(n);
      }
    }
    for (const [i, n] of fb) {
      if (!fa.has(i)) {
        const k = n.k + (n.g || n.f) + '\n' + n.n;
        (nu.get(k) || nu.set(k, []).get(k)).push(n);
      }
    }
    for (const [k, l] of nu) {
      const o = gone.get(k);
      if (o?.length === 1 && l.length === 1) {
        ren.set(l[0].id, o[0]);
      }
    }
  }
  const back = new Map([...ren].map(([b, a]) => [a.id, b]));
  const same = (i) => back.get(i) || i;
  const changed = new Map(); // 現在の ID → 状態
  // 複雑度を持たない以前の形式では、相手側の同じメソッドに本体があるかで判定する
  const old = (g) => (g.r.v || 0) < 4;
  const bodyOf = (g, n) => {
    if (n.cx || !old(g)) {
      return !!n.cx;
    }
    const z = (g === A ? fb : fa).get(n.id);
    return z ? !!z.cx : n.e > n.l && !n.ab;
  };
  const outs = (g, n, m) =>
    new Map(
      g.out
        .get(n.id)
        .filter((e) => /^(call|http|db|pub|aop)$/.test(e.k))
        .map((e) => [
          m(e.t) + (e.k === 'db' ? ' ' + crud(e.op) : ''),
          (e.k === 'db' ? crud(e.op) + ' ' : '') + (e.k === 'db' ? both(g.N.get(e.t)) : title(g.N.get(e.t))),
        ]),
    );
  for (const [i, n] of fb) {
    const o = ren.get(i) || fa.get(i);
    if (!o) {
      if (!n.x) {
        put('fn', 'add', { n, d: [jp(n)] });
        changed.set(i, 'add');
      }
      continue;
    }
    const d = [];
    let s = 0;
    if (codeText(o.sig || '', o.f) !== codeText(n.sig || '', n.f)) {
      d.push(['宣言', o.sig, n.sig]);
    }
    // どちらかが SQL を除いて保存した解析結果の場合は、SQL を除いて比較する
    const an = (x) => (A.r.nosrc || B.r.nosrc ? (x.a || []).map(annotation) : x.a || []).join('\n');
    if (an(o) !== an(n)) {
      d.push(['アノテーション', an(o), an(n)]);
    }
    if (bodyOf(B, n) && bodyOf(A, o) && has(A, o) && has(B, n)) {
      const q = txt(la, o);
      const z = txt(lb, n);
      if (q !== z && codeText(q, o.f) !== codeText(z, n.f)) {
        s = 1;
        if (!d.length || bodyText(q, o.f) !== bodyText(z, n.f)) {
          d.push('処理');
        }
      }
    } else if (!src && n.cx && o.cx && (n.cx !== o.cx || n.e - n.l !== o.e - o.l)) {
      d.push('処理（行数・複雑度）');
    }
    const p = outs(A, o, same);
    const q = outs(B, n, (x) => x);
    const ad = [...q].filter(([k]) => !p.has(k)).map((x) => x[1]);
    const de = [...p].filter(([k]) => !q.has(k)).map((x) => x[1]);
    if (ad.length || de.length) {
      d.push(['呼び出し先', de.join('\n'), ad.join('\n'), 1]);
    }
    if (n.cx !== o.cx && n.cx && o.cx) {
      d.push(`複雑度 ${o.cx} → ${n.cx}`);
    }
    if (!d.length) {
      continue;
    }
    changed.set(i, 'chg');
    if (n.x && !s && d.every((x) => x[0] !== '宣言')) {
      continue;
    }
    put('fn', 'chg', { n, o, d, src: s });
  }
  for (const [i, n] of fa) {
    if (!fb.has(i) && !back.has(i) && !n.x) {
      put('fn', 'del', { o: n, d: [jp(n)] });
    }
  }
  Object.assign(cx, { D, la, lb, src, put, has, isF, fa, fb, ren, back, same, changed, bodyOf });
}

/** クラス・部品・画面の操作・API を比較する。 */
async function compareUnits(cx) {
  const { A, B, step, la, lb, put, has, isF, bodyOf } = cx;

  // クラス・部品のうち、メソッド・関数以外の部分
  await step('クラスと画面を比較しています。');
  const units = (g) => {
    const m = new Map();
    for (const [id, l] of g.mem) {
      const n = g.N.get(id);
      if (n.k !== 'class' && n.k !== 'module' && n.k !== 'page' && n.k !== 'comp') {
        continue;
      }
      if (n.f) {
        m.set(id, [n, l.map((i) => g.N.get(i)).filter((x) => isF(x) && x.f === n.f && bodyOf(g, x))]);
      }
    }
    return m;
  };
  const ua = units(A);
  const ub = units(B);
  const rest = (l, n, ms) => {
    const L = l(n.f).slice(n.l - 1, n.e);
    const o = L.slice();
    for (const m of ms) {
      for (let i = m.l; i <= m.e; i++) {
        if (i - n.l >= 0 && i - n.l < o.length) {
          o[i - n.l] = '';
        }
      }
    }
    return o.join('\n');
  };
  for (const [i, [n, ms]] of ub) {
    const o = ua.get(i);
    if (n.k === 'page' || n.k === 'comp') {
      if (!o) {
        put('page', 'add', { n, d: [jp(n)] });
        continue;
      }
    } else if (!o) {
      put('rest', 'add', { n, d: [jp(n)] });
      continue;
    }
    if (!has(A, o[0]) || !has(B, n)) {
      continue;
    }
    const p = rest(la, o[0], o[1]);
    const q = rest(lb, n, ms);
    if (p !== q && codeText(p, o[0].f) !== codeText(q, n.f)) {
      put('rest', 'chg', {
        n,
        o: o[0],
        d: [n.k === 'page' || n.k === 'comp' ? 'テンプレート・スクリプト' : 'フィールド・定数など'],
        src: 2,
        ta: p,
        tb: q,
      });
    }
  }
  for (const [i, [n]] of ua) {
    if (!ub.has(i)) {
      put(n.k === 'page' || n.k === 'comp' ? 'page' : 'rest', 'del', { o: n, d: [jp(n)] });
    }
  }
  // 画面の操作
  {
    const ev = (g) => {
      const m = new Map();
      const c = new Map();
      for (const n of g.r.nodes) {
        if (n.k === 'event') {
          const k = n.f + '\n' + n.ev + '\n' + n.n;
          const i = c.get(k) || 0;
          c.set(k, i + 1);
          m.set(k + '\n' + i, n);
        }
      }
      return m;
    };
    const p = ev(A);
    const q = ev(B);
    for (const [k, n] of q) {
      if (!p.has(k) && A.byFile.has(n.f)) {
        put('page', 'add', { n, d: [n.f] });
      }
    }
    for (const [k, n] of p) {
      if (!q.has(k) && B.byFile.has(n.f)) {
        put('page', 'del', { o: n, d: [n.f] });
      }
    }
  }
  // API
  {
    const p = new Map(A.r.nodes.filter((n) => n.k === 'api').map((n) => [n.id, n]));
    const hd = (g, n) =>
      g.out
        .get(n.id)
        .filter((e) => e.k === 'call')
        .map((e) => g.N.get(e.t).n)
        .sort()
        .join('、');
    for (const n of B.r.nodes) {
      if (n.k === 'api') {
        const o = p.get(n.id);
        p.delete(n.id);
        if (!o) {
          put('api', 'add', { n, d: [n.d] });
          continue;
        }
        const x = hd(A, o);
        const y = hd(B, n);
        if (x !== y) {
          put('api', 'chg', { n, o, d: [['処理するメソッド', x, y]] });
        }
      }
    }
    for (const o of p.values()) {
      put('api', 'del', { o, d: [o.d] });
    }
  }
}

/** テーブルの定義を比較する。 */
async function compareTables(cx) {
  const { A, B, step, put } = cx;

  // テーブル・ビュー
  await step('テーブルを比較しています。');
  {
    const T = (g) => new Map(g.r.nodes.filter((n) => n.k === 'table' || n.k === 'view').map((n) => [n.id, n]));
    const p = T(A);
    const q = T(B);
    const nm = (c) => c.n + (c.c ? `（${c.c}）` : '');
    // 以前の形式の解析結果には、既定値、CHECK 制約と、カラムの定義に書いた UNIQUE がないため、比較しない
    const old = (A.r.v || 0) < 6 || (B.r.v || 0) < 6;
    const cd = (c) =>
      [
        c.ty,
        c.pk ? '主キー' : '',
        c.nn && !c.pk ? 'NOT NULL' : '',
        c.df && !old ? `既定値 ${c.df}` : '',
        (c.src || []).join('、'),
      ]
        .filter(Boolean)
        .join(' ');
    const list = (n, k) =>
      !old ? n[k] || [] : k === 'ck' ? [] : (n[k] || []).filter((x) => k !== 'idx' || x.n || !x.u || x.cols.length > 1);
    for (const [i, n] of q) {
      const o = p.get(i);
      if (!o) {
        put('tb', 'add', { n, d: [n.d] });
        continue;
      }
      const d = [];
      const c0 = new Map(o.cols.map((c) => [c.n, c]));
      const c1 = new Map(n.cols.map((c) => [c.n, c]));
      if (o.d !== n.d) {
        d.push(['論理名', o.d, n.d]);
      }
      const ad = n.cols.filter((c) => !c0.has(c.n));
      const de = o.cols.filter((c) => !c1.has(c.n));
      if (ad.length || de.length) {
        d.push([
          'カラム',
          de.map((c) => `${nm(c)} ${cd(c)}`).join('\n'),
          ad.map((c) => `${nm(c)} ${cd(c)}`).join('\n'),
          1,
        ]);
      }
      for (const c of n.cols) {
        const z = c0.get(c.n);
        if (z && (cd(z) !== cd(c) || (z.c || '') !== (c.c || ''))) {
          d.push([`カラム ${c.n}`, `${z.c || ''} ${cd(z)}`, `${c.c || ''} ${cd(c)}`]);
        }
      }
      for (const [k, t, f] of [
        ['idx', 'インデックス', (x) => `${x.n || ''}（${x.cols.join('、')}）${x.u ? ' 一意' : ''}`],
        ['fks', '外部キー', (x) => `${x.cols.join('、')} → ${x.t}（${(x.r || []).join('、')}）`],
        ['ck', 'CHECK 制約', (x) => `${x.n ? x.n + '　' : ''}${x.x}`],
        ['trg', 'トリガー', (x) => `${x.n}（${x.ev}）${JSON.stringify(x.v || {})}`],
      ]) {
        const a = list(o, k).map(f);
        const b = list(n, k).map(f);
        const x = a.filter((v) => !b.includes(v));
        const y = b.filter((v) => !a.includes(v));
        if (x.length || y.length) {
          d.push([t, x.join('\n'), y.join('\n'), 1]);
        }
      }
      if (d.length) {
        put('tb', 'chg', { n, o, d });
      }
    }
    for (const [i, o] of p) {
      if (!q.has(i)) {
        put('tb', 'del', { o, d: [o.d] });
      }
    }
  }
}

/** カラムの操作と更新内容を比較する。 */
async function compareValues(cx) {
  const { A, B, step, put, ren } = cx;

  // カラムの操作・更新内容（API と定期処理ごと）
  const roots = (g) =>
    new Map(g.r.nodes.filter((n) => n.k === 'api' || (n.k === 'method' && n.en)).map((n) => [n.id, n]));
  const ra = roots(A);
  const rb = roots(B);
  const ids = [...rb.keys()].filter((i) => ra.has(i) || ren.has(i));
  let k = 0;
  const cols = (g, id) =>
    withG(g, () => {
      const m = new Map();
      const ex = exOf(id);
      for (const i of closure([id], 1).keys()) {
        for (const e of g.out.get(i)) {
          if (e.k === 'col' && !e.via) {
            const eo = opIn(ex, e, g.N.get(e.t).t);
            if (!eo || (ex && !uses(id, g.N.get(e.t).t))) {
              continue;
            }
            const c = g.N.get(e.t);
            const t = g.N.get(c.t).n;
            const x = m.get(t) || m.set(t, new Map()).get(t);
            const cn = c.unk ? '（特定できないカラム）' : c.cn;
            x.set(cn, crud((x.get(cn) || '') + eo));
          }
        }
      }
      return m;
    });
  const vals = (g, id) =>
    withG(g, () => {
      const m = new Map();
      const u = updatesOf(id);
      for (const r of u.rows) {
        const q = `${r.t}\n${r.q}\n${r.op}`;
        const c = ctxText(r.ctx);
        const w = wtText(r);
        (m.get(q) || m.set(q, new Set()).get(q)).add(
          r.txt +
            (c.length ? `\n　条件：${c.join(' かつ ')}` : '') +
            (w.length ? `\n　対象の行：${w.join(' かつ ')}` : ''),
        );
      }
      const cl = (t, q) => {
        const c = g.N.get(`k:${t}.${q}`);
        return q === '*' ? '全カラム' : q === '?' ? 'カラムを特定できない操作' : c ? both(c) : q;
      };
      const o = new Map();
      for (const [q, s] of m) {
        const [t, c, op] = q.split('\n');
        o.set(q, { t, c: cl(t, c), op, s });
      }
      return o;
    });
  for (const id of ids) {
    if (k++ % 25 === 0) {
      await step(`更新内容を比較しています（${num(k)} / ${num(ids.length)}）。`);
    }
    const n = rb.get(id);
    const oid = ra.has(id) ? id : ren.get(id).id;
    const p = cols(A, oid);
    const q = cols(B, id);
    for (const t of new Set([...p.keys(), ...q.keys()])) {
      const x = p.get(t) || new Map();
      const y = q.get(t) || new Map();
      const ad = new Map();
      const de = new Map();
      for (const c of new Set([...x.keys(), ...y.keys()])) {
        const a = x.get(c) || '';
        const b = y.get(c) || '';
        if (a === b) {
          continue;
        }
        const i = [...b].filter((z) => !a.includes(z)).join('');
        const j = [...a].filter((z) => !b.includes(z)).join('');
        if (i) {
          (ad.get(i) || ad.set(i, []).get(i)).push(c);
        }
        if (j) {
          (de.get(j) || de.set(j, []).get(j)).push(c);
        }
      }
      if (!ad.size && !de.size) {
        continue;
      }
      const f = (m) => [...m].map(([o, l]) => `${o}　${l.join('、')}`).join('\n');
      put('crud', !p.has(t) ? 'add' : !q.has(t) ? 'del' : 'chg', {
        n,
        t,
        d: [[both(B.N.get('t:' + t) || A.N.get('t:' + t)), f(de), f(ad), 1]],
      });
    }
    const v = vals(A, oid);
    const w = vals(B, id);
    for (const z of new Set([...v.keys(), ...w.keys()])) {
      const a = v.get(z);
      const b = w.get(z);
      const x = [...(a?.s || [])].filter((s) => !b?.s.has(s));
      const y = [...(b?.s || [])].filter((s) => !a?.s.has(s));
      if (!x.length && !y.length) {
        continue;
      }
      const c = b || a;
      put('val', !a ? 'add' : !b ? 'del' : 'chg', {
        n,
        t: c.t,
        d: [
          [`${both(B.N.get('t:' + c.t) || A.N.get('t:' + c.t))}　${c.c}　${opNm(c.op)}`, x.join('\n'), y.join('\n'), 1],
        ],
      });
    }
  }
}

/** 変更の影響を受ける画面と API を求める。 */
async function compareReach(cx) {
  const { A, B, step, D, src, put, fa, fb, ren, back, same, changed } = cx;

  // 影響を受ける画面・API
  await step('影響を受ける画面・API を確認しています。');
  {
    const mark = new Map();
    const w = (g, l, m) => {
      for (const i of withG(g, () => closure(l, -1)).keys()) {
        const n = g.N.get(i);
        if (n.k === 'page' || n.k === 'api' || (n.en && n.k === 'method')) {
          mark.set(m(i), 1);
        }
      }
    };
    w(B, [...changed.keys()], (i) => i);
    w(
      A,
      [...fa.keys()].filter((i) => !fb.has(i) && !back.has(i)),
      same,
    );
    const gone = new Set([...fa.keys()].filter((i) => !fb.has(i) && !back.has(i)));
    for (const i of mark.keys()) {
      const n = B.N.get(i);
      if (!n || (!A.N.has(i) && !ren.has(i))) {
        continue;
      }
      const c = [...withG(B, () => closure([i], 1)).keys()].filter((x) => changed.has(x));
      const g = A.N.has(i)
        ? [...withG(A, () => closure([i], 1)).keys()].filter((x) => gone.has(x)).map((x) => fa.get(x).n)
        : [];
      const lt = c.map((x) => `${fb.get(x).n}（${ST[changed.get(x)]}）`).concat(g.map((x) => `${x}（削除）`));
      put('aff', 'aff', { n, d: [`追加・変更・削除したメソッド・関数 ${num(lt.length)} 件`], li: lt });
    }
  }
  const nm = (r) => {
    const n = r.n || r.o;
    return (n.k === 'api' ? '1' + n.p + n.m : '0' + (n.g || n.f || '') + n.n) + (r.t || '');
  };
  for (const l of Object.values(D)) {
    l.sort((a, b) => (nm(a) < nm(b) ? -1 : nm(a) > nm(b) ? 1 : 0));
  }
  return { D, changed, src, ver: A.r.v !== B.r.v };
}

// ---------- 行の比較 ----------
/** 2つの文字列の行ごとの差分。[' ' | '-' | '+', 行] の並び。 */
export function lineDiff(a, b) {
  const x = a.split('\n');
  const y = b.split('\n');
  let s = 0;
  while (s < x.length && s < y.length && x[s] === y[s]) {
    s++;
  }
  let e = 0;
  while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) {
    e++;
  }
  const p = x.slice(s, x.length - e);
  const q = y.slice(s, y.length - e);
  const o = x.slice(0, s).map((l) => [' ', l]);
  if (p.length * q.length > 4e6) {
    o.push(...p.map((l) => ['-', l]), ...q.map((l) => ['+', l]));
  } else {
    const n = q.length + 1;
    const t = new Uint32Array((p.length + 1) * n);
    for (let i = p.length - 1; i >= 0; i--) {
      for (let j = q.length - 1; j >= 0; j--) {
        t[i * n + j] = p[i] === q[j] ? t[(i + 1) * n + j + 1] + 1 : Math.max(t[(i + 1) * n + j], t[i * n + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < p.length || j < q.length) {
      if (i < p.length && j < q.length && p[i] === q[j]) {
        o.push([' ', p[i]]);
        i++;
        j++;
      } else if (j >= q.length || (i < p.length && t[(i + 1) * n + j] >= t[i * n + j + 1])) {
        o.push(['-', p[i++]]);
      } else {
        o.push(['+', q[j++]]);
      }
    }
  }
  return o.concat(x.slice(x.length - e).map((l) => [' ', l]));
}
