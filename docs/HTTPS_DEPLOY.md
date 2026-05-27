# Huong Dan HTTPS Cho nghiadev.click

Tai lieu nay ghi lai cau hinh HTTPS production cho he thong Docker tai `/home/iot`.

## Trang Thai Hien Tai

- Domain chinh: `https://nghiadev.click`
- Domain phu: `https://www.nghiadev.click` redirect 301 ve domain chinh
- HTTP: `http://nghiadev.click` redirect 301 ve HTTPS, tru `/health` va `/.well-known/acme-challenge/`
- Certificate: Let's Encrypt cho `nghiadev.click` va `www.nghiadev.click`
- Certificate path trong nginx container:
  - `/etc/letsencrypt/live/nghiadev.click/fullchain.pem`
  - `/etc/letsencrypt/live/nghiadev.click/privkey.pem`

## Kiem Tra Sau Deploy

```bash
curl -I http://nghiadev.click
curl -I https://nghiadev.click
curl -I https://www.nghiadev.click
curl http://nghiadev.click/health
```

Ket qua mong doi:

- `http://nghiadev.click` tra `301` den `https://nghiadev.click/`
- `https://nghiadev.click` tra `200`
- `https://www.nghiadev.click` tra `301` den `https://nghiadev.click/`
- `/health` qua HTTP tra `OK`

Kiem tra certificate:

```bash
openssl s_client -connect nghiadev.click:443 -servername nghiadev.click </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates
```

## Cap Moi Certificate

Chi can chay lai khi mat certificate hoac dung server moi.

```bash
mkdir -p nginx/www/.well-known/acme-challenge nginx/letsencrypt
docker compose up -d nginx
docker compose --profile certbot run --rm certbot certonly \
  --webroot --webroot-path /var/www/certbot \
  -d nghiadev.click -d www.nghiadev.click \
  --agree-tos --register-unsafely-without-email --non-interactive
docker exec cuaLot-nginx nginx -s reload
```

## Gia Han

Chay thu:

```bash
docker compose --profile certbot run --rm certbot renew --dry-run
```

Gia han that va reload nginx:

```bash
scripts/renew_https.sh
```

Cron tren host da duoc cai tai `/etc/cron.d/cualot-https-renew`:

```cron
17 3 * * * root cd /home/iot && /home/iot/scripts/renew_https.sh >> /home/iot/nginx/letsencrypt/renew.log 2>&1
```

## OAuth Va CORS

Google Cloud Console can co Authorized redirect URI:

```text
https://nghiadev.click/auth/callback
```

Bien moi truong dang dung:

- `GOOGLE_REDIRECT_URI=https://nghiadev.click/auth/callback`
- `CORS_ORIGINS` can bao gom `https://nghiadev.click` va `https://www.nghiadev.click`
