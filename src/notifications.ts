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

export const notifications: NotificationDefinition[] = [
  // =============================
  // 例: アクティブユーザー数通知
  // =============================
  {
    id: "active_users_daily",
    title: "📊 DB日次レポート - アクティブユーザー",
    sql: `
      SELECT
        COUNT(DISTINCT user_id) AS active_users,
        DATE(created_at AT TIME ZONE 'Asia/Tokyo') AS date
      FROM user_activities
      WHERE created_at >= NOW() - INTERVAL '1 day'
      GROUP BY DATE(created_at AT TIME ZONE 'Asia/Tokyo')
      ORDER BY date DESC
      LIMIT 1
    `,
    formatMessage: (rows) => {
      if (rows.length === 0) {
        return "データなし"
      }
      const row = rows[0]
      return `集計日: ${row.date}\n- アクティブユーザー数: ${row.active_users}人`
    },
  },

  // =============================
  // 例: 新規登録数通知
  // =============================
  {
    id: "new_registrations_daily",
    title: "📊 DB日次レポート - 新規登録",
    sql: `
      SELECT
        COUNT(*) AS new_users,
        DATE(created_at AT TIME ZONE 'Asia/Tokyo') AS date
      FROM users
      WHERE created_at >= NOW() - INTERVAL '1 day'
      GROUP BY DATE(created_at AT TIME ZONE 'Asia/Tokyo')
      ORDER BY date DESC
      LIMIT 1
    `,
    formatMessage: (rows) => {
      if (rows.length === 0) {
        return "データなし"
      }
      const row = rows[0]
      return `集計日: ${row.date}\n- 新規登録数: ${row.new_users}人`
    },
  },

  // =============================
  // ここに通知を追加してください
  // =============================
]
