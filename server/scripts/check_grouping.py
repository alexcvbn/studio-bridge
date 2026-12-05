"""AI 묶기 제안 검사.

1) 모델에 보낼 본문 만들기와 모델 답 걸러 내기는 서버 없이 바로 확인한다.
2) 주소를 주면 실행 중인 서버에 요청을 보내 키가 없을 때의 안내와 거절을 확인한다.
   ANTHROPIC_API_KEY 없이, 임시 DB로 띄운 서버에 실행한다. (server 폴더에서)

    STUDIO_BRIDGE_DB=/tmp/sb.db STUDIO_BRIDGE_PORT=8766 uv run python -m app.serve
    uv run python scripts/check_grouping.py http://127.0.0.1:8766

실제 AI 호출은 하지 않는다(과금 없음). 실제 호출은 키를 넣은 서버에서 화면의 'AI로 정리'로 확인한다.
"""

import json
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.grouping import ExistingGroup, build_prompt, clean_groups  # noqa: E402

results: list[tuple[bool, str]] = []


def check(name: str, ok: bool, detail: object = "") -> None:
    results.append((ok, name))
    print(f"[{'통과' if ok else '실패'}] {name}" + (f"  -> {detail}" if not ok else ""))


nodes = [
    [-1, "Workspace", "Workspace"],            # 0
    [0, "보스방", "Model"],                     # 1
    *[[1, "Part", "Part"] for _ in range(30)],  # 2..31
    [-1, "ServerScriptService", "ServerScriptService"],  # 32
    [32, "전투", "Folder"],                     # 33
    [33, "Main", "Script", 3, "aaaa"],          # 34
    [32, "Shop", "Script", 2, "bbbb"],          # 35
]
sources = {34: "-- 보스 패턴\nlocal Boss = workspace.보스방\n" + "x = 1\n" * 5000, 35: "-- 상점\n"}
existing = [ExistingGroup(name="상점", summary="아이템을 사는 곳", node_ids=[35])]
prompt, read = build_prompt(nodes, sources, existing)

check("트리에 번호·이름·클래스가 들어감", "#33 전투 [Folder]" in prompt and "#34 Main [Script, 3줄]" in prompt, prompt[:400])
check("같은 말단 30개는 한 줄로 줄임", "(Part ×30)" in prompt and prompt.count("Part [Part]") == 0)
check("이미 묶인 노드에 묶음 이름 표시", "#35 Shop [Script, 2줄]  ← 묶음: 상점" in prompt)
check("스크립트 앞부분과 경로가 들어감", "### #34 ServerScriptService/전투/Main" in prompt and "보스 패턴" in prompt)
check("긴 스크립트는 앞부분만 읽힘", prompt.count("x = 1") < 1000 and "(뒤는 생략)" in prompt, prompt.count("x = 1"))
check("읽힌 스크립트 수", read == 2, read)

raw = {"groups": [
    {"name": "보스 전투", "summary": "보스와 싸운다", "node_ids": [1, 33, 34, 999, 35]},
    {"name": "중복", "summary": "", "node_ids": [33]},
    {"name": "", "summary": "이름 없음", "node_ids": [0]},
]}
cleaned = clean_groups(raw, nodes, existing)
check(
    "모델 답 걸러 내기: 없는 번호·이미 묶인 노드·부모 아래 자식·중복 묶음·이름 없는 묶음 제거",
    cleaned == [{"name": "보스 전투", "summary": "보스와 싸운다", "node_ids": [1, 33]}],
    cleaned,
)
check("모양이 틀린 답은 빈 목록", clean_groups("엉뚱한 답", nodes, existing) == [])

if len(sys.argv) > 1:
    BASE = sys.argv[1].rstrip("/")
    P = "/api/projects/studio-bridge/tree"

    def call(method: str, path: str, body: dict | None = None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(BASE + path, data=data, method=method, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=20) as res:
                return res.status, json.loads(res.read() or b"null")
        except urllib.error.HTTPError as err:
            return err.code, json.loads(err.read() or b"null")

    def code_of(body) -> str | None:
        detail = body.get("detail") if isinstance(body, dict) else None
        return detail.get("code") if isinstance(detail, dict) else None

    sync_id = str(uuid.uuid4())
    call("POST", f"{P}/sync", {"sync_id": sync_id, "part": 1, "parts": 1, "place_name": "검사", "nodes": nodes[:2]})
    status, body = call("GET", f"{P}/groups/status")
    check("키 없는 서버: status configured false", status == 200 and body == {"configured": False}, (status, body))
    status, body = call("POST", f"{P}/groups/suggest", {"sync_id": str(uuid.uuid4())})
    check("화면이 보는 동기화가 최신이 아님: 409 tree_changed", status == 409 and code_of(body) == "tree_changed", (status, body))
    status, body = call("POST", f"{P}/groups/estimate", {"sync_id": sync_id})
    check("키 없이 어림: 503 ai_not_configured", status == 503 and code_of(body) == "ai_not_configured", (status, body))
    status, body = call("POST", f"{P}/groups/suggest", {"sync_id": sync_id})
    check("키 없이 제안: 503 ai_not_configured", status == 503 and code_of(body) == "ai_not_configured", (status, body))

passed = sum(ok for ok, _ in results)
print(f"\n{passed}/{len(results)} 통과")
sys.exit(0 if passed == len(results) else 1)
