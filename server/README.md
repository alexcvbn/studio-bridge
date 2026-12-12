# Studio Bridge 서버

서버가 하는 일은 세 가지다.

| 일 | 파일 | 주소 |
|---|---|---|
| Studio 플러그인이 보낸 **트리와 스크립트 내용**을 받아 보관 | `app/tree.py` | `/api/projects/studio-bridge/tree…` |
| 기획방·채팅의 **사진** 보관 | `app/uploads.py` | `/api/projects/studio-bridge/uploads…` |
| 코드 트리의 **AI 묶기 제안** | `app/grouping.py` | `/api/projects/studio-bridge/tree/groups…` |
| 코드 트리에서 고른 **스크립트 하나의 원문**(읽기 전용) | `app/tree.py` | `/api/projects/studio-bridge/tree/source/{노드 번호}?sync_id=…` |

캔버스·항목·채팅·묶음은 이 서버가 아니라 동기화 서버(`sync/`)에 있다. 기능·자료·결정을 다루던 API는 없앴다(DB의 옛 표는 지우지 않고 쓰지 않는다).

## 혼자 쓸 때 (로컬 모드)

준비: uv, Node.js. 저장소 최상위 폴더에서 명령 하나로 서버·동기화·웹을 같이 켠다.

```bash
node start.cjs
```

`✔ 모두 켜졌습니다`가 나오면 http://localhost:5173 을 연다. 끌 때는 그 창에서 `Ctrl + C` 한 번. 줄 앞의 `[서버]` `[동기화]` `[웹]`이 어느 쪽 출력인지 알려 준다.
포트(8000·1234·5173)를 이미 쓰고 있으면 켜지 않고 어느 포트인지 알려 준다. 하나가 먼저 꺼지면 나머지도 끈다.

하나씩 따로 켜려면 터미널 세 개에서:

```bash
cd server && uv sync && uv run python -m app.serve
```

```bash
cd sync && npm install && npm start
```

```bash
cd web && npm install && npm run dev
```

브라우저에서 http://localhost:5173 을 연다. 서버 확인: http://127.0.0.1:8000/api/health → `{"status":"ok"}`

## 두 컴퓨터가 같이 쓸 때 (공유 모드)

한 PC(서버 PC)가 위 세 가지를 띄우고, 다른 PC는 브라우저와 Studio만 쓴다.
**다른 PC의 `localhost`는 서버 PC가 아니다.** 주소는 모두 서버 PC의 IP로 맞춘다.

| 모드 | 조건 | 열리는 주소 | 접근 |
|---|---|---|---|
| 로컬 | `STUDIO_BRIDGE_TEAM_KEY` 없음 | 127.0.0.1만 | 서버 PC에서 온 요청만. 다른 PC는 403 `local_only` |
| 공유 | `STUDIO_BRIDGE_TEAM_KEY`에 8자 이상 키 | 0.0.0.0 (같은 네트워크) | 팀 키가 맞아야 함. 없으면 401 `team_key_required`, 틀리면 401 `team_key_invalid` |

팀 키는 서버를 띄우는 사람이 정해 팀원에게 따로 알린다. 문서·이슈·화면 녹화에 적지 않는다.

가장 쉬운 방법: `server/.env`에 `STUDIO_BRIDGE_TEAM_KEY=<팀 키>` 한 줄을 넣고 `node start.cjs`. 셋 다 공유 모드로 켜진다(동기화에 같은 키, 웹은 `dev:shared`).

따로 켜려면 아래 `<팀 키>`를 실제 키로 바꾼다.

```bash
cd server && STUDIO_BRIDGE_TEAM_KEY='<팀 키>' uv run python -m app.serve
```

```bash
cd sync && STUDIO_BRIDGE_TEAM_KEY='<팀 키>' npm start
```

```bash
cd web && npm run dev:shared
```

Windows PowerShell은 각 터미널에서 `$env:STUDIO_BRIDGE_TEAM_KEY = '<팀 키>'`를 먼저 실행한다.

서버 PC 방화벽에서 **8000(서버·Studio), 5173(웹), 1234(실시간)** 의 들어오는 연결을 같은 네트워크에 한해 허용한다. 공용 Wi-Fi나 인터넷에 열지 않는다.

| 다른 PC에서 | 넣을 주소 | 팀 키 넣는 곳 |
|---|---|---|
| 웹 | 브라우저에서 `http://<서버 PC IP>:5173` | 오른쪽 위 톱니바퀴 → 팀 키 → 저장하고 다시 연결 |
| Studio 플러그인 | 패널 **설정**의 서버 주소에 `http://<서버 PC IP>:8000` | 같은 곳의 팀 키 칸 → Enter → 연결 확인 |

| 증상 | 원인 | 해결 |
|---|---|---|
| 웹 "서버 연결 실패 (502)" | 웹은 떠 있지만 서버가 꺼짐 / 포트 다름 | 서버 실행. 포트를 바꿨으면 웹을 띄울 때 `STUDIO_BRIDGE_API_TARGET=http://127.0.0.1:포트` |
| 웹이 아예 열리지 않음 | `npm run dev`(이 PC만)로 띄움, 방화벽 | `npm run dev:shared`, 5173 허용 |
| 위 막대에 빨간 "접속 거절: 팀 키…" | 키 미입력·오타 | 톱니바퀴에서 키 다시 저장 |
| 위 막대에 빨간 "실시간 서버에 연결할 수 없음" | sync 꺼짐, sync를 키 없이 띄움, 1234 방화벽 | sync를 같은 키로 `npm start`, 1234 허용 |
| Studio `HttpError: ConnectFail` | 주소가 `localhost`, 서버가 로컬 모드, 8000 방화벽 | 서버 PC IP로 바꾸고 공유 모드로 실행 |
| Studio `서버 오류 401` | 팀 키 없음·틀림 | 플러그인 설정에 팀 키 입력 |

거절할 때 서버는 사유 코드·보낸 곳 IP·경로만 기록한다. 키 값은 기록하지 않는다.

## AI 묶기 (선택)

코드 트리의 "AI로 정리"는 서버에 Anthropic API 키가 있을 때만 동작한다. 키가 없어도 나머지는 모두 된다.

1. https://console.anthropic.com → **API Keys** → **Create Key**로 키를 만든다. Claude 구독과 별개로 **Billing**에서 크레딧을 충전해야 한다.
2. server 폴더에서 예시 파일을 복사하고, 열어서 `ANTHROPIC_API_KEY=` 뒤에 키를 붙여 넣는다.

```bash
cd server && cp .env.example .env && open -e .env
```

3. 서버를 다시 켠다. 시작할 때 `AI로 정리: 사용 가능 (AI 키 있음)`이 나오면 된 것이다(키 값은 출력하지 않는다).

`server/.env`는 Git에 올라가지 않는다. 터미널에서 직접 준 환경변수가 있으면 그 값이 우선이다. `.env`의 키를 잠깐 끄려면 `ANTHROPIC_API_KEY= uv run python -m app.serve`처럼 빈 값으로 띄운다. 팀 키(`STUDIO_BRIDGE_TEAM_KEY`)도 같은 파일에 넣을 수 있다.

- 모델은 `claude-opus-5-5`. 트리 구조와 스크립트 앞부분(스크립트당 4,000자, 전체 40만 자까지)을 보내고 묶음 제안을 정해진 모양으로 받는다.
- **실행하면 스크립트 내용이 Anthropic으로 전송되고 비용이 청구된다.** 화면이 먼저 분량과 예상 비용을 보여주고 확인을 받는다.
- AI는 제안만 한다. 화면에서 고르고 "적용"을 눌러야 묶음이 생긴다. 이미 있는 묶음과 그 안의 폴더는 제안에서 빠진다.
- API 키는 서버 PC의 `server/.env`(또는 환경변수)에만 둔다. 웹·플러그인·Git·채팅에 넣지 않는다.

## API

모든 주소는 `/api/projects/studio-bridge` 아래다. 다른 project_id는 403 `project_forbidden`.

| 주소 | 내용 |
|---|---|
| `GET /access` | 연결 확인. `{"project_id":"studio-bridge","mode":"shared"\|"local"}` |
| `POST /tree/sync` | 플러그인이 트리를 조각으로 나눠 보낸다. 마지막 조각까지 모여야 최신본이 바뀐다 (모양은 `app/tree.py` 맨 위) |
| `GET /tree` | 가장 최근 트리. **스크립트 내용은 싣지 않는다.** 받은 적이 없으면 `sync`가 null |
| `GET /tree/syncs` | 남아 있는 동기화 목록(최근 5개, 본문 없음) |
| `POST /uploads` | 본문이 이미지 파일 그대로. 5MB 이하 JPEG·PNG·WebP·GIF. `{"file_id","bytes"}` |
| `GET /uploads/{file_id}` | 올린 이미지 |
| `GET /tree/groups/status` | AI 키가 있는지 `{"configured": true\|false}` |
| `POST /tree/groups/estimate` | 보낼 분량(토큰)과 예상 비용. 과금 없음 |
| `POST /tree/groups/suggest` | AI에게 묶음 제안을 받는다. **과금됨** |

`/api/health`는 키 없이 200이고 제품 데이터를 싣지 않는다.

## 저장 위치

| 내용 | 위치 | 바꾸는 환경변수 |
|---|---|---|
| 트리·스크립트 내용 | `server/studio_bridge.db` | `STUDIO_BRIDGE_DB` |
| 사진 | `server/uploads/` | `STUDIO_BRIDGE_UPLOADS` |
| 캔버스·항목·채팅·묶음 | `sync/data/` | `YPERSISTENCE` (sync) |

셋 다 Git에 올리지 않는다. 스크립트 내용은 가장 최근 동기화 것만 남기고, 동기화 기록은 5개까지 남긴다.
백업은 서버 세 개를 모두 끄고 위 세 곳을 통째로 복사한다.

## 검사

임시 DB로 띄운 서버에 실제 요청을 보낸다. 실제 데이터를 건드리지 않는다. AI 호출은 하지 않는다(과금 없음).

```bash
cd server
ANTHROPIC_API_KEY= STUDIO_BRIDGE_DB=/tmp/sb.db STUDIO_BRIDGE_UPLOADS=/tmp/sb-uploads STUDIO_BRIDGE_PORT=8766 uv run python -m app.serve
```

(`ANTHROPIC_API_KEY=`는 `.env`에 키가 있어도 검사용 서버에서는 AI를 꺼 두려는 것이다. `check_grouping.py`는 키 없는 서버를 기대한다.)

다른 터미널(server 폴더):

```bash
uv run python scripts/check_tree_sync.py http://127.0.0.1:8766
uv run python scripts/check_uploads.py http://127.0.0.1:8766
uv run python scripts/check_grouping.py http://127.0.0.1:8766
uv run python scripts/check_access.py http://127.0.0.1:8766
```

공유 모드로 검사하려면 서버와 검사 양쪽에 같은 `STUDIO_BRIDGE_TEAM_KEY`를 준다. 검사는 키 값을 출력하지 않는다.

실시간 쪽(두 사람 사이에서 항목·채팅·묶음이 도착하고 서로 지우지 않는지)은 sync 폴더에서 확인한다. 임시 폴더와 1247번 포트를 쓴다.

```bash
cd sync && node check-converge.cjs
```

2026-12-04 확인 결과 (macOS 1대, 임시 DB·임시 키): 로컬 모드 `check_tree_sync` 17/17, `check_uploads` 9/9, `check_grouping` 12/12, `check_access` 4/4. 공유 모드 `check_access` 9/9, `check_tree_sync` 17/17, `check_uploads` 9/9. `check-converge.cjs` 10/10.
아직 확인하지 않은 것: 실제 Studio에서 플러그인 실행, 실제 AI 호출, 두 대의 PC 사이 접속.
