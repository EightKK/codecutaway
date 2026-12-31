// 参照条件。検索・更新・削除の結合条件と絞り込み条件を、起点ごとに一覧にする。
import { detail, relRow } from './detail.js';
import { h, num } from './dom.js';
import { condEl } from './expr.js';
import { both, jp, sub, title } from './kinds.js';
import { layout } from './layout.js';
import { G, S, closure } from './model.js';
import { go, sel, setPanes } from './navigate.js';
import { save } from './save.js';
import { colNm, mNode, valuesOf } from './updates.js';

const JOIN = {
  join: '内部結合',
  innerJoin: '内部結合',
  leftJoin: '左外部結合',
  leftOuterJoin: '左外部結合',
  rightJoin: '右外部結合',
  crossJoin: '直積',
  fullJoin: '完全外部結合',
};
/** SQL の文字列を、かっこの外側の句で分ける。 */
function sqlParts(q) {
  const o = {};
  const re =
    /\b(select|from|where|group\s+by|having|order\s+by|limit|offset|for\s+(?:no\s+key\s+)?(?:update|share)|set|returning|union|delete|update)\b/gi;
  let m;
  let k = null;
  let p = 0;
  const dep = [];
  let d = 0;
  for (const c of q) {
    if (c === ')') {
      d--;
    }
    dep.push(d);
    if (c === '(') {
      d++;
    }
  }
  while ((m = re.exec(q))) {
    if (dep[m.index] !== 0) {
      continue;
    }
    if (k) {
      o[k] ??= q.slice(p, m.index).trim();
    }
    k = m[1].toLowerCase().replace(/\s+/g, ' ');
    p = m.index + m[0].length;
  }
  if (k) {
    o[k] ??= q.slice(p).trim();
  }
  return o;
}

/** 起点の検索・更新・削除。同じ内容はまとめる。 */
export function queriesOf(id) {
  G.qs ??= new Map();
  if (G.qs.has(id)) {
    return G.qs.get(id);
  }
  const V = valuesOf();
  const n = G.N.get(id);
  if (!V) {
    return [];
  }
  let l = [];
  const mids = n.k === 'api' ? null : [id];
  if (n.k === 'api') {
    l = V.apiQueries(id);
  } else if (n.k === 'method' && G.r.val.m[id.slice(2)]) {
    l = V.queries(id.slice(2), []);
  }
  void mids;
  const T = (z) => V.cond(z) || V.tx(z);
  const m = new Map();
  const uq = (es) => {
    const s = new Map();
    for (const e of es || []) {
      const t = T(e);
      if (t && !s.has(t)) {
        s.set(t, e);
      }
    }
    return [...s].map(([t, e]) => [e, t]);
  };
  for (const q of l) {
    const y = q.y;
    const r = y
      ? {
          op: y.dl ? 'D' : y.up ? 'U' : 'R',
          tb: [...new Set(y.tb)],
          jn: (y.jn || []).map((j) => ({ t: j.t, ty: JOIN[j.ty] || j.ty, on: uq(j.on) })),
          wh: uq(y.wq),
          lk: y.lk
            ? (/Share/.test(y.lk.n) ? '共有ロック' : 'ロック') +
              ({ skipLocked: '（ロック中の行を除く）', noWait: '（待たずにエラー）' }[y.lk.o] || '')
            : '',
        }
      : (() => {
          const p = sqlParts(q.sql);
          const op = /^\s*delete/i.test(q.sql) ? 'D' : /^\s*update/i.test(q.sql) ? 'U' : 'R';
          const mn = mNode(q.m);
          const ts = mn
            ? G.out
                .get(mn.id)
                .filter((e) => e.k === 'db' && e.ls.some(([x]) => x === q.l))
                .map((e) => G.N.get(e.t).n)
            : [];
          return {
            op,
            tb: ts,
            sql: q.sql,
            jn: [],
            from: p.from || '',
            wh: p.where ? [[null, p.where]] : [],
            lk: /\bfor\s+(no\s+key\s+)?update\b/i.test(q.sql) ? 'ロック' : '',
          };
        })();
    const cs = uq(q.cs);
    const k = [q.m, q.l, r.op, r.tb, r.jn.map((j) => j.t + j.on.map((z) => z[1])), r.wh.map((z) => z[1]), r.lk].join(
      '|',
    );
    const o = m.get(k);
    if (!o) {
      m.set(k, { m: q.m, l: q.l, ...r, cs });
    } else if (cs.length < o.cs.length) {
      o.cs = cs;
    }
  }
  const r = [...m.values()];
  r.over = l.over;
  G.qs.set(id, r);
  return r;
}

export const qText = (r) => ({
  tb: r.tb.join('、'),
  jn: r.sql ? r.from : r.jn.map((j) => `${j.ty} ${j.t}：${j.on.map((x) => x[1]).join(' かつ ')}`).join('\n'),
  wh: r.wh.map((x) => x[1]).join(' かつ '),
  cs: r.cs.map((x) => x[1]).join(' かつ '),
});

const OP = { R: '参照', U: '更新', D: '削除' };
export function queryTab(bodyEl, cur, pick) {
  S.qf ??= { f: '', op: '' };
  const q = S.qf;
  const cen = h('div', { cls: 'center' });
  const det = h('div', { cls: 'detail' });
  bodyEl.replaceChildren(layout('map two', null, cen, det, null));
  setPanes(cen, det);
  if (!cur || !['api', 'method'].includes(cur.k)) {
    const st = cur && ['table', 'view', 'col'].includes(cur.k) ? -1 : 1;
    const l = cur
      ? [...closure([cur.id], st).keys()]
          .map((i) => G.N.get(i))
          .filter((x) => x.k === 'api')
          .slice(0, 200)
      : [];
    cen.append(
      h(
        'div',
        { cls: 'full' },
        h(
          'h2',
          null,
          l.length
            ? `${title(cur)}：参照条件を表示する API を選択してください。`
            : '参照条件を表示する API・メソッドを選択してください。',
        ),
        l.length
          ? h(
              'ul',
              { cls: 'rel card' },
              l.map((x) => relRow(x, sub(x), pick)),
            )
          : h('p', null, '上の検索欄、または構造図で選択してください。'),
      ),
    );
    detail();
    return;
  }
  const wrap = h('div', { cls: 'cw uw qw' });
  const info = h('span', { cls: 'sub' });
  let tm;
  const all = queriesOf(cur.id);
  const txt = (r) => {
    const t = qText(r);
    const m = mNode(r.m);
    return [t.tb, r.tb.map((x) => jp(G.N.get('t:' + x) || {})).join(' '), t.jn, t.wh, t.cs, m?.n]
      .join(' ')
      .toLowerCase();
  };
  const rows = () =>
    all.filter(
      (r) =>
        (!q.op || (q.op === 'L' ? r.lk : r.op === q.op)) &&
        q.f
          .trim()
          .toLowerCase()
          .split(/\s+/)
          .filter(Boolean)
          .every((w) => txt(r).includes(w)),
    );
  const draw = () => {
    const l = rows();
    const LIM = 300;
    info.textContent =
      `${num(l.length)} 件` +
      (all.over ? '（経路が多いため、一部だけを表示しています）' : '') +
      (G.r.nosrc ? '　SQL を除いて保存した解析結果のため、文字列で記述した SQL の条件は表示しません。' : '');
    if (!l.length) {
      wrap.replaceChildren(
        h(
          'div',
          { cls: 'empty' },
          all.length ? '条件に一致するデータはありません。' : '検索・更新・削除の条件はありません。',
        ),
      );
      return;
    }
    wrap.replaceChildren(
      h(
        'table',
        null,
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            ['操作', 'テーブル', '結合条件', '絞り込み条件', '実行する条件']
              .slice(0, l.some((r) => r.cs.length) ? 5 : 4)
              .map((x) => h('th', null, x)),
          ),
        ),
        h(
          'tbody',
          null,
          l.slice(0, LIM).map((r) => {
            const m = mNode(r.m);
            return h(
              'tr',
              null,
              h(
                'td',
                { style: 'white-space:nowrap' },
                OP[r.op],
                r.lk ? h('div', null, h('span', { cls: 'lk' }, r.lk)) : null,
              ),
              h(
                'td',
                null,
                r.tb.map((t) => {
                  const n = G.N.get('t:' + t);
                  return h('div', null, n ? h('button', { cls: 'lnk', onclick: () => sel(n.id) }, both(n)) : t);
                }),
                m
                  ? h(
                      'div',
                      { cls: 'sub' },
                      'ソース：',
                      h('button', { cls: 'lnk', onclick: () => sel(m.id, r.l) }, `${m.n.split('(')[0]}:${r.l}`),
                    )
                  : null,
              ),
              h(
                'td',
                null,
                r.sql
                  ? h('code', { cls: 'sq' }, r.from)
                  : r.jn.map((j) =>
                      condEl(`${j.ty}　${G.N.has('t:' + j.t) ? both(G.N.get('t:' + j.t)) : j.t}`, j.on, null),
                    ),
              ),
              h('td', null, r.sql ? h('code', { cls: 'sq' }, r.wh.map((x) => x[1]).join('')) : condEl('', r.wh, null)),
              l.some((x) => x.cs.length) ? h('td', null, condEl('', r.cs, null)) : null,
            );
          }),
        ),
      ),
    );
  };
  const csv = () => {
    const z = (x) => `"${String(x).replace(/"/g, '""')}"`;
    save(
      new Blob(
        [
          '\ufeff' +
            [
              ['API・処理', '操作', 'ロック', 'テーブル', '結合条件', '絞り込み条件', '実行する条件', 'メソッド', '行'],
              ...rows().map((r) => {
                const t = qText(r);
                return [cur.n, OP[r.op], r.lk, t.tb, t.jn, t.wh, t.cs, mNode(r.m)?.n || '', r.l];
              }),
            ]
              .map((l) => l.map(z).join(','))
              .join('\r\n'),
        ],
        { type: 'text/csv' },
      ),
      `${G.r.name}_参照条件_${title(cur).replace(/[\\/:*?"<>|\s]+/g, '_')}.csv`,
    );
  };
  cen.append(
    h(
      'div',
      { cls: 'bar' },
      h(
        'label',
        null,
        '操作',
        h(
          'select',
          {
            onchange: (e) => {
              q.op = e.target.value;
              draw();
            },
          },
          [
            ['', 'すべて'],
            ['R', '参照'],
            ['L', 'ロックを伴う参照'],
            ['U', '更新'],
            ['D', '削除'],
          ].map(([v, t]) => h('option', { value: v, selected: q.op === v }, t)),
        ),
      ),
      h('input', {
        type: 'search',
        cls: 'btn',
        placeholder: 'テーブル・条件で絞り込み',
        'aria-label': 'テーブル・条件で絞り込み',
        value: q.f,
        oninput: (e) => {
          q.f = e.target.value;
          clearTimeout(tm);
          tm = setTimeout(draw, 200);
        },
      }),
      h('button', { cls: 'btn', onclick: csv }, 'CSV出力'),
      info,
    ),
    wrap,
  );
  draw();
  detail();
  void go;
  void colNm;
}
