# AI質問機能 テスト結果

対象は [TASK-08](tasks.md) と [設計書の確認方法](spec.md#des-ai-010-要件設計確認方法の対応)。ビルド済みの Express アプリはループバックで確認し、DB モジュールと Gemini 通信をスタブに差し替えた。画面の状態遷移はブラウザ用 JavaScript を DOM・通信スタブ上で実行して確認した。タイムアウトは中断を模擬した。

## 実行結果

| ID | 対応要件 | 確認内容・期待結果 | 実測 |
|---|---|---|---|
| T-AI-0801 | REQ-AI-F002 | 0・1・2,000・2,001コードポイント。範囲外は拒否し、有効な境界値は保存する。 | 合格。0・2,001は `422 INVALID_PROMPT_LENGTH`。1・2,000は `201`。2,000・2,001の確認には補助平面文字を使用した。 |
| T-AI-0802 | REQ-AI-F002 | 質問欠落、型不正、NUL、不正JSON、本文16,384・16,385バイトを確認する。 | 合格。欠落・型不正・NUL・不正JSONは `400 BAD_REQUEST`。16,384バイトは `201`、16,385バイトは `413 BODY_TOO_LARGE`。不正入力でGemini通信・DB保存は0回。 |
| T-AI-0803 | REQ-AI-F003、REQ-AI-F005、REQ-AI-D001 | AI通信失敗・上流の非JSON応答・AI期限超過を個別に模擬し、再試行や保存がないことを確認する。 | 合格。通信失敗と非JSONは `502 AI_UNAVAILABLE`、期限超過は `504 AI_TIMEOUT`。各要求の上流呼び出しは1回、保存処理は0回。上流へ送る質問は1件のみ。 |
| T-AI-0804 | REQ-AI-F003、REQ-AI-F005、REQ-AI-D001 | AI回答取得後にDB書き込み拒否と接続断を模擬し、別のエラー応答を確認する。 | 合格。制約違反は `500 SAVE_FAILED`、接続断は `500 SAVE_RESULT_UNKNOWN`。どちらも成功応答を返さず、上流への再試行はなかった。 |
| T-AI-0805 | REQ-AI-F004、REQ-AI-F005 | 履歴0件と取得障害を区別し、障害解除後に同じサーバーが応答することを確認する。 | 合格。0件は `200` と `items: []`、取得障害は `500 HISTORY_FAILED`。障害解除後の質問・履歴要求は成功した。 |
| T-AI-0806 | REQ-AI-F006 | デモ無効・未設定・Production相当で両APIを停止し、不正JSONより停止判定を優先する。 | 合格。すべて `503 DEMO_DISABLED`。Gemini呼び出しとDB読み書きは0回。Production相当では明示的な有効設定でも停止した。 |
| T-AI-0807 | REQ-AI-F004、REQ-AI-F005 | ブラウザ側の質問POSTと保存成功後の履歴GETをそれぞれ中断する。非JSON応答も確認する。 | 合格。POSTは保存結果未確認と案内し、質問を保持した。GETは履歴取得失敗と案内し、保存成功と既存履歴を保持した。非JSONは応答エラーと表示した。全ケースで操作が復帰し、自動再送はなかった。 |
| T-AI-0808 | REQ-AI-N001、REQ-AI-N003 | タグを含む質問・回答・エラー情報を渡し、表示と秘密情報の扱いを確認する。 | 合格。質問・回答はテキストで挿入され、エラー欄には固定案内を表示した。HTTP応答と配信したAI画面・JSにテスト用キーや内部エラー詳細は現れなかった。AIソースに秘密値の直書きや直接のログ出力はなく、ブラウザ側は同一オリジンのAPIを使用していた。 |
| T-AI-0809 | REQ-AI-N002 | TOP・TODO・DB接続確認・未定義URL・既存の不正JSON応答を確認する。 | 合格。TOP、TODO v1/v2画面・一覧API、DB接続確認APIは `200`、未定義URLは `404`。TODO v1/v2の不正JSONは既存形式の `400 BAD_REQUEST`。 |

補助確認として `npm run build` と `node --check public/ai/ai.js` を実行し、成功した。

## 未実施と実環境での確認手順

- 実DBでの制約・接続断・保存結果、実Gemini通信と実時間での期限、実ブラウザでの描画は未検証。再確認する場合、検証用DBにTASK-02のSQLが適用済みか確認し、ローカルのサーバープロセスで既存の `DATABASE_URL` と `GEMINI_API_KEY`、`GEMINI_MODEL`、`AI_DEMO_ENABLED=true` を使う。障害の再現には検証環境またはスタブを使用する。
- Preview・Productionの実環境確認はTASK-09。TASK-08のスタブ検証にSQL実行、環境変数の永続登録、公開設定変更は不要だった。

## TASK-09 PreviewとProductionの確認

対象は REQ-AI-F006、REQ-AI-N001、REQ-AI-N002、REQ-AI-N004。詳細は [READMEのAI質問デモ確認手順](../../README.md#ai質問デモの確認) を参照。

| ID | 確認項目 | 期待結果 | 実測 |
|---|---|---|---|
| T-AI-0901 | ローカルHTTPでPreview相当の無効・未設定と、Production相当の明示的な有効設定を確認 | 両APIは `503 DEMO_DISABLED`。不正JSONのPOSTも停止が優先され、Gemini・DBは呼ばれない。TOP・TODO・AI画面は表示できる。 | 合格。ビルド済みアプリとスタブで3設定すべてを確認した。 |
| T-AI-0902 | Preview有効化前に、未認証で画面・両APIへ直接アクセス | Vercelのアクセス保護で遮断される。 | 未実施。 |
| T-AI-0903 | 有効化後の同じPreviewで、未認証の直接アクセスを再確認 | 画面・両APIへのアクセスが引き続き遮断される。 | 合格。利用者が未認証で確認し、画面はログインを要求、履歴GETは `302` でログイン画面へ転送、質問POSTは `401`。 |
| T-AI-0904 | 有効化後の同じPreviewで、許可された利用者が質問・履歴を取得 | 質問は `201`、履歴は `200`。保存した項目が履歴に含まれ、ブラウザに秘密値が渡らない。 | 画面動作を確認済み。利用者がログイン後に質問し、回答が表示され、再読み込み後も履歴に残った。HTTPステータスとブラウザ通信内の秘密値の有無は未確認。 |
| T-AI-0905 | 実Productionの両AI APIとTOP・TODO | 両APIは `503 DEMO_DISABLED`。TOP・TODO v1/v2は利用できる。 | **再テスト合格。** 2026年12月2日、利用者が [Production](https://ai-drive-project2026-taupe.vercel.app/) を確認。初回は履歴GET・質問POSTとも Express の `404`（`Cannot GET` / `Cannot POST`）。AI機能の統合後、`main` のコミット `47e7a27` を使用したProductionデプロイで再テストし、両APIが `503 DEMO_DISABLED`、TOP・TODO v1・TODO v2 がそれぞれ `200` を返した。 |

T-AI-0903・0904 の確認日は2026年12月2日。対象は [有効化後のPreview](https://ai-drive-project2026-hy71u5wwy-nsmc1.vercel.app/ai/)（`feature/ai-app` のコミット `66304fb`）。ローカル検証では実DB操作、環境変数の永続登録、公開設定変更を行っていない。
