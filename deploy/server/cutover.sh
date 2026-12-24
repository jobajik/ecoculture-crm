#!/bin/bash
# Вечер переезда, по шагам. Старый сайт к этому моменту остановлен (VERCEL_STAGE = "stop").
#   cutover.sh check   — ключи на месте и работают (ничего не пишет и не шлёт)
#   cutover.sh import  — перенос начисто в рабочую базу crm, сверка, запуск crm@live, проверка страниц
#   cutover.sh on      — база объявляется рабочей, включаются расписания и копии
#   cutover.sh front   — Caddy: www и new ведут на рабочий сайт
set -euo pipefail
case "${1:-}" in
check)
  [ -f /etc/crm/google.env ] && [ -f /etc/crm/keys.env ] || { echo "НЕТ КЛЮЧЕЙ"; exit 1; }
  umask 027
  { printf 'PORT=3000\nDATA_STORE=pg\nCRM_DATABASE_URL=postgresql:///crm?host=/var/run/postgresql\nNEXTAUTH_URL=https://www.crm-ecoculture.kz\n'; grep -hE '^[A-Z_0-9]+=' /etc/crm/google.env /etc/crm/keys.env; } > /etc/crm/live.env
  chgrp crm /etc/crm/live.env; chmod 640 /etc/crm/live.env
  sed -n 's/^\([A-Z_0-9]*\)=.*/\1/p' /etc/crm/live.env | sort | uniq -d | sed 's/^/ДВАЖДЫ: /'
  CRM_NAME=live; [ -e /srv/crm/live/current ] || /opt/crm/release.sh live
  grep -q 'www.crm-ecoculture.kz' /etc/hosts || echo '127.0.0.1 www.crm-ecoculture.kz crm-ecoculture.kz' >> /etc/hosts
  /opt/crm/run.sh scripts/server-keys-check.ts ;;
import)
  systemctl stop crm@live || true
  /opt/crm/run.sh scripts/db-import.ts | tee /srv/crm/import.log | tail -8
  grep -q '^ПЕРЕНОС СОШЁЛСЯ' /srv/crm/import.log || { echo "СТОП: перенос не сошёлся"; exit 1; }
  /opt/crm/release.sh live "${REF:-origin/main}" ;;
on)
  runuser -u crm -- psql -qd crm -v ON_ERROR_STOP=1 -c "with v as (update crm_tabs set version=version+1, next_row=next_row+1 where tab='Settings' returning version, next_row-1 as n) insert into crm_rows(tab,row_number,cells,ver) select 'Settings', n, array['PgLiveSince', to_char(now(),'YYYY-MM-DD HH24:MI')], version from v"
  install -m 644 /opt/crm/cron.crm /etc/cron.d/crm; systemctl reload-or-restart cron
  install -d -o crm -g crm /srv/crm/backups; runuser -u crm -- /opt/crm/backup.sh; ls -la /srv/crm/backups/hour | tail -1; echo "РАСПИСАНИЯ И КОПИИ ВКЛЮЧЕНЫ" ;;
front)
  cp /opt/crm/Caddyfile /etc/caddy/Caddyfile; caddy validate --config /etc/caddy/Caddyfile 2>&1 | tail -1; systemctl reload caddy; systemctl disable --now crm@test || true; echo "АДРЕСА ПЕРЕКЛЮЧЕНЫ, пробный сайт остановлен" ;;
*) echo "check | import | on | front"; exit 1 ;;
esac
