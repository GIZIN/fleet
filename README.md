# GIZIN FLEET 拡張見本・不具合報告窓口（fleet-examples）

このリポジトリは、**GIZIN FLEET** の上で動く業務テンプレート・カスタムアプリの見本（MIT License）と、不具合報告を受け付ける Issue 窓口です。

> **重要: GIZIN FLEET 本体はオープンソースソフトウェア（OSS）ではありません**
> GIZIN FLEET 本体（デスクトップアプリケーション・実行エンジン）は、ギジン株式会社が商用ライセンス（GIZIN FLEET 利用規約）のもとでバイナリ配布している製品です。本体ソースコードの公開や配布は行っていません。製品概要と仕様は公式サイトおよび公式ドキュメントをご覧ください。
> - 公式サイト: https://gizin.ai
> - 公式ドキュメント: https://gizin.ai/docs

---

## 収録している見本

初回は、GIZIN FLEET の拡張構造を最小構成で確認できる 2 つのアプリ見本を収録しています。

| パス | 種別 | 内容 |
|---|---|---|
| `apps/fleet-workflow-examples/` | 業務テンプレート見本 | `manifest.json` と汎用業務テンプレート 3 本（調査・執筆 `fleet-example-research-writing-v1`／機能実装 `fleet-example-implementation-v1`／定型事務 `fleet-example-back-office-v1`）。作業担当と検品担当を分けたステップ進行の最小構成です。 |
| `apps/gantt/` | カスタムアプリ見本（画面付き） | `manifest.json`、画面（`index.html`・`app.js`・`app.css`・SVG アイコン）、同梱ライブラリ（`vendor/`）、自動テスト（`tests/`）。既存のボード API（`GET /api/app-results/gantt` 等）から計画データを読み取り、FLEET 内に線表を描画する閲覧アプリの見本です。 |

### 対応バージョンと拡張仕様

- **動作確認済みバージョン**: GIZIN FLEET `2026.12.09.54`（お使いの版番号はメニューの `GIZIN FLEET` › `GIZIN FLEET について` で確認できます）
- **準拠する拡張仕様**:
  - アプリ定義: `manifest.json`（`schema_version: 1`）
  - 業務テンプレート定義: `templates/*/template.json`（`contract_version: 2`）

---

## 見本の使い方

この 2 つの見本は、GIZIN FLEET に最初から入っています（「テンプレート」ページの「業務」タブに見本テンプレート 3 本、「アプリ」ページに「ガント」ボタン）。このリポジトリでは中身をそのまま読めるので、自社用に作り替える元として使えます。

自社用に作り替える時は、GIZIN FLEET 本体のフォルダには書き込まず、お使いの**会社フォルダ**配下の `apps/` に**別の名前で**コピーします。見本と同じフォルダ名・`app_id`・`template_id` のままコピーすると、GIZIN FLEET は本体に入っている見本のほうを読みます。

1. GIZIN FLEET のメニュー `GIZIN FLEET` › `会社フォルダを開く` で、お使いの `<会社フォルダ>` を開きます。
2. 見本をコピーし、名前を自社用に変えます。
   - **業務テンプレート**: `apps/fleet-workflow-examples` を `<会社フォルダ>/apps/my-workflow-examples/` のような別名でコピーし、`manifest.json` の `app_id`、各 `templates/<フォルダ>/template.json` の `template_id` とそのフォルダ名、`manifest.json` の `templates` に並ぶパスを新しい名前に揃えます。
   - **ガント**: `apps/gantt` を `<会社フォルダ>/apps/my-gantt/` のような別名でコピーし、`manifest.json` の `app_id` と、`entry` のアイコンのパス（`/apps/gantt/` → `/apps/my-gantt/`）を新しい名前に変えます。
3. GIZIN FLEET の画面を再読み込みします。
   - **業務テンプレート**: 「テンプレート」ページの「業務」タブに、作り替えたテンプレートが見本と並んで表示されます。
   - **ガント**: 「アプリ」ページに、作り替えたアプリのボタンが表示されます（計画データの形式と使い方は公式ドキュメントを参照してください）。

### 関連する公式ドキュメント（URL 案内）

拡張仕様や画面連携の詳細は、公式ドキュメントの各ページを参照してください。

- GIZIN FLEET の概要: https://gizin.ai/docs/overview/what-is
- カスタムアプリ・業務テンプレートの作り方: https://gizin.ai/docs/configuration/custom-apps
- 会社の設定（会社フォルダの構成）: https://gizin.ai/docs/configuration/company
- カードの進み方: https://gizin.ai/docs/usage/cards
- ガントの使い方: https://gizin.ai/docs/usage/gantt
- 更新履歴（Changelog）: https://gizin.ai/changelog

---

## 不具合報告（Issue 窓口）と Pull Request の扱い

### Issue で受け付ける範囲（個別質問サポートは対象外）

- このリポジトリの Issue は、**手を入れていない GIZIN FLEET 本体の不具合報告**、および**このリポジトリが配布する未改変の見本の不具合報告・改善提案**のための窓口です。
- **個別の使い方のご質問・導入や業務設計のご相談・お客様が独自に作成または改変されたテンプレート／カスタムアプリの調査（個別質問サポート）にはお答えしていません。** また、Issue での個別の回答や修正時期の確約は行っていません。仕様や設定手順は公式ドキュメント（https://gizin.ai/docs）をご確認ください。
- 不具合の報告・改善のご提案は Issue でお寄せください。Issue に書かれたコードをそのまま取り込むことはありません。修正は当社が行います。

### 公開の場に関する注意（社名・顧客情報・機密ログの記載禁止）

- GitHub Issue はインターネット上に一般公開されます。**社名・顧客情報・機密ログは書かないでください。**
- ログや画面を貼る時は、氏名・メールアドレス・顧客の情報・パスワードや API キーなどの認証情報・社内のファイルパスを消してから投稿してください。認証情報などが書かれていた場合、当社が該当部分を削除することがあります。

### Pull Request は受け付けていません

このリポジトリの見本は、GIZIN FLEET 本体側の検証済みコードから書き出して同期しているため、外部からの Pull Request は受け付けていません。Pull Request が作成された場合は自動で閉じ、次の定型文をご案内します。

> ありがとうございます。このリポジトリでは Pull Request を受け付けていません。不具合や改善のご提案は Issue でお知らせください。修正は当社で行い、このリポジトリへ反映します。

---

## ライセンスと商標

このリポジトリの見本は MIT License で公開しています（`LICENSE`）。`apps/gantt/vendor/` の第三者ライブラリは、それぞれ同じフォルダの LICENSE ファイルの条件に従います。

このリポジトリの MIT License は、このリポジトリに置かれたファイルだけに適用されます。GIZIN FLEET 本体（アプリ・バイナリ）と、https://gizin.ai/docs の文書には適用されず、それらは GIZIN FLEET 利用規約に従います。

「GIZIN」「GIZIN FLEET」の名称とロゴは、このライセンスでは使用を許諾していません。
