# GIZIN FLEET

**GIZIN FLEET** の不具合報告・要望を受け付ける Issue 窓口です。FLEET の上で動く見本アプリ 2 つも収録しています。

- 公式サイト: https://gizin.ai
- 公式ドキュメント: https://gizin.ai/docs
- 更新履歴: https://gizin.ai/changelog

---

## 不具合・要望を送る

1. [Issues](https://github.com/GIZIN/fleet/issues) の「New issue」から「不具合報告」を選びます（要望も同じ欄から送れます）。
2. 起きたこと・再現の手順・お使いの版番号（メニューの `GIZIN FLEET` › `GIZIN FLEET について`）を書いて送信します。

- Issue はインターネットに公開されます。社名・顧客情報・認証情報・社内のファイルパスは書かずに送ってください。
- 修正は当社が行い、FLEET の更新で届けます。このリポジトリでは Pull Request を受け付けていません。
- 使い方は公式ドキュメントをご覧ください。

---

## 収録している見本

どちらも GIZIN FLEET に最初から入っています。自社用に作り替える元として中身を読めます。

| パス | 内容 |
|---|---|
| `apps/fleet-workflow-examples/` | 業務テンプレート見本 3 本（調査・執筆／機能実装／定型事務）。作業担当と検品担当を分けたステップ進行の最小構成です。 |
| `apps/gantt/` | ガント（線表）を描く画面付きカスタムアプリの見本です。 |

作り替える時は、`GIZIN FLEET` › `会社フォルダを開く` で開いた会社フォルダの `apps/` へ別の名前でコピーし、`app_id`・`template_id` も新しい名前に変えます。詳しくは [カスタムアプリ・業務テンプレートの作り方](https://gizin.ai/docs/configuration/custom-apps) をご覧ください。

---

## License

このリポジトリのコードは MIT License（`LICENSE`、`apps/gantt/vendor/` は各フォルダの LICENSE に従う）で、GIZIN FLEET 本体は別途配布です。
