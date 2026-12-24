#!/bin/bash
# Ежедневная копия всех данных в Google (1:00). Не вышло — ещё две попытки через 20 минут. Журнал — journalctl -t crm-copy;
# если копии так и нет, об этом скажет утренняя сводка.
exec 9>/run/crm-daily-copy.lock; flock -n 9 || exit 0
for i in 1 2 3; do
  OUT=$(timeout 1500 /opt/crm/run.sh scripts/backup-daily.ts 2>&1); R=$?
  echo "$OUT" | tail -4 | cut -c1-300 | logger -t crm-copy
  [ $R = 0 ] && exit 0
  [ $i = 3 ] || sleep 1200
done
exit 1
