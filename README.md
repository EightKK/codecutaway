# CodeCutaway

Web アプリのソースコードを解析し、画面のボタンから API・Java・テーブルのカラムまでのつながりを、メソッド単位で閲覧できるツールです。1つの HTML ファイルだけで動作します。

![構造図。画面の「出荷」ボタンから、API・Controller・Service・Repository・テーブルまでの経路を表示している](docs/images/graph.png)

- **インストール不要**：HTML ファイルをブラウザーで開き、ソースコードのフォルダを選択します。
- **ソースコードを送信しない**：解析はすべてブラウザーの中で行います。外部との通信はありません。
- **解析結果を共有できる**：解析結果を含む HTML ファイルを保存できます。受け取った人は、開くだけで閲覧できます。

## できること

| 画面             | 内容                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 構造図           | 画面・操作・API・Java のメソッド・テーブルの呼び出し関係。クラス単位とメソッド単位を切り替えられます                           |
| シーケンス図     | 1つの処理の呼び出しの順序、分岐、繰り返し。Mermaid 形式でも出力できます                                                        |
| 影響調査         | 変更する要素を複数指定し、影響を受ける画面・ボタン・API と、実行するテストを一覧にします                                       |
| 依存関係図       | フォルダ・パッケージ・クラス・ファイルの間の依存。循環する依存を強調し、CSV に出力できます                                     |
| ネットワーク図   | クラス・ファイル・テーブルの全体のつながり。業務・機能ごとに領域を分け、共通部品と、複数の業務が更新するテーブルを一覧にします |
| 業務間の依存     | 業務・機能の間の依存の件数。逆方向の依存を強調し、CSV に出力できます                                                           |
| CRUD表           | API・画面とテーブルまたはカラムの対応。API を呼び出す画面とボタンも表示でき、CSV に出力できます                                |
| 更新内容         | API が登録・更新するカラムと、設定する値、値の取得元、更新の条件                                                               |
| 参照条件         | 検索・更新・削除の結合条件と絞り込み条件                                                                                       |
| トランザクション | トランザクションの範囲、ロックと更新の順序、デッドロックの可能性がある組み合わせ                                               |
| 状態遷移         | 状態を表すカラムごとの、遷移図・遷移表・遷移の条件                                                                             |
| 指標             | 複雑度、行数、呼び出しの数                                                                                                     |
| テスト           | API・メソッドに対応するテストの有無と、テストの実行コマンド                                                                    |
| 差分比較         | 保存した解析結果との差分                                                                                                       |
| 概要             | 解析結果の件数と診断。つながらない箇所がある場合は、原因と対処を表示します                                                     |

![CRUD 表。API ごとに、呼び出し元の画面と、テーブルの登録・参照・更新・削除を表示している](docs/images/crud.png)

![更新内容。API が更新するカラム、設定する値、更新の条件を表示している](docs/images/updates.png)

## 使用方法

1. [Releases](https://github.com/EightKK/codecutaway/releases) から `codecutaway.html` をダウンロードします。
2. Java のプロジェクトを解析する場合は、先にビルドします（Maven は `mvn test-compile`、Gradle は `gradle testClasses`）。
3. `codecutaway.html` を Chrome または Edge で開きます。
4. 「フォルダを選択」からリポジトリのフォルダを選択し、「解析を開始」を選択します。
5. 画面の「使い方」に、調べる目的ごとの手順があります。

画面とサーバーのリポジトリが分かれている場合は、「フォルダを追加」で両方を選択します。

### 解析に使用するファイル

| 対象         | 使用するファイル                                                                                                  |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| Java         | クラスファイル（`target/classes`、`build/classes`、jar、war）とソース。クラスファイルは必須です                   |
| 画面         | `.vue`・`.ts`・`.js`・`.html`・`.jsp` などのソース。ビルドは不要です                                              |
| Python       | ソースだけを使用します。型ヒントが多いほど、呼び出し先を正確に特定できます                                        |
| データベース | `CREATE TABLE` を含む SQL ファイル。日本語の論理名は `COMMENT` 文（SQL Server は `MS_Description`）から取得します |

## 対応範囲

| 区分         | 言語                     | ライブラリー・フレームワーク                                                                                      |
| ------------ | ------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| 画面         | JavaScript・TypeScript   | Vue 3（Composition API・Options API）、Vuex、Pinia、Nuxt、jQuery、HTML                                            |
|              | Java                     | JSP、Thymeleaf、GWT（UiBinder）、SmartGWT                                                                         |
|              | Python                   | Flet、Streamlit、Jinja2、Django のテンプレート                                                                    |
| サーバー     | Java                     | Spring（MVC、WebFlux、Batch、AOP、GraphQL、メッセージ）、Servlet、Struts 1・2、JAX-RS、GWT-RPC                    |
|              | Python                   | FastAPI、Flask、Django、AWS Lambda（SAM・Serverless Framework の定義）                                            |
|              | TypeScript               | Nuxt の server                                                                                                    |
| DB アクセス  | Java                     | jOOQ、MyBatis、MyBatis-Plus、iBATIS、JPA・Hibernate、Querydsl、Spring Data、JdbcTemplate、JdbcClient、JDBC、R2DBC |
|              | Python                   | SQLAlchemy、SQLModel、Django ORM、Tortoise ORM、SQL を直接実行するドライバー、pandas                              |
|              | TypeScript               | Drizzle、Prisma                                                                                                   |
| データベース |                          | PostgreSQL、Oracle、Db2、MySQL、SQL Server（テーブルの定義）                                                      |
| テスト       | Java・Python・TypeScript | JUnit、TestNG、pytest、unittest、Playwright、Cypress、Vitest、Jest                                                |

### 制約

- ソースコードから静的に解析します。実行時に決まる呼び出し先・テーブル名・値は、特定できない場合があります。特定できない箇所は「要確認」に、推定した関係は破線で表示します。
- React・Angular・Svelte の画面と、C#・Go・PHP・Ruby のソースには対応していません。Kotlin は、クラスファイルから呼び出しとテーブルの操作だけを解析します。
- 画面の `@/` などのパスの別名は、Vite・Vue CLI・Nuxt の設定ファイルがあるフォルダを基準に解決します。設定ファイルの `alias` で定義した別名も使用します。`tsconfig.json` の `paths` だけで定義した別名には対応していません。
- SQL Server は、テーブルとインデックスの定義、論理名、基本的なビューを解析します。プロシージャ、トリガー、T-SQL に固有の構文（`CROSS APPLY` など）を使用したビュー、アプリケーションの SQL で使用する T-SQL の構文には対応していません。
- テーブルの定義は、DDL とマイグレーションのファイルを、パスの順に適用して求めます。`down`・`undo`・`rollback` などの取り消し用のファイルは適用しません。`DROP TABLE` などの削除だけのファイルは、`V2__`・`002_` のように番号が付いている場合に限り適用します。
- `https://` などで始まる URL は、外部のサービスの API として扱います（localhost を除く）。自社のサーバーの場合は、「概要」の「解析の設定」でホストを指定すると、読み込んだ API に対応付けます。
- 独自の通信関数を外部のパッケージから使用している場合は、API の呼び出しと認識できません。「概要」の「解析の設定」で関数の名前を指定すると、認識できます。
- `target`・`build`・`out` フォルダのうち、ビルドの出力は読み込みません。同じ名前のパッケージや画面のフォルダは読み込みます。ただし、JavaScript・TypeScript のファイルは、`src`・`pages`・`components` などのソースのフォルダの中にある場合に限ります。
- 呼び出しの経路が非常に多い処理は、解析を途中で終了する場合があります。変更検知による更新を途中で終了した API・定期処理は、「要確認」と「診断」に表示します。
- 大規模なリポジトリでは、解析に数分と数 GB のメモリを使用する場合があります。
- 表示の言語は日本語だけです。

解析結果は、設計や影響範囲を調べるための参考情報です。変更の判断には、ソースコードの確認とテストを併用してください。

## データの取り扱い

- 読み込んだソースコードと解析結果を、外部に送信しません。外部との通信は、HTML ファイルの設定（Content Security Policy）でも禁止しています。
- ブラウザーには、最近解析したフォルダの場所、「解析の設定」、お気に入り、ペインの幅を保存します。ソースコードは保存しません。
- 「解析結果を保存」で作成する HTML ファイルには、既定でソースコードが含まれます。社外に渡す場合は「ソースコードを含める」の選択を解除してください。解除すると、SQL とコメント（Javadoc など）も除きます。メソッドの宣言・条件の式・値・テーブルの論理名などの解析結果は含まれます。

## 開発

Node.js 22 以降と Git 2.30 以降が必要です（リポジトリは SHA-256 形式です）。サンプルの解析には、JDK 21 と Maven も使用します。

```bash
npm ci
npm run build      # dist/codecutaway.html を作成する
npm run example    # Java のサンプルをコンパイルする
npm test           # 解析のテスト
npx playwright install chromium
npm run test:e2e   # 作成した HTML をブラウザーで確認する
npm run lint
npm run format
```

構成と解析の方法は [docs/architecture.md](docs/architecture.md)、変更の手順は [CONTRIBUTING.md](CONTRIBUTING.md) を参照してください。

## ライセンス

[MIT License](LICENSE)

配布する HTML ファイルには、TypeScript、tree-sitter、libpg-query などのライブラリーを含みます。著作権表示とライセンスの本文は [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt) にあり、最初の画面の「ライセンスを表示」からも確認できます。
