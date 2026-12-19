# Studio Bridge

게임 기획자용 협업 도구. 기획방(캔버스)에서 같이 기획하면, AI가 그 기획을 기능 명세로 정리한다.
사람이 명세를 읽고 안 정한 것에 답하면, AI 에이전트가 명세용 MCP로 명세를 읽고 Roblox Studio에 구현한 뒤 결과를 명세에 돌려 적는다.

기획 → 명세 → 안 정한 것에 답 → AI가 구현 → 구현하며 정한 것을 명세에 반영 → Studio에서 플레이 → 기획 수정 → 반복

## 최종 발표 자료 및 프로젝트 매뉴얼

- 발표 자료 (PPT): [`outputs/StudioBridge_최종발표.pptx`](outputs/StudioBridge_최종발표.pptx)
- 프로젝트 매뉴얼 (Word): [`outputs/StudioBridge_프로젝트매뉴얼.docx`](outputs/StudioBridge_프로젝트매뉴얼.docx)

## 실행

저장소 최상위 폴더에서 `node start.cjs` → http://localhost:5173
(자세한 내용은 `server/README.md`, `sync/README.md`, `mcp/README.md`)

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
| [Anthropic Python SDK](https://github.com/anthropics/anthropic-sdk-python) | AI 기능 명세 정리 | Apache-2.0 |

화면 구성은 FigJam(아래쪽 도구 막대, 떠 있는 카드), Milanote(종이 같은 카드), Codecks(덱처럼 묶은 카드)의 배치 방식을 참고했다. 이 서비스들의 코드·이미지·아이콘은 쓰지 않았다.
