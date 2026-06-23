// AWS Lambda Function
// DBの状態をTeamsチャネルに通知するツール

import { Client } from "pg"
import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda"
import type { Handler, ScheduledEvent, Context } from "aws-lambda"
import { notifications, type NotificationResult } from "./notifications"

// 環境変数
const DATABASE_URL = process.env.DATABASE_URL || ""
const NOTIFY_LAMBDA_FUNCTION_NAME =
  process.env.NOTIFY_LAMBDA_FUNCTION_NAME || "notify-to-teams-aws"

// AWS SDKクライアントの初期化
const lambdaClient = new LambdaClient({
  region: process.env.AWS_REGION || "ap-northeast-1",
})

/**
 * Supabase (PostgreSQL) に接続してSQLを実行する
 */
async function executeQuery(sql: string): Promise<NotificationResult[]> {
  if (!DATABASE_URL) {
    throw new Error("DATABASE_URL が設定されていません")
  }

  const client = new Client({ connectionString: DATABASE_URL })

  try {
    await client.connect()
    const result = await client.query(sql)
    return result.rows as NotificationResult[]
  } finally {
    await client.end()
  }
}

/**
 * Teams通知用Lambdaを呼び出し (rum-daily と同パターン)
 */
async function sendTeamsNotification(
  title: string,
  message: string,
): Promise<void> {
  const payload = {
    title,
    msg: message,
  }

  console.log(
    `Teams通知Lambda呼び出し: ${NOTIFY_LAMBDA_FUNCTION_NAME}`,
    JSON.stringify(payload),
  )

  const invokeCommand = new InvokeCommand({
    FunctionName: NOTIFY_LAMBDA_FUNCTION_NAME,
    InvocationType: "Event", // 非同期実行
    Payload: JSON.stringify(payload),
  })

  await lambdaClient.send(invokeCommand)
  console.log(`Teams通知Lambda呼び出し完了: ${title}`)
}

/**
 * 1件の通知定義を処理する
 */
async function processNotification(
  notif: (typeof notifications)[number],
): Promise<{ id: string; success: boolean; error?: string }> {
  console.log(`通知処理開始: ${notif.id}`)

  try {
    const rows = await executeQuery(notif.sql)
    console.log(`クエリ結果 [${notif.id}]:`, rows)

    const message = notif.formatMessage(rows)
    await sendTeamsNotification(notif.title, message)

    console.log(`通知処理完了: ${notif.id}`)
    return { id: notif.id, success: true }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    console.error(`通知処理エラー [${notif.id}]:`, errorMessage)
    return { id: notif.id, success: false, error: errorMessage }
  }
}

/**
 * Lambda Handler メイン関数
 */
export const handler: Handler<
  ScheduledEvent,
  { statusCode: number; body: string }
> = async (event: ScheduledEvent, _context: Context) => {
  console.log("DB通知処理開始")
  console.log("イベント:", JSON.stringify(event, null, 2))
  console.log(`通知定義数: ${notifications.length}`)

  // 全通知を並列実行
  const results = await Promise.allSettled(
    notifications.map((notif) => processNotification(notif)),
  )

  const summary = results.map((r) =>
    r.status === "fulfilled" ? r.value : { success: false, error: String(r.reason) },
  )

  const successCount = summary.filter((r) => r.success).length
  const failCount = summary.length - successCount

  console.log(
    `処理完了: 成功=${successCount}, 失敗=${failCount}`,
    JSON.stringify(summary, null, 2),
  )

  return {
    statusCode: failCount > 0 ? 207 : 200,
    body: JSON.stringify({ success: successCount, failed: failCount, results: summary }),
  }
}
