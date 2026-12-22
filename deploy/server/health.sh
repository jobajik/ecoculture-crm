#!/bin/bash
# Жив ли сайт: три неудачи подряд (6 минут) — перезапуск. systemd поднимает упавший процесс сам; здесь — зависший.
F=/run/crm-health; P=$(sed -n 's/^PORT=//p' /etc/crm/live.env)
if curl -fs -m 20 -o /dev/null "http://127.0.0.1:$P/api/version"; then echo 0 > $F; else
  N=$(( $(cat $F 2>/dev/null || echo 0) + 1 )); echo $N > $F; logger -t crm-health "не ответил, раз $N"
  [ $N -ge 3 ] && { logger -t crm-health "перезапускаю"; systemctl restart crm@live; echo 0 > $F; }
fi
D=$(df --output=pcent / | tail -1 | tr -dc 0-9); [ "$D" -ge 85 ] && logger -t crm-health "диск занят на $D %"
exit 0
