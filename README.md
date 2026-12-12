# Studio Bridge

Roblox Studio와 기획 보드를 잇는 게임 기획자용 협업 도구.
기획방(캔버스)에서 같이 기획하고, 코드 트리에서 Studio의 스크립트를 기획과 묶어 본다.

## 실행

저장소 최상위 폴더에서 `node start.cjs` → http://localhost:5173
(자세한 내용은 `server/README.md`, `sync/README.md`, `plugin/README.md`)

## 사용한 오픈소스

| 이름 | 쓰는 곳 | 라이선스 |
|---|---|---|
| [React](https://github.com/facebook/react) | 웹 화면 | MIT |
| [React Flow (@xyflow/react)](https://github.com/xyflow/xyflow) | 기획방 캔버스 | MIT |
| [Yjs](https://github.com/yjs/yjs), [y-websocket](https://github.com/yjs/y-websocket) | 실시간 동기화 | MIT |
| [Lucide](https://github.com/lucide-icons/lucide) (lucide-react) | 아이콘 | ISC (일부 아이콘 MIT) |
| [Vite](https://github.com/vitejs/vite) | 웹 빌드 | MIT |
| [Pretendard](https://github.com/orioncactus/pretendard) | 글꼴 (`web/public/fonts`) | SIL OFL 1.1 (`web/public/fonts/Pretendard-OFL.txt`) |
| [FastAPI](https://github.com/fastapi/fastapi) | 서버 | MIT |
| [Uvicorn](https://github.com/encode/uvicorn) | 서버 실행 | BSD-3-Clause |
| [SQLAlchemy](https://github.com/sqlalchemy/sqlalchemy) | 서버 DB | MIT |
| [Anthropic Python SDK](https://github.com/anthropics/anthropic-sdk-python) | 코드 트리 AI 묶기 | Apache-2.0 |

화면 구성은 FigJam(아래쪽 도구 막대, 떠 있는 카드), Milanote(종이 같은 카드), Codecks(덱처럼 묶은 카드)의 배치 방식을 참고했다. 이 서비스들의 코드·이미지·아이콘은 쓰지 않았다.
