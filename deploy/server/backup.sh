#!/bin/bash
# Копия рабочей базы: каждый час, хранится 48 последних часовых и 30 дневных (первая за день). Файл проверяется чтением.
# Вторая копия — в другом месте: ночная копия в Google-таблицу (/api/backup), как и раньше.
set -euo pipefail
D=/srv/crm/backups; mkdir -p "$D/hour" "$D/day"
F="$D/hour/crm-$(date +%Y%m%d-%H%M).dump"
pg_dump -Fc -d crm -f "$F.part"; pg_restore -l "$F.part" > /dev/null; mv "$F.part" "$F"
DAY="$D/day/crm-$(date +%Y%m%d).dump"; [ -f "$DAY" ] || cp "$F" "$DAY"
ls -1t "$D"/hour/*.dump | tail -n +49 | xargs -r rm -f; ls -1t "$D"/day/*.dump | tail -n +31 | xargs -r rm -f
# История правок старше 180 дней не нужна.
psql -qd crm -c "delete from crm_history where at < now() - interval '180 days'"
# Служебные вкладки (память бота, статусы рассылок, отметки помощника) правятся на каждое сообщение — им хватает двух недель.
psql -qd crm -c "delete from crm_history where at < now() - interval '14 days' and (tab in ('BotChats','BroadcastRecipients','Broadcasts','WaStatuses','WaFiles','WaLines','ClientHabits') or (tab = 'Settings' and old_cells[1] ~ '^(Assistant|Staff)'))"
