// 「概要」の画面。
import { h, num } from './dom.js';
import { badge, lang, sub, title } from './kinds.js';
import { G } from './model.js';
import { go } from './navigate.js';
import { bodyEl } from './shell.js';
import { opsOf } from './updates.js';

export function sumTab() {
  const N = G.r.nodes;
  const c = (f) => N.filter(f).length;
  const s = G.r.stat;
  const E = G.r.edges.filter((e) => ['call', 'http', 'db'].includes(e.k));
  const g = E.filter((e) => e.c).length;
  const top = (k, t, f) =>
    h(
      'section',
      null,
      h('h2', null, t),
      h(
        'div',
        { cls: 'card' },
        h(
          'ul',
          { cls: 'rel' },
          N.filter((n) => n.k === k)
            .map((n) => [f(n), n])
            .filter((x) => x[0])
            .sort((a, b) => b[0] - a[0])
            .slice(0, 10)
            .map(([v, n]) =>
              h(
                'li',
                null,
                badge(n),
                h('button', { cls: 'lnk', onclick: () => go(n.id) }, title(n)),
                h('span', { cls: 'sub' }, sub(n)),
                h('small', null, num(v)),
              ),
            ),
        ),
      ),
    );
  bodyEl.replaceChildren(
    h(
      'div',
      { cls: 'full' },
      h(
        'section',
        null,
        h('h2', null, '件数'),
        h(
          'div',
          { cls: 'nums' },
          [
            ['画面', c((n) => n.k === 'page')],
            ['部品', c((n) => n.k === 'comp')],
            ['画面の操作', c((n) => n.k === 'event')],
            ['画面側の関数', c((n) => n.k === 'func')],
            ['API', c((n) => n.k === 'api')],
            [`${lang()}のメソッド`, c((n) => n.k === 'method')],
            ['テーブル', c((n) => n.k === 'table' && !n.fl)],
            ...(G.r.nodes.some((n) => n.fl) ? [['ファイル', c((n) => n.fl)]] : []),
            ['ビュー', c((n) => n.k === 'view')],
            ['カラム', G.cols.filter((x) => !x.unk).length],
          ].map(([t, v]) => h('div', null, h('b', null, num(v)), h('span', null, t))),
        ),
      ),
      h(
        'section',
        null,
        h('h2', null, '解析の状況'),
        h(
          'table',
          { cls: 't card' },
          [
            [
              '読み込んだファイル',
              [
                s.java || !s.py ? `Java ${num(s.java)}、クラスファイル ${num(s.classes)}` : '',
                s.py ? `Python ${num(s.py.files)}` : '',
                `画面 ${num(s.front)}`,
                `SQL ${num(s.sql)}`,
              ]
                .filter(Boolean)
                .join('、'),
            ],
            ...(s.py
              ? [
                  [
                    'Python の呼び出し先の特定',
                    `特定 ${num(s.py.ok)} 件（${((s.py.ok / Math.max(1, s.py.ok + s.py.guess + s.py.un)) * 100).toFixed(1)}%）、推定 ${num(s.py.guess)} 件、特定できない ${num(s.py.un)} 件。外部ライブラリーと標準の処理の呼び出し ${num(s.py.ext)} 件は含みません。`,
                  ],
                ]
              : []),
            ['解析日時・所要時間', `${new Date(G.r.at).toLocaleString('ja-JP')}（${(G.r.ms / 1000).toFixed(1)} 秒）`],
            [
              '呼び出し・リクエスト・テーブル操作',
              `${num(E.length)} 件。このうち推定は ${num(g)} 件（${((g / Math.max(1, E.length)) * 100).toFixed(1)}%）`,
            ],
          ].map(([a, b]) => h('tr', null, h('th', null, a), h('td', null, b))),
        ),
      ),
      h(
        'section',
        null,
        h('h2', null, '表示の見方'),
        h(
          'ul',
          null,
          h('li', null, '実線は、ソースとクラスファイルから特定した呼び出しです。'),
          h(
            'li',
            null,
            '破線と「推定」は、実装クラスやテーブルの候補が複数あるなど、実行時の条件によって変わる呼び出しです。',
          ),
          h(
            'li',
            null,
            'リフレクション、設定ファイルによる呼び出し、データベースのトリガーの中の処理は、呼び出し関係に含みません。',
          ),
          h(
            'li',
            null,
            '「更新内容」の値は、ソースから求めた式です。実際の値は、入力内容とデータベースの内容によって決まります。',
          ),
        ),
      ),
      top('table', '操作しているメソッドが多いテーブル', (n) => G.inn.get(n.id).filter((e) => e.k === 'db').length),
      top('api', '操作するテーブルが多い API', (n) => new Set(opsOf(n.id).map((o) => o.t)).size),
    ),
  );
}
