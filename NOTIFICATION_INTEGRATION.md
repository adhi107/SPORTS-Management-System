# Notification integration

Set `EMAIL_PROVIDER=smtp` and provide `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, and optional `SMTP_USER` and `SMTP_PASSWORD` for email verification. The SMTP client upgrades the connection with STARTTLS. Use `EMAIL_PROVIDER=mock` in development to see verification codes in the browser. Verification codes expire after 10 minutes and have an attempt cap.

Booking transactions record public availability change events in the outbox. Celery publishes a minimal signal via Redis, and the WebSocket exposes it only for a published venue. The web client also periodically checks availability independently. Booking lifecycle email, SMS, WhatsApp and FCM delivery remain pending.
