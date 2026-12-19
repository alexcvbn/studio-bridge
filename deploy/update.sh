#!/usr/bin/env bash
# 가상 컴퓨터의 서버를 새 코드로 바꾼다. 저장소 안에서:  bash deploy/update.sh
# 저장된 내용(sync/data, server/uploads, server/studio_bridge.db)과 server/.env는 그대로 둔다.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/.local/bin:$PATH"
cd "$ROOT"
git pull --ff-only
(cd sync && npm ci --omit=dev)
(cd server && uv sync)
sudo systemctl restart studio-bridge-sync studio-bridge-server
sleep 4
systemctl is-active studio-bridge-sync studio-bridge-server
