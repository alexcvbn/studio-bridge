"""사진 올리기. 기획방 캔버스와 채팅의 사진을 여기에 저장하고, 동기화 문서에는 file_id만 넣는다.

- POST /api/projects/{project_id}/uploads : 본문이 이미지 파일 그대로다(Content-Type: image/jpeg 등). 5MB 이하.
  받음: {"file_id": "<32자>.jpg", "bytes": 12345}
- GET  /api/projects/{project_id}/uploads/{file_id} : 저장한 이미지.

저장 위치는 기본 server/uploads/ 이고 STUDIO_BRIDGE_UPLOADS로 바꾼다. Git에 올리지 않는다.
여러 팀이면 팀마다 uploads/teams/<팀 ID>/에 따로 두고, 다른 팀의 사진은 읽을 수 없다. (기존 팀은 uploads/ 그대로)
파일 이름은 서버가 정한다. 보낸 쪽의 파일 이름은 쓰지 않는다.
"""

import os
import re
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse

from app.access import MAIN_TEAM
from app.db import BASE_DIR
from app.project import check_project, error_detail

MAX_BYTES = 5 * 1024 * 1024
UPLOAD_DIR = Path(os.environ.get("STUDIO_BRIDGE_UPLOADS") or BASE_DIR / "uploads").expanduser().resolve()
FILE_ID = re.compile(r"^[0-9a-f]{32}\.(jpg|png|webp|gif)$")
MEDIA = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp", "gif": "image/gif"}


def sniff(data: bytes) -> str | None:
    """파일 앞부분으로 이미지 종류를 알아낸다. 보낸 쪽이 말한 Content-Type은 믿지 않는다."""
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    return None


def team_dir(request: Request) -> Path:
    """요청한 팀의 사진 폴더. 팀 ID는 서버가 키에서 만든 16진수라 폴더 밖을 가리킬 수 없다."""
    team = getattr(request.state, "team", MAIN_TEAM)
    return UPLOAD_DIR if team == MAIN_TEAM else UPLOAD_DIR / "teams" / team


def too_large() -> HTTPException:
    return HTTPException(
        status_code=413,
        detail=error_detail("upload_too_large", f"사진은 {MAX_BYTES // (1024 * 1024)}MB 이하만 올릴 수 있습니다."),
    )


router = APIRouter(prefix="/api/projects/{project_id}/uploads", tags=["uploads"])


@router.post("", status_code=201)
async def upload(request: Request, project_id: str = Depends(check_project)) -> dict[str, str | int]:
    declared = request.headers.get("content-length")
    if declared is not None and declared.isdigit() and int(declared) > MAX_BYTES:
        raise too_large()
    # 길이를 알려 주지 않은 요청도 한도를 넘는 순간 멈춘다.
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_BYTES:
            raise too_large()
        chunks.append(chunk)
    data = b"".join(chunks)

    kind = sniff(data)
    if kind is None:
        raise HTTPException(
            status_code=415,
            detail=error_detail("upload_not_image", "JPEG·PNG·WebP·GIF 이미지만 올릴 수 있습니다."),
        )
    file_id = f"{uuid4().hex}.{kind}"
    folder = team_dir(request)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / file_id).write_bytes(data)
    return {"file_id": file_id, "bytes": size}


@router.get("/{file_id}")
def read(file_id: str, request: Request, project_id: str = Depends(check_project)) -> FileResponse:
    # 정해진 모양의 이름만 받으므로 폴더 밖 경로를 가리킬 수 없다.
    path = team_dir(request) / file_id
    if not FILE_ID.fullmatch(file_id) or not path.is_file():
        raise HTTPException(status_code=404, detail=error_detail("upload_not_found", "사진을 찾을 수 없습니다."))
    return FileResponse(
        path,
        media_type=MEDIA[file_id.rsplit(".", 1)[1]],
        # 같은 file_id의 내용은 바뀌지 않는다. 팀 키가 필요한 응답이라 공용 캐시에는 두지 않는다.
        headers={"Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff"},
    )
