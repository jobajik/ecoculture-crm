#!/bin/bash
# Скрипт CRM на сервере, с настройками рабочего сайта: run.sh scripts/diag-orders-by-code.ts FMEZT …
# После переезда скрипты с компьютера владельца смотрели бы в брошенную таблицу — поэтому только отсюда.
set -euo pipefail
NAME="${CRM_NAME:-live}"; cd "/srv/crm/$NAME/current"
exec runuser -u crm -- env HOME=/home/crm bash -c 'while IFS= read -r l; do case "$l" in [A-Z]*=*) v="${l#*=}"; v="${v%\"}"; v="${v#\"}"; export "${l%%=*}=$v";; esac; done < "$1"; shift; export TZ=Asia/Almaty NODE_OPTIONS=--max-old-space-size=1500; exec npx tsx "$@"' x "/etc/crm/$NAME.env" "$@"
