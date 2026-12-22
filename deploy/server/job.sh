#!/bin/bash
# Расписание сайта: job.sh /api/digest — то же обращение, что раньше делал Vercel. Итог — в журнал (journalctl -t crm-job).
set -uo pipefail
S=$(sed -n 's/^CRON_SECRET=//p' /etc/crm/live.env | tr -d "\"'"); P=$(sed -n 's/^PORT=//p' /etc/crm/live.env)
OUT=$(printf 'header = "Authorization: Bearer %s"\n' "$S" | curl -sS -K - -A "vercel-cron (own server)" -m 280 -w ' [%{http_code} %{time_total}s]' "http://127.0.0.1:$P$1" 2>&1)
logger -t crm-job "$1 ${OUT:0:600}"
