// 共通化の候補の、AI 向けの出力。
import { checkField, limitField, outputDialog, selectField } from './ai-dialog.js';
import { CAUTION, DIFF_KINDS, kindName, updateDiff, updateName } from './dup-model.js';
import { both, title } from './kinds.js';
import { sourceBlock, table } from './markdown.js';
import { G, S } from './model.js';
import { commands, testsOf } from './tests.js';

const at = (n, l = n.l) => `${n.f}:${l}`;
/** 要素を直接呼び出している要素。 */
export const usersOf = (n) =>
  [
    ...new Set(
      G.inn
        .get(n.id)
        .filter((e) => /^(call|ref|http|has|child)$/.test(e.k) && e.s !== n.id)
        .map((e) => e.s),
    ),
  ].map((i) => G.N.get(i));

/** 候補の名称。 */
export const dupName = (g) => (g.t ? updateName(g) : `${title(g.l[0])} ほか ${g.l.length - 1} 件`);

/** 表の値。表示が崩れないように、文字列の両端の空白と改行を区別できる形にする。 */
const code = (x) => (x ? '`' + x.replace(/`/g, "'").replace(/\n/g, '\\n') + '`' : '');

function codeText(g) {
  const out = [
    [
      `- 種類：コードの重複（${kindName(g)}）`,
      `- 行数：${g.lines} 行 × ${g.l.length} 件（共通化した場合に減る行数の目安 ${g.gain} 行）`,
      g.areas.length > 1 ? `- 業務・機能：${g.areas.join('、')}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    table(
      ['番号', 'メソッド・関数', '位置', '呼び出し元'],
      g.l.map((n, i) => [
        i + 1,
        both(n),
        at(n),
        usersOf(n)
          .map((x) => title(x))
          .join('、'),
      ]),
    ),
  ];
  if (g.diffs.length) {
    out.push(
      '相違点：',
      table(
        ['種類', ...g.l.map((_, i) => `番号 ${i + 1}`)],
        g.diffs.map(([k, l]) => [DIFF_KINDS[k], ...l.map(code)]),
      ),
    );
  }
  if (g.calls) {
    out.push(
      '呼び出し先（名前が同じ場合も、別の処理を呼び出していることがあります）：',
      table(
        ['番号', '呼び出し先'],
        g.calls.map((l, i) => [i + 1, l.map((x) => G.N.get(x).n).join('、')]),
      ),
    );
  }
  return out;
}

function updateText(g) {
  const out = [
    [
      '- 種類：更新内容の重複',
      `- 異なる内容：${updateDiff(g) || 'なし'}`,
      g.areas.length > 1 ? `- 業務・機能：${g.areas.join('、')}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    table(
      ['番号', 'メソッド・SQL', '位置', '起点の API・処理', '対象の行', '条件'],
      g.l.map((p, i) => [
        i + 1,
        both(p.n),
        at(p.n, p.l),
        p.by.map((x) => G.N.get(x).n).join('、'),
        p.wt.join(' かつ '),
        p.ctx.join(' かつ '),
      ]),
    ),
    '設定する値：',
    table(
      ['カラム', ...g.l.map((_, i) => `番号 ${i + 1}`)],
      g.cols.map((c) => [
        both(G.N.get(`k:${g.t}.${c}`) || { n: c }),
        ...g.l.map((p) => (p.cols.get(c) || []).join('、')),
      ]),
    ),
  ];
  return out;
}

/**
 * 候補の説明。src は、含めるソースコード（'one'：先頭の1件だけ、'all'：すべて、''：なし）。
 * 構造が同じ場合は、1件のソースと相違点から、ほかの箇所の内容もわかる。
 */
export function dupText(g, src) {
  const out = g.t ? updateText(g) : codeText(g);
  const l = [...new Map(g.l.map((x) => (g.t ? x.n : x)).map((n) => [n.id, n])).values()];
  for (const n of src === 'all' || (src && g.t) ? l : src ? l.slice(0, 1) : []) {
    out.push(
      sourceBlock(n).replace(
        /^### .*\n+/,
        `ソースコード（番号 ${1 + g.l.findIndex((x) => (x.n?.id || x.id) === n.id)}）：\n\n`,
      ),
    );
  }
  return out
    .filter(Boolean)
    .map((x) => x.trim())
    .join('\n\n');
}

const ASK = [
  [
    'plan',
    '共通化の案の作成',
    '次の重複した処理を共通化する案を作成してください。共通化した処理の名前・置き場所・引数、各箇所の変更後のソースコード、影響を受ける呼び出し元、確認するテストを示してください。共通化しないほうがよい場合は、理由を示してください。',
  ],
  [
    'judge',
    '共通化の可否の判断',
    '次の重複した処理を、共通化するべきかを判断してください。処理の目的が同じか、今後も同じ理由で変更されるか、異なる点が意図した違いかを確認し、判断の理由を示してください。',
  ],
  ['', '指定なし', ''],
];
/** 1つの候補の出力。 */
export function dupItemText(g, o) {
  const ask = ASK.find((a) => a[0] === o.ask)?.[2];
  const ns = g.l.map((x) => (g.t ? x.n : x));
  const tests = [...new Map(ns.flatMap((n) => testsOf(n.id)).map(([t, r]) => [t.id, [t, r]])).values()].filter(
    ([, r]) => r < 2,
  );
  const head = [ask, `# 共通化の候補：${dupName(g)}`, CAUTION].filter(Boolean).join('\n\n');
  const tail = tests.length
    ? '## 対象の処理を実行するテスト\n\n' +
      commands(tests.map(([t]) => t))
        .map(([n, c]) => `- ${n}：\`${c}\``)
        .join('\n')
    : '';
  const drop = [];
  let body = dupText(g, o.src ? 'all' : '');
  if (o.src && head.length + body.length + tail.length > o.max) {
    drop.push('2件目以降のソースコード');
    body = dupText(g, 'one');
    if (head.length + body.length + tail.length > o.max) {
      drop.push('1件目のソースコード');
      body = dupText(g, '');
    }
  }
  return { text: [head, body, tail].filter(Boolean).join('\n\n') + '\n', drop };
}

export function dupDialog(g) {
  const o = (S.aiDup ??= { ask: 'plan', src: true, max: 100000 });
  outputDialog({
    title: `AI向けの出力：${dupName(g)}`,
    lead: '共通化の候補に該当する箇所、相違点、呼び出し元、テストを、Markdown 形式でまとめます。',
    name: `共通化の候補_${dupName(g)}`,
    make: () => dupItemText(g, o),
    fields: (run) => [
      [
        selectField('依頼文', ASK, o.ask, (v) => {
          o.ask = v;
          run();
        }),
        limitField(o, run),
        checkField('ソースコードを含める', o.src, (v) => {
          o.src = v;
          run();
        }),
      ],
    ],
  });
}
