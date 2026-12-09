# リアルタイムチャット 実装手順書

[要件定義書](02_requirements.md) と [設計書](03_design.md) に従い、A〜Eを順に進める。各工程で確認したコマンド、操作、結果を記録する。以下のコードは組み込み箇所を示す抜粋。

PowerShellのコマンドはリポジトリ直下で実行する。現行の `package.json` では `npm.cmd run dev` が `index.ts` を起動し、`npm.cmd run build` がTypeScriptをビルドする。ビルド版は `npm.cmd start` で起動する。DB接続は `db.ts` の既存プールと `DATABASE_URL` を使う。 `DATABASE_URL_POOLED` は現行コードに参照がないため追加設定は不要。接続先は検証用Neonであることを確認し、秘密値はサーバー側だけで設定する。

## A 既存アプリの確認とチャット接続

- **目的・対応** 既存動作を基準として記録し、チャット画面とSocketの接続を確認する。REQ-CHAT-001、007、009／DES-CHAT-001、002、006。
- **変更ファイル** `package.json`、`package-lock.json`、`index.ts`、`src/apps/chat/chatRouter.ts`、`chatController.ts`、`chatService.ts`、`views/chat/index.ejs`、`public/chat/chat.js`。まず既存TODOの `todoRouter.ts` と `todoController.ts` で登録順・例外処理を確認する。
- **操作とコマンド** `git status -sb` と `git log -1 --oneline` で起点を確認する。作業は `main` で進める。別ブランチで作業する指示がある場合の作成例は `git switch -c codex/realtime-chat`。既存アプリを `npm.cmd run dev` で起動し、TOP、TODO、AI質問、未定義URLを確認する。停止後に `npm.cmd install socket.io` を実行する。
- **実装** `/chat` を登録し、EJSから `/socket.io/socket.io.js` と `/chat/chat.js` を読み込む。既存の直接起動ブロックで `app.listen` を置き換え、インポート時のアプリのエクスポートは維持する。

```ts
const httpServer = createServer(app);
const io = new Server(httpServer);
io.on('connection', () => console.info('chat connected'));
httpServer.listen(port);
```

- **確認・切り分け** `npm.cmd run build` と `npm.cmd run dev` を実行し、`/chat` が200、NetworkにSocket.IOの通信、サーバーに接続ログが出れば次へ進む。接続ログは入室成功とは別に扱う。404ならルート登録と静的URL、接続失敗ならスクリプト取得とHTTPサーバーの共有、ポート競合なら既存の待機処理や別プロセスを確認する。

## B 検証用Neonと履歴Model

- **目的・対応** 投稿を保存し、ルーム単位で最新20件を取得する。REQ-CHAT-002、003、005、008／DES-CHAT-003、005、006。
- **変更ファイル** `sql/chat/040_create_chat_messages.sql`、`src/apps/chat/chatModel.ts`。既存 `db.ts` のプールを再利用する。
- **操作とコマンド** 検証用Neonのブランチ・DBを確認してSQL EditorでSQLを実行する。ルーム、最大5枠の主キー制約を持つ席、投稿の3テーブルと設計どおりの索引を作成する。リポジトリ直下で `npm.cmd run build` を実行する。固定ルーム案が確定したら検証用の初期ルームを作る。
- **最小例** 保存はパラメーター付きで行い、確定したIDと日時を取得する。実際の投稿経路ではルーム行のロックと席の検証を同じトランザクションで行う。

```sql
INSERT INTO chat_messages (room_id, username, comment)
VALUES ($1, $2, $3)
RETURNING id, room_id, username, comment, created_at;

SELECT * FROM (
    SELECT id, room_id, username, comment, created_at
    FROM chat_messages WHERE room_id = $1
    ORDER BY created_at DESC, id DESC LIMIT 20
) AS latest
ORDER BY created_at ASC, id ASC;
```

- **確認・切り分け** Modelで検証用投稿を保存し、同日時の行を含む21件以上から最新20件を古い順で取得する。履歴と最大投稿IDは同一スナップショットで読む。0件は空配列。テーブルが見つからなければSQLの実行先とサーバーの接続先、順序が違えば絞り込み・内側と外側の順序を確認する。

## C 投稿フォームと同一ルーム配信

- **目的・対応** 入力をサーバーで検証し、保存済み投稿を同じルームへ届ける。REQ-CHAT-001、002、006〜008／DES-CHAT-002〜006。
- **変更ファイル** `views/chat/index.ejs`、`public/chat/chat.js`、`src/apps/chat/chatController.ts`、`chatService.ts`、`chatModel.ts`。
- **操作とコマンド** 文字数上限・数え方を要件の確認欄で確定後、ユーザー名・コメントのフォームを用意する。 `chat:join` で参加状態を作り、`chat:send` では入室、型、前後空白除去後の長さ、NULを検証する。1台で動かし、Bで用意したDBの席を使って受理する。保存をコミットした投稿だけを、同じルームの同期経路で配信する。 `npm.cmd run build`、`npm.cmd run dev` を使用する。
- **最小例** ブラウザでは保存成功のackで行を追加せず、配信イベントで描画する。EJSで変数を出力するときは `<%= title %>` のようにエスケープする。

```js
socket.on('chat:message', (item) => {
    if (messageById.has(item.id)) return;
    messageById.set(item.id, item);
    const row = document.createElement('li');
    row.textContent = item.username + '：' + item.comment;
    list.append(row);
});
```

- **確認・切り分け** 2タブで相互に投稿し、送信者を含む両画面に各1件、DBにも各1行だけ保存されれば次へ進む。入力不正・保存失敗時は配信なし。片方だけに出る場合は入室結果、ルームとイベント名、同期の起点を確認する。二重表示ならackと配信の描画箇所を確認する。

## D 5席制限と再入室

- **目的・対応** 入室拒否、席の解放、再接続後の履歴復元を検証する。REQ-CHAT-003、005、007、008／DES-CHAT-002〜006。
- **変更ファイル** `src/apps/chat/chatController.ts`、`chatService.ts`、`chatModel.ts`、`views/chat/index.ejs`、`public/chat/chat.js`。
- **操作とコマンド** `npm.cmd run dev` で1台を起動する。定員は入室済みSocket接続で数える。期限内の席をDBで確認し、退室・切断時は所有権を照合して解放する。入室許可後に最新20件を読み込み、取得中の新着と投稿IDで統合する。満席・未入室・DB障害は固定文言で表示する。切断中は送信を止め、再接続後は入室からやり直す。
- **最小例** リスナーは画面の初期化時に登録する。`joinThenLoadHistory` は入室ackの成功後に履歴を取得し、接続世代が変わった応答を無視する処理とする。

```js
socket.on('connect', () => void joinThenLoadHistory());
socket.on('disconnect', () => disableSending());
```

- **確認・切り分け** 同じブラウザの2タブで2席になることを確認・記録する。合計5席のとき、6つ目は満席表示で入室・閲覧・受信・投稿不可。1席空けて再試行すると入室できることを確認する。切断中に他タブから投稿し、復帰後の最新履歴に含まれること、切断の反復後も各投稿が1回表示されることを確認する。席が戻らない場合は切断処理と所有権、重複ならリスナーの登録場所と投稿IDを確認する。

## E 複数インスタンスの同期・合計定員と回帰確認

- **目的・対応** 異なるサーバー間で投稿と定員の整合性を確認する。REQ-CHAT-002〜005、007〜009／DES-CHAT-001、003〜006。
- **変更ファイル** `src/apps/chat/chatService.ts`、`chatModel.ts`、必要に応じて `index.ts`。 `sql/chat/040_create_chat_messages.sql` はBで定義した制約・索引の確認先。
- **操作** PostgreSQLを共有元にする。投稿同期はルームとカーソルで確定済みの投稿をID順に取り、接続ごとに処理済みIDを進める。席の確保はルーム行のロックと同一トランザクションで行う。所有権付きの席更新、期限切れ回収、共有DB障害時の入室・配信停止を組み込む。同期間隔・席の有効期限は設計の候補値を確認して決める。
- **最小例** ルームロックと空席確認・確保は同じDB接続・トランザクションで実行する。

```sql
SELECT id FROM chat_rooms WHERE id = $1 FOR UPDATE;
DELETE FROM chat_room_seats WHERE room_id = $1 AND expires_at <= clock_timestamp();
```

- **コマンドと実行場所** 現行の起動ポートは `index.ts` の定数。Eで環境変数 `PORT` を既定3000の上書きとして導入し、整数・範囲を検証する。追加後、同じ検証用 `DATABASE_URL` を使う別々のPowerShellでそれぞれ起動する。

```powershell
# ターミナルA
$env:PORT = '3000'
npm.cmd run dev
```

```powershell
# ターミナルB
$env:PORT = '3001'
npm.cmd run dev
```

- **確認・切り分け** 3000・3001の `/chat` に別々に接続して双方から投稿し、合意した時間内に両画面へ各1件表示されることを確認する。合計4接続から両サーバーへ同時に入室を要求し、成功1件・満席1件を確認する。片方を終了して更新が途絶えた席が期限後に回収されることも確かめる。配信差が出る場合はDB接続先・ルーム・カーソル、6席になる場合は共有DBの制約・ロックとコミット範囲を確認する。
- **回帰結果** `npm.cmd run build` を実行する。Aと同条件でTOP・TODO v1/v2・AI質問V1/V2、代表API、DB接続、404、既存の不正入力時の応答を比較する。環境・対象コミット・実測値を記録し、実施できなかったケースは理由を添えて残す。
