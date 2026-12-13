output "alb_dns_name" {
  value       = aws_lb.api.dns_name
  description = "Point your API domain (CNAME/alias) here."
}

output "ecr_repository_url" {
  value = aws_ecr_repository.api.repository_url
}

output "web_bucket" {
  value = aws_s3_bucket.web.bucket
}

output "cloudfront_domain" {
  value = aws_cloudfront_distribution.web.domain_name
}

output "cloudfront_distribution_id" {
  value = aws_cloudfront_distribution.web.id
}

output "app_secret_arn" {
  value       = aws_secretsmanager_secret.app.arn
  description = "Add Razorpay, Twilio and SMTP values to this secret."
}

output "ecs_cluster" {
  value = aws_ecs_cluster.main.name
}
