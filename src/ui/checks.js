// 未特定の箇所の一覧。
import { more } from './detail.js';
import { h, num } from './dom.js';
import { base, both, sub, title } from './kinds.js';
import { G } from './model.js';
import { go } from './navigate.js';
import { bodyEl } from './shell.js';

// ---------- 要確認・概要 ----------
export function checks() {
  if (G.chk) {
    return G.chk;
  }
  const I = G.r.issues;
  const by = (...k) => I.filter((x) => k.includes(x.k)).map((x) => ({ m: x.m, id: x.id, f: x.f, l: x.l }));
  const N = G.r.nodes;
  const row = (n, m) => ({ m: m || title(n), id: n.id, f: n.f, l: n.l, d: sub(n) });
  const L = [
    [
      'noclass',
      'クラスファイルがない・古い',
      '現在のソースと解析結果が異なる可能性があります。ビルドしてから、もう一度解析してください。',
      by('noclass', 'stale'),
    ],
    [
      'url',
      'リクエスト先を特定できない呼び出し',
      'URL が実行時に決まるか、対応する API が読み込んだソースにありません。',
      by('url', 'noapi'),
    ],
    [
      'pycall',
      '呼び出し先を特定できない箇所（Python）',
      '引数・戻り値などの型を特定できないため、呼び出し先を決められません。型ヒントを付けると、特定できるようになります。外部ライブラリーの処理を呼び出している場合もあります。',
      by('pycall'),
    ],
    [
      'pydyn',
      '名前が実行時に決まる呼び出し（Python）',
      'getattr・exec・eval・importlib による呼び出しは、呼び出し先を解析していません。ソースを確認してください。',
      by('pydyn'),
    ],
    [
      'table',
      'テーブル・ビューを特定できない箇所',
      'テーブル名や SQL が実行時に決まるか、ビューの定義がありません。',
      by('table', 'sql', 'view'),
    ],
    [
      'col',
      'カラムを特定できない登録・更新',
      '登録・更新するカラムが実行時に決まる箇所です。',
      G.cols
        .filter((c) => c.unk)
        .flatMap((c) =>
          G.inn
            .get(c.id)
            .map((e) => ({ m: `${G.N.get(e.s).n} → ${both(G.N.get(c.t))}`, id: e.s, f: G.N.get(e.s).f, l: e.l })),
        ),
    ],
    ['aop', '対象を特定できない AOP', '', by('aop')],
    [
      'read',
      '読み取れないファイル・フォルダ',
      'ほかのアプリケーションで使用中のファイルと、アクセス権がないフォルダは、解析結果に含まれません。原因を解消してから、もう一度解析してください。',
      by('read'),
    ],
    ['parse', '解析できないファイル', '', by('parse')],
    [
      'limit',
      '一部だけを解析した処理',
      '呼び出しの経路が多いため、解析を途中で終了しました。テーブルの更新が不足している可能性があります。ソースを確認してください。',
      by('limit'),
    ],
    [
      'nouse',
      '画面から呼び出していない API',
      '他システムが使用している場合もあります。',
      N.filter((n) => n.nu).map((n) => row(n, n.n)),
    ],
    [
      'dead',
      'どこからも呼び出していないメソッド',
      'フレームワークや設定ファイルから呼び出している場合もあります。インターフェースの実装と、値の取得・設定だけのメソッドは除いています。',
      N.filter(
        (n) =>
          n.k === 'method' &&
          !n.x &&
          !n.ab &&
          !n.en &&
          !n.ov &&
          !n.a?.some((a) =>
            /^@(Bean|Mapping|ExceptionHandler|Around|Before|After|InitBinder|ModelAttribute|PreDestroy)/.test(a),
          ) &&
          !/コンストラクタ(\(|$)|static初期化$|\.モジュールの処理$|\.__init__$/.test(n.n) &&
          !G.inn.get(n.id).length,
      ).map((n) => row(n)),
    ],
    [
      'notbl',
      '操作している箇所がないテーブル・ビュー',
      '',
      N.filter((n) => (n.k === 'table' || n.k === 'view') && !G.inn.get(n.id).length).map((n) => row(n)),
    ],
  ];
  return (G.chk = L.map(([k, t, d, rows]) => ({ k, t, d, rows })).filter((x) => x.rows.length));
}

export function checkTab() {
  const c = checks();
  bodyEl.replaceChildren(
    h(
      'div',
      { cls: 'full' },
      c.length
        ? c.map((x) =>
            h(
              'section',
              null,
              h('h2', null, `${x.t}（${num(x.rows.length)} 件）`),
              x.d ? h('p', null, x.d) : null,
              h(
                'div',
                { cls: 'card' },
                more(
                  x.rows,
                  (r) =>
                    h(
                      'li',
                      null,
                      h(
                        'span',
                        { style: 'min-width:0' },
                        r.id
                          ? h('button', { cls: 'lnk', onclick: () => go(r.id, r.d === undefined ? r.l : 0) }, r.m)
                          : r.m,
                        r.d ? h('div', { cls: 'sub' }, r.d) : null,
                      ),
                      h('small', null, r.f ? `${base(r.f)}:${r.l || 1}` : ''),
                    ),
                  30,
                ),
              ),
            ),
          )
        : h('p', null, '確認が必要な箇所はありません。'),
    ),
  );
}
