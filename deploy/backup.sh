#!/usr/bin/env bash
# 저장된 내용을 파일 하나로 묶는다. 저장소 안에서:  bash deploy/backup.sh
# 캔버스·채팅·명세(sync/data), 사진(server/uploads), 서버 기록(server/studio_bridge.db). 키가 든 server/.env는 넣지 않는다.
# 동기화 서버를 잠깐(몇 초) 끄고 묶는다. 켜진 채 복사하면 저장 파일이 깨질 수 있다.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$HOME/studio-bridge-backup-$(date +%Y%m%d-%H%M%S).tar.gz"
cd "$ROOT"
PARTS=()
for p in sync/data server/uploads server/studio_bridge.db; do [ -e "$p" ] && PARTS+=("$p"); done
[ "${#PARTS[@]}" -gt 0 ] || { echo "묶을 내용이 없습니다."; exit 1; }
sudo systemctl stop studio-bridge-sync studio-bridge-server
trap 'sudo systemctl start studio-bridge-sync studio-bridge-server' EXIT
tar -czf "$OUT" "${PARTS[@]}"
echo "묶었습니다: $OUT"
