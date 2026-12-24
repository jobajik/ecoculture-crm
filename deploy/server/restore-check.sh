#!/bin/bash
# Восстановить базу из копии в Google в ОТДЕЛЬНУЮ базу crm_restore и сравнить с рабочей: restore-check.sh [какая с конца, 1 — последняя].
# Рабочую базу не трогает, проверочную за собой убирает (--keep — оставить). Так же поднимают данные, если сервер потерян:
# в настройках нового сервера вместо номеров таблиц — номера двух файлов копии, затем scripts/db-import.ts.
set -euo pipefail
N="${1:-1}"; Q() { runuser -u crm -- psql -d "$1" -At -F' ' -c "$2"; }
S=$(Q crm "select cells[2] from crm_rows where tab='Settings' and cells[1]='BackupDaily'")
id() { node -e 'const f=JSON.parse(process.argv[1])[process.argv[2]].sort((a,b)=>b.at.localeCompare(a.at))[process.argv[3]-1];process.stdout.write(f?f.id:"")' "$S" "$1" "$N"; }
M=$(id main); P=$(id payroll); [ -n "$M" ] && [ -n "$P" ] || { echo "копии нет"; exit 1; }
clean() { rm -f /etc/crm/restore.env /srv/crm/restore/current; [ "${2:-}" = "--keep" ] || (cd / && runuser -u postgres -- dropdb --if-exists crm_restore); }
clean; trap 'clean x '"${2:-}" EXIT; cd /
runuser -u postgres -- createdb -O crm crm_restore
umask 027
sed -E "s#^CRM_DATABASE_URL=.*#CRM_DATABASE_URL=postgresql:///crm_restore?host=/var/run/postgresql#; s#^GOOGLE_SHEETS_SPREADSHEET_ID=.*#GOOGLE_SHEETS_SPREADSHEET_ID=$M#; s#^PAYROLL_SPREADSHEET_ID=.*#PAYROLL_SPREADSHEET_ID=$P#" /etc/crm/live.env > /etc/crm/restore.env
chgrp crm /etc/crm/restore.env; install -d -o crm -g crm /srv/crm/restore; ln -sfn "$(readlink -f /srv/crm/live/current)" /srv/crm/restore/current
CRM_NAME=restore /opt/crm/run.sh scripts/db-import.ts 2>&1 | grep -vE 'сошлось$' | tail -15 | cut -c1-200
H="select tab, count(*), md5(string_agg(rtrim(array_to_string(cells,'|',''),'|'), chr(10) order by row_number)) from crm_rows group by tab order by tab"
join -a1 -a2 <(Q crm "$H" | LC_ALL=C sort) <(Q crm_restore "$H" | LC_ALL=C sort) | awk '{n++; if ($3==$5) same++; else print "  отличается:",$1,"строк в базе",$2,"в копии",$4} END {print "вкладок",n+0,"дословно совпало",same+0}'
