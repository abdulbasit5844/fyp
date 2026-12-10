#!/usr/bin/env bash
# Seeds the Pi's database from this Mac, through an ssh tunnel: nothing on the
# Pi changes except the data. Needs key login to the Pi (see docs/SETUP.md).
#   npm run seed:pi                          120 users on raspberrypi.local
#   npm run seed:pi -- 10.204.129.249        another address
#   npm run seed:pi -- raspberrypi.local --clear
set -euo pipefail
HOST=${1:-raspberrypi.local}
shift || true
PI=raspberrypi@$HOST
PORT=27018
cd "$(dirname "$0")/../backend"

ssh -o BatchMode=yes -o ConnectTimeout=8 "$PI" true \
  || { echo "Cannot log in to $PI with your key. See docs/SETUP.md, step 2."; exit 1; }
ssh -o BatchMode=yes -o ExitOnForwardFailure=yes -f -N -L $PORT:127.0.0.1:27017 "$PI"
trap 'pkill -f "ssh .*-L $PORT:127.0.0.1:27017" || true' EXIT
sleep 1
MONGODB_URI=mongodb://127.0.0.1:$PORT/dms node scripts/seed.js "$@"
echo "The dashboard receives the change at the unit's next sync (within 30 s)."
