# AI質問アプリ 作業報告 

- 作業確認日 2026年12月2日
- 学籍番号・氏名 西道 隆馬
- 開発ブランチ `feature/ai-app`。ローカルで確認した先頭コミットは `66304fb`。
- Pull Request URL https://github.com/nsmcrym/Ai-drive-Project2026/pull/3
- v2 https://github.com/nsmcrym/Ai-drive-Project2026/pull/5
- デプロイコミット Preview `66304fb`（`feature/ai-app`）、Production `47e7a27`（`main`）
- 対象環境 ローカル、保護付きVercel Preview、Vercel Production

## 要望から決めたこと

既存のTOP・TODOにAI質問画面を追加し、質問の送信、回答と質問の保存、最新20件の履歴を標準範囲とした。空の履歴は正常とし、入力不正、AI障害、保存障害を区別する。公開先では、アクセスを保護したPreviewで実演し、ProductionではAI APIを停止する。

## AIとの協働

要件・設計の照合、段階的な実装、異常系の確認、Vercelでの切り分けにAIを使った。採否の理由と対応IDは [AI活用記録](docs/ai/ai-log.md) に記載した。

## 実際に確認したこと

- ローカルでは実Geminiの回答が返り、DBに保存した回答が画面の履歴に表示された。
- Previewでは未認証時に画面がログインを要求し、履歴GETはログインへ転送、質問POSTは `401` だった。ログイン後に質問でき、再読み込みしても履歴に残った。
- Productionは初回に両AI APIが `404` だった。AI機能の統合後に再確認し、両APIは `503 DEMO_DISABLED`、TOP・TODO v1/v2は `200` だった。
- 入力境界、AI・DB障害、タイムアウト後の画面復帰はスタブで確認した。実測の詳細は [テスト結果](docs/ai/test-results.md) に記載した。

## 未確認・未記入

Preview有効化前の保護は未実施。有効化後の認証済み通信のHTTPステータスと秘密値の有無は未確認。

## 口頭説明用の要点

APIキーはサーバーの環境変数に置く。ブラウザはExpressに質問を送り、ExpressがGeminiの回答を取得する。DB保存を確認してから成功を返す。履歴0件は正常な空配列、DB障害は取得エラーになる。画面では回答をテキストとして挿入し、通信が失敗しても待機状態を解除して再操作できるようにする。
