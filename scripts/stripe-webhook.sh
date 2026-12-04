#!/usr/bin/env bash
# Stripe webhooks for this project, always with THIS project's key from .env (never the CLI's logged-in account).
#
#   npm run stripe:webhook            # create (or show) the endpoint for the deployed site → secret saved to .env.production.local
#   npm run stripe:webhook -- <url>   # same, for another base URL (e.g. a preview deployment)
#   npm run stripe:listen             # local dev: forward events to http://localhost:8080 and put the dev secret in .env
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
KEY=$(grep '^STRIPE_SECRET_KEY=' .env | cut -d= -f2-)
[[ -n "$KEY" ]] || { echo "❌ STRIPE_SECRET_KEY missing in .env"; exit 1; }
EVENTS="payment_intent.succeeded,payment_intent.canceled,payment_intent.payment_failed,invoice.paid,customer.subscription.updated,customer.subscription.deleted"
MODE=${1:-endpoint}

set_env() { # file key value
  local file="$1" k="$2" v="$3"
  touch "$file"
  # Never glue onto a last line that has no trailing newline.
  [[ -s "$file" && -n "$(tail -c 1 "$file")" ]] && printf '\n' >> "$file"
  if grep -q "^$k=" "$file"; then sed -i '' "s|^$k=.*|$k=$v|" "$file"; else printf '%s=%s\n' "$k" "$v" >> "$file"; fi
}

if [[ "$MODE" == "listen" ]]; then
  SECRET=$(stripe listen --api-key "$KEY" --print-secret)
  set_env .env STRIPE_WEBHOOK_SECRET "$SECRET"
  echo "✅ Dev webhook secret saved to .env (restart npm run dev). Forwarding… (Ctrl+C to stop)"
  exec stripe listen --api-key "$KEY" --events "$EVENTS" --forward-to "http://localhost:8080/api/webhooks/stripe"
fi

BASE="${2:-$(grep '^VITE_PUBLIC_SITE_URL=' .env | cut -d= -f2- || true)}"
BASE="${BASE:-https://silviamercadofinanzas.com}"
URL="${BASE%/}/api/webhooks/stripe"
EXISTING=$(stripe get /v1/webhook_endpoints --api-key "$KEY" -d limit=100 | python3 -c "import sys,json;u=sys.argv[1];print(next((w['id'] for w in json.load(sys.stdin)['data'] if w['url']==u),''))" "$URL")
if [[ -n "$EXISTING" ]]; then
  echo "ℹ️  Endpoint already exists: $EXISTING → $URL (updating its events)."
  stripe post "/v1/webhook_endpoints/$EXISTING" --api-key "$KEY" $(printf -- '-d enabled_events[]=%s ' ${EVENTS//,/ }) >/dev/null
  echo "   Its signing secret was shown only when it was created (Stripe Dashboard → Webhooks → reveal)."
  exit 0
fi
ARGS=(-d "url=$URL" -d "description=Silvia Mercado · Finanzas Felices" -d "metadata[project]=silvia-mercado")
for e in ${EVENTS//,/ }; do ARGS+=(-d "enabled_events[]=$e"); done
OUT=$(stripe post /v1/webhook_endpoints --api-key "$KEY" "${ARGS[@]}")
ID=$(echo "$OUT" | python3 -c "import sys,json;print(json.load(sys.stdin)['id'])")
SECRET=$(echo "$OUT" | python3 -c "import sys,json;print(json.load(sys.stdin)['secret'])")
set_env .env.production.local STRIPE_WEBHOOK_SECRET "$SECRET"
LIVE=$(echo "$OUT" | python3 -c "import sys,json;print('live' if json.load(sys.stdin)['livemode'] else 'test')")
echo "✅ Created $ID ($LIVE mode) → $URL"
echo "   Events: $EVENTS"
echo "   Signing secret saved to .env.production.local (gitignored). Add it to Vercel → Production as STRIPE_WEBHOOK_SECRET."
