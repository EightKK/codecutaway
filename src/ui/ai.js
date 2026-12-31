// AI 向けの出力。選択した要素の処理を理解するために必要な情報を、Markdown にまとめる。
import { h, num } from './dom.js';
import { base, both, jp, kd, title } from './kinds.js';
import { G, S, closure } from './model.js';
import { qText, queriesOf } from './query.js';
import { save } from './save.js';
import { canSeq, mermaid, seqModel } from './sequence.js';
import { srcText } from './source.js';
import { around, lockOrder, timeline, txHow, txLabel } from './transaction.js';
import { ctxText, mNode, opNm, opsOf, updatesOf, wtText } from './updates.js';

const ASK = [
  ['', '指定なし', ''],
  [
    'doc',
    '処理内容の説明',
    '次の処理の内容を、業務の担当者にも分かるように説明してください。処理の流れ、更新するテーブルとカラム、主な条件を含めてください。',
  ],
  [
    'rev',
    'レビュー',
    '次の処理をレビューしてください。条件の漏れ、排他制御、トランザクションの範囲、エラー時の動作、性能の観点で、問題になり得る箇所と修正案を示してください。',
  ],
  [
    'chg',
    '変更の影響の確認',
    '次の処理を変更する場合に、影響を受ける箇所と、確認が必要な点を示してください。変更の内容：（ここに記入）',
  ],
  [
    'test',
    'テスト観点の作成',
    '次の処理のテスト観点を、正常系・異常系・境界値・同時実行に分けて一覧にしてください。各観点に、期待する結果を記載してください。',
  ],
];
const PARTS = [
  ['src', 'ソースコード'],
  ['tb', 'テーブル定義'],
  ['upd', '更新内容'],
  ['qry', '参照条件'],
  ['tx', 'トランザクションとロック'],
  ['seq', 'シーケンス図（Mermaid）'],
];
/** 起点から実行する順に並べた、メソッド・関数。 */
function order(root, dbOnly) {
  const down = closure([root.id], 1);
  const reach = dbOnly
    ? (() => {
        const s = new Set();
        const q = [];
        for (const i of down.keys()) {
          if (G.out.get(i).some((e) => e.k === 'db')) {
            s.add(i);
            q.push(i);
          }
        }
        while (q.length) {
          for (const e of G.inn.get(q.pop())) {
            if (down.has(e.s) && !s.has(e.s)) {
              s.add(e.s);
              q.push(e.s);
            }
          }
        }
        return s;
      })()
    : null;
  const o = [];
  const seen = new Set();
  const w = (id) => {
    if (seen.has(id)) {
      return;
    }
    seen.add(id);
    const n = G.N.get(id);
    if ((n.k === 'method' || n.k === 'func') && !n.x && n.f) {
      o.push(n);
    }
    for (const x of around(n)) {
      w(x.id);
    }
    for (const e of G.out
      .get(id)
      .filter((e) => /^(call|http|ref|pub|aop|has|child)$/.test(e.k))
      .sort((a, b) => (a.l || 0) - (b.l || 0))) {
      if (!reach || reach.has(e.t)) {
        w(e.t);
      }
    }
  };
  w(root.id);
  return o;
}

const fence = (f) =>
  /\.java$/.test(f)
    ? 'java'
    : /\.vue$/.test(f)
      ? 'vue'
      : /\.tsx?$/.test(f)
        ? 'ts'
        : /\.jsx?$/.test(f)
          ? 'js'
          : /\.sql$/.test(f)
            ? 'sql'
            : '';
const cell = (s) =>
  String(s ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\n+/g, '<br>');
const table = (H, R) =>
  [`| ${H.join(' | ')} |`, `|${H.map(() => '---').join('|')}|`, ...R.map((r) => `| ${r.map(cell).join(' | ')} |`)].join(
    '\n',
  );
/** 出力する Markdown と、上限のため省略した内容。 */
export function aiText(id, o) {
  const n = G.N.get(id);
  const out = [];
  const drop = [];
  const isT = n.k === 'table' || n.k === 'view' || n.k === 'col';
  const T = isT ? G.N.get(n.k === 'col' ? n.t : id) : null;
  const add = (s) => out.push(s, '');
  const ask = ASK.find((a) => a[0] === o.ask)?.[2];
  if (ask) {
    add(ask);
  }
  add(`# ${kd(n)[0]}：${n.k === 'api' ? n.n : n.k === 'page' ? `${title(n)}（${n.route || n.f}）` : both(n)}`);
  const about = [
    ['プロジェクト', G.r.name],
    [
      '説明',
      (n.d || '')
        .split('\n')
        .map((x) => x.trim())
        .filter((x, i, a) => !a.slice(0, i + 1).some((y) => y[0] === '@'))
        .join(''),
    ],
    ['定義', n.f ? `${n.f}:${n.l}` : ''],
  ].filter((x) => x[1]);
  add(about.map(([a, b]) => `- ${a}：${b}`).join('\n'));
  const roots = isT
    ? G.r.nodes.filter((x) => x.k === 'api' && opsOf(x.id).some((q) => q.t === T.id && /[CUD]/.test(q.op)))
    : ['api', 'method'].includes(n.k)
      ? [n]
      : [...closure([id], 1, true, (x) => G.N.get(x).k === 'api').keys()]
          .map((i) => G.N.get(i))
          .filter((x) => x.k === 'api');
  if (!isT && n.k !== 'api' && roots.length && roots[0] !== n) {
    add('## 呼び出す API\n\n' + roots.map((a) => `- ${a.n}${jp(a) ? `：${jp(a)}` : ''}`).join('\n'));
  }
  if (isT) {
    add(
      `## 登録・更新・削除する API（${roots.length} 件）\n\n` +
        roots
          .map(
            (a) =>
              `- ${a.n}${jp(a) ? `：${jp(a)}` : ''}（${opsOf(a.id)
                .filter((q) => q.t === T.id)
                .map((q) => q.op)
                .join('')}）`,
          )
          .join('\n'),
    );
  }
  const ops = isT ? [{ t: T.id, op: '' }] : opsOf(id).filter((x) => !x.via);
  if (!isT && ops.length) {
    add(
      '## 操作するテーブル\n\nC は登録、R は参照、U は更新、D は削除です。\n\n' +
        table(
          ['テーブル', '論理名', '操作'],
          ops.map((x) => {
            const t = G.N.get(x.t);
            return [t.n, jp(t), x.op + (x.c ? '（推定）' : '')];
          }),
        ),
    );
  }
  if (o.p.seq && canSeq(n)) {
    const m = seqModel(id, { depth: 5, tb: false, fr: true, db: o.db, tx: true, hide: new Set(), lim: 200 });
    if (m.rows > 1) {
      add('## 処理の順序\n\n```mermaid\n' + mermaid(m, title(n)).trim() + '\n```');
    }
  }
  if (o.p.tx) {
    for (const a of roots.slice(0, isT ? 0 : 12)) {
      const t = timeline(a.id);
      const l = lockOrder(t.items);
      if (l.length) {
        add(
          `## トランザクションとロックの順序${roots.length > 1 ? `：${a.n}` : ''}\n\n` +
            table(
              ['順序', 'トランザクション', 'テーブル', 'ロック', '操作', 'メソッド'],
              l.map((x, i) => [
                i + 1,
                x.ctx ? `${x.ctx.n.n}（${txLabel(x.ctx) || txHow(x.ctx.n, 1)}）` : 'なし',
                both(x.t),
                x.lk === 's' ? '共有' : x.lk ? '排他' : '',
                x.op,
                `${x.n.n}:${x.l}`,
              ]),
            ),
        );
      }
    }
  }
  if (o.p.upd) {
    const V = isT
      ? roots.flatMap((a) =>
          updatesOf(a.id).rows.filter((r) => r.t === T.n && (n.k !== 'col' || r.q === n.cn || r.q === '*')),
        )
      : updatesOf(id).rows;
    if (V.length) {
      const LIM = 400;
      add(
        '## 登録・更新する値\n\n' +
          table(
            ['API・処理', 'テーブル', 'カラム', '操作', '値', '条件', '対象の行'],
            V.slice(0, LIM).map((r) => [
              (r.api || r.from)?.n || '',
              r.t,
              r.q === '*' ? '全カラム' : both(G.N.get(`k:${r.t}.${r.q}`) || { n: r.q }),
              opNm(r.op),
              r.txt,
              ctxText(r.ctx).join(' かつ '),
              wtText(r).join(' かつ '),
            ]),
          ),
      );
      if (V.length > LIM) {
        drop.push(`登録・更新する値 ${V.length - LIM} 件`);
      }
    }
  }
  if (o.p.qry && !isT) {
    for (const a of roots.slice(0, 12)) {
      const l = queriesOf(a.id);
      if (l.length) {
        add(
          `## 検索・更新・削除の条件${roots.length > 1 ? `：${a.n}` : ''}\n\n` +
            table(
              ['操作', 'テーブル', '結合条件', '絞り込み条件', 'メソッド'],
              l.slice(0, 150).map((r) => {
                const t = qText(r);
                return [
                  { R: '参照', U: '更新', D: '削除' }[r.op] + (r.lk ? `（${r.lk}）` : ''),
                  t.tb,
                  t.jn,
                  t.wh,
                  `${mNode(r.m)?.n || ''}:${r.l}`,
                ];
              }),
            ),
        );
      }
    }
  }
  if (o.p.tb) {
    const l = ops.map((x) => G.N.get(x.t));
    if (l.length) {
      add(
        '## テーブル定義\n\n' +
          l
            .map(
              (t) =>
                `### ${both(t)}\n\n` +
                table(
                  ['カラム', '論理名', '型', '制約'],
                  t.cols.map((c) => [
                    c.n,
                    c.c || '',
                    c.ty,
                    [
                      c.pk ? '主キー' : '',
                      c.nn && !c.pk ? 'NOT NULL' : '',
                      ...(t.fks || [])
                        .filter((f) => f.cols.length === 1 && f.cols[0] === c.n)
                        .map((f) => `${f.t} を参照`),
                    ]
                      .filter(Boolean)
                      .join('、'),
                  ]),
                ),
            )
            .join('\n\n'),
      );
    }
  }
  if (o.p.src) {
    const ms = isT
      ? [
          ...new Map(
            G.inn
              .get(T.id)
              .filter((e) => e.k === 'db' && /[CUD]/.test(e.op))
              .map((e) => [e.s, G.N.get(e.s)]),
          ).values(),
        ]
      : order(n, o.db);
    let left = o.max - out.join('\n').length;
    let cnt = 0;
    const s = [];
    for (const m of ms) {
      const t = srcText(m);
      if (!t) {
        continue;
      }
      const b = `### ${m.n}\n\n${jp(m) ? jp(m) + '\n\n' : ''}\`${m.f}:${m.l}\`\n\n\`\`\`${fence(m.f)}\n${t}\n\`\`\`\n`;
      if (b.length > left) {
        drop.push(`${m.n}（${base(m.f)}:${m.l}）`);
        continue;
      }
      left -= b.length;
      cnt++;
      s.push(b);
    }
    if (s.length) {
      add(`## ソースコード（${cnt} 件、実行する順）\n\n` + s.join('\n'));
    }
    if (drop.length) {
      add(
        `## 省略した内容\n\n文字数の上限を超えるため、次の内容は含めていません。\n\n` +
          drop
            .slice(0, 200)
            .map((x) => `- ${x}`)
            .join('\n'),
      );
    }
  }
  return { text: out.join('\n').trim() + '\n', drop };
}

export function aiDialog(id) {
  S.ai ??= { p: { src: 1, tb: 1, upd: 1, qry: 1, tx: 1, seq: 1 }, ask: '', db: true, max: 100000 };
  const o = S.ai;
  const n = G.N.get(id);
  const ta = h('textarea', { readonly: true, 'aria-label': '出力する内容', cls: 'aix' });
  const st = h('span', { cls: 'sub', role: 'status' });
  let r;
  const run = () => {
    st.textContent = '作成中です。';
    setTimeout(() => {
      r = aiText(id, o);
      ta.value = r.text;
      ta.scrollTop = 0;
      st.textContent =
        `${num(r.text.length)} 文字` +
        (r.drop.length ? `。上限を超えるため、${num(r.drop.length)} 件を省略しました。` : '');
    }, 20);
  };
  const cp = h(
    'button',
    {
      cls: 'btn pri',
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(ta.value);
        } catch {
          ta.select();
          document.execCommand('copy');
        }
        cp.textContent = 'コピーしました';
        setTimeout(() => {
          cp.textContent = 'コピー';
        }, 1800);
      },
    },
    'コピー',
  );
  const d = h(
    'dialog',
    { cls: 'aid' },
    h('h2', null, `AI向けの出力：${title(n)}`),
    h(
      'p',
      { cls: 'sub' },
      '処理の内容を理解するために必要な情報を、Markdown 形式でまとめます。社外のサービスに貼り付ける場合は、ソースコードの取り扱いの規則を確認してください。',
    ),
    h(
      'div',
      { cls: 'aio' },
      h(
        'label',
        null,
        '依頼文',
        h(
          'select',
          {
            onchange: (e) => {
              o.ask = e.target.value;
              run();
            },
          },
          ASK.map(([v, t]) => h('option', { value: v, selected: o.ask === v }, t)),
        ),
      ),
      h(
        'label',
        null,
        '文字数の上限',
        h(
          'select',
          {
            onchange: (e) => {
              o.max = +e.target.value;
              run();
            },
          },
          [30000, 60000, 100000, 200000, 1000000].map((v) =>
            h('option', { value: v, selected: o.max === v }, v === 1000000 ? 'なし' : num(v)),
          ),
        ),
      ),
      h(
        'label',
        null,
        h('input', {
          type: 'checkbox',
          checked: o.db,
          onchange: (e) => {
            o.db = e.target.checked;
            run();
          },
        }),
        'テーブルの操作につながる処理のみ',
      ),
    ),
    h(
      'div',
      { cls: 'aio' },
      PARTS.map(([k, t]) =>
        h(
          'label',
          null,
          h('input', {
            type: 'checkbox',
            checked: !!o.p[k],
            onchange: (e) => {
              o.p[k] = e.target.checked ? 1 : 0;
              run();
            },
          }),
          t,
        ),
      ),
    ),
    ta,
    h(
      'div',
      { cls: 'act' },
      st,
      h('span', { cls: 'sp' }),
      h('button', { cls: 'btn', onclick: () => d.close() }, '閉じる'),
      h(
        'button',
        {
          cls: 'btn',
          onclick: () =>
            save(
              new Blob([ta.value], { type: 'text/markdown' }),
              `${title(n)
                .replace(/[\\/:*?"<>|\s]+/g, '_')
                .replace(/^_+/, '')}.md`,
            ),
        },
        '保存',
      ),
      cp,
    ),
  );
  d.onclose = () => d.remove();
  document.body.append(d);
  d.showModal();
  run();
}
