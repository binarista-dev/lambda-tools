aws_region = "ap-northeast-1"

stages = ["stg2", "prod"]

database_url_secret_arns = {
  stg2 = "arn:aws:secretsmanager:ap-northeast-1:864899838336:secret:tool-notify/stg2/db-url-BDqX4v"
  prod = "arn:aws:secretsmanager:ap-northeast-1:864899838336:secret:tool-notify/prod/db-url-l2k3sc"
}

notify_lambda_function_name = "notify-to-teams-aws"

# 毎日 09:05 JST (00:05 UTC)
schedule_expression = "cron(5 0 * * ? *)"
