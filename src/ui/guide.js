// 使い方。調べる目的から、使用する画面と手順を案内し、対象の要素を設定した状態で画面を開く。
import { licenseNote } from './license.js';
import { aiAllDialog } from './ai-all.js';
import { aiDialog } from './ai.js';
import { h } from './dom.js';
import { addTargets } from './impact.js';
import { badge, jp, sub, title } from './kinds.js';
import { layout } from './layout.js';
import { G, S } from './model.js';
import { go, openAs } from './navigate.js';
import { saveDialog } from './save.js';
import { finder, marks, openTab, screenName } from './shell.js';
import { stateCols } from './state.js';

const T = ['table', 'view'];
const C = ['col'];
const TC = [...C, ...T];
const API = ['api', 'method'];
const FRONT = ['page', 'event', 'comp', 'func'];
const ANY = [...FRONT, 'module', ...API, ...TC];
const KN = {
  col: 'カラム',
  table: 'テーブル',
  view: 'ビュー',
  api: 'API',
  method: 'メソッド',
  page: '画面',
  event: '画面の操作',
  comp: '部品',
  func: '画面側の関数',
  module: 'モジュール',
};
const clear = (o, v) => {
  if (o) {
    Object.assign(o, v);
  }
};
const crudCol = (id) => {
  const n = G.N.get(id);
  S.crudU = 'col';
  S.crudTb = n.t || n.id;
  S.crudBy = 'api';
  S.crudF = '';
  S.crudT = n.k === 'col' ? n.cn : '';
  S.crudW = false;
  openAs('crud', id);
};
/**
 * 目的の一覧。
 * t：目的、w：検索に使う語、tab：使用する画面、k：対象にできる要素の種類（ない場合は対象が不要）、opt：対象を選択せずに開ける、ok：対象の追加の条件、
 * open：画面を開く処理、s：手順、n：注意、rel：関連する目的
 */
const P = [
  {
    g: 'データ',
    id: 'upd',
    t: 'カラムの値が、どこから、どのような値で更新されるかを調べる',
    w: '登録 設定 項目 書き込み 取得元 代入 値がおかしい 不正',
    tab: 'upd',
    k: TC,
    open: (id) => {
      S.updF = '';
      S.updS = '';
      openAs('upd', id);
    },
    s: [
      '「API・処理」で、更新する処理を確認します。',
      '「値」と「取得元」で、設定する値と、その値が画面の入力・別のテーブル・固定値のどれかを確認します。',
      '「条件・対象の行」で、更新する条件と、対象になる行を確認します。',
      '「ソース」を選択し、該当する行を表示します。',
    ],
    n: '同じ内容は、構造図でカラムを選択し、詳細の「設定される値」でも確認できます。',
    rel: ['crudc', 'st', 'imp'],
  },
  {
    g: 'データ',
    id: 'scr',
    t: '画面の項目に入力した値が、どのカラムに登録されるかを調べる',
    w: '画面イメージ 画面項目 項目一覧 入力 登録先 画面設計書 レイアウト 取得元 表示 画面遷移 移動先 リンク タブ',
    tab: 'scr',
    k: ['page'],
    open: (id) => openAs('scr', id),
    s: [
      '左の一覧で、画面を選択します。',
      '画面の入力欄を選択し、右の「登録・更新するカラム」で、登録先のカラムと更新の条件を確認します。',
      '表示されている値を選択し、「値の取得元」を確認します。「推定」は、名前が一致するカラムです。',
      'タブを選択して、表示する内容を切り替えます。リンクやボタンを選択すると、「移動先の画面」に移動先の候補を表示します。候補を選択すると、その画面を表示します。',
      '状態によって表示が変わる部分は、「条件によって変わる表示」と「ダイアログ・メニュー」で切り替えます。',
      '資料に使用する場合は、「項目一覧」を選択し、「CSV出力」を選択します。',
    ],
    n: 'ソースから静的に再現した画面です。実行時に決まる値は項目の名称で、一覧は見本の1行で表示します。実際の画面と配置や色が異なる場合があります。',
    rel: ['upd', 'crudc'],
  },
  {
    g: 'データ',
    id: 'crudc',
    t: 'カラムを登録・参照・更新している処理を一覧にする',
    w: '項目 使用箇所 CRUD 参照',
    tab: 'crud',
    k: TC,
    open: crudCol,
    s: [
      '行の API ごとに、C（登録）・R（参照）・U（更新）を確認します。',
      'API を呼び出している画面も確認する場合は、「呼び出し元の画面を表示」を選択します。',
      '更新だけを確認する場合は、「登録・更新のみ」を選択します。',
      '資料に使用する場合は、「CSV出力」を選択します。',
    ],
    rel: ['upd', 'use'],
  },
  {
    g: 'データ',
    id: 'use',
    t: 'テーブルを使用している画面・API・定期処理を調べる',
    w: '使用箇所 どこで 影響範囲',
    tab: 'map',
    k: TC,
    open: (id) => {
      S.mode = 'route';
      S.opf = 'all';
      S.dt = 'imp';
      go(id);
    },
    s: [
      '構造図で、テーブルから画面までの経路を確認します。',
      '右の「影響範囲」で、使用している画面・API・定期処理の一覧を確認します。',
      '更新する処理だけを表示する場合は、「操作」で「登録・更新・削除」（カラムの場合は「登録・更新」）を選択します。',
    ],
    rel: ['crudc', 'imp'],
  },
  {
    g: 'データ',
    id: 'st',
    t: 'データの状態が、どの処理で、どのように変わるかを調べる',
    w: 'ステータス 区分 状態遷移図 変化',
    tab: 'st',
    k: TC,
    opt: 1,
    ok: (n) => stateCols().some((x) => x.c === n || x.c.t === n.id),
    okT: '更新する区分値があるテーブル・カラム',
    open: (id) => {
      clear(S.stq, { f: '', no: null, k: null, any: true, cur: null });
      id ? openAs('st', id) : openTab('st');
    },
    s: [
      '遷移図で、変更前と変更後の状態を確認します。',
      '図の番号または状態を選択し、変更する API・処理と条件を下の一覧で確認します。',
      '「判定元」で、変更前の状態を何から求めたかを確認します。',
      '図を設計書に使用する場合は、「Mermaid形式でコピー」を選択します。',
    ],
    n: '「確認条件なし」の意味は、画面の「見方」で確認できます。',
    rel: ['upd'],
  },
  {
    g: 'データ',
    id: 'crud',
    t: 'API・画面とテーブルの対応を、表で把握する',
    w: 'CRUD図 マトリクス 全体 設計書',
    tab: 'crud',
    open: () => {
      S.crudU = 'table';
      S.crudBy = 'api';
      S.crudF = S.crudT = '';
      S.crudW = false;
      openTab('crud');
    },
    s: [
      '「行」で、単位を選択します。画面と API の対応も確認する場合は、「画面ごとのAPI」を選択します。名前が途中で切れる場合は、見出しの右端をドラッグして列の幅を変更します。',
      '「行を絞り込み」「テーブルを絞り込み」で、対象の業務に絞り込みます。',
      '資料に使用する場合は、「CSV出力」を選択します。',
    ],
    rel: ['crudc', 'sum'],
  },

  {
    g: '処理の流れ',
    id: 'caller',
    t: 'API が、どの画面のどのボタン・処理から呼ばれるかを調べる',
    w: '呼び出し元 ボタン 操作 イベント クリック 起点 画面の表示時',
    tab: 'map',
    k: ['api'],
    open: (id) => {
      S.mode = 'route';
      S.dt = 'rel';
      go(id);
    },
    s: [
      '右の「関係」の「呼び出す画面の操作」で、画面ごとに、ボタンなどの操作と画面の処理（表示時・値の変更時など）を確認します。',
      '操作の下に、API を呼び出すまでに通る関数を順に表示します。関数を選択すると、呼び出している行のソースを表示します。',
      '複数の API をまとめて確認する場合は、CRUD表の「行」で「画面ごとのAPI」を選択し、「画面の操作を表示」を選択します。',
    ],
    n: 'テーブルを操作しない API は、CRUD表には表示しません。',
    rel: ['flow', 'crud'],
  },
  {
    g: '処理の流れ',
    id: 'flow',
    t: '画面や API から、テーブルまでの処理の流れを把握する',
    w: '呼び出し関係 構造 全体像 追う',
    tab: 'map',
    k: [...FRONT, ...API],
    open: (id) => {
      S.mode = 'route';
      S.dt = 'rel';
      go(id);
    },
    s: [
      '左から右へ、画面・API・Controller・Service・Repository・テーブルの順に経路を確認します。',
      '要素が多い場合は、「クラス」に切り替えます。',
      '要素を選択し、右の「関係」「ソース」で内容を確認します。',
    ],
    rel: ['seq', 'evt', 'path'],
  },
  {
    g: '処理の流れ',
    id: 'seq',
    t: '処理の順序・条件分岐・繰り返しを調べる',
    w: 'シーケンス図 ロジック 処理内容 設計書',
    tab: 'seq',
    k: ['event', 'func', ...API],
    open: (id) => openAs('seq', id),
    s: [
      '上から下へ、呼び出しの順序を確認します。枠は、条件・繰り返し・トランザクションの範囲です。',
      '図が大きい場合は、「呼び出しの階層」を減らすか、不要なクラスを「×」で非表示にします。',
      '設計書に使用する場合は、「Mermaid形式でコピー」を選択します。',
    ],
    rel: ['flow', 'tx'],
  },
  {
    g: '処理の流れ',
    id: 'evt',
    t: '画面の操作や API の実行で、何が登録・更新されるかを調べる',
    w: 'ボタン 登録内容 更新内容 保存',
    tab: 'upd',
    k: [...FRONT, ...API],
    open: (id) => {
      S.updF = '';
      S.updS = '';
      openAs('upd', id);
    },
    s: [
      '「画面の操作」と「API・処理」で、対象の操作を確認します。',
      '「テーブル」「カラム」「値」で、登録・更新する内容を確認します。',
      '「条件・対象の行」で、更新する条件を確認します。',
    ],
    rel: ['upd', 'seq'],
  },
  {
    g: '処理の流れ',
    id: 'qry',
    t: '検索の結合条件・絞り込み条件を調べる',
    w: 'WHERE JOIN SQL 抽出 データが表示されない',
    tab: 'qry',
    k: API,
    open: (id) => {
      clear(S.qf, { f: '', op: '' });
      openAs('qry', id);
    },
    s: [
      '「絞り込み条件」と「結合条件」で、取得するデータの範囲を確認します。',
      '「実行する条件」がある場合は、その条件を満たすときだけ実行します。',
      '特定のテーブルだけを確認する場合は、「テーブル・条件で絞り込み」に入力します。',
    ],
    n: '画面にデータが表示されない原因を調べる場合は、画面が呼び出す API を対象にします。',
    rel: ['evt', 'flow'],
  },
  {
    g: '処理の流れ',
    id: 'path',
    t: '2つの要素がつながっているか、経路を調べる',
    w: '到達 関係 つながり 呼び出し経路',
    tab: 'map',
    k: ANY,
    lb: '始点',
    open: (id) => {
      go(id);
      S.mode = 'path';
      S.to = null;
      openTab('map');
    },
    s: [
      '「終点」に、もう一方の要素を入力して選択します。',
      '始点から終点までの経路を確認します。経路が多い場合は、「最短の経路のみ」を選択します。',
      '経路がない場合は、「始点と終点を入れ替え」を選択し、逆方向も確認します。',
    ],
    rel: ['flow'],
  },

  {
    g: '変更の影響',
    id: 'imp',
    t: '変更するテーブル・メソッドなどの影響を受ける画面を洗い出す',
    w: '影響調査 テスト範囲 改修 見積 修正',
    tab: 'imp',
    k: ANY,
    open: (id) => {
      addTargets([id]);
      clear(S.imq, { v: 'page', f: '' });
      openAs('imp', id);
    },
    s: [
      '変更する要素がほかにもある場合は、左の「追加する要素を検索」で追加します。',
      'テーブル・カラムは、対象にする操作（登録・更新・削除、または参照）を選択します。',
      '「確認する画面と操作」で、確認の対象になる画面を確認します。',
      'メソッドや API を変更する場合は、「データを介した影響」で、同じカラムを参照しているほかの処理も確認します。',
      '確認項目として使用する場合は、「Markdown形式でコピー」または「CSV出力」を選択します。',
    ],
    rel: ['patch', 'use', 'run', 'diff'],
  },
  {
    g: '変更の影響',
    id: 'patch',
    t: 'Git・SVN・CVS の差分から、影響を受ける画面と、実行するテストを洗い出す',
    w: '影響調査 git svn cvs subversion diff ブランチ プルリクエスト レビュー コミット 変更した行 パッチ',
    tab: 'imp',
    open: () => openTab('imp'),
    s: [
      '変更後のソースを解析しておきます。',
      '「Git・SVN・CVS の差分から追加」を選択し、表示されるコマンドを、ソースのフォルダで実行します。',
      '出力されたファイルを「差分のファイルを選択」で選択し、「対象を追加」を選択します。変更した行を含むメソッド・画面・テーブルなどを、調査の対象に追加します。',
      '「確認する画面と操作」と「実行するテスト」で、影響を受ける画面と、実行するテストを確認します。',
      '「確認が必要な変更」がある場合は、解析結果に対応付けられない変更の内容を確認します。',
    ],
    n: 'クラスのフィールド・定数など、メソッドの外の変更は、クラスまたはファイルの全体を対象にします。',
    rel: ['imp', 'run', 'diff'],
  },
  {
    g: '変更の影響',
    id: 'dep',
    t: 'フォルダ・パッケージの間の依存と、循環する依存を確認する',
    w: '依存関係図 循環参照 import アーキテクチャ レイヤー モジュール 分割',
    tab: 'dep',
    open: () => openTab('dep'),
    s: [
      '矢印は、使用する側から使用される側に向かいます。大規模な場合は、フォルダにまとめて表示します。',
      'フォルダをダブルクリックすると、内容を表示します。フォルダを選択すると、依存しているクラス・ファイルの組を右側に表示します。',
      '循環する依存は、赤い線で表示します。右側の一覧の「図に表示」を選択すると、循環する要素だけを表示します。',
      '一覧として使用する場合は、「CSV出力」を選択します。',
    ],
    n: '以前に保存した解析結果には、import・型の参照・継承の情報が含まれていません。フォルダを再度解析すると表示できます。',
    rel: ['net', 'imp'],
  },
  {
    g: '変更の影響',
    id: 'net',
    t: 'システム全体のつながりと、つながりの多い要素を確認する',
    w: 'ネットワーク図 グラフ 全体像 ハブ 中心 俯瞰',
    tab: 'net',
    open: () => openTab('net'),
    s: [
      '点はクラス・ファイル・テーブル、線は依存関係です。つながりの多い要素ほど、大きく表示します。',
      '要素を選択すると、依存先と依存元を強調します。間接的な関係も確認する場合は、「間接的な依存も強調」を選択します。',
      '「配置」が「業務・機能ごと」の場合は、フォルダ名と依存関係から判定した業務・機能ごとに、領域を分けて表示します。',
      '多くの業務から使用されるクラス・ファイルは、図から除き、右側の「共通部品」に表示します。図に表示する場合は、「共通部品」を選択します。',
      '複数の業務が更新するテーブルと、相互に依存する業務は、右側の一覧で確認します。',
    ],
    n: 'フォルダの構成から業務・機能を判定できない場合は、領域を分けずに表示します。',
    rel: ['area', 'dep', 'imp'],
  },
  {
    g: '変更の影響',
    id: 'area',
    t: '業務・機能の間の依存を確認する',
    w: '業務間の依存 機能 境界 分割 マイクロサービス モジュール 相互依存 逆方向 結合度',
    tab: 'area',
    open: () => openTab('area'),
    s: [
      '行の業務・機能が、列の業務・機能に依存している件数を表示します。',
      '対角線より左下にある赤い枠の数値は、逆方向の依存です。',
      '数値を選択すると、依存しているクラス・ファイル・テーブルの組を右側に表示します。',
      '一覧として使用する場合は、「CSV出力」を選択します。',
    ],
    n: '業務・機能は、画面とサーバーなどの複数の場所に現れるフォルダ名と、依存関係から判定します。共通部品は件数に含まれません。',
    rel: ['net', 'dep'],
  },
  {
    g: '変更の影響',
    id: 'run',
    t: '変更した後に実行するテストを選ぶ',
    w: 'JUnit pytest Playwright Vitest 回帰テスト リグレッション 実行コマンド',
    tab: 'imp',
    k: ANY,
    open: (id) => {
      addTargets([id]);
      S.imq = { ...(S.imq || {}), v: G.r.tests ? 'test' : 'page', f: '' };
      openAs('imp', id);
    },
    s: [
      '変更する要素がほかにもある場合は、左の「追加する要素を検索」で追加します。',
      '「実行するテスト」で、対象の処理を実行するテストを確認します。「直接」「経由」のテストを優先します。',
      'テストが多い場合は、「前処理だけで使用するテストを含む」「推定を含む」の選択を解除します。',
      '「実行コマンドをコピー」を選択し、ターミナルに貼り付けて実行します。',
    ],
    n: 'テストコードを含むフォルダを解析した場合に使用できます。',
    rel: ['patch', 'imp', 'notest'],
  },
  {
    g: '変更の影響',
    id: 'diff',
    t: '変更前と変更後のソースの違いと、影響を確認する',
    w: '差分 リリース レビュー 比較 バージョン',
    tab: 'diff',
    open: () => openTab('diff'),
    s: [
      '変更前のソースを解析し、「解析結果を保存」で保存しておきます。',
      '変更後のソースを解析し、「比較元のファイルを選択」で保存したファイルを選択します。',
      '種類ごとに、追加・削除・変更した内容と、影響を受ける画面・API を確認します。',
    ],
    rel: ['patch', 'imp'],
  },

  {
    g: '品質・障害の調査',
    id: 'tx',
    t: '途中でエラーになった場合に、どこまで取り消されるかを調べる',
    w: 'トランザクション ロールバック コミット 整合性',
    tab: 'tx',
    k: API,
    open: (id) => {
      S.txq = { ...(S.txq || { all: false, kind: '' }), v: 'one', f: '' };
      openAs('tx', id);
    },
    s: [
      '枠ごとに、同じトランザクションに含まれるテーブルの操作を確認します。',
      '「トランザクションの外」にある操作は、エラーになっても取り消されません。',
      'システム全体を確認する場合は、「確認が必要な処理」に切り替えます。',
    ],
    rel: ['dead', 'seq'],
  },
  {
    g: '品質・障害の調査',
    id: 'dead',
    t: 'デッドロックになる可能性がある処理を探す',
    w: 'ロック 競合 排他 性能 待ち',
    tab: 'tx',
    open: () => {
      S.txq = { ...(S.txq || { all: false, kind: '' }), v: 'rev', f: '' };
      openTab('tx');
    },
    s: [
      '同じ2つのテーブルを、逆の順序でロック・更新する処理の組み合わせを確認します。',
      'エラーが発生したテーブルがわかっている場合は、「API・テーブルで絞り込み」に入力します。',
      'API を選択し、ロックと更新の順序を確認します。',
    ],
    n: '実行時に対象の行が重ならない組み合わせも含みます。ソースで対象の行を確認してください。',
    rel: ['tx'],
  },
  {
    g: '品質・障害の調査',
    id: 'met',
    t: '複雑なメソッド・クラスを探す',
    w: '複雑度 リファクタリング 行数 指標 品質',
    tab: 'met',
    open: () => {
      clear(S.mt, { view: 'list', f: '', min: 0 });
      openTab('met');
    },
    s: [
      '複雑度の大きい順に確認します。10 を超えるメソッドが、見直しの目安です。',
      '「クラス」に切り替え、集中しているクラスを確認します。',
      '「ツリーマップ」で、全体の中での偏りを確認します。',
    ],
    rel: ['dup', 'chk'],
  },
  {
    g: '品質・障害の調査',
    id: 'dup',
    t: '重複する処理を探し、共通化を検討する',
    w: 'リファクタリング 共通化 重複 コピー クローン 類似 冗長 考慮漏れ',
    tab: 'dup',
    open: () => {
      clear(S.dup, { f: '', kind: '', wide: false });
      openTab('dup');
    },
    s: [
      '「コード」で、構造が同じメソッド・関数を確認します。減らせる行数の目安が大きい順に表示します。',
      '「更新内容」で、同じカラムに同じ値を設定している処理を確認します。「異なる内容」に「対象の行」「条件」がある場合は、一方で状態の確認が漏れていないかを確認します。',
      '候補を選択し、該当する箇所と相違点を確認します。',
      '共通化の案を AI に作成させる場合は、「AI向けの出力」を選択します。',
    ],
    n: '機械的に検出した候補です。今後、別々に変更する可能性がある処理は、共通化しないことも検討してください。',
    rel: ['aiall', 'met', 'imp'],
  },
  {
    g: '品質・障害の調査',
    id: 'chk',
    t: '使用していない API・メソッド・テーブルを探す',
    w: '未使用 不要 デッドコード 削除 要確認',
    tab: 'check',
    open: () => openTab('check'),
    s: [
      '「画面から呼び出していない API」「どこからも呼び出していないメソッド」などの項目を確認します。',
      '名前を選択し、構造図で呼び出し元がないことを確認します。',
    ],
    n: '他システムや設定ファイルから呼び出している場合もあります。削除する前に確認してください。',
    rel: ['met', 'use'],
  },
  {
    g: '品質・障害の調査',
    id: 'notest',
    t: 'テストがない API・メソッドを探す',
    w: 'JUnit pytest Playwright Vitest テスト不足 カバレッジ 網羅 未テスト',
    tab: 'tst',
    open: () => {
      S.tsq = { ...(S.tsq || { u: 'api', fw: '', only: false }), v: 'none', st: 'no', f: '' };
      openTab('tst');
    },
    s: [
      '「対象」で、API・サーバー側のメソッド・画面などを選択します。',
      'API は登録・更新・削除するテーブルが多い順、メソッドは複雑度の大きい順に表示します。上から順に、テストの追加を検討します。',
      '「テスト」で「経由のみ」を選択すると、直接のテストがない処理を確認できます。',
    ],
    n: '実行した行・分岐の割合（カバレッジ）は判定できません。',
    rel: ['spec', 'met'],
  },
  {
    g: '処理の流れ',
    id: 'spec',
    t: '処理の仕様を、テストから確認する',
    w: 'JUnit pytest Playwright Vitest テストケース 期待値 仕様',
    tab: 'map',
    k: [...FRONT, ...API, ...TC],
    open: (id) => {
      S.mode = 'route';
      S.dt = 'tst';
      go(id);
    },
    s: [
      '右の「テスト」で、対象を実行するテストを確認します。「直接」のテストほど、対象の仕様を表します。',
      'テストの名前を選択し、「ソース」で条件と期待する結果を確認します。',
    ],
    n: 'テストコードを含むフォルダを解析した場合に使用できます。',
    rel: ['notest', 'seq'],
  },

  {
    g: '品質・障害の調査',
    id: 'diag',
    t: '画面・API・テーブルがつながらない原因を調べる',
    w: '診断 つながらない 表示されない 解析の設定 共通関数 axios プロキシ 割合 クラスファイル 自社のホスト 外部 URL https',
    tab: 'diag',
    open: () => openTab('diag'),
    s: [
      '「つながった割合」で、割合が低い段階を確認します。',
      '「原因と対処」で、「要対応」の項目から順に対処します。',
      '独自の共通関数で API を呼び出している場合や、URL の先頭が異なる場合は、「設定に追加」を選択し、「保存して再解析」を選択します。',
      '自社のサーバーの API が、「外部のサービスの API」と表示される場合は、「解析の設定」の「自社のホスト」にホスト（例：api.example.co.jp）を追加し、「保存して再解析」を選択します。',
    ],
    n: 'テーブルを使わない API や、API を呼び出さない画面もあるため、100% にならない場合があります。',
    rel: ['sum', 'chk'],
  },
  {
    g: '資料作成・引継ぎ',
    id: 'sum',
    t: 'システム全体の規模と、解析の状況を把握する',
    w: '概要 件数 引継ぎ 規模',
    tab: 'sum',
    open: () => openTab('sum'),
    s: [
      '「件数」で、画面・API・テーブルなどの数を確認します。',
      '「操作しているメソッドが多いテーブル」で、中心になるテーブルを確認します。',
      '「解析の状況」で、推定を含む割合を確認します。段階ごとの割合は、「診断」で確認します。',
    ],
    rel: ['diag', 'crud', 'flow'],
  },
  {
    g: '資料作成・引継ぎ',
    id: 'ai',
    t: 'AI に調査・修正を依頼するための資料を作成する',
    w: 'ChatGPT Claude Copilot プロンプト 依頼 AI',
    nm: 'AI向けの出力',
    k: ANY,
    lead: 'どの画面でも、上部の「AI向けの出力」から開けます。',
    open: (id) => aiDialog(id),
    s: [
      '「依頼文」で、依頼する内容を選択します。',
      '必要な情報（ソース、テーブル定義など）を選択します。',
      '「コピー」を選択し、AI に貼り付けます。',
    ],
    n: '社外のサービスに貼り付ける場合は、ソースコードの取り扱いの規則を確認してください。',
    rel: ['aiall', 'seq'],
  },
  {
    g: '資料作成・引継ぎ',
    id: 'aiall',
    t: '解析結果の全体を AI に渡し、改善の提案や構成の説明を依頼する',
    w: 'ChatGPT Claude Copilot プロンプト 依頼 AI リファクタリング レビュー Markdown',
    nm: 'AI向けの出力（全体）',
    lead: 'どの画面でも、右上の「AI向けの出力（全体）」から開けます。',
    open: () => aiAllDialog(),
    s: [
      '「依頼文」を選択します。依頼文に合わせて、出力する内容が選択されます。',
      '必要に応じて、出力する内容と文字数の上限を変更します。',
      'チャット形式の AI には、「コピー」を選択して貼り付けます。',
      '開発ツールの AI には、「保存」で保存したファイルを、ソースコードと一緒に読み込ませます。ソースの位置は「ファイル:行」で示すため、「共通化の候補のソースコードを含める」の選択を解除すると、文字数を減らせます。',
    ],
    n: '社外のサービスに貼り付ける場合は、ソースコードの取り扱いの規則を確認してください。',
    rel: ['ai', 'dup'],
  },
  {
    g: '資料作成・引継ぎ',
    id: 'save',
    t: '解析結果を保存し、ほかの人と共有する',
    w: '配布 共有 HTML 出力',
    nm: '解析結果の保存',
    lead: 'どの画面でも、右上の「解析結果を保存」から開けます。',
    open: () => saveDialog(),
    s: [
      'ソースコードを渡さない場合は、「ソースコードを含める」の選択を解除します。',
      '保存した HTML ファイルを渡します。受け取った人は、開くだけで同じ内容を閲覧できます。',
      '次回の「差分比較」の比較元としても使用できます。',
    ],
    rel: ['diff'],
  },
];
const byId = (id) => P.find((p) => p.id === id);
const okN = (p, n) => !!n && !n.unk && !n.syn && p.k?.includes(n.k) && (!p.ok || p.ok(n));
const place = (p) => p.nm || screenName(p.tab);
const start = (p, id) => {
  S.hw = p.tab ? { id: p.id, tab: p.tab } : null;
  p.open(id);
};
/** 画面の上部に表示する手順。案内から開いた画面だけに表示する。 */
export function guideStrip(re) {
  const p = S.hw && S.hw.tab === S.tab && byId(S.hw.id);
  if (!p) {
    return null;
  }
  return h(
    'div',
    { cls: 'gst', role: 'note' },
    h(
      'div',
      null,
      h('b', null, p.t),
      h(
        'ol',
        null,
        p.s.map((x) => h('li', null, x)),
      ),
    ),
    h(
      'div',
      { cls: 'gsa' },
      h(
        'button',
        {
          cls: 'btn',
          onclick: () => {
            S.hwq = { ...(S.hwq || { f: '' }), id: p.id };
            openTab('how');
          },
        },
        '使い方に戻る',
      ),
      h(
        'button',
        {
          cls: 'btn',
          onclick: () => {
            S.hw = null;
            re();
          },
        },
        '手順を閉じる',
      ),
    ),
  );
}

/** 使い方を開いたときに最初に選択する目的。直前に表示していた画面に合わせる。 */
export const guideFrom = (tab) => {
  const p = (S.hw?.tab === tab && byId(S.hw.id)) || (tab === 'map' && !S.root ? null : P.find((x) => x.tab === tab));
  S.hwq = { f: '', id: p?.id || S.hwq?.id || P[0].id };
};

export function guideTab(bodyEl) {
  const q = (S.hwq ??= { f: '', id: P[0].id });
  const ls = h('div', { cls: 'list' });
  const cen = h('div', { cls: 'full gd' });
  const side = h('div', { cls: 'side' });
  bodyEl.replaceChildren(layout('map gw', side, cen, null, 'lwGd'));
  const hit = (p) =>
    q.f
      .trim()
      .toLowerCase()
      .split(/[\s　]+/)
      .filter(Boolean)
      .every((w) => [p.t, p.w, p.g, place(p), ...p.s].join(' ').toLowerCase().includes(w));
  const drawL = () => {
    const l = P.filter(hit);
    ls.replaceChildren(
      ...[...new Set(l.map((p) => p.g))].flatMap((g) => [
        h('h4', null, g),
        ...l
          .filter((p) => p.g === g)
          .map((p) =>
            h(
              'button',
              {
                cls: 'gi' + (p.id === q.id ? ' on' : ''),
                'aria-current': p.id === q.id ? 'true' : null,
                onclick: () => show(p.id),
              },
              h('span', null, p.t),
              h('small', null, place(p)),
            ),
          ),
      ]),
      ...(l.length ? [] : [h('div', { cls: 'empty' }, '一致する目的はありません。')]),
    );
  };
  const show = (id) => {
    q.id = id;
    drawL();
    draw();
  };
  const draw = () => {
    const p = byId(q.id) || P[0];
    const cur = G.N.get(S.cur);
    const kinds =
      p.okT ||
      (p.k === ANY
        ? '画面・API・メソッド・テーブル・カラムなど'
        : [...new Set(p.k || [])].map((k) => KN[k]).join('・'));
    let pick = null;
    if (p.k) {
      const inp = h('input', {
        type: 'search',
        cls: 'btn',
        placeholder: `${p.lb || '対象'}の名前・説明で検索`,
        'aria-label': `${p.lb || '対象'}を検索`,
      });
      const hits = h('div', { cls: 'hits', hidden: true });
      finder(
        inp,
        hits,
        (id) => start(p, id),
        60,
        (n) => okN(p, n),
      );
      const seen = [...new Set([...(cur ? [cur.id] : []), ...marks().rec, ...marks().fav])]
        .map((i) => G.N.get(i))
        .filter((n) => okN(p, n))
        .slice(0, 5);
      pick = h(
        'section',
        null,
        h('h3', null, `${p.lb || '対象'}の選択`),
        h('p', null, `${kinds}を選択すると、「${place(p)}」を開きます。`),
        h('div', { cls: 'pk' }, inp, hits),
        seen.length
          ? h(
              'div',
              { cls: 'gr' },
              h('div', { cls: 'sub' }, '現在の対象・最近見た要素・お気に入り'),
              seen.map((n) =>
                h(
                  'button',
                  { cls: 'gc', title: n.n, onclick: () => start(p, n.id) },
                  badge(n),
                  h('span', null, n.k === 'col' ? n.n : title(n)),
                  h('small', null, n.k === 'col' ? jp(n) : sub(n)),
                ),
              ),
            )
          : null,
        p.opt
          ? h(
              'p',
              { cls: 'go' },
              h('button', { cls: 'btn', onclick: () => start(p) }, `対象を選択せずに「${place(p)}」を開く`),
            )
          : null,
      );
    } else {
      pick = h(
        'section',
        null,
        h('p', { cls: 'go' }, h('button', { cls: 'btn pri', onclick: () => start(p) }, `「${place(p)}」を開く`)),
      );
    }
    cen.replaceChildren(
      h('h2', null, p.t),
      h('p', { cls: 'gp' }, '使用する画面：', h('b', null, place(p))),
      p.lead ? h('p', null, p.lead) : '',
      pick,
      h(
        'section',
        null,
        h('h3', null, '確認の手順'),
        h(
          'ol',
          null,
          p.s.map((x) => h('li', null, x)),
        ),
        p.n ? h('p', { cls: 'sub' }, p.n) : null,
      ),
      h(
        'section',
        null,
        h('h3', null, '関連する目的'),
        h(
          'ul',
          { cls: 'rel' },
          p.rel
            .map(byId)
            .map((x) =>
              h('li', null, h('button', { cls: 'lnk', onclick: () => show(x.id) }, x.t), h('small', null, place(x))),
            ),
        ),
      ),
    );
    cen.scrollTop = 0;
  };
  side.append(
    h('input', {
      type: 'search',
      cls: 'flt',
      placeholder: '目的・キーワードで絞り込み',
      'aria-label': '目的・キーワードで絞り込み',
      value: q.f,
      oninput: (e) => {
        q.f = e.target.value;
        drawL();
      },
    }),
    ls,
  );
  drawL();
  draw();
  side.append(licenseNote());
  ls.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}
