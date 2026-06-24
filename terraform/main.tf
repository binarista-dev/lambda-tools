# =============================================================
# tool-notify Lambda - Terraform
# 1つのLambdaで全環境(stg2, prod)を実行する
# Usage:
#   terraform init
#   terraform apply -var-file=envs/main.tfvars
# =============================================================

terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }

  # backend "s3" {
  #   bucket = "your-terraform-state-bucket"
  #   key    = "tool-notify/terraform.tfstate"
  #   region = "ap-northeast-1"
  # }
}

provider "aws" {
  region = var.aws_region
}

# =============================================================
# Variables
# =============================================================

variable "aws_region" {
  description = "AWSリージョン"
  type        = string
  default     = "ap-northeast-1"
}

variable "stages" {
  description = "実行する環境名リスト"
  type        = list(string)
  default     = ["stg2", "prod"]
}

variable "database_url_secret_arns" {
  description = "環境名をキーとしたDB URL Secrets Manager ARN のマップ"
  type        = map(string)
  # 例:
  # {
  #   stg2 = "arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:tool-notify/stg2/db-url"
  #   prod = "arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:tool-notify/prod/db-url"
  # }
}

variable "notify_lambda_function_name" {
  description = "Teams通知用Lambda関数名"
  type        = string
  default     = "notify-to-teams-aws"
}

variable "schedule_expression" {
  description = "EventBridgeスケジュール式 (UTC)"
  type        = string
  default     = "cron(5 0 * * ? *)" # 毎日 09:05 JST
}

# =============================================================
# Secrets Manager から DATABASE_URL を取得
# =============================================================

data "aws_secretsmanager_secret_version" "db_urls" {
  for_each  = var.database_url_secret_arns
  secret_id = each.value
}

locals {
  function_name = "tool-notify"

  # DATABASE_URL_STG2, DATABASE_URL_PROD のかたちで環境変数を構築
  db_env_vars = {
    for stage, secret in data.aws_secretsmanager_secret_version.db_urls :
    "DATABASE_URL_${upper(stage)}" => jsondecode(secret.secret_string)["DATABASE_URL"]
  }
}

# =============================================================
# Lambda Function
# =============================================================

resource "aws_lambda_function" "tool_notify" {
  filename         = "${path.module}/../deployment.zip"
  function_name    = local.function_name
  role             = aws_iam_role.tool_notify_role.arn
  handler          = "dist/index.handler"
  source_code_hash = filebase64sha256("${path.module}/../deployment.zip")
  runtime          = "nodejs18.x"
  timeout          = 300 # 5分

  environment {
    variables = merge(
      {
        STAGES                      = join(",", var.stages)
        NOTIFY_LAMBDA_FUNCTION_NAME = var.notify_lambda_function_name
      },
      local.db_env_vars
    )
  }

  tags = {
    Name    = local.function_name
    Purpose = "DB state notification to Teams"
  }
}

resource "aws_lambda_function_event_invoke_config" "tool_notify" {
  function_name          = aws_lambda_function.tool_notify.function_name
  maximum_retry_attempts = 0
}

# =============================================================
# IAM Role
# =============================================================

resource "aws_iam_role" "tool_notify_role" {
  name = "${local.function_name}-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "tool_notify_policy" {
  name = "${local.function_name}-policy"
  role = aws_iam_role.tool_notify_role.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "arn:aws:logs:*:*:*"
      },
      {
        Effect   = "Allow"
        Action   = ["lambda:InvokeFunction"]
        Resource = "arn:aws:lambda:*:*:function:${var.notify_lambda_function_name}"
      },
      {
        Effect   = "Allow"
        Action   = ["secretsmanager:GetSecretValue"]
        Resource = values(var.database_url_secret_arns)
      }
    ]
  })
}

# =============================================================
# EventBridge スケジュール
# =============================================================

resource "aws_cloudwatch_event_rule" "tool_notify_schedule" {
  name                = "${local.function_name}-schedule"
  description         = "tool-notify スケジュール実行 (全環境)"
  schedule_expression = var.schedule_expression
}

resource "aws_cloudwatch_event_target" "tool_notify_target" {
  rule      = aws_cloudwatch_event_rule.tool_notify_schedule.name
  target_id = "ToolNotifyTarget"
  arn       = aws_lambda_function.tool_notify.arn
}

resource "aws_lambda_permission" "allow_eventbridge" {
  statement_id  = "AllowExecutionFromEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.tool_notify.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.tool_notify_schedule.arn
}

# =============================================================
# Outputs
# =============================================================

output "lambda_function_name" {
  value = aws_lambda_function.tool_notify.function_name
}

output "lambda_function_arn" {
  value = aws_lambda_function.tool_notify.arn
}

output "schedule_rule_name" {
  value = aws_cloudwatch_event_rule.tool_notify_schedule.name
}
