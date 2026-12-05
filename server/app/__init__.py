"""서버를 시작할 때 server/.env 파일이 있으면 읽는다.

    ANTHROPIC_API_KEY=sk-ant-...
    STUDIO_BRIDGE_TEAM_KEY=팀에서 정한 키

- 한 줄에 `이름=값` 하나. 빈 줄과 #으로 시작하는 줄은 건너뛴다. 값의 앞뒤 따옴표는 뗀다.
- 터미널에서 이미 준 값이 있으면 그 값이 우선이다. (`ANTHROPIC_API_KEY= uv run ...`처럼 빈 값으로 주면 .env의 키를 끌 수 있다)
- .env는 Git에 올리지 않는다. 값은 어디에도 출력하지 않는다.
"""

import os
from pathlib import Path

ENV_FILE = Path(__file__).resolve().parent.parent / ".env"


def load_env_file(path: Path = ENV_FILE) -> list[str]:
    """읽어서 새로 넣은 이름들을 돌려준다. 값은 돌려주지 않는다."""
    if not path.is_file():
        return []
    loaded: list[str] = []
    for raw in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.removeprefix("export ").split("=", 1)
        name, value = name.strip(), value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        if not name or name in os.environ:
            continue
        os.environ[name] = value
        loaded.append(name)
    return loaded


# 다른 모듈이 환경변수를 읽기 전에 먼저 실행된다.
LOADED_FROM_ENV_FILE = load_env_file()
