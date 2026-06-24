/**
 * 通知定義ファイル
 * 各通知はSQL、タイトル、メッセージフォーマット関数を定義する
 * 新しい通知を追加する場合はこのファイルに追記する
 */

export interface NotificationResult {
  [key: string]: string | number | boolean | null
}

export interface NotificationDefinition {
  id: string
  title: string
  sql: string
  formatMessage: (rows: NotificationResult[]) => string
}

export function createNotifications(stage: string): NotificationDefinition[] {
  return [
    // =============================
    // original_companies データ品質レポート
    // =============================
    {
      id: "original_companies_data_quality",
      title: `📊 [${stage}] original_companies データ品質レポート`,
      sql: `
        SELECT
          COUNT(*)                                      AS total_count,
          COUNT(employee_number)                        AS employee_present,
          COUNT(*) - COUNT(employee_number)             AS employee_missing,
          COUNT(capital_stock)                          AS capital_present,
          COUNT(*) - COUNT(capital_stock)               AS capital_missing,
          timezone('Asia/Tokyo', now())                 AS analyzed_at
        FROM original_companies
      `,
      formatMessage: (rows) => {
        if (rows.length === 0) return "データなし"
        const r = rows[0]
        const total = Number(r.total_count)
        const pct = (n: number) => total > 0 ? ` (${Math.round((n / total) * 100)}%)` : ""
        const analyzedAt = new Date(r.analyzed_at as string).toLocaleString("ja-JP", {
          timeZone: "Asia/Tokyo",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        })
        return [
          `環境: ${stage}`,
          `集計日時: ${analyzedAt}`,
          `全データ数: ${total.toLocaleString("ja-JP")} 件`,
          "",
          "【従業員数】",
          `  有: ${Number(r.employee_present).toLocaleString("ja-JP")} 件${pct(Number(r.employee_present))}`,
          `  無: ${Number(r.employee_missing).toLocaleString("ja-JP")} 件${pct(Number(r.employee_missing))}`,
          "",
          "【資本金 (capital_stock)】",
          `  有: ${Number(r.capital_present).toLocaleString("ja-JP")} 件${pct(Number(r.capital_present))}`,
          `  無: ${Number(r.capital_missing).toLocaleString("ja-JP")} 件${pct(Number(r.capital_missing))}`,
        ].join("\n")
      },
    },

    // =============================
    // ここに通知を追加してください
    // =============================
  ]
}
