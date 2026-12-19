#!/usr/bin/env bash
# Studio Bridge 서버를 리눅스 가상 컴퓨터(Ubuntu·Debian)에 처음 올린다. 저장소를 받은 뒤 그 안에서:
#
#     bash deploy/setup.sh
#
# 하는 일
#   1. Node·uv와 필요한 것을 깐다. 메모리가 작은 컴퓨터를 위해 스왑 1GB를 만든다.
#   2. server/.env가 없으면 만든다. 팀 키는 긴 값을 새로 만들고, AI 키는 물어본다(입력해도 화면에 보이지 않는다).
#   3. 서버(8000번)와 동기화(1234번)를 컴퓨터가 켜질 때 같이 켜지도록 등록하고 지금 켠다.
#
# 웹 화면(5173번)은 켜지 않는다. 사람들은 데스크톱 앱으로 접속한다.
# 여러 번 돌려도 된다. 이미 있는 server/.env와 저장된 내용은 건드리지 않는다.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
USER_NAME="$(id -un)"
say() { printf '\n▶ %s\n' "$1"; }

[ "$(uname -s)" = "Linux" ] || { echo "리눅스에서만 돌립니다."; exit 1; }
[ "$USER_NAME" != "root" ] || { echo "root가 아닌 보통 계정으로 돌리세요. (필요할 때 sudo를 씁니다)"; exit 1; }
command -v systemctl >/dev/null || { echo "systemd가 있는 리눅스가 필요합니다."; exit 1; }

say "필요한 것을 깝니다"
sudo apt-get update -y
sudo apt-get install -y curl ca-certificates git build-essential

if [ ! -f /swapfile ] && [ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -lt 2000000 ]; then
  say "스왑 1GB를 만듭니다 (메모리가 작아 설치가 멈추는 것을 막습니다)"
  sudo fallocate -l 1G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  say "Node 22를 깝니다"
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

export PATH="$HOME/.local/bin:$PATH"
if ! command -v uv >/dev/null; then
  say "uv를 깝니다"
  curl -LsSf https://astral.sh/uv/install.sh | sh
fi
UV="$(command -v uv)"
NODE="$(command -v node)"

say "서버가 쓰는 것을 받습니다"
(cd "$ROOT/sync" && npm ci --omit=dev)
(cd "$ROOT/server" && "$UV" sync)

ENV_FILE="$ROOT/server/.env"
NEW_KEY=""
if [ ! -f "$ENV_FILE" ]; then
  say "server/.env를 만듭니다"
  NEW_KEY="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 28)"
  printf 'AI 키(ANTHROPIC_API_KEY)를 붙여 넣고 Enter. 나중에 넣으려면 그냥 Enter: '
  read -rs AI_KEY || true
  echo
  umask 077
  {
    echo "STUDIO_BRIDGE_TEAM_KEY=$NEW_KEY"
    # 여러 팀: 16자 이상의 키마다 따로 방. 팀장이 앱의 "새 팀 만들기"로 키를 만든다.
    echo "STUDIO_BRIDGE_OPEN_TEAMS=1"
    [ -n "${AI_KEY:-}" ] && echo "ANTHROPIC_API_KEY=$AI_KEY"
  } > "$ENV_FILE"
  unset AI_KEY
fi
chmod 600 "$ENV_FILE"
grep -q '^STUDIO_BRIDGE_TEAM_KEY=.\{8,\}' "$ENV_FILE" || { echo "server/.env에 8자 이상의 STUDIO_BRIDGE_TEAM_KEY가 있어야 합니다. (없으면 이 컴퓨터 밖에서 접속할 수 없습니다)"; exit 1; }

say "켜질 때 같이 켜지도록 등록합니다"
for name in sync server; do
  sed -e "s|@ROOT@|$ROOT|g" -e "s|@USER@|$USER_NAME|g" -e "s|@NODE@|$NODE|g" -e "s|@UV@|$UV|g" \
    "$ROOT/deploy/studio-bridge-$name.service" | sudo tee "/etc/systemd/system/studio-bridge-$name.service" >/dev/null
done
sudo systemctl daemon-reload
sudo systemctl enable studio-bridge-sync studio-bridge-server >/dev/null
sudo systemctl restart studio-bridge-sync studio-bridge-server

sleep 4
OK=1
for name in sync server; do
  if systemctl is-active --quiet "studio-bridge-$name"; then echo "✔ $name 켜짐"; else echo "✘ $name 켜지지 않음 → sudo journalctl -u studio-bridge-$name -n 40"; OK=0; fi
done
[ "$OK" = 1 ] || exit 1

IP="$(curl -fs -m 3 -H 'Metadata-Flavor: Google' http://metadata.google.internal/computeMetadata/v1/instance/network-interfaces/0/access-configs/0/external-ip 2>/dev/null || true)"
echo
echo "다 됐습니다."
echo "  앱의 설정 → 서버 주소: ${IP:-<이 컴퓨터의 외부 IP>}"
if [ -n "$NEW_KEY" ]; then
  echo "  팀 키: $NEW_KEY"
  echo "  (팀 키는 지금 한 번만 보여 줍니다. 다시 보려면: grep TEAM_KEY server/.env)"
else
  echo "  팀 키: 전에 정한 값 그대로 (보려면: grep TEAM_KEY server/.env)"
fi
echo "  방화벽에서 8000번과 1234번(TCP)이 열려 있어야 합니다. deploy/README.md 참고."
