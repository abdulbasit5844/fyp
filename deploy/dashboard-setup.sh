#!/usr/bin/env bash
# Sets up the admin dashboard on this Pi (for testing; it later moves to a
# server such as AWS EC2) and connects this unit's backend to it. Safe to run
# again. Run as the normal user on the Pi:  bash ~/dms/deploy/dashboard-setup.sh
#
# - dashboard/server/.env with its own JWT secret and database (dms_admin)
# - the dms-dashboard user service on port 4000
# - this unit registered on the dashboard, its sync key in backend/.env
# - a first admin account, whose password is printed once
set -euo pipefail
APP=~/dms
DASH=$APP/dashboard/server
UNIT_ID="${UNIT_ID:-$(hostname)}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@dms.local}"
cd "$DASH"

if [[ ! -d node_modules/express ]]; then
  echo "==> dashboard dependencies"
  npm ci --omit=dev --no-fund --no-audit --loglevel=error
fi

if [[ ! -f .env ]]; then
  secret=$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")
  sed -e "s/^JWT_SECRET=.*/JWT_SECRET=$secret/" .env.example > .env
  chmod 600 .env
  echo "==> created dashboard/server/.env"
fi

echo "==> dashboard service"
mkdir -p ~/.config/systemd/user
cp "$APP/deploy/systemd/dms-dashboard.service" ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable dms-dashboard >/dev/null
systemctl --user restart dms-dashboard
for _ in $(seq 1 40); do curl -fs http://127.0.0.1:4000/api/health >/dev/null && break; sleep 1; done
curl -fs http://127.0.0.1:4000/api/health >/dev/null || { echo "dashboard did not start:"; journalctl _SYSTEMD_USER_UNIT=dms-dashboard.service -n 30 --no-pager; exit 1; }

if ! grep -q '^DASHBOARD_SYNC_KEY=.' "$APP/backend/.env"; then
  echo "==> registering this unit ($UNIT_ID) with the dashboard"
  out=$(node scripts/create-unit.js "$UNIT_ID" "$UNIT_ID" 2>&1 || node scripts/create-unit.js "$UNIT_ID" --rotate)
  key=$(printf '%s\n' "$out" | sed -n 's/^DASHBOARD_SYNC_KEY=//p')
  [[ -n "$key" ]] || { echo "$out"; exit 1; }
  sed -i '/^#* *DASHBOARD_URL=/d; /^#* *DASHBOARD_SYNC_KEY=/d' "$APP/backend/.env"
  printf 'DASHBOARD_URL=http://127.0.0.1:4000\nDASHBOARD_SYNC_KEY=%s\n' "$key" >> "$APP/backend/.env"
  systemctl --user restart dms-backend
  echo "   backend/.env updated, backend restarted"
fi

if [[ "$(node -e "require('dotenv').config();const m=require('mongoose');m.connect(process.env.MONGODB_URI).then(async()=>{console.log(await m.connection.db.collection('admins').countDocuments());process.exit(0)})")" == "0" ]]; then
  echo "==> first admin"
  node scripts/create-admin.js "$ADMIN_EMAIL" "Administrator"
  echo "   Sign in with these, then change the password under My account."
fi

ip=$(hostname -I | awk '{print $1}')
echo "==> dashboard ready: http://$ip:4000  (or http://$(hostname).local:4000)"
