"""Anthropic API를 부르는 데 쓰는 공통 부분: 모델, 비용 어림값, 키 확인, 실패를 화면이 보여 줄 말로 바꾸기.

키는 서버의 ANTHROPIC_API_KEY 환경변수로 받는다. 없으면 503 ai_not_configured.
"""

import os

import anthropic
from fastapi import HTTPException

from app.project import error_detail

MODEL = "claude-opus-5-5"
# 비용 어림값에 쓰는 단가(100만 토큰당 달러). 실제 청구는 Anthropic 사용량을 따른다.
INPUT_USD_PER_MTOK = 4.0
OUTPUT_USD_PER_MTOK = 20.0
MAX_OUTPUT_TOKENS = 16000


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
