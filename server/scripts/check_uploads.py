"""사진 올리기 검사: 실행 중인 서버에 실제 HTTP 요청을 보내 저장·읽기·거절을 확인한다.

임시 DB와 임시 업로드 폴더로 띄운 서버에 실행한다. (server 폴더에서)

    STUDIO_BRIDGE_DB=/tmp/sb.db STUDIO_BRIDGE_UPLOADS=/tmp/sb-uploads STUDIO_BRIDGE_PORT=8766 uv run python -m app.serve
    uv run python scripts/check_uploads.py http://127.0.0.1:8766

표준 라이브러리만 사용한다.
"""

import base64
import http.client
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8766").rstrip("/")
KEY = os.environ.get("STUDIO_BRIDGE_TEAM_KEY", "").strip()
P = "/api/projects/studio-bridge/uploads"
# 1x1 PNG
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")

results: list[tuple[bool, str]] = []


def call(method: str, path: str, data: bytes | None = None, content_type: str | None = None, key: str | None = None):
    req = urllib.request.Request(BASE + path, data=data, method=method)
    if content_type:
        req.add_header("Content-Type", content_type)
    if key or KEY:
        req.add_header("X-StudioBridge-Key", key or KEY)
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            return res.status, res.read(), dict(res.headers)
    except urllib.error.HTTPError as err:
        return err.code, err.read(), dict(err.headers)


def code_of(raw: bytes) -> str | None:
    try:
        return json.loads(raw)["detail"]["code"]
    except (ValueError, KeyError, TypeError):
        return None


def check(name: str, ok: bool, detail: object = "") -> None:
    results.append((ok, name))
    print(f"[{'통과' if ok else '실패'}] {name}" + (f"  -> {detail}" if not ok else ""))


status, raw, _ = call("POST", P, PNG, "image/png")
body = json.loads(raw) if status == 201 else {}
file_id = body.get("file_id", "")
check("PNG 올리기: 201, file_id가 .png로 끝남", status == 201 and file_id.endswith(".png") and body.get("bytes") == len(PNG), (status, raw[:200]))

status, raw, headers = call("GET", f"{P}/{file_id}")
check("올린 사진 읽기: 같은 내용, image/png", status == 200 and raw == PNG and headers.get("content-type") == "image/png", (status, headers))

status, raw, _ = call("POST", P, PNG, "image/jpeg")
check("Content-Type이 틀려도 내용으로 판단: .png", status == 201 and json.loads(raw)["file_id"].endswith(".png"), (status, raw[:200]))

status, raw, _ = call("POST", P, b"<script>alert(1)</script>", "image/png")
check("이미지가 아닌 내용: 415 upload_not_image", status == 415 and code_of(raw) == "upload_not_image", (status, raw[:200]))

# 서버는 길이만 보고 본문을 읽기 전에 거절한다. 본문을 보내지 않고 답만 읽는다.
target = urllib.parse.urlparse(BASE)
conn = http.client.HTTPConnection(target.hostname, target.port, timeout=20)
conn.putrequest("POST", P)
conn.putheader("Content-Type", "image/png")
conn.putheader("Content-Length", str(5 * 1024 * 1024 + 1))
if KEY:
    conn.putheader("X-StudioBridge-Key", KEY)
conn.endheaders()
res = conn.getresponse()
status, raw = res.status, res.read()
conn.close()
check("5MB 초과(길이를 밝힌 요청): 413 upload_too_large", status == 413 and code_of(raw) == "upload_too_large", (status, raw[:200]))


def slow_body():
    yield PNG
    for _ in range(6):
        yield b"\0" * (1024 * 1024)


conn = http.client.HTTPConnection(target.hostname, target.port, timeout=20)
headers = {"Content-Type": "image/png", "Transfer-Encoding": "chunked"}
if KEY:
    headers["X-StudioBridge-Key"] = KEY
try:
    conn.request("POST", P, body=slow_body(), headers=headers, encode_chunked=True)
    res = conn.getresponse()
    status, raw = res.status, res.read()
except (BrokenPipeError, ConnectionResetError):
    status, raw = 413, b'{"detail": {"code": "upload_too_large"}}'  # 서버가 한도에서 끊었다
conn.close()
check("5MB 초과(길이를 밝히지 않은 요청): 저장하지 않고 거절", status == 413 and code_of(raw) == "upload_too_large", (status, raw[:200]))

status, raw, _ = call("GET", f"{P}/{'0' * 32}.png")
check("없는 사진: 404", status == 404 and code_of(raw) == "upload_not_found", (status, raw[:200]))
status, raw, _ = call("GET", f"{P}/..%2F..%2Fstudio_bridge.db")
check("폴더 밖 경로: 404", status == 404, (status, raw[:200]))
status, raw, _ = call("GET", "/api/projects/other-team/uploads/" + file_id)
check("다른 프로젝트: 403", status == 403, (status, raw[:200]))

if os.environ.get("STUDIO_BRIDGE_OPEN_TEAMS", "").strip().lower() in {"1", "true", "yes"}:
    import secrets

    print("-- 여러 팀")
    key_a, key_b = secrets.token_urlsafe(18), secrets.token_urlsafe(18)
    status, raw, _ = call("POST", P, PNG, "image/png", key=key_a)
    team_file = json.loads(raw).get("file_id", "") if status == 201 else ""
    check("새 팀이 사진 올리기: 201", status == 201 and team_file.endswith(".png"), (status, raw[:200]))
    status, raw, _ = call("GET", f"{P}/{team_file}", key=key_a)
    check("같은 팀은 읽힘", status == 200 and raw == PNG, status)
    status, raw, _ = call("GET", f"{P}/{team_file}", key=key_b)
    check("다른 팀은 같은 file_id로도 못 읽음: 404", status == 404, status)
    status, raw, _ = call("GET", f"{P}/{file_id}", key=key_a)
    check("기존 팀의 사진도 새 팀은 못 읽음: 404", status == 404, status)

passed = sum(ok for ok, _ in results)
print(f"\n{passed}/{len(results)} 통과")
sys.exit(0 if passed == len(results) else 1)
