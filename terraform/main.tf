# =============================================================
# tool-notify Lambda - Terraform
# 環境ごとのデプロイは tfvars で切り替え
# Usage:
#   terraform apply -var-file=envs/stg2.tfvars
#   terraform apply -var-file=envs/prod.tfvars
# =============================================================

terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }

  # リモートステートはS3などに変更してください
  # backend "s3" {
  #   bucket = "your-terraform-state-bucket"
  #   key    = "tool-notify/${var.env}/terraform.tfstate"
  #   region = "ap-northeast-1"
  # }
}

provider "aws" {
  region = var.aws_region
}

# =============================================================
# Variables
# =============================================================

variable "env" {
  description = "環境名 (stg2 or prod)"
  type        = string
}

variable "aws_region" {
  description = "AWSリージョン"
  type        = string
  default     = "ap-northeast-1"
}

variable "database_url_secret_arn" {
  description = "DATABASE_URL を格納した AWS Secrets Manager の ARN"
  type        = string
}

variable "notify_lambda_function_name" {
  description = "Teams通知用Lambda関数名"
  type        = string
  default     = "notify-to-teams-aws"
}

variable "schedule_expression" {
  description = "EventBridgeスケジュール式 (UTC)"
  type        = string
  default     = "cron(0 0 * * ? *)" # 毎日 09:00 JST
}

# =============================================================
# Lambda Function
# =============================================================

locals {
  function_name = "tool-notify-${var.env}"
}

resource "aws_lambda_function" "tool_notify" {
  filename         = "${path.module}/../deployment.zip"
  function_name    = local.function_name
  role             = aws_iam_role.tool_notify_role.arn
  handler          = "dist/index.handler"
  source_code_hash = filebase64sha256("${path.module}/../deployment.zip")
  runtime          = "nodejs18.x"
  timeout          = 300 # 5分

  environment {
    variables = {
      DATABASE_URL                = "" # Secrets Manager から取得する場合は空 → Lambda Extension 等で対応
      NOTIFY_LAMBDA_FUNCTION_NAME = var.notify_lambda_function_name
    }
  }

  tags = {
    Name        = local.function_name
    Environment = var.env
    Purpose     = "DB state notification to Teams"
  }
}

# DATABASE_URL は SecretsManager を参照する場合の設定
# Lambda の env 変数に直接入れたい場合は data.aws_secretsmanager_secret_version を使う
data "aws_secretsmanager_secret_version" "db_url" {
  secret_id = var.database_url_secret_arn
}

resource "aws_lambda_function_event_invoke_config" "tool_notify" {
  function_name = aws_lambda_function.tool_notify.function_name

  maximum_retry_attempts = 0 # スケジュール実行は1回限り
}

# DATABASE_URL を Lambda の環境変数に注入
# （Secrets Manager から値を取得してLambdaに設定する）
resource "null_resource" "update_env" {
  depends_on = [aws_lambda_function.tool_notify]

  triggers = {
    secret_version = data.aws_secretsmanager_secret_version.db_url.version_id
  }

  provisioner "local-exec" {
    command = <<-EOT
      aws lambda update-function-configuration \
        --function-name ${local.function_name} \
        --environment "Variables={DATABASE_URL=${jsondecode(data.aws_secretsmanager_secret_version.db_url.secret_string)["DATABASE_URL"]},NOTIFY_LAMBDA_FUNCTION_NAME=${var.notify_lambda_function_name}}" \
        --region ${var.aws_region}
    EOT
  }
}

# =============================================================
# IAM Role
# =============================================================

resource "aws_iam_role" "tool_notify_role" {
  name = "tool-notify-${var.env}-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Action = "sts:AssumeRole"
        Effect = "Allow"
        Principal = {
          Service = "lambda.amazonaws.com"
        }
      }
    ]
  })

  tags = {
    Environment = var.env
  }
}

resource "aws_iam_role_policy" "tool_notify_policy" {
  name = "tool-notify-${var.env}-policy"
  role = aws_iam_role.tool_notify_role.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "logs:CreateLogGroup",
          "logs:CreateLogStream",
          "logs:PutLogEvents"
        ]
        Resource = "arn:aws:logs:*:*:*"
      },
      {
        Effect = "Allow"
        Action = [
          "lambda:InvokeFunction"
        ]
        Resource = "arn:aws:lambda:*:*:function:${var.notify_lambda_function_name}"
      },
      {
        Effect = "Allow"
        Action = [
          "secretsmanager:GetSecretValue"
        ]
        Resource = var.database_url_secret_arn
      }
    ]
  })
}

# =============================================================
# EventBridge (CloudWatch Events) スケジュール
# =============================================================

resource "aws_cloudwatch_event_rule" "tool_notify_schedule" {
  name                = "tool-notify-${var.env}-schedule"
  description         = "tool-notify ${var.env} スケジュール実行"
  schedule_expression = var.schedule_expression

  tags = {
    Name        = "tool-notify-${var.env}-schedule"
    Environment = var.env
  }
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
