"""Studio 트리 동기화.

플러그인이 Studio 장소의 Explorer 트리 전체를 조각으로 나눠 보내면, 서버가 합쳐서 한 번의 동기화로 저장한다.
스크립트 원문도 같이 받는다. 트리 응답에는 원문을 싣지 않고, 원문은 두 곳에서만 쓴다.
- AI 묶기 제안(app/grouping.py)
- 코드 트리에서 스크립트 하나를 눌렀을 때 그 하나만 읽기 전용으로 보여 주기 (GET .../tree/source/{node})

보내는 모양 (POST .../tree/sync, 조각마다 한 번):
    {
      "sync_id": "한 번의 동기화를 가리키는 ID. 조각들이 같은 값을 쓴다",
      "part": 1, "parts": 3,
      "place_name": "장소 이름", "place_id": 0, "truncated": false,
      "nodes": [[부모 번호, "이름", "클래스"], [부모 번호, "이름", "Script", 줄 수, "지문"], ...],
      "sources": {"노드 번호": "스크립트 원문", ...}
    }
- 노드 번호는 모든 조각을 이어 붙인 순서(0부터)다. 부모 번호는 자기보다 앞선 번호이고, 최상위는 -1이다.
- sources는 없어도 된다. 있으면 그 번호의 노드가 스크립트여야 한다.
- 같은 조각을 다시 보내면 덮어쓴다. 마지막 조각까지 모이면 그때 한 번에 저장한다.
- 이미 저장이 끝난 sync_id를 다시 보내면 새로 저장하지 않고 같은 결과를 돌려준다.
"""

import json
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import Boolean, ForeignKey, Integer, String, Text, delete, select, update
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.db import FIXED_PROJECT_ID, Base, get_db

MAX_PARTS = 400
MAX_NODES_PER_PART = 5000
MAX_NODES = 100_000
NAME_MAX = 200
CLASS_MAX = 100
# 스크립트 하나의 원문 한도(글자 수). 넘는 스크립트는 플러그인이 원문 없이 구조만 보낸다.
SOURCE_MAX_CHARS = 262_144
# 최근 동기화만 남긴다. 원문은 가장 최근 것에만 남긴다.
KEEP_SYNCS = 5
# 끝까지 오지 않은 조각은 이 시간이 지나면 지운다.
STALE_PART_HOURS = 1


class TreeSync(Base):
    """끝까지 받은 동기화 한 번. nodes는 받은 모양 그대로의 JSON 배열, sources는 {노드 번호: 원문}."""

    __tablename__ = "studio_tree_syncs"

    sync_id: Mapped[str] = mapped_column(String, primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.project_id"), index=True)
    received_at: Mapped[str] = mapped_column(String, index=True)  # 서버 UTC ISO 8601
    place_name: Mapped[str] = mapped_column(String)
    place_id: Mapped[int] = mapped_column(Integer)
    node_count: Mapped[int] = mapped_column(Integer)
    script_count: Mapped[int] = mapped_column(Integer)
    truncated: Mapped[bool] = mapped_column(Boolean)
    nodes: Mapped[str] = mapped_column(Text)
    sources: Mapped[str | None] = mapped_column(Text, nullable=True)


class TreePart(Base):
    """아직 다 모이지 않은 동기화의 조각. 다 모이면 TreeSync로 합치고 지운다."""

    __tablename__ = "studio_tree_parts"

    sync_id: Mapped[str] = mapped_column(String, primary_key=True)
    part: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.project_id"), index=True)
    received_at: Mapped[str] = mapped_column(String)
    nodes: Mapped[str] = mapped_column(Text)
    sources: Mapped[str] = mapped_column(Text)


class TreePartIn(BaseModel):
    sync_id: str = Field(min_length=8, max_length=64)
    part: int = Field(ge=1, le=MAX_PARTS)
    parts: int = Field(ge=1, le=MAX_PARTS)
    place_name: str = Field(default="", max_length=NAME_MAX)
    place_id: int = 0
    truncated: bool = False
    nodes: list[list[Any]] = Field(max_length=MAX_NODES_PER_PART)
    sources: dict[str, str] = Field(default_factory=dict)


def error_detail(code: str, message: str) -> dict[str, str]:
    return {"code": code, "message": message}


def invalid(message: str) -> HTTPException:
    return HTTPException(status_code=422, detail=error_detail("tree_invalid", message))


def check_project(project_id: str) -> str:
    if project_id != FIXED_PROJECT_ID:
        raise HTTPException(
            status_code=403,
            detail=error_detail("project_forbidden", "허용되지 않은 프로젝트입니다."),
        )
    return project_id


def check_node_shapes(nodes: list[list[Any]]) -> None:
    """조각 하나의 노드 모양만 본다. 부모 번호는 전체가 모였을 때 본다."""
    for node in nodes:
        if len(node) not in (3, 5):
            raise invalid("노드는 [부모, 이름, 클래스] 또는 [부모, 이름, 클래스, 줄 수, 지문]이어야 합니다.")
        parent, name, class_name = node[0], node[1], node[2]
        if type(parent) is not int or not isinstance(name, str) or not isinstance(class_name, str):
            raise invalid("노드의 부모는 정수, 이름과 클래스는 문자열이어야 합니다.")
        if len(name) > NAME_MAX or not 1 <= len(class_name) <= CLASS_MAX:
            raise invalid(f"이름은 {NAME_MAX}자, 클래스는 {CLASS_MAX}자를 넘을 수 없습니다.")
        if len(node) == 5:
            lines, fingerprint = node[3], node[4]
            if type(lines) is not int or lines < 0 or not isinstance(fingerprint, str) or len(fingerprint) > 64:
                raise invalid("스크립트의 줄 수는 0 이상의 정수, 지문은 64자 이하 문자열이어야 합니다.")


def check_source_shapes(sources: dict[str, str]) -> None:
    for key, source in sources.items():
        if not key.isascii() or not key.isdigit():
            raise invalid("sources의 이름은 노드 번호(0 이상의 정수)여야 합니다.")
        if len(source) > SOURCE_MAX_CHARS:
            raise invalid(f"스크립트 원문은 {SOURCE_MAX_CHARS}자를 넘을 수 없습니다.")


def check_parents(nodes: list[list[Any]]) -> None:
    for index, node in enumerate(nodes):
        if not -1 <= node[0] < index:
            raise invalid(f"{index}번 노드의 부모 번호({node[0]})가 맞지 않습니다. 부모는 자기보다 앞에 있어야 합니다.")


def check_sources_point_to_scripts(nodes: list[list[Any]], sources: dict[str, str]) -> None:
    for key in sources:
        index = int(key)
        if index >= len(nodes) or len(nodes[index]) != 5:
            raise invalid(f"sources의 {key}번은 스크립트 노드가 아닙니다.")


def meta_of(sync: TreeSync) -> dict[str, Any]:
    return {
        "sync_id": sync.sync_id,
        "received_at": sync.received_at,
        "place_name": sync.place_name,
        "place_id": sync.place_id,
        "node_count": sync.node_count,
        "script_count": sync.script_count,
        "truncated": sync.truncated,
    }


def latest_sync(db: Session, project_id: str) -> TreeSync | None:
    return db.scalars(
        select(TreeSync)
        .where(TreeSync.project_id == project_id)
        .order_by(TreeSync.received_at.desc())
    ).first()


def sources_of(sync: TreeSync) -> dict[int, str]:
    """동기화에 딸린 스크립트 원문 {노드 번호: 원문}. 트리 응답에는 싣지 않는다."""
    if not sync.sources:
        return {}
    return {int(key): value for key, value in json.loads(sync.sources).items()}


router = APIRouter(prefix="/api/projects/{project_id}/tree", tags=["tree"])


@router.post("/sync")
def receive_part(
    body: TreePartIn,
    project_id: str = Depends(check_project),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    done = db.get(TreeSync, body.sync_id)
    if done is not None:
        if done.project_id != project_id:
            raise HTTPException(
                status_code=409, detail=error_detail("sync_id_conflict", "다른 곳에서 이미 쓴 sync_id입니다.")
            )
        return {"complete": True, "deduplicated": True, "sync": meta_of(done)}

    if body.part > body.parts:
        raise invalid("part는 parts보다 클 수 없습니다.")
    check_node_shapes(body.nodes)
    check_source_shapes(body.sources)

    now = datetime.now(timezone.utc)
    stale = (now - timedelta(hours=STALE_PART_HOURS)).isoformat()
    db.execute(delete(TreePart).where(TreePart.received_at < stale))

    existing = db.get(TreePart, (body.sync_id, body.part))
    encoded = json.dumps(body.nodes, ensure_ascii=False, separators=(",", ":"))
    encoded_sources = json.dumps(body.sources, ensure_ascii=False, separators=(",", ":"))
    if existing is None:
        db.add(
            TreePart(
                sync_id=body.sync_id,
                part=body.part,
                project_id=project_id,
                received_at=now.isoformat(),
                nodes=encoded,
                sources=encoded_sources,
            )
        )
    else:
        existing.nodes = encoded
        existing.sources = encoded_sources
        existing.received_at = now.isoformat()
    db.flush()

    parts = db.scalars(
        select(TreePart).where(TreePart.sync_id == body.sync_id).order_by(TreePart.part)
    ).all()
    received = [p.part for p in parts]
    if received != list(range(1, body.parts + 1)):
        db.commit()
        return {"complete": False, "received_parts": received, "parts": body.parts}

    nodes: list[list[Any]] = []
    sources: dict[str, str] = {}
    for p in parts:
        nodes.extend(json.loads(p.nodes))
        sources.update(json.loads(p.sources))
    try:
        if len(nodes) > MAX_NODES:
            raise invalid(f"노드는 {MAX_NODES}개를 넘을 수 없습니다.")
        check_parents(nodes)
        check_sources_point_to_scripts(nodes, sources)
    except HTTPException:
        db.rollback()
        raise

    # 원문은 가장 최근 동기화에만 남긴다.
    db.execute(update(TreeSync).where(TreeSync.project_id == project_id).values(sources=None))
    sync = TreeSync(
        sync_id=body.sync_id,
        project_id=project_id,
        received_at=now.isoformat(),
        place_name=body.place_name.strip(),
        place_id=body.place_id,
        node_count=len(nodes),
        script_count=sum(1 for node in nodes if len(node) == 5),
        truncated=body.truncated,
        nodes=json.dumps(nodes, ensure_ascii=False, separators=(",", ":")),
        sources=json.dumps(sources, ensure_ascii=False, separators=(",", ":")),
    )
    db.add(sync)
    db.execute(delete(TreePart).where(TreePart.sync_id == body.sync_id))
    db.flush()

    old_ids = db.scalars(
        select(TreeSync.sync_id)
        .where(TreeSync.project_id == project_id)
        .order_by(TreeSync.received_at.desc())
        .offset(KEEP_SYNCS)
    ).all()
    if old_ids:
        db.execute(delete(TreeSync).where(TreeSync.sync_id.in_(old_ids)))
    db.commit()
    return {"complete": True, "deduplicated": False, "sync": meta_of(sync)}


@router.get("")
def read_latest(
    project_id: str = Depends(check_project),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """가장 최근 동기화의 트리. 한 번도 받은 적이 없으면 sync가 null이다. 스크립트 원문은 싣지 않는다."""
    sync = latest_sync(db, project_id)
    if sync is None:
        return {"sync": None, "nodes": []}
    return {"sync": meta_of(sync), "nodes": json.loads(sync.nodes)}


@router.get("/syncs")
def list_syncs(
    project_id: str = Depends(check_project),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """남아 있는 동기화 목록(최신순). 트리 본문은 싣지 않는다."""
    syncs = db.scalars(
        select(TreeSync)
        .where(TreeSync.project_id == project_id)
        .order_by(TreeSync.received_at.desc())
    ).all()
    return {"syncs": [meta_of(s) for s in syncs]}


@router.get("/source/{node}")
def read_source(
    node: int,
    sync_id: str,
    project_id: str = Depends(check_project),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """스크립트 하나의 원문. 원문은 가장 최근 동기화에만 남아 있어서, 그 동기화의 노드 번호로만 읽을 수 있다.

    - 화면이 들고 있는 트리가 옛것이면 409 tree_stale을 돌려준다. 화면은 트리를 새로 받아 다시 연다.
    - 스크립트가 너무 커서 플러그인이 원문을 보내지 않았으면 source가 null이다.
    """
    sync = latest_sync(db, project_id)
    if sync is None or sync.sync_id != sync_id:
        raise HTTPException(
            status_code=409,
            detail=error_detail("tree_stale", "트리가 새로 동기화되었습니다. 트리를 다시 불러온 뒤 열어 주세요."),
        )
    nodes = json.loads(sync.nodes)
    if not 0 <= node < len(nodes) or len(nodes[node]) != 5:
        raise HTTPException(
            status_code=404,
            detail=error_detail("not_script", "그 번호의 노드는 스크립트가 아닙니다."),
        )
    _, name, class_name, lines, _ = nodes[node]
    source = sources_of(sync).get(node)
    return {
        "sync_id": sync.sync_id,
        "node": node,
        "name": name,
        "class_name": class_name,
        "lines": lines,
        "source": source,
    }
