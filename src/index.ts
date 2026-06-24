// AWS Lambda Function
// DBの状態をTeamsチャネルに通知するツール

import { Client } from "pg"
import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda"
import type { Handler, ScheduledEvent, Context } from "aws-lambda"
import { createNotifications, type NotificationDefinition, type NotificationResult } from "./notifications"

// 環境変数
// STAGES: カンマ区切りの環境名リスト (例: "stg2,production")
// DATABASE_URL_STG2, DATABASE_URL_PRODUCTION: 各環境のDB接続URL
const STAGES = (process.env.STAGES || "").split(",").map((s) => s.trim()).filter(Boolean)
const NOTIFY_LAMBDA_FUNCTION_NAME =
  process.env.NOTIFY_LAMBDA_FUNCTION_NAME || "notify-to-teams-aws"

// AWS SDKクライアントの初期化
const lambdaClient = new LambdaClient({
  region: process.env.AWS_REGION || "ap-northeast-1",
})

function getDatabaseUrl(stage: string): string {
  const key = `DATABASE_URL_${stage.toUpperCase().replace(/-/g, "_")}`
  return process.env[key] || ""
}

/**
 * Supabase (PostgreSQL) に接続してSQLを実行する
 */
async function executeQuery(sql: string, databaseUrl: string): Promise<NotificationResult[]> {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL が設定されていません")
  }

  const client = new Client({ connectionString: databaseUrl })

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
  notif: NotificationDefinition,
  databaseUrl: string,
): Promise<{ id: string; success: boolean; error?: string }> {
  console.log(`通知処理開始: ${notif.id}`)

  try {
    const rows = await executeQuery(notif.sql, databaseUrl)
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
 * 1環境分の全通知を実行する
 */
async function processStage(stage: string) {
  const databaseUrl = getDatabaseUrl(stage)
  const notifications = createNotifications(stage)

  console.log(`環境処理開始: ${stage} (通知数: ${notifications.length})`)

  const results = await Promise.allSettled(
    notifications.map((notif) => processNotification(notif, databaseUrl)),
  )

  return results.map((r) =>
    r.status === "fulfilled" ? r.value : { id: "unknown", success: false, error: String(r.reason) },
  )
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
  console.log(`実行環境: ${STAGES.join(", ")}`)

  if (STAGES.length === 0) {
    console.error("STAGES 環境変数が設定されていません")
    return {
      statusCode: 500,
      body: JSON.stringify({ error: "STAGES 環境変数が設定されていません" }),
    }
  }

  // 全環境を順番に実行
  const allResults: Record<string, { id: string; success: boolean; error?: string }[]> = {}
  for (const stage of STAGES) {
    allResults[stage] = await processStage(stage)
  }

  const allSummary = Object.values(allResults).flat()
  const successCount = allSummary.filter((r) => r.success).length
  const failCount = allSummary.length - successCount

  console.log(
    `処理完了: 成功=${successCount}, 失敗=${failCount}`,
    JSON.stringify(allResults, null, 2),
  )

  return {
    statusCode: failCount > 0 ? 207 : 200,
    body: JSON.stringify({ success: successCount, failed: failCount, results: allResults }),
  }
}
