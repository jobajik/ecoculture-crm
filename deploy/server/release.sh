#!/bin/bash
# Выложить версию из GitHub: release.sh <live|test> [ветка или коммит]. Запускается от root на сервере.
# Новая версия собирается РЯДОМ с работающей; переключение — секунда. Не собралась или не ответила — остаётся прежняя.
set -euo pipefail
NAME="$1"; REF="${2:-origin/main}"; BASE="/srv/crm/$NAME"; REPO=https://github.com/jobajik/ecoculture-crm.git
[ -f "/etc/crm/$NAME.env" ] || { echo "нет настроек /etc/crm/$NAME.env"; exit 1; }
exec 9>"/run/crm-release-$NAME.lock"; flock -n 9 || { echo "выкладка уже идёт"; exit 1; }
install -d -o crm -g crm "$BASE" "$BASE/releases"
as() { runuser -u crm -- env HOME=/home/crm "$@"; }
[ -d /srv/crm/repo ] || as git clone -q --mirror "$REPO" /srv/crm/repo
as git -C /srv/crm/repo fetch -q --prune origin '+refs/heads/*:refs/remotes/origin/*'
SHA=$(as git -C /srv/crm/repo rev-parse --short=12 "$REF"); DIR="$BASE/releases/$SHA"
OLD=$(readlink -f "$BASE/current" 2>/dev/null || true)
if [ ! -f "$DIR/.built" ]; then
  rm -rf "$DIR"; install -d -o crm -g crm "$DIR"
  as git -C /srv/crm/repo archive "$SHA" | as tar -x -C "$DIR"
  cd "$DIR"
  as npm ci --no-audit --no-fund --loglevel=error > /dev/null
  as env NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=2300 VERCEL_GIT_COMMIT_SHA="$SHA" npx next build > "$BASE/build.log" 2>&1 || { tail -30 "$BASE/build.log"; exit 1; }
  as touch "$DIR/.built"
fi
ln -sfn "$DIR" "$BASE/current"
systemctl enable -q "crm@$NAME"; systemctl restart "crm@$NAME"
PORT=$(sed -n 's/^PORT=//p' "/etc/crm/$NAME.env")
for i in $(seq 1 30); do sleep 1; curl -fs -o /dev/null "http://127.0.0.1:$PORT/login" && { SEC=$(sed -n 's/^CRON_SECRET=//p' "/etc/crm/$NAME.env" | tr -d "\"'"); [ -n "$SEC" ] && printf 'header = "Authorization: Bearer %s"\n' "$SEC" | curl -s -m 120 -K - "http://127.0.0.1:$PORT/api/warm" && echo; echo "версия $SHA работает ($NAME)"; ls -1dt "$BASE"/releases/* | tail -n +4 | xargs -r rm -rf; exit 0; }; done
echo "новая версия не ответила — возвращаю прежнюю"; journalctl -u "crm@$NAME" -n 15 --no-pager
[ -n "$OLD" ] && { ln -sfn "$OLD" "$BASE/current"; systemctl restart "crm@$NAME"; }
exit 1
