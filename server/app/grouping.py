"""AI 묶기 제안. 최신 Studio 트리(구조 + 스크립트 앞부분)를 Claude에 보내 '의미 묶음'을 제안받는다.

- 제안일 뿐이다. 서버는 묶음을 저장하지 않는다. 사람이 화면에서 '적용'을 눌러야 동기화 문서에 들어간다.
- 스크립트 원문은 이 요청에서만 Anthropic API로 나간다. 화면에는 나오지 않는다.
- 키는 서버의 ANTHROPIC_API_KEY 환경변수로 받는다. 없으면 503 ai_not_configured.

GET  .../tree/groups/status   -> {"configured": true|false}
POST .../tree/groups/estimate -> {"sync_id", "input_tokens", "estimated_usd", "scripts_read", "scripts_total"}
POST .../tree/groups/suggest  -> {"sync_id", "groups": [{"name", "summary", "node_ids"}], "usage": {...}}

요청 본문(두 POST 공통):
    {"sync_id": "화면이 보고 있는 동기화", "existing": [{"name": "전투", "summary": "...", "node_ids": [12, 40]}]}
노드는 그 동기화의 번호로 주고받는다. 화면이 보는 동기화가 최신이 아니면 409 tree_changed.
"""

import json
import os
from typing import Any

import anthropic
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.tree import check_project, error_detail, latest_sync, sources_of

MODEL = "claude-opus-5-5"
# 비용 어림값에 쓰는 단가(100만 토큰당 달러)와 출력 분량 가정. 실제 청구는 Anthropic 사용량을 따른다.
INPUT_USD_PER_MTOK = 4.0
OUTPUT_USD_PER_MTOK = 20.0
ASSUMED_OUTPUT_TOKENS = 6000
MAX_OUTPUT_TOKENS = 16000

# 한 부모 아래에서 보여 줄 자식 수. 넘으면 "그 밖에 N개"로 줄인다.
CHILD_CAP = 60
DEPTH_CAP = 12
# 스크립트 하나에서 읽을 글자 수와 전체 한도. 전체를 넘으면 스크립트마다 고르게 줄인다.
PER_SCRIPT_CHARS = 4000
TOTAL_SOURCE_CHARS = 400_000
MIN_SCRIPT_CHARS = 400

SYSTEM = """\
당신은 Roblox 게임 프로젝트의 Explorer 트리를 '의미 묶음'으로 정리합니다.

결과를 쓰는 사람은 코드를 읽지 않는 기획자입니다. 기획자는 이 묶음을 보고 "보스 전투는 Studio의 어디에 있지?"를 찾고, 자기가 쓴 기획 캔버스를 묶음에 연결합니다. 그래서 묶음은 폴더 구조를 그대로 옮긴 것이 아니라, 기획 회의에서 한 덩어리로 이야기하는 단위여야 합니다. 예: 보스 전투, 로비 맵, 상점, 저장, HUD.

입력은 두 부분입니다.
1. 트리: 한 줄에 노드 하나. `#번호 이름 [클래스]` 모양이고 들여쓰기가 포함 관계입니다. 같은 이름의 말단이 많으면 `(Part ×450)`처럼 줄여 적었고, 이런 줄에는 번호가 없습니다.
2. 스크립트 앞부분: 묶음을 판단하는 근거로만 쓰세요. 이름이 모호한 스크립트(Main, Handler 등)가 무엇을 하는지, 어떤 모듈을 require하는지를 보면 어디에 속하는지 알 수 있습니다.

묶는 규칙
- 한 묶음은 서로 다른 서비스에 흩어진 노드를 함께 담을 수 있습니다. 서버 스크립트, 클라이언트 UI, 공유 모듈, 맵의 모델이 같은 기능이면 한 묶음입니다.
- node_ids에는 그 단위를 이루는 가장 위쪽 노드의 번호만 넣습니다. 어떤 노드를 넣었으면 그 아래 노드는 넣지 않습니다. 화면이 아래 전체를 함께 강조하기 때문입니다.
- Workspace 같은 최상위 서비스는 그 서비스 전체가 한 단위일 때만 넣습니다.
- 모든 노드를 억지로 배치하지 마세요. 엔진이 기본으로 만드는 것(Terrain, 빈 서비스 등)이나 어디에도 속하지 않는 것은 빼 둡니다. 한 노드는 한 묶음에만 넣습니다.
- 묶음 수는 프로젝트 크기에 맞춥니다. 작은 프로젝트면 서너 개, 큰 프로젝트도 보통 열다섯 개를 넘지 않습니다.

이름과 설명
- name: 기획자가 부르는 이름. 한국어 명사구로 짧게.
- summary: 그 부분이 게임에서 무엇을 하는지 한국어 한 문장. 코드 용어 대신 플레이어가 겪는 일로 씁니다.

이미 있는 묶음
- 트리에서 `← 묶음: 이름`이 붙은 노드는 사람이 이미 정리한 것입니다. 옮기거나 다시 넣지 마세요.
- 아직 안 묶인 노드가 이미 있는 묶음에 속한다면, 그 묶음과 똑같은 name으로 내보내고 node_ids에는 새로 넣을 노드만 적습니다.
"""

OUTPUT_SCHEMA = {
    "type": "object",
    "properties": {
        "groups": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "summary": {"type": "string"},
                    "node_ids": {"type": "array", "items": {"type": "integer"}},
                },
                "required": ["name", "summary", "node_ids"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["groups"],
    "additionalProperties": False,
}


class ExistingGroup(BaseModel):
    name: str = Field(max_length=100)
    summary: str = Field(default="", max_length=500)
    node_ids: list[int] = Field(default_factory=list, max_length=2000)


class SuggestIn(BaseModel):
    sync_id: str = Field(min_length=8, max_length=64)
    existing: list[ExistingGroup] = Field(default_factory=list, max_length=200)


def children_of(nodes: list[list[Any]]) -> dict[int, list[int]]:
    children: dict[int, list[int]] = {}
    for index, node in enumerate(nodes):
        children.setdefault(node[0], []).append(index)
    return children


def path_of(nodes: list[list[Any]], index: int) -> str:
    names: list[str] = []
    while index >= 0:
        names.append(nodes[index][1])
        index = nodes[index][0]
    return "/".join(reversed(names))


def build_prompt(nodes: list[list[Any]], sources: dict[int, str], existing: list[ExistingGroup]) -> tuple[str, int]:
    """모델에 보낼 본문과, 원문을 읽힌 스크립트 수를 돌려준다."""
    children = children_of(nodes)
    owner: dict[int, str] = {}
    for group in existing:
        for node_id in group.node_ids:
            if 0 <= node_id < len(nodes):
                owner[node_id] = group.name

    lines: list[str] = []

    def walk(index: int, depth: int) -> None:
        node = nodes[index]
        label = f"{node[2]}, {node[3]}줄" if len(node) == 5 else node[2]
        mark = f"  ← 묶음: {owner[index]}" if index in owner else ""
        lines.append(f"{'  ' * depth}#{index} {node[1]} [{label}]{mark}")
        kids = children.get(index, [])
        if not kids:
            return
        if depth >= DEPTH_CAP:
            lines.append(f"{'  ' * (depth + 1)}(… 더 깊은 곳은 생략)")
            return
        # 아래에 아무것도 없고 이름·클래스가 같은 말단은 한 줄로 줄인다.
        shown: list[int] = []
        repeats: dict[tuple[str, str], int] = {}
        for kid in kids:
            k = nodes[kid]
            if kid not in children and len(k) == 3 and kid not in owner:
                key = (k[1], k[2])
                repeats[key] = repeats.get(key, 0) + 1
            else:
                shown.append(kid)
        for kid in shown[:CHILD_CAP]:
            walk(kid, depth + 1)
        pad = "  " * (depth + 1)
        if len(shown) > CHILD_CAP:
            lines.append(f"{pad}(… 그 밖에 {len(shown) - CHILD_CAP}개)")
        for (name, class_name), count in list(repeats.items())[:CHILD_CAP]:
            lines.append(f"{pad}({name} ×{count})" if name == class_name else f"{pad}({name} [{class_name}] ×{count})")
        if len(repeats) > CHILD_CAP:
            lines.append(f"{pad}(… 다른 말단 {len(repeats) - CHILD_CAP}종류)")

    for root in children.get(-1, []):
        walk(root, 0)

    readable = [(index, source) for index, source in sorted(sources.items()) if source.strip()]
    per_script = PER_SCRIPT_CHARS
    if readable and len(readable) * per_script > TOTAL_SOURCE_CHARS:
        per_script = max(MIN_SCRIPT_CHARS, TOTAL_SOURCE_CHARS // len(readable))
    excerpts: list[str] = []
    budget = TOTAL_SOURCE_CHARS
    read = 0
    for index, source in readable:
        if budget <= 0:
            break
        head = source[: min(per_script, budget)]
        budget -= len(head)
        read += 1
        cut = "\n-- (뒤는 생략)" if len(head) < len(source) else ""
        excerpts.append(f"### #{index} {path_of(nodes, index)}\n{head}{cut}")

    parts = ["<tree>", "\n".join(lines), "</tree>"]
    if excerpts:
        parts += ["", "<scripts>", "\n\n".join(excerpts), "</scripts>"]
    if existing:
        described = "\n".join(f"- {g.name}: {g.summary or '(설명 없음)'}" for g in existing)
        parts += ["", "<existing_groups>", described, "</existing_groups>"]
    parts += ["", "이 프로젝트를 의미 묶음으로 정리해 주세요."]
    return "\n".join(parts), read


def clean_groups(raw: Any, nodes: list[list[Any]], existing: list[ExistingGroup]) -> list[dict[str, Any]]:
    """모델이 준 묶음에서 없는 번호·이미 묶인 노드·중복·부모와 겹치는 자식을 걸러 낸다."""
    taken = {node_id for group in existing for node_id in group.node_ids}
    out: list[dict[str, Any]] = []
    for group in raw.get("groups", []) if isinstance(raw, dict) else []:
        name = str(group.get("name", "")).strip()[:60]
        if not name:
            continue
        picked: list[int] = []
        for node_id in group.get("node_ids", []):
            if type(node_id) is not int or not 0 <= node_id < len(nodes) or node_id in taken:
                continue
            # 위쪽 노드가 이미 어느 묶음에 들어 있으면 아래 노드는 따로 넣지 않는다.
            parent = nodes[node_id][0]
            while parent >= 0 and parent not in taken:
                parent = nodes[parent][0]
            if parent >= 0:
                continue
            taken.add(node_id)
            picked.append(node_id)
        if picked:
            out.append({"name": name, "summary": str(group.get("summary", "")).strip()[:300], "node_ids": picked})
    return out


def configured() -> bool:
    return bool(os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"))


def ai_error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail=error_detail(code, message))


def client_or_503() -> anthropic.Anthropic:
    if not configured():
        raise ai_error(
            503,
            "ai_not_configured",
            "서버에 AI 키가 없습니다. 서버 PC의 server/.env에 ANTHROPIC_API_KEY를 넣고 서버를 다시 켜세요.",
        )
    return anthropic.Anthropic()


def load(db: Session, project_id: str, body: SuggestIn) -> tuple[list[list[Any]], dict[int, str]]:
    sync = latest_sync(db, project_id)
    if sync is None:
        raise ai_error(409, "tree_missing", "아직 Studio 트리를 받은 적이 없습니다. 플러그인에서 '보내기'를 먼저 누르세요.")
    if sync.sync_id != body.sync_id:
        raise ai_error(409, "tree_changed", "Studio에서 새 트리가 도착했습니다. 화면을 새로 읽은 뒤 다시 시도하세요.")
    return json.loads(sync.nodes), sources_of(sync)


def translate(err: anthropic.APIError) -> HTTPException:
    """Anthropic 쪽 실패를 화면이 보여 줄 말로 바꾼다. 가장 구체적인 것부터 본다."""
    if isinstance(err, anthropic.AuthenticationError):
        return ai_error(503, "ai_key_rejected", "AI 키가 거절됐습니다. 서버의 ANTHROPIC_API_KEY 값을 확인하세요.")
    if isinstance(err, anthropic.PermissionDeniedError):
        return ai_error(503, "ai_key_rejected", "이 AI 키로는 요청할 수 없습니다. 키의 권한을 확인하세요.")
    if isinstance(err, anthropic.RateLimitError):
        return ai_error(429, "ai_rate_limited", "AI 요청이 잠시 몰렸습니다. 조금 뒤에 다시 시도하세요.")
    if isinstance(err, anthropic.BadRequestError):
        return ai_error(502, "ai_bad_request", f"AI가 요청을 받지 못했습니다: {err.message}")
    if isinstance(err, anthropic.APIStatusError):
        return ai_error(502, "ai_failed", f"AI 서비스 오류({err.status_code})입니다. 잠시 뒤에 다시 시도하세요.")
    return ai_error(502, "ai_unreachable", "AI 서비스에 연결하지 못했습니다. 서버 PC의 인터넷 연결을 확인하세요.")


router = APIRouter(prefix="/api/projects/{project_id}/tree/groups", tags=["grouping"])


@router.get("/status")
def status(project_id: str = Depends(check_project)) -> dict[str, bool]:
    return {"configured": configured()}


@router.post("/estimate")
def estimate(
    body: SuggestIn,
    project_id: str = Depends(check_project),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """보내기 전에 분량과 대략의 비용을 알려 준다. 이 요청 자체는 과금되지 않는다."""
    nodes, sources = load(db, project_id, body)
    client = client_or_503()
    prompt, read = build_prompt(nodes, sources, body.existing)
    try:
        counted = client.messages.count_tokens(
            model=MODEL,
            system=SYSTEM,
            messages=[{"role": "user", "content": prompt}],
        )
    except anthropic.APIError as err:
        raise translate(err) from err
    usd = (counted.input_tokens * INPUT_USD_PER_MTOK + ASSUMED_OUTPUT_TOKENS * OUTPUT_USD_PER_MTOK) / 1_000_000
    return {
        "sync_id": body.sync_id,
        "input_tokens": counted.input_tokens,
        "estimated_usd": round(usd, 3),
        "scripts_read": read,
        "scripts_total": sum(1 for node in nodes if len(node) == 5),
    }


@router.post("/suggest")
def suggest(
    body: SuggestIn,
    project_id: str = Depends(check_project),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    nodes, sources = load(db, project_id, body)
    client = client_or_503()
    prompt, _read = build_prompt(nodes, sources, body.existing)
    try:
        # 서버 측 대체(fallbacks)를 켠다. 안전 분류기가 요청을 거절하면 같은 호출 안에서 다른 모델로 다시 돈다.
        response = client.beta.messages.create(
            model=MODEL,
            max_tokens=MAX_OUTPUT_TOKENS,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            thinking={"type": "adaptive"},
            output_config={"effort": "medium", "format": {"type": "json_schema", "schema": OUTPUT_SCHEMA}},
            system=SYSTEM,
            messages=[{"role": "user", "content": prompt}],
        )
    except anthropic.APIError as err:
        raise translate(err) from err

    if response.stop_reason == "refusal":
        raise ai_error(502, "ai_refused", "AI가 이 요청을 처리하지 않았습니다. 손으로 묶거나 잠시 뒤에 다시 시도하세요.")
    if response.stop_reason == "max_tokens":
        raise ai_error(502, "ai_cut_off", "AI의 답이 너무 길어 중간에 끊겼습니다. 다시 시도하세요.")
    text = next((block.text for block in response.content if block.type == "text"), "")
    try:
        raw = json.loads(text)
    except json.JSONDecodeError as err:
        raise ai_error(502, "ai_bad_answer", "AI의 답을 읽지 못했습니다. 다시 시도하세요.") from err

    return {
        "sync_id": body.sync_id,
        "groups": clean_groups(raw, nodes, body.existing),
        "model": response.model,
        "usage": {"input_tokens": response.usage.input_tokens, "output_tokens": response.usage.output_tokens},
    }
