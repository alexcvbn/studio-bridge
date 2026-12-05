"""Studio 트리 동기화 검사: 실행 중인 서버에 실제 HTTP 요청을 보내 조각 합치기·재시도·거절·최신본 읽기를 확인한다.

임시 DB로 띄운 서버에 실행한다. (server 폴더에서)

    STUDIO_BRIDGE_DB=/tmp/sb-tree.db STUDIO_BRIDGE_PORT=8766 uv run python -m app.serve
    uv run python scripts/check_tree_sync.py http://127.0.0.1:8766

공유 모드 서버면 STUDIO_BRIDGE_TEAM_KEY에 같은 키를 넣는다. 키 값은 출력하지 않는다.
표준 라이브러리만 사용한다.
"""

import json
import os
import sys
import urllib.error
import urllib.request
import uuid

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8766").rstrip("/")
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


def part(sync_id: str, n: int, total: int, nodes: list, **extra) -> dict:
    # sources는 **extra로 준다: {"노드 번호": "원문"}
    return {"sync_id": sync_id, "part": n, "parts": total, "place_name": "검사 장소", "place_id": 0, "nodes": nodes, **extra}


# 조각 두 개로 나눈 트리. 번호는 두 조각을 이어 붙인 순서다.
first = [
    [-1, "Workspace", "Workspace"],
    [0, "보스방", "Folder"],
    [1, "Boss", "Model"],
    [-1, "ServerScriptService", "ServerScriptService"],
]
second = [
    [3, "BossAI", "Script", 42, "0a1b2c3d"],
    [3, "전투", "Folder"],
    [5, "Damage", "ModuleScript", 10, "ffffffff"],
]

sync_id = str(uuid.uuid4())
SOURCE = "-- 보스 AI\nlocal Damage = require(script.Parent.Damage)\n"
status, body = call("POST", f"{P}/sync", part(sync_id, 2, 2, second, sources={"4": SOURCE}))
check("둘째 조각만 먼저: 200 미완료", status == 200 and body.get("complete") is False and body.get("received_parts") == [2], (status, body))

status, before = call("GET", P)
check("미완료 동기화는 최신본으로 보이지 않음", status == 200 and (before["sync"] or {}).get("sync_id") != sync_id, (status, before.get("sync")))

status, body = call("POST", f"{P}/sync", part(sync_id, 2, 2, second))
check("같은 조각 재시도: 200 미완료 그대로", status == 200 and body.get("received_parts") == [2], (status, body))

status, body = call("POST", f"{P}/sync", part(sync_id, 1, 2, first))
meta = body.get("sync") or {}
check(
    "첫 조각 도착: 완료, 노드 7개·스크립트 2개",
    status == 200 and body.get("complete") is True and meta.get("node_count") == 7 and meta.get("script_count") == 2,
    (status, body),
)

status, body = call("POST", f"{P}/sync", part(sync_id, 1, 2, first))
check("끝난 동기화 재시도: 새로 저장하지 않음", status == 200 and body.get("deduplicated") is True, (status, body))

status, latest = call("GET", P)
check(
    "최신본 읽기: 보낸 순서 그대로",
    status == 200 and latest["sync"]["sync_id"] == sync_id and latest["nodes"] == first + second,
    (status, latest),
)
check("화면용 응답에 스크립트 원문이 없음", "sources" not in latest and SOURCE not in json.dumps(latest, ensure_ascii=False))
check("장소 이름·잘림 표시", latest["sync"]["place_name"] == "검사 장소" and latest["sync"]["truncated"] is False, latest["sync"])

status, listed = call("GET", f"{P}/syncs")
ids = [s["sync_id"] for s in listed.get("syncs", [])] if status == 200 else []
check("동기화 목록: 방금 것이 맨 앞, 본문 없음", ids[:1] == [sync_id] and "nodes" not in listed["syncs"][0], (status, listed))

# 다음 동기화가 최신본을 바꾼다.
next_id = str(uuid.uuid4())
status, body = call("POST", f"{P}/sync", part(next_id, 1, 1, first[:1], truncated=True))
status, latest = call("GET", P)
check(
    "다음 동기화가 최신본이 됨 (잘림 표시 포함)",
    latest["sync"]["sync_id"] == next_id and latest["sync"]["node_count"] == 1 and latest["sync"]["truncated"] is True,
    (status, latest.get("sync")),
)

# 거절
bad_id = str(uuid.uuid4())
status, body = call("POST", f"{P}/sync", part(bad_id, 1, 1, [[0, "자기 자신이 부모", "Folder"]]))
check("부모 번호가 자기 이상: 422 tree_invalid", status == 422 and code_of(body) == "tree_invalid", (status, body))
status, body = call("POST", f"{P}/sync", part(str(uuid.uuid4()), 1, 1, [[-1, "이름만"]]))
check("노드 모양 틀림: 422 tree_invalid", status == 422 and code_of(body) == "tree_invalid", (status, body))
status, body = call("POST", f"{P}/sync", part(str(uuid.uuid4()), 1, 1, first, sources={"1": "print(1)"}))
check("스크립트가 아닌 노드의 원문: 422 tree_invalid", status == 422 and code_of(body) == "tree_invalid", (status, body))
status, body = call("POST", f"{P}/sync", part(str(uuid.uuid4()), 1, 1, first, sources={"x": "print(1)"}))
check("원문 이름이 번호가 아님: 422 tree_invalid", status == 422 and code_of(body) == "tree_invalid", (status, body))
status, body = call("POST", f"{P}/sync", part(str(uuid.uuid4()), 3, 2, []))
check("part가 parts보다 큼: 422", status == 422, (status, body))
status, latest = call("GET", P)
check("거절된 요청은 최신본을 바꾸지 않음", latest["sync"]["sync_id"] == next_id, latest.get("sync"))

status, body = call("GET", "/api/projects/other-team/tree")
check("다른 프로젝트: 403 project_forbidden", status == 403 and code_of(body) == "project_forbidden", (status, body))

passed = sum(ok for ok, _ in results)
print(f"\n{passed}/{len(results)} 통과")
sys.exit(0 if passed == len(results) else 1)
