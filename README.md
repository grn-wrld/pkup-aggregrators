# Pickup Orders

Pickup ordering for restaurants and grocery stores in Indian cities.

- Out-of-stock handling: unavailable items come with ranked alternatives (same category, shared tags, similar price).
- Pickup ETA from the live kitchen/picking queue, recalculated when items change.
- Pay at pickup, or online through Razorpay (UPI, Google Pay, cards).
- Notifications by SMS, WhatsApp (Twilio) and email (SMTP, e.g. SES).
- Orders are accepted 06:00 to 22:00 IST per store. Infra shrinks overnight and DB maintenance runs 22:30 to 01:00 IST.

```
backend/   Node 22 + Express 5 + PostgreSQL API
frontend/  React + Vite (customer ordering, order tracking, staff dashboard at /staff)
infra/     Terraform for AWS ap-south-1
```

## Run locally

```bash
docker compose up -d                 # Postgres
cd backend && npm install && npm run seed && npm run dev
cd frontend && npm install && npm run dev   # http://localhost:5173
```

Seeded staff logins: `staff.mumbai@example.com` and `staff.blr@example.com`, password `changeme123`.
Without Twilio/SMTP keys, notifications print to the API log. Orders outside 06:00 to 22:00 IST are rejected.

## Deploy to AWS

1. Request an ACM certificate in `ap-south-1` for your API domain.
2. `cd infra && cp terraform.tfvars.example terraform.tfvars`, edit it, then `terraform init && terraform apply`.
3. Add provider keys to the Secrets Manager secret (`app_secret_arn` output): Razorpay, Twilio, SMTP.
4. Point the API domain at `alb_dns_name`. Set the Razorpay webhook to `https://<api>/api/payments/razorpay/webhook`.
5. Push to `main`; `.github/workflows/deploy.yml` builds, deploys to ECS and publishes the frontend.
   Required GitHub secrets: `AWS_DEPLOY_ROLE_ARN` (OIDC role), `ECR_REPOSITORY_URL`, `API_URL`, `WEB_BUCKET`, `CLOUDFRONT_DISTRIBUTION_ID`.

The first image must exist before the ECS service becomes healthy: run `terraform apply -target=aws_ecr_repository.api`, push an image, then apply the rest.

## Operating hours

| IST | What happens |
|---|---|
| 05:45 | ECS scales to 2 to 6 tasks |
| 06:00 to 22:00 | API accepts orders (`stores.open_time/close_time`, per store) |
| 22:15 | ECS scales to 1 task (`night_tasks`) |
| 22:30 to 23:30 Sun | RDS maintenance window |
| 00:00 to 01:00 | RDS backup window |

## Known limitations

- Customers are identified by the unguessable order link; there is no OTP login yet.
- Online-paid orders: if a substitute costs a different amount, the paid amount is not adjusted or refunded automatically.
- Status updates use 10-second polling, not WebSockets.
- No native mobile app yet; the web app is mobile-first and can be wrapped later. The API is ready for it.
- `DB_SSL=true` encrypts the DB connection but does not verify the RDS certificate.
