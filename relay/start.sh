#!/usr/bin/env bash
# Starts Kashi's relay on a server with Docker:   bash start.sh tv.example.com
# The name must already lead to this server (an A record), and ports 80 and 443 must be free.
# Run it again to change the name or to start a newer version; the key stays.
set -euo pipefail
cd "$(dirname "$0")"
domain="${1:-}"
[[ "$domain" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || { echo "usage: bash start.sh tv.example.com" >&2; exit 1; }
key="$(sed -n 's/^RELAY_KEY=//p' .env 2>/dev/null || true)"
[ -n "$key" ] || key="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
(umask 077; printf 'DOMAIN=%s\nRELAY_KEY=%s\n' "$domain" "$key" > .env)
docker compose up -d --remove-orphans
echo
echo "نشانی رله:  https://$domain"
echo "کلید رله:   $key"
