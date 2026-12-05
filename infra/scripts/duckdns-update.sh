#!/usr/bin/env bash
# Points a DuckDNS subdomain at this EC2 (the Elastic IP). Run once, and optionally from cron.
# Usage:  DUCKDNS_TOKEN=xxxx ./scripts/duckdns-update.sh <subdomain>      (without .duckdns.org)
set -euo pipefail
SUB="${1:?usage: DUCKDNS_TOKEN=... duckdns-update.sh <subdomain>}"
: "${DUCKDNS_TOKEN:?set DUCKDNS_TOKEN}"
RESULT=$(curl -fsS "https://www.duckdns.org/update?domains=${SUB}&token=${DUCKDNS_TOKEN}&ip=")
echo "DuckDNS answered: ${RESULT}"
[ "$RESULT" = "OK" ]
# Optional cron entry (every 5 min):
#   */5 * * * * DUCKDNS_TOKEN=xxxx /opt/integrador/infra/scripts/duckdns-update.sh mysub >/dev/null 2>&1
