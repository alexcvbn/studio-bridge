"""AI 기능 명세. 기획방(캔버스·채팅)을 글로 푼 것을 Claude에 보내 '기능 명세'를 제안받는다.

- 제안일 뿐이다. 서버는 명세를 저장하지 않는다. 사람이 화면에서 '적용'을 눌러야 동기화 문서에 들어간다.
- 서버는 캔버스를 직접 읽지 못한다(동기화 문서는 브라우저와 동기화 서버에만 있다). 화면이 글로 풀어서 보낸다.
- 기획 내용은 이 요청에서만 Anthropic API로 나간다. 키와 모델은 app/ai.py에 있다.

GET  .../spec/status   -> {"configured": true|false}
POST .../spec/estimate -> {"input_tokens", "estimated_usd"}
POST .../spec/suggest  -> {"overview", "features": [{"id", "title", "summary", "rules", "decided", "open", "sources"}], "usage": {...}}

요청 본문(두 POST 공통):
    {"plan": "글로 푼 기획방", "overview": "지금 명세의 게임 소개", "existing": [{"id", "title", "summary", "rules", "decided", "open", "edited"}]}
sources는 plan 안의 항목 번호(`c1-7`, `c2-m3`)다. 번호가 실제로 있는지는 화면이 확인한다.
"""

import json
from typing import Any

import anthropic
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.ai import (
    INPUT_USD_PER_MTOK,
    MAX_OUTPUT_TOKENS,
    MODEL,
    OUTPUT_USD_PER_MTOK,
    ai_error,
    client_or_503,
    configured,
    translate,
)
from app.project import check_project

ASSUMED_OUTPUT_TOKENS = 8000
MAX_FEATURES = 40
MAX_LINES = 30

SYSTEM = """\
당신은 게임 기획 회의의 기록을 읽고 '기능 명세'를 씁니다.

배경
- 팀은 캔버스(자유로운 보드)에 카드·구역·화살표·코멘트를 놓고 채팅을 하면서 Roblox 게임을 기획합니다. 입력은 그 캔버스들을 글로 푼 것입니다.
- 명세를 읽는 사람은 둘입니다. 먼저 기획자가 읽고 "우리가 정한 게 이게 맞다"를 확인합니다. 그다음 이 명세의 기능 하나하나가 구현 지시로 AI에게 넘어갑니다. 그래서 기능 하나만 떼어 읽어도 무엇을 만들어야 하는지 알 수 있어야 합니다.

입력 읽는 법
- `<canvas>` 하나가 캔버스 하나입니다. 보통 회의 한 번이고, 뒤에 나오는 캔버스가 더 나중 회의입니다.
- `[c1-7]` 같은 번호가 항목 하나입니다. 들여쓴 항목은 위 구역 안에 있습니다. 구역 이름은 그 안 항목들의 주제입니다.
- 화살표는 순서나 원인과 결과입니다. 화살표로 이어진 카드들은 하나의 흐름으로 읽으세요.
- 채팅과 코멘트에는 캔버스에 적지 않은 결정과 이유가 들어 있습니다. 캔버스와 채팅이 다르면 더 나중에 말한 쪽이 맞습니다.
- 앞 회의에서 미뤘던 것을 뒤 회의에서 정했으면 정한 내용만 씁니다. 뒤 회의에서 뒤집은 결정은 뒤집힌 결과만 씁니다.

기능을 나누는 법
- 기능 하나는 플레이어가 겪는 한 덩어리입니다. "공을 쏴서 보스와 부딪혀 싸운다"처럼 시작과 끝이 있고, 그것만 만들어도 해 볼 수 있는 단위입니다.
- 코드 구조로 나누지 마세요. '전투', 'UI', '데이터', '맵'처럼 분류 이름만 있는 기능은 뜻이 뭉치지 않습니다. 화면 표시는 그 표시가 보여 주는 기능에, 수치는 그 수치를 쓰는 기능에 넣습니다.
- 회의에서 한 번에 같이 이야기한 것은 한 기능으로 둡니다. 규칙 하나를 바꾸면 같이 바꿔야 하는 것들이 한 기능입니다.
- 기획에 있는 만큼만 씁니다. 회의에서 말하지 않은 기능, 규칙, 수치를 지어내지 마세요. 필요한데 기획에 없는 것은 open에 질문으로 적습니다.
- 기능 수는 기획의 크기를 따릅니다. 작은 게임이면 서너 개에서 열 개 안팎입니다.

기능 하나에 쓰는 것
- title: 기획자가 부르는 이름. 짧은 한국어 명사구.
- summary: 플레이어가 무엇을 하고 무슨 일이 일어나는지 한국어 두세 문장. 코드 용어를 쓰지 않습니다.
- rules: 만들 때 지켜야 하는 규칙과 수치. 한 줄에 하나, 그 줄만 읽어도 뜻이 통하게. 수치는 기획에 적힌 값 그대로 씁니다.
- decided: 회의에서 고른 것과 그 이유. 특히 "A 대신 B로 했다", "이번에는 만들지 않는다"처럼 구현 범위를 정하는 결정.
- open: 아직 정하지 않았거나, 만들려면 정해야 하는데 기획에 없는 것. 질문 모양으로.
- sources: 이 기능의 근거가 된 항목 번호. 입력에 있는 번호만, 가장 중요한 것부터 여덟 개까지.

overview에는 이 게임이 무엇인지 한국어 두세 문장으로 씁니다.

이미 있는 명세
- `<current_spec>`이 있으면 지난번에 만든 명세입니다. 같은 기능이면 그 id를 그대로 돌려주세요. 새 기능은 id를 빈 문자열로 둡니다.
- 기획이 바뀌지 않은 기능은 글을 다듬지 말고 그대로 돌려주세요. 사람이 보는 화면에 바뀐 기능만 표시됩니다.
- "edited": true인 기능은 사람이 직접 고친 것입니다. 기획과 어긋나는 부분만 고치고 나머지 문장은 그대로 둡니다.
- 기획에서 빠진 기능은 내보내지 않습니다.
"""

LINES = {"type": "array", "items": {"type": "string"}}
OUTPUT_SCHEMA = {
    "type": "object",
    "properties": {
        "overview": {"type": "string"},
        "features": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "title": {"type": "string"},
                    "summary": {"type": "string"},
                    "rules": LINES,
                    "decided": LINES,
                    "open": LINES,
                    "sources": LINES,
                },
                "required": ["id", "title", "summary", "rules", "decided", "open", "sources"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["overview", "features"],
    "additionalProperties": False,
}


class ExistingFeature(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    title: str = Field(max_length=100)
    summary: str = Field(default="", max_length=1000)
    rules: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    decided: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    open: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    edited: bool = False


class SpecIn(BaseModel):
    plan: str = Field(min_length=1, max_length=600_000)
    overview: str = Field(default="", max_length=1000)
    existing: list[ExistingFeature] = Field(default_factory=list, max_length=MAX_FEATURES)


def build_prompt(body: SpecIn) -> str:
    parts = ["<plan>", body.plan, "</plan>"]
    if body.existing:
        current = {"overview": body.overview, "features": [feature.model_dump() for feature in body.existing]}
        parts += ["", "<current_spec>", json.dumps(current, ensure_ascii=False, indent=1), "</current_spec>"]
    parts += ["", "이 기획을 기능 명세로 정리해 주세요."]
    return "\n".join(parts)


def clean_lines(raw: Any, limit: int = MAX_LINES, width: int = 500) -> list[str]:
    if not isinstance(raw, list):
        return []
    lines = [str(line).strip()[:width] for line in raw]
    return [line for line in lines if line][:limit]


def clean_spec(raw: Any, existing: list[ExistingFeature]) -> dict[str, Any]:
    """모델이 준 명세에서 이름 없는 기능·없는 id·겹치는 id를 걸러 낸다."""
    known = {feature.id for feature in existing}
    used: set[str] = set()
    features: list[dict[str, Any]] = []
    for feature in raw.get("features", []) if isinstance(raw, dict) else []:
        if not isinstance(feature, dict):
            continue
        title = str(feature.get("title", "")).strip()[:100]
        if not title:
            continue
        feature_id = str(feature.get("id", "")).strip()
        if feature_id not in known or feature_id in used:
            feature_id = ""
        if feature_id:
            used.add(feature_id)
        features.append(
            {
                "id": feature_id,
                "title": title,
                "summary": str(feature.get("summary", "")).strip()[:1000],
                "rules": clean_lines(feature.get("rules")),
                "decided": clean_lines(feature.get("decided")),
                "open": clean_lines(feature.get("open")),
                "sources": clean_lines(feature.get("sources"), limit=8, width=24),
            }
        )
    overview = str(raw.get("overview", "")).strip()[:1000] if isinstance(raw, dict) else ""
    return {"overview": overview, "features": features[:MAX_FEATURES]}


router = APIRouter(prefix="/api/projects/{project_id}/spec", tags=["spec"])


@router.get("/status")
def status(project_id: str = Depends(check_project)) -> dict[str, bool]:
    return {"configured": configured()}


@router.post("/estimate")
def estimate(body: SpecIn, project_id: str = Depends(check_project)) -> dict[str, Any]:
    """보내기 전에 분량과 대략의 비용을 알려 준다. 이 요청 자체는 과금되지 않는다."""
    client = client_or_503()
    try:
        counted = client.messages.count_tokens(
            model=MODEL,
            system=SYSTEM,
            messages=[{"role": "user", "content": build_prompt(body)}],
        )
    except anthropic.APIError as err:
        raise translate(err) from err
    usd = (counted.input_tokens * INPUT_USD_PER_MTOK + ASSUMED_OUTPUT_TOKENS * OUTPUT_USD_PER_MTOK) / 1_000_000
    return {"input_tokens": counted.input_tokens, "estimated_usd": round(usd, 3)}


@router.post("/suggest")
def suggest(body: SpecIn, project_id: str = Depends(check_project)) -> dict[str, Any]:
    client = client_or_503()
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
            messages=[{"role": "user", "content": build_prompt(body)}],
        )
    except anthropic.APIError as err:
        raise translate(err) from err

    if response.stop_reason == "refusal":
        raise ai_error(502, "ai_refused", "AI가 이 요청을 처리하지 않았습니다. 잠시 뒤에 다시 시도하세요.")
    if response.stop_reason == "max_tokens":
        raise ai_error(502, "ai_cut_off", "AI의 답이 너무 길어 중간에 끊겼습니다. 다시 시도하세요.")
    text = next((block.text for block in response.content if block.type == "text"), "")
    try:
        raw = json.loads(text)
    except json.JSONDecodeError as err:
        raise ai_error(502, "ai_bad_answer", "AI의 답을 읽지 못했습니다. 다시 시도하세요.") from err

    return {
        **clean_spec(raw, body.existing),
        "model": response.model,
        "usage": {"input_tokens": response.usage.input_tokens, "output_tokens": response.usage.output_tokens},
    }
