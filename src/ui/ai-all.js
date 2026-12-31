// AI 向けの出力（全体）。解析結果の全体から、選択した内容を Markdown にまとめる。
import { checkField, limitField, outputDialog, selectField } from './ai-dialog.js';
import { areaName } from './areas.js';
import { checks } from './checks.js';
import { pagesOf } from './crud.js';
import { KINDS, areaModel, areaPairs, cyclesOf, depModel, edgesOf } from './deps.js';
import { crud } from './detail.js';
import { CAUTION, dupModel } from './dup-model.js';
import { dupName, dupText } from './dup-text.js';
import { both, jp, lang, title } from './kinds.js';
import { row, table, tableHead } from './markdown.js';
import { metricOf } from './metric.js';
import { G, S, closure } from './model.js';
import { isTrivial, testsOf } from './tests.js';
import { reversed } from './transaction.js';
import { opsOf } from './updates.js';

/** 依頼文と、一緒に選択する内容。[記号, 名称, 依頼文, 内容] */
const ASK = [
  [
    'ref',
    'リファクタリングの提案',
    '次の解析結果をもとに、リファクタリングする箇所を、優先順位を付けて提案してください。箇所ごとに、変更する内容、期待する効果、影響を受ける箇所、確認するテストを示してください。共通化の候補は機械的に検出したものです。共通化しないほうがよいものは、理由とともに除外してください。',
    ['dup', 'met', 'dep'],
  ],
  [
    'risk',
    '問題になり得る箇所の確認',
    '次の解析結果をもとに、不具合や性能の問題につながる可能性がある箇所を、重要な順に示してください。箇所ごとに、想定される問題、確認する方法、修正案を示してください。',
    ['dup', 'met', 'dep', 'lock', 'test', 'check'],
  ],
  [
    'doc',
    'システムの構成の説明',
    '次の解析結果をもとに、このシステムの構成を、初めて担当する開発者にも分かるように説明してください。主な業務、画面・API・テーブルの対応、業務の間の依存を含めてください。',
    ['page', 'api', 'tbl', 'dep'],
  ],
  ['', '指定なし', '', ['page', 'api', 'tbl', 'dep', 'met', 'dup']],
];
const at = (n, l = n.l) => (n.f ? `${n.f}:${l || 1}` : '');
const names = (l) => l.map((n) => title(n)).join('、');
const start = () => G.r.nodes.filter((n) => n.k === 'api' || (n.k === 'method' && n.en));

/** 表の内容。[見出し, 説明, 列, 行] の一覧を返す。 */
const PARTS = {
  page: [
    '画面の一覧',
    () => [
      [
        '画面の一覧',
        '',
        ['画面', 'パス', '位置', '呼び出す API'],
        G.r.nodes
          .filter((n) => n.k === 'page')
          .map((n) => [
            title(n),
            n.route || '',
            n.f,
            [...closure([n.id], 1, true, (x) => G.N.get(x).k === 'api').keys()]
              .map((i) => G.N.get(i))
              .filter((x) => x.k === 'api')
              .map((x) => x.n)
              .join('、'),
          ]),
      ],
    ],
  ],
  api: [
    'API とテーブルの対応（CRUD）',
    () => [
      [
        'API・定期処理とテーブルの対応',
        'テーブルの操作は、C が登録、R が参照、U が更新、D が削除です。',
        ['API・処理', '説明', '位置', '呼び出し元の画面', 'テーブルの操作'],
        start().map((n) => {
          const m = new Map();
          for (const o of opsOf(n.id)) {
            if (!o.via) {
              m.set(o.t, crud((m.get(o.t) || '') + o.op));
            }
          }
          return [
            n.n,
            jp(n),
            at(n),
            names(pagesOf(n.id)),
            [...m].map(([t, o]) => `${G.N.get(t).n}（${o}）`).join('、'),
          ];
        }),
      ],
    ],
  ],
  tbl: [
    'テーブル定義',
    () => [
      [
        'テーブル定義',
        '',
        ['テーブル', '論理名', '主キー', 'カラム', '外部キー'],
        G.r.nodes
          .filter((n) => (n.k === 'table' || n.k === 'view') && !n.fl)
          .map((t) => [
            t.n,
            jp(t),
            t.cols
              .filter((c) => c.pk)
              .map((c) => c.n)
              .join('、'),
            t.cols.map((c) => `${c.n}${c.ty ? ` ${c.ty}` : ''}${c.c ? `（${c.c}）` : ''}`).join('、'),
            (t.fks || []).map((f) => `${f.cols.join(', ')} → ${f.t}`).join('、'),
          ]),
      ],
    ],
  ],
  dep: ['業務間の依存と循環', depParts],
  met: [
    '複雑なメソッド・関数',
    () => {
      // 継承などで、同じ位置のメソッドを複数の要素として登録している場合は、1つにする
      const l = [
        ...new Map(
          G.r.nodes
            .filter((n) => n.cx && !n.x && (n.k === 'method' || n.k === 'func'))
            .map((n) => [`${at(n)} ${n.n.split('.').pop()}`, n]),
        ).values(),
      ];
      const top = l.sort((a, b) => b.cx - a.cx || (a.n < b.n ? -1 : 1));
      const high = top.filter((n) => n.cx > 10);
      return [
        [
          '複雑なメソッド・関数',
          high.length
            ? `複雑度が 10 を超える ${high.length} 件（全体 ${l.length} 件）です。`
            : `複雑度が 10 を超えるものはありません。全体 ${l.length} 件のうち、複雑度の大きい 10 件です。`,
          ['メソッド・関数', '位置', '複雑度', '行数', '呼び出し元', '呼び出し先', 'テーブル'],
          (high.length ? high : top.slice(0, 10)).map((n) => {
            const m = metricOf(n);
            return [both(n), at(n), m.cx, m.ln, m.in, m.out, m.tb];
          }),
        ],
      ];
    },
  ],
  dup: ['共通化の候補', null],
  lock: [
    'デッドロックの可能性',
    () => [
      [
        'デッドロックの可能性がある組み合わせ',
        '2つのテーブルを、逆の順序でロックまたは更新する処理の組み合わせです。実行時に対象の行が重ならない場合も含みます。',
        ['テーブル1', 'テーブル2', '1 → 2 の順の処理', '2 → 1 の順の処理'],
        reversed().map((r) => [both(r.x), both(r.y), names(r.a.map((x) => x[0])), names(r.b.map((x) => x[0]))]),
      ],
    ],
  ],
  test: [
    'テストがない API・メソッド',
    () => {
      if (!G.r.tests) {
        return [['テストがない API・メソッド', 'テストコードを解析していないため、確認できません。', [], []]];
      }
      const none = (n) => !testsOf(n.id).some(([, r]) => r < 2);
      const writes = (n) => new Set(opsOf(n.id).flatMap((o) => (/[CUD]/.test(o.op) ? [o.t] : []))).size;
      return [
        [
          'テストがない API（登録・更新・削除を行うもの）',
          '',
          ['API', '説明', '位置', '登録・更新・削除するテーブルの数'],
          G.r.nodes
            .filter((n) => n.k === 'api' && !n.xt && !n.nt && writes(n) && none(n))
            .map((n) => [n.n, jp(n), at(n), writes(n)])
            .sort((a, b) => b[3] - a[3]),
        ],
        [
          'テストがない、複雑度が 10 を超えるメソッド',
          '',
          ['メソッド', '位置', '複雑度'],
          G.r.nodes
            .filter((n) => n.k === 'method' && !isTrivial(n) && n.cx > 10 && none(n))
            .sort((a, b) => b.cx - a.cx)
            .map((n) => [both(n), at(n), n.cx]),
        ],
      ];
    },
  ],
  check: [
    '要確認の項目',
    () => checks().map((c) => [`要確認：${c.t}`, c.d, ['内容', '位置'], c.rows.map((r) => [r.m, at(r)])]),
  ],
};
const ORDER = Object.keys(PARTS);

/** 業務の間の依存、循環する依存、複数の業務が更新するテーブル。 */
function depParts() {
  const { units } = depModel();
  const { names: areas, shared } = areaModel();
  const kinds = new Set(KINDS.map(([k]) => k));
  const out = [];
  if (areas.length) {
    out.push([
      '業務・機能の間の依存',
      '業務・機能は、フォルダ名と依存関係から判定しています。件数は、依存するクラス・ファイル・テーブルの組の数です。',
      ['依存元', '依存先', '件数', '逆方向の件数'],
      [...areaPairs(kinds)]
        .map(([k, l]) => [...k.split('\n'), l.length])
        .filter(([a, b]) => a !== b)
        .sort((a, b) => b[2] - a[2])
        .map(([a, b, n], _, all) => [areaName(a), areaName(b), n, all.find((x) => x[0] === b && x[1] === a)?.[2] || 0]),
    ]);
    out.push([
      '複数の業務・機能が更新するテーブル',
      '',
      ['テーブル', '更新する業務・機能（クラス・ファイルの数）'],
      shared.map(([t, l]) => [units.get(t).n, l.map(([a, ids]) => `${areaName(a)}（${ids.length}）`).join('、')]),
    ]);
  }
  const ids = [...units.values()].filter((u) => u.kind !== 'table').map((u) => u.id);
  const own = new Set(ids);
  out.push([
    '循環する依存',
    '相互に依存しているクラス・ファイルの組です。',
    ['件数', 'クラス・ファイル'],
    cyclesOf(
      ids,
      edgesOf(kinds, (id) => own.has(id)),
    ).map((l) => [l.length, l.map((id) => units.get(id).f || units.get(id).n).join('、')]),
  ]);
  return out;
}

/** 件数と、解析の状況。 */
function summary() {
  const c = (f) => G.r.nodes.filter(f).length;
  return [
    `# 解析結果：${G.r.name}`,
    [
      `CodeCutaway が ${new Date(G.r.at).toLocaleString('ja-JP')} にソースコードを解析した結果です。`,
      '位置は、解析したフォルダを基準とする「ファイル:行」です。必要に応じて、該当するソースコードを確認してください。',
      'リフレクションと設定ファイルによる呼び出し、データベースのトリガーの中の処理は、呼び出しの関係に含みません。',
    ].join('\n'),
    table(
      ['種類', '件数'],
      [
        ['画面', c((n) => n.k === 'page')],
        ['画面側の関数', c((n) => n.k === 'func')],
        ['API', c((n) => n.k === 'api')],
        [`${lang()}のメソッド`, c((n) => n.k === 'method')],
        ['テーブル・ビュー', c((n) => (n.k === 'table' || n.k === 'view') && !n.fl)],
      ].filter(([, n]) => n),
    ),
  ].join('\n\n');
}

/** 上限の範囲で行を追加し、入らない行の数を記録する。 */
function limited(list, room, drop, make) {
  const out = [];
  let used = 0;
  let lost = 0;
  for (const x of list) {
    const t = make(x);
    // 途中を省略しないように、上限を超えた後の行は、短い場合も含めない
    if (lost || used + t.length + 1 > room) {
      lost++;
      continue;
    }
    used += t.length + 1;
    out.push(t);
  }
  drop.push(...Array(lost).fill(0));
  return { out, lost };
}
const lostNote = (n) => (n ? `\n\n文字数の上限を超えるため、${n} 件を省略しました。` : '');

function tableText([name, note, H, R], room, drop) {
  const head = `## ${name}${H.length ? `（${R.length} 件）` : ''}\n\n${note ? note + '\n\n' : ''}`;
  if (!R.length) {
    return head + (H.length ? '該当するものはありません。' : '');
  }
  const { out, lost } = limited(R, room - head.length - tableHead(H).length, drop, row);
  return head.trim() + (out.length ? `\n\n${[tableHead(H), ...out].join('\n')}` : '') + lostNote(lost);
}

function dupPart(m, src, room, drop) {
  const l = [...m.upd, ...m.code];
  const head = [
    `## 共通化の候補（${l.length} 件）`,
    CAUTION,
    G.r.nosrc ? 'ソースコードを含まない解析結果のため、コードの重複は確認できません。' : '',
    l.length ? '更新内容の重複、コードの重複（減らせる行数が多い順）の順に示します。' : '該当するものはありません。',
  ]
    .filter(Boolean)
    .join('\n\n');
  const list = l.map((g, i) => [g, i]);
  const { out, lost } = limited(
    list,
    room - head.length,
    drop,
    ([g, i]) => `### 候補 ${i + 1}：${dupName(g)}\n\n${dupText(g, src ? 'one' : '')}\n`,
  );
  return head + (out.length ? `\n\n${out.join('\n').trim()}` : '') + lostNote(lost);
}

/** 出力する Markdown と、上限のため省略した内容。step は進捗の表示（途中で中止する場合は false を返す）。 */
export async function aiAllText(o, step) {
  const ask = ASK.find((a) => a[0] === o.ask)?.[2];
  const out = [ask, summary()].filter(Boolean);
  const drop = [];
  const jobs = [];
  for (const k of ORDER.filter((x) => o.p[x])) {
    if (k === 'dup') {
      const m = await dupModel(step);
      if (!m) {
        return null;
      }
      jobs.push((room) => dupPart(m, o.src, room, drop));
    } else {
      jobs.push(...PARTS[k][1]().map((t) => (room) => tableText(t, room, drop)));
    }
  }
  // 残りの文字数を、残りの内容で等分する。使用しなかった分は、後の内容で使用する
  jobs.forEach((f, i) => {
    out.push(f((o.max - out.join('\n\n').length) / (jobs.length - i)));
  });
  return { text: out.join('\n\n').trim() + '\n', drop };
}

const pick = (ask) => Object.fromEntries(ASK.find((a) => a[0] === ask)[3].map((k) => [k, 1]));
/** 全体の出力の画面を開く。ask は、最初に選択する依頼文。 */
export function aiAllDialog(ask) {
  const o = (S.aiAll ??= { ask: 'ref', p: pick('ref'), src: true, max: 100000 });
  if (ask !== undefined && ask !== o.ask) {
    Object.assign(o, { ask, p: pick(ask) });
  }
  outputDialog({
    title: `AI向けの出力（全体）：${G.r.name}`,
    lead: '選択した内容を、Markdown 形式でまとめます。開発ツールの AI には、「保存」で保存したファイルを、ソースコードと一緒に読み込ませてください。',
    name: `${G.r.name}_解析結果`,
    make: (step) => aiAllText(o, step),
    fields: (run) => [
      [
        selectField('依頼文', ASK, o.ask, (v) => {
          Object.assign(o, { ask: v, p: pick(v) });
          run(true);
        }),
        limitField(o, run),
        checkField('共通化の候補のソースコードを含める', o.src, (v) => {
          o.src = v;
          run();
        }),
      ],
      ORDER.map((k) =>
        checkField(PARTS[k][0], !!o.p[k], (v) => {
          o.p[k] = v ? 1 : 0;
          run();
        }),
      ),
    ],
  });
}
