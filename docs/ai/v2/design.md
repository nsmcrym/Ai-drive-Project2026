# AI質問アプリ V2 設計書

根拠は [採用済みの要件定義書](requirements.md)。V1の `index.ts`、`db.ts`、`src/apps/ai/`、`views/ai/index.ejs`、`public/ai/ai.js`、`sql/ai/030_create_ai_qa_logs.sql` を参照した。以下のV2ファイルは新設予定。

## DES-V2-01 画面と操作

対応要件 `REQ-V2-01`、`REQ-V2-02`、`REQ-V2-04`、`REQ-V2-07`。

`GET /ai/v2/` に新規会話名入力欄、会話一覧、選択中の会話名、質問・回答の履歴、質問欄、状態・エラー欄を置く。初期表示と再読み込み時に会話一覧を取得し、利用者が会話を選ぶとその会話の履歴を取得する。会話選択前は質問送信を無効にする。切替時は前の会話の履歴を消し、取得中・0件・取得失敗を区別する。通信中の重複操作を防ぎ、応答は要求時の会話IDに対応する表示だけに反映する。

会話作成の成功後は新規会話を選択する。質問の `201` 後は質問欄をクリアし、選択中の会話の履歴を再取得する。履歴の再取得だけが失敗した場合は保存成功を維持し、履歴取得エラーを別に案内する。会話名、質問、回答は `textContent` で表示する。エラー欄は固定の案内文を使う。

## DES-V2-02 API契約と検証

対応要件 `REQ-V2-01`、`REQ-V2-02`、`REQ-V2-04`、`REQ-V2-05`、`REQ-V2-06`。

| メソッドとURL | 入力 | 成功応答 |
|---|---|---|
| `GET /api/ai/v2/conversations` | 本文なし | `200`、`{ success: true, items }`。0件は空配列。 |
| `POST /api/ai/v2/conversations` | JSONの `{ title }` | `201`、`{ success: true, item }`。作成した会話を返す。 |
| `GET /api/ai/v2/conversations/:id/turns` | 会話ID、本文なし | `200`、`{ success: true, items }`。既存会話で往復0件なら空配列。 |
| `POST /api/ai/v2/conversations/:id/turns` | 会話ID、JSONの `{ prompt }` | `201`、`{ success: true, item }`。保存済みの往復を返す。 |

会話の項目は `id`、`title`、`createdAt`。往復の項目は `id`、`conversationId`、`prompt`、`responseText`、`createdAt`。日時はUTCのISO 8601文字列。会話・往復の応答には `Cache-Control: no-store` を付ける。

会話IDはDBの正の32ビット整数範囲に収まる10進整数とする。POSTは `application/json` のオブジェクトを受け付け、本文を16,384バイトまでに制限する。会話名と質問は文字列とし、前後空白除去後それぞれ1〜50、1〜2,000 Unicodeコードポイント。補助平面文字は1コードポイントと数える。V1と同様に、PostgreSQLの文字列列へ保存できないNULを含む入力は拒否する。エラー応答はDES-V2-05に従う。

## DES-V2-03 V2専用データと取得順

対応要件 `REQ-V2-01`〜`REQ-V2-06`、`REQ-V2-08`。

| テーブル | 列と制約 |
|---|---|
| `ai_conversations` | `id` はDB採番の整数主キー。 `title` は必須の文字列で1〜50コードポイント。 `created_at` は必須のタイムゾーン付き日時でDBが付与。 |
| `ai_conversation_turns` | `id` はDB採番の整数主キー。 `conversation_id` は必須の外部キーで `ai_conversations.id` を参照。 `prompt` は必須の文字列で1〜2,000コードポイント。 `response_text` は必須の空白のみでない文字列。 `created_at` は必須のタイムゾーン付き日時でDBが付与。 |

会話一覧は `created_at DESC, id DESC`。往復には `(conversation_id, created_at DESC, id DESC)` の索引を設ける。往復取得は会話IDで絞り、作成日時・IDの降順で最新20件（表示用）または5件（Gemini用）を選び、その範囲内を作成日時・IDの昇順で返す。IDと保存値はSQLパラメーターで渡す。1往復は1行の挿入で保存し、保存済みの行からAPI項目を組み立てる。V1の `ai_qa_logs` は既存機能で使い続ける。

## DES-V2-04 文脈付き質問の処理順

対応要件 `REQ-V2-03`〜`REQ-V2-07`。

1. 入力を検証し、指定された会話が存在することを確認する。
2. 同じ会話の保存済み最新5往復を古い順に取得する。
3. 各往復を質問の `user`、回答の `model` の順に展開し、今回の質問を最後の `user` として追加する。初回は今回の質問1件になる。
4. ExpressからGeminiを呼ぶ。V1と同じサーバー環境変数を使い、待機期限はV1と同じ30秒を設計値とする。自動再試行は行わない。
5. 空でない有効な回答を取得できた場合、対象会話に質問と回答を1往復として保存する。
6. DB保存を確認してから `201` を返す。

確認時は模擬サービスで、Aの2回目が `user → model → user`、Bの初回が `user` だけであることと、6往復以上あるときの上限・順序を確認する。

## DES-V2-05 失敗時と公開停止

対応要件 `REQ-V2-05`〜`REQ-V2-09`。

| 条件 | 応答・動作 |
|---|---|
| JSON・型・ID形式の不正、必須項目の欠落、NUL、JSON以外の本文 | `400 BAD_REQUEST` |
| JSON本文サイズ超過 | `413 BODY_TOO_LARGE` |
| 会話名・質問の長さが範囲外 | `422 VALIDATION_ERROR` |
| 会話IDは有効だが該当会話がない | `404 CONVERSATION_NOT_FOUND`。Geminiを呼ばない。 |
| Gemini通信失敗・空回答、または待機期限超過 | それぞれ `502 AI_UNAVAILABLE`、`504 AI_TIMEOUT`。往復を保存しない。 |
| DB取得・作成・保存の失敗 | `500`。取得・存在確認は `READ_FAILED`、会話作成は `CREATE_FAILED`、往復保存は `SAVE_FAILED`。書き込みの成否不明時は `WRITE_RESULT_UNKNOWN` とし、一覧または履歴の手動更新を案内する。 |
| V2配下の未定義ルート、その他の例外 | それぞれ `404 NOT_FOUND`、`500 INTERNAL_ERROR`。 |
| 公開環境またはV2無効時 | 全V2 APIで `503 DEMO_DISABLED`。本文解析・DB操作・Gemini呼び出しより前に判定する。 |

失敗は `{ success: false, error: { code, message } }` で返し、秘密値と内部例外は応答に含めない。画面では入力を保持し、待機状態を解除する。ブラウザ側の待機期限は各要求45秒を設計値とし、書き込み要求の期限超過は結果未確認として案内する。ブラウザも自動再送しない。

V2はローカル実習時だけ、専用の `AI_V2_DEMO_ENABLED=true` で有効化する案とする。VercelのPreview・Productionは停止し、ローカル有効化フラグを公開先へ登録しない。Vercel判定用システム環境変数の利用可否は実装前に確認する。V2の設定でV1のデモ制御を変えない。

## DES-V2-06 ファイル配置と共存

対応要件 `REQ-V2-01`〜`REQ-V2-09`。

| 追加・変更予定先 | 役割 |
|---|---|
| `index.ts` | V2 APIをV1の `/api/ai` と共通フォーム解析より前に登録し、V2配下の応答・404を専用ルーター内で完結させる。画面ルーターを `/ai/v2` に登録する。 |
| `src/apps/ai/v2/aiV2Router.ts` | 画面・APIルート、停止判定、POST専用JSON解析、固定の404と例外処理を担当する。 |
| `src/apps/ai/v2/aiV2Controller.ts` | 入力と会話の検証、処理順、応答とエラー変換を担当する。 |
| `src/apps/ai/v2/aiV2Service.ts` | 文脈を組み立て、サーバーからGeminiを呼び出し、回答・失敗を扱う。 |
| `src/apps/ai/v2/aiV2Model.ts` | 既存の `db.ts` の接続プールでV2専用テーブルを操作する。 |
| `views/ai/v2/index.ejs`、`public/ai/v2/ai.js` | 会話の選択・履歴・質問フォームとブラウザ側の通信・表示を担当する。 |
| `sql/ai/040_create_ai_conversations.sql` | V2専用の2テーブル、制約、索引を定義する。 |

現行V1のGemini Serviceは単発の質問を受け取る。V1の画面・API契約・履歴の動作を維持し、V2は既存のサーバー側Gemini設定を使用する。既存のTOP・TODOのマウントと本文解析の相対順を維持する。追加前後でV1の質問・履歴、TOP、TODO v1/v2を比較し、V2の保存がV1履歴に混ざらないことを確認する。

## 要確認

- 専用の環境変数名、Vercelでのシステム環境変数の参照、待機期限の実機確認。
- 検証用DBと実習データの保持・削除方法は、保存前に講師へ確認する。V1の実Gemini疎通と履歴保存は実装着手前に再確認する。
