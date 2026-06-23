# stg2 環境設定
env                         = "stg2"
aws_region                  = "ap-northeast-1"
notify_lambda_function_name = "notify-to-teams-aws"

# DATABASE_URL を格納した Secrets Manager ARN (stg2)
# 例: arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:tool-notify/stg2/db-url-XXXXXX
database_url_secret_arn = "arn:aws:secretsmanager:ap-northeast-1:ACCOUNT_ID:secret:tool-notify/stg2/db-url"

# 毎日 09:05 JST (00:05 UTC)
schedule_expression = "cron(5 0 * * ? *)"
