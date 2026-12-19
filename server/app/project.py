"""프로젝트 확인과 오류 모양. 서버의 모든 제품 API가 같이 쓴다."""

from fastapi import HTTPException

from app.db import FIXED_PROJECT_ID


def error_detail(code: str, message: str) -> dict[str, str]:
    return {"code": code, "message": message}


def check_project(project_id: str) -> str:
    if project_id != FIXED_PROJECT_ID:
        raise HTTPException(
            status_code=403,
            detail=error_detail("project_forbidden", "허용되지 않은 프로젝트입니다."),
        )
    return project_id
