# tool-notify

DBの状態をTeamsチャネルに通知するAWS Lambda

## 概要

- Supabase (PostgreSQL) に接続してSQLを実行し、結果をTeamsに通知
- 通知定義（SQL・メッセージ）は `src/notifications.ts` に複数定義可能
- `stg2` / `prod` 環境ごとに独立したLambdaとしてデプロイ
- Teams通知は別Lambda (`notify-to-teams-aws`) を非同期で呼び出す

## ディレクトリ構成

```
tool-notify/
├── src/
│   ├── index.ts          # Lambda ハンドラー（メイン）
│   └── notifications.ts  # 通知定義（SQL・フォーマット関数）← ここを編集
├── terraform/
│   ├── main.tf           # Terraform リソース定義
│   └── envs/
│       ├── stg2.tfvars   # stg2 環境設定
│       └── prod.tfvars   # prod 環境設定
├── package.json
└── tsconfig.json
```

## 通知定義の追加方法

`src/notifications.ts` の `notifications` 配列に追記するだけです。

```typescript
{
  id: "my_notification",             // ユニークなID
  title: "📊 タイトル",              // Teamsに表示されるタイトル
  sql: `SELECT ...`,                 // 実行するSQL
  formatMessage: (rows) => {         // 結果をTeamsメッセージに変換
    return `結果: ${rows[0].count}件`
  },
},
```

## 環境変数

| 変数名 | 説明 | 必須 |
|--------|------|------|
| `DATABASE_URL` | Supabase の接続URL (`postgresql://...`) | ✅ |
| `NOTIFY_LAMBDA_FUNCTION_NAME` | Teams通知Lambda名 | デフォルト: `notify-to-teams-aws` |
| `AWS_REGION` | AWSリージョン | デフォルト: `ap-northeast-1` |

`DATABASE_URL` は AWS Secrets Manager に格納し、Terraform で注入します。

## デプロイ手順

### 1. ビルド & デプロイパッケージ作成

```bash
npm install
npm run deploy
# → deployment.zip が生成される
```

### 2. Terraform デプロイ

```bash
cd terraform

# stg2
terraform init
terraform apply -var-file=envs/stg2.tfvars

# prod
terraform apply -var-file=envs/prod.tfvars
```

### 3. Secrets Manager にDATABASE_URLを登録

```bash
aws secretsmanager create-secret \
  --name "tool-notify/stg2/db-url" \
  --secret-string '{"DATABASE_URL":"postgresql://user:pass@host:5432/dbname"}'
```

## 通知の仕組み

```
EventBridge (cron)
  → tool-notify-{env} Lambda
      → Supabase (PostgreSQL) にSQL実行
      → notify-to-teams-aws Lambda を非同期 Invoke
          → Teams チャネルに通知
```
