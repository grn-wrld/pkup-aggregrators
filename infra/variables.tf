variable "project" {
  type    = string
  default = "pickup"
}

variable "environment" {
  type    = string
  default = "prod"
}

variable "region" {
  type    = string
  default = "ap-south-1" # Mumbai: lowest latency for Indian metros
}

variable "api_certificate_arn" {
  type        = string
  description = "ACM certificate ARN (in the same region) for the API domain, used by the ALB HTTPS listener."
}

variable "web_url" {
  type        = string
  description = "Public URL of the web app, e.g. https://order.example.com. Used for CORS and links in messages."
}

variable "alarm_email" {
  type        = string
  description = "Email that receives alarm notifications."
}

variable "image_tag" {
  type    = string
  default = "latest"
}

variable "task_cpu" {
  type    = number
  default = 512
}

variable "task_memory" {
  type    = number
  default = 1024
}

# ---- availability schedule (all in IST) ----
variable "day_min_tasks" {
  type    = number
  default = 2
}

variable "day_max_tasks" {
  type    = number
  default = 6
}

variable "night_tasks" {
  type        = number
  default     = 1
  description = "Tasks kept during the closed window. Keep 1 so health checks pass and the app can show 'closed'. Set 0 only if you accept 503s overnight."
}

variable "scale_up_cron" {
  type    = string
  default = "cron(45 5 * * ? *)" # 05:45 IST, 15 min before opening
}

variable "scale_down_cron" {
  type    = string
  default = "cron(15 22 * * ? *)" # 22:15 IST, after the last orders are handled
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}

variable "db_multi_az" {
  type    = bool
  default = true
}

variable "single_nat_gateway" {
  type        = bool
  default     = true
  description = "One NAT gateway saves cost; set false for one per AZ."
}
