# Studio Bridge 서버

서버가 하는 일은 두 가지다.

| 일 | 파일 | 주소 |
|---|---|---|
| 기획방·채팅의 **사진** 보관 | `app/uploads.py` | `/api/projects/studio-bridge/uploads…` |
| 기획방을 읽고 쓰는 **AI 기능 명세 제안** | `app/spec.py` | `/api/projects/studio-bridge/spec…` |

캔버스·항목·채팅·기능 명세는 이 서버가 아니라 동기화 서버(`sync/`)에 있다. Studio 트리를 받던 API와 코드 묶기는 없앴다(DB의 옛 표는 지우지 않고 쓰지 않는다).
구현은 앱 밖의 AI 에이전트가 한다. 에이전트는 명세용 MCP(`mcp/README.md`)로 명세를 읽고 결과를 돌려 적는다.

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

한 PC(서버 PC)가 위 세 가지를 띄우고, 다른 PC는 브라우저만 쓴다.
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

서버 PC 방화벽에서 **8000(서버), 5173(웹), 1234(실시간)** 의 들어오는 연결을 같은 네트워크에 한해 허용한다. 공용 Wi-Fi나 인터넷에 열지 않는다.

| 다른 PC에서 | 넣을 주소 | 팀 키 넣는 곳 |
|---|---|---|
| 웹 | 브라우저에서 `http://<서버 PC IP>:5173` | 오른쪽 위 톱니바퀴 → 팀 키 → 저장하고 다시 연결 |

| 증상 | 원인 | 해결 |
|---|---|---|
| 웹 "서버 연결 실패 (502)" | 웹은 떠 있지만 서버가 꺼짐 / 포트 다름 | 서버 실행. 포트를 바꿨으면 웹을 띄울 때 `STUDIO_BRIDGE_API_TARGET=http://127.0.0.1:포트` |
| 웹이 아예 열리지 않음 | `npm run dev`(이 PC만)로 띄움, 방화벽 | `npm run dev:shared`, 5173 허용 |
| 위 막대에 빨간 "접속 거절: 팀 키…" | 키 미입력·오타 | 톱니바퀴에서 키 다시 저장 |
| 위 막대에 빨간 "실시간 서버에 연결할 수 없음" | sync 꺼짐, sync를 키 없이 띄움, 1234 방화벽 | sync를 같은 키로 `npm start`, 1234 허용 |

### 다른 네트워크에서도 접속하기 (인터넷 주소)

서버 PC에서 [cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/)를 한 번 설치하고(Mac `brew install cloudflared`, Windows `winget install --id Cloudflare.cloudflared`) 최상위 폴더에서:

```bash
node start.cjs --share
```

- 서버·동기화·웹을 켜고 `https://….trycloudflare.com` 주소를 보여 준다. 팀원은 데스크톱 앱 설정의 서버 주소와 팀 키에 넣는다. 네트워크가 달라도 되고, 팀원 PC에는 따로 설치할 것이 없다.
- `server/.env`에 팀 키가 없으면 새로 만들어 적는다. 키 값은 화면에 나오지 않으니 파일에서 확인한다. 인터넷에 열 때는 12자 이상이어야 한다.
- 서버 PC의 앱은 서버 주소를 비워 두고 팀 키만 넣는다.
- 주소는 켤 때마다 바뀌고, 터미널을 끄면 닫힌다. 서버 PC가 잠들어도 끊긴다.
- 주소가 나온 뒤 실제로 열리기까지 1~3분 걸릴 수 있다. 창에 "접속 주소" 상자가 뜰 때까지 기다린다(최대 4분). 계속 안 열리면 Ctrl+C 뒤 터널 방식을 바꿔 다시 켠다: Windows PowerShell `$env:STUDIO_BRIDGE_TUNNEL_PROTOCOL='http2'; node start.cjs --share`, Mac `STUDIO_BRIDGE_TUNNEL_PROTOCOL=http2 node start.cjs --share`
- Windows에서 이 PC 브라우저로만 주소가 안 열리면 `ipconfig /flushdns`를 한 번 실행한다.
- 이 방식에서는 서버를 127.0.0.1에만 연다. 같은 네트워크의 팀원도 인터넷 주소로 들어온다. 방화벽이나 공유기는 건드리지 않는다.
- 두 서버가 키 없는 요청을 거절하는 것을 확인한 뒤에만 주소를 연다. 중계 확인: `node share-check.cjs`
- Cloudflare 임시 주소는 시험·개발용이라 항상 켜져 있다는 보장이 없고, 동시에 처리 중인 요청은 200개까지다. 트래픽은 Cloudflare를 지나간다.

거절할 때 서버는 사유 코드·보낸 곳 IP·경로만 기록한다. 키 값은 기록하지 않는다.

## AI로 명세 정리 (선택)

명세 화면의 "AI로 정리"는 서버에 Anthropic API 키가 있을 때만 동작한다. 키가 없어도 명세는 손으로 적을 수 있다.

1. https://console.anthropic.com → **API Keys** → **Create Key**로 키를 만든다. Claude 구독과 별개로 **Billing**에서 크레딧을 충전해야 한다.
2. server 폴더에서 예시 파일을 복사하고, 열어서 `ANTHROPIC_API_KEY=` 뒤에 키를 붙여 넣는다.

```bash
cd server && cp .env.example .env && open -e .env
```

3. 서버를 다시 켠다. 시작할 때 `AI로 정리: 사용 가능 (AI 키 있음)`이 나오면 된 것이다(키 값은 출력하지 않는다).

`server/.env`는 Git에 올라가지 않는다. 터미널에서 직접 준 환경변수가 있으면 그 값이 우선이다. `.env`의 키를 잠깐 끄려면 `ANTHROPIC_API_KEY= uv run python -m app.serve`처럼 빈 값으로 띄운다. 팀 키(`STUDIO_BRIDGE_TEAM_KEY`)도 같은 파일에 넣을 수 있다.

- 모델은 `claude-opus-5-5`. 화면이 캔버스와 채팅을 글로 풀어 보내고(구역 안의 항목, 화살표, 코멘트, 채팅), 기능 명세 제안을 정해진 모양으로 받는다. 사진의 내용은 읽지 못한다.
- **실행하면 캔버스와 채팅의 글이 Anthropic으로 전송되고 비용이 청구된다.** 화면이 먼저 분량과 예상 비용을 보여주고 확인을 받는다.
- AI는 제안만 한다. 새 기능과 바뀐 기능만 보여 주고, 화면에서 고르고 "적용"을 눌러야 명세에 들어간다.
- API 키는 서버 PC의 `server/.env`(또는 환경변수)에만 둔다. 웹·Git·채팅에 넣지 않는다.

## API

모든 주소는 `/api/projects/studio-bridge` 아래다. 다른 project_id는 403 `project_forbidden`.

| 주소 | 내용 |
|---|---|
| `GET /access` | 연결 확인. `{"project_id":"studio-bridge","mode":"shared"\|"local"}` |
| `POST /uploads` | 본문이 이미지 파일 그대로. 5MB 이하 JPEG·PNG·WebP·GIF. `{"file_id","bytes"}` |
| `GET /uploads/{file_id}` | 올린 이미지 |
| `GET /spec/status` | AI 키가 있는지 `{"configured": true\|false}` |
| `POST /spec/estimate` | 보낼 분량(토큰)과 예상 비용. 과금 없음 |
| `POST /spec/suggest` | AI에게 기능 명세 제안을 받는다. **과금됨** (모양은 `app/spec.py` 맨 위) |

`/api/health`는 키 없이 200이고 제품 데이터를 싣지 않는다.

## 저장 위치

| 내용 | 위치 | 바꾸는 환경변수 |
|---|---|---|
| 사진 | `server/uploads/` | `STUDIO_BRIDGE_UPLOADS` |
| 캔버스·항목·채팅·기능 명세 | `sync/data/` | `YPERSISTENCE` (sync) |

둘 다 Git에 올리지 않는다. (`server/studio_bridge.db`에는 프로젝트 이름만 들어 있다.)
백업은 서버 세 개를 모두 끄고 위 두 곳을 통째로 복사한다.

## 검사

임시 DB로 띄운 서버에 실제 요청을 보낸다. 실제 데이터를 건드리지 않는다. AI 호출은 하지 않는다(과금 없음).

```bash
cd server
ANTHROPIC_API_KEY= STUDIO_BRIDGE_DB=/tmp/sb.db STUDIO_BRIDGE_UPLOADS=/tmp/sb-uploads STUDIO_BRIDGE_PORT=8766 uv run python -m app.serve
```

(`ANTHROPIC_API_KEY=`는 `.env`에 키가 있어도 검사용 서버에서는 AI를 꺼 두려는 것이다.)

다른 터미널(server 폴더):

```bash
uv run python scripts/check_uploads.py http://127.0.0.1:8766
uv run python scripts/check_access.py http://127.0.0.1:8766
```

공유 모드로 검사하려면 서버와 검사 양쪽에 같은 `STUDIO_BRIDGE_TEAM_KEY`를 준다. 검사는 키 값을 출력하지 않는다.

실시간 쪽(두 사람 사이에서 항목·채팅이 도착하고 서로 지우지 않는지)은 sync 폴더에서 확인한다. 임시 폴더와 1247번 포트를 쓴다.

```bash
cd sync && node check-converge.cjs
```

아직 확인하지 않은 것: 두 대의 PC 사이 접속.
