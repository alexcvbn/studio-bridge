"""스크립트 원문 보기 검사: 실행 중인 서버에 트리를 보내고, 원문 주소가 맞게 답하는지 확인한다.

임시 DB로 띄운 서버에 실행한다. (server 폴더에서)

    STUDIO_BRIDGE_DB=/tmp/sb-source.db STUDIO_BRIDGE_PORT=8767 uv run python -m app.serve
    uv run python scripts/check_tree_source.py http://127.0.0.1:8767

공유 모드 서버면 STUDIO_BRIDGE_TEAM_KEY에 같은 키를 넣는다. 키 값은 출력하지 않는다.
표준 라이브러리만 사용한다.
"""

import json
import os
import sys
import urllib.error
import urllib.request
import uuid

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8767").rstrip("/")
KEY = os.environ.get("STUDIO_BRIDGE_TEAM_KEY", "").strip()
P = "/api/projects/studio-bridge/tree"

results: list[tuple[bool, str]] = []


def call(method: str, path: str, body: dict | None = None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    if KEY:
        req.add_header("X-StudioBridge-Key", KEY)
    try:
        with urllib.request.urlopen(req, timeout=10) as res:
            return res.status, json.loads(res.read() or b"null")
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read() or b"null")


def code_of(body) -> str | None:
    detail = body.get("detail") if isinstance(body, dict) else None
    return detail.get("code") if isinstance(detail, dict) else None


def check(name: str, ok: bool, detail: object = "") -> None:
    results.append((ok, name))
    print(f"[{'통과' if ok else '실패'}] {name}" + (f"  -> {detail}" if not ok else ""))


def send(nodes: list, sources: dict) -> str:
    sync_id = uuid.uuid4().hex
    body = {"sync_id": sync_id, "part": 1, "parts": 1, "place_name": "원문 검사", "place_id": 0,
            "nodes": nodes, "sources": sources}
    status, res = call("POST", f"{P}/sync", body)
    check("트리 보내기", status == 200 and res.get("complete") is True, (status, res))
    return sync_id


# 0 폴더, 1 원문 있는 스크립트, 2 원문 없는 스크립트(너무 커서 안 보냈다고 치자)
nodes = [
    [-1, "ServerScriptService", "ServerScriptService"],
    [0, "BossFight", "Script", 3, "a1"],
    [0, "Huge", "ModuleScript", 9000, "b2"],
]
source = 'local boss = workspace.Boss\n-- 보스 체력\nboss.Humanoid.Health = 500\n'
first = send(nodes, {"1": source})

status, res = call("GET", f"{P}/source/1?sync_id={first}")
check("원문 읽기", status == 200 and res.get("source") == source and res.get("name") == "BossFight", (status, res))

status, res = call("GET", f"{P}/source/2?sync_id={first}")
check("원문이 없는 스크립트는 source가 null", status == 200 and res.get("source") is None, (status, res))

status, res = call("GET", f"{P}/source/0?sync_id={first}")
check("스크립트가 아닌 노드는 404 not_script", status == 404 and code_of(res) == "not_script", (status, res))

status, res = call("GET", f"{P}/source/99?sync_id={first}")
check("없는 번호는 404 not_script", status == 404 and code_of(res) == "not_script", (status, res))

status, res = call("GET", f"{P}/source/1")
check("sync_id 없이 부르면 422", status == 422, (status, res))

# 새 동기화가 오면 옛 sync_id로는 못 읽는다(원문은 최신 동기화에만 남는다).
second = send(nodes, {"1": source.replace("500", "800")})
status, res = call("GET", f"{P}/source/1?sync_id={first}")
check("옛 sync_id는 409 tree_stale", status == 409 and code_of(res) == "tree_stale", (status, res))

status, res = call("GET", f"{P}/source/1?sync_id={second}")
check("새 sync_id로는 새 원문", status == 200 and "800" in (res.get("source") or ""), (status, res))

failed = [name for ok, name in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} 통과")
sys.exit(1 if failed else 0)
