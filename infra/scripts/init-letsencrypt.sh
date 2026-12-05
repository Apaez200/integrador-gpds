#!/usr/bin/env bash
# Issues the first Let's Encrypt certificate for the reverse proxy and wires it to nginx.
# Usage:  ./scripts/init-letsencrypt.sh <domain> <email> [--staging]
# Renewal afterwards is automatic: the `certbot` container runs `certbot renew` every 12h
# and the proxy reloads every 6h.
set -euo pipefail

DOMAIN="${1:?usage: init-letsencrypt.sh <domain> <email> [--staging]}"
EMAIL="${2:?usage: init-letsencrypt.sh <domain> <email> [--staging]}"
STAGING_FLAG=""
[ "${3:-}" = "--staging" ] && STAGING_FLAG="--staging"

cd "$(dirname "$0")/.."
CONF=data/certbot/conf
WWW=data/certbot/www
LIVE="$CONF/live/site"
mkdir -p "$LIVE" "$WWW"

make_dummy() {
  rm -rf "$CONF/live/site" "$CONF/archive/site" "$CONF/renewal/site.conf"
  mkdir -p "$LIVE"
  openssl req -x509 -nodes -newkey rsa:2048 -days 1 -subj "/CN=localhost" \
    -keyout "$LIVE/privkey.pem" -out "$LIVE/fullchain.pem" 2>/dev/null
  touch "$LIVE/.dummy"
}

# nginx refuses to start without a certificate, so start with a throwaway one.
[ -f "$LIVE/fullchain.pem" ] || make_dummy

docker compose up -d mysql proxy certbot

if [ -f "$LIVE/.dummy" ]; then
  echo "[certbot] requesting certificate for $DOMAIN"
  rm -rf "$CONF/live/site" "$CONF/archive/site" "$CONF/renewal/site.conf"
  if ! docker compose run --rm --entrypoint certbot certbot certonly --webroot -w /var/www/certbot \
      --cert-name site -d "$DOMAIN" --email "$EMAIL" --agree-tos --no-eff-email --non-interactive $STAGING_FLAG; then
    echo "[certbot] FAILED, restoring temporary certificate"
    make_dummy
    docker compose exec proxy nginx -s reload || true
    exit 1
  fi
fi

docker compose exec proxy nginx -s reload
echo "[certbot] done: https://$DOMAIN/"
