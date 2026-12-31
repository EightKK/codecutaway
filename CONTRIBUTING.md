# 変更の提案

不具合の報告、対応するライブラリーの追加、文書の修正を受け付けます。

## 不具合の報告

[Issues](https://github.com/EightKK/codecutaway/issues) に、次の内容を記載してください。

- 期待する結果と、実際の結果
- 再現できる最小のソースコード（クラス・画面・SQL など）
- 使用しているライブラリーとバージョン
- ブラウザーの名称とバージョン

業務のソースコードや、社内の情報を含む解析結果の HTML ファイルを添付しないでください。名称を置き換えた小さな例で再現してください。

## ソースコードの変更

1. 大きな変更は、先に Issue で内容を相談してください。
2. `src/` を変更し、同じ変更にテストを含めてください。解析の対象を追加する場合は、`test/analysis/` に小さな例を追加します。
3. 次のコマンドがすべて成功することを確認してください。

   ```bash
   npm run example
   npm run check
   ```

4. Pull Request に、変更の目的と確認した内容を記載してください。

構成と実装の規約は [docs/architecture.md](docs/architecture.md) にあります。

## 表記

- 画面の文言・コメント・文書は日本語で書きます。
- ボタンは名詞で止めます（「保存」「閉じる」「対象を追加」）。
- 色は `src/ui/app.css` の変数を使用し、画面のコードに値を直接書きません。

## ライブラリーの追加

配布する HTML ファイルに含めるライブラリーは、MIT・BSD・Apache-2.0 など、再配布できるライセンスのものに限ります。`npm run build` で `THIRD-PARTY-NOTICES.txt` が更新されるため、変更に含めてください。

## リリース（管理者）

1. `npm version minor --no-git-tag-version` でバージョンを変更します。
2. `CHANGELOG.md` に、同じバージョンの節を追加します。
3. `main` に反映します。

検査が成功すると、GitHub Actions がタグを作成し、HTML ファイルを Releases に登録します。登録済みのバージョンの場合は、検査だけを行います。

GitHub Actions を使用できない場合は、`main` を push した後に、手元で `npm run release` を実行します。検査から Releases への登録までを、同じ処理で行います。[GitHub CLI](https://cli.github.com/) へのログインが必要です。

## ライセンス

提供された変更は、[MIT License](LICENSE) で公開します。
