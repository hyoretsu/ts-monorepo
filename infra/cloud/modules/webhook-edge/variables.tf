variable "name_prefix" {
  type        = string
  description = "Resource name prefix, e.g. ts-monorepo-staging."
}

variable "lambda_bundle" {
  type        = string
  description = "Path to backend/out/lambda/webhooks/index.mjs (produced by `bun run export`)."
}

variable "secret_env" {
  type        = map(string)
  sensitive   = true
  default     = {}
  description = "Secret environment variables of the function (e.g. WEBHOOK_SECRET, read by the `verify` of the sources in `backend/src/lambda/webhooks.ts`). They end up in the state: keep it in an encrypted bucket."
}

variable "alarm_topic_arns" {
  type        = list(string)
  default     = []
  description = "SNS topics notified by the alarms. Empty: the alarms change state but notify nobody."
}

variable "visibility_timeout_seconds" {
  type    = number
  default = 120
}

variable "max_receive_count" {
  type    = number
  default = 5
}

variable "max_message_age_seconds" {
  type    = number
  default = 900
}
