# desktop · Studio Bridge 데스크톱 앱

웹 화면(`web/`)을 Electron 창에 띄운다. 서버(`server/`)와 동기화 서버(`sync/`)는 앱에 들어 있지 않고,
이 PC나 팀 서버에 따로 켜져 있어야 한다.

## 실행

```bash
npm install
node node_modules/electron/install.js   # npm이 설치 스크립트를 막았을 때 한 번만
npm run dev      # 웹을 빌드하고 창을 연다
npm run check    # 앱 안 서버와 설정 확인
npm run build:mcp  # 명세용 MCP를 파일 하나로 묶는다 (build/mcp/server.mjs). 개발 모드에서 에이전트 연결을 쓰려면 필요
npm run pack     # out/ 아래에 앱으로 묶는다 (설치 파일 없이)
npm run dist     # 지금 PC용 설치 파일을 만든다: Mac에서는 dmg(arm64·x64), Windows에서는 exe(x64)
npm run dist:win # Mac에서 Windows exe도 만들 때 (Mac dmg는 Mac에서만 만들 수 있다)
npm run icon     # assets/icon.svg를 고친 뒤 icon.png를 다시 그린다
```

## 접속할 서버 주소

기본값은 팀이 클라우드에 올려 둔 서버다(`desktop/settings.cjs`의 `TEAM_HOST`, 올리는 방법은 `deploy/`). 처음 깐 사람은 팀 키만 넣으면 된다.
이 PC에서 켠 서버(`node start.cjs`)를 쓰려면 화면의 주소 칸을 비우고 저장한다. 바꾸는 방법은 셋.

- 화면의 설정 → "서버 주소"에 주소 하나를 넣고 "저장하고 다시 시작".
  - 다른 네트워크: 서버 PC에서 `node start.cjs --share`가 알려 주는 `https://….trycloudflare.com` 주소. (`server/README.md`의 "다른 네트워크에서도 접속하기")
  - 같은 네트워크: 서버를 켠 컴퓨터의 IP. 서버는 8000번, 실시간은 1234번으로 붙는다. IPv6 주소도 그대로 넣으면 된다. 포트를 바꿔 쓸 때는 아래 두 방법으로.
- 환경 변수 `STUDIO_BRIDGE_API_URL`, `STUDIO_BRIDGE_SYNC_URL`
- 사용자 데이터 폴더의 `settings.json` (Mac: `~/Library/Application Support/Studio Bridge/settings.json`)

```json
{ "apiUrl": "http://192.168.0.10:8000", "syncUrl": "ws://192.168.0.10:1234" }
```

팀 키는 화면의 설정(연결 패널)에서 넣는다.

## AI 에이전트에 연결

설정(톱니바퀴) → "AI 에이전트" → **에이전트에 연결**. 앱이 Claude Code에 명세용 MCP(`studio-bridge-spec`)를 사용자 범위로 등록한다.
그 뒤 새로 연 Claude Code에서 명세를 읽을 수 있다. 터미널에서 `claude mcp add`를 칠 필요가 없다.

- MCP는 앱에 들어 있고, 에이전트가 앱의 실행 파일을 Node로 돌려 켠다. PC에 Node가 없어도 된다.
- 등록 내용에는 동기화 주소와 팀 키를 넣지 않는다. 앱의 사용자 데이터 폴더에 있는 `agent-connection.json`(나만 읽을 수 있음)에 두고 MCP가 켜질 때 읽는다.
- 앱을 다른 폴더로 옮기면 "다시 연결 필요"로 바뀐다. 다시 연결을 누르면 된다.
- Claude Code가 설치돼 있어야 한다. 다른 에이전트(Cursor 등)는 아직 지원하지 않는다.

## 구조

- `main.cjs` 창을 만든다. 화면 코드는 Node 기능을 쓰지 못한다(격리, 샌드박스).
- `local-server.cjs` 127.0.0.1의 빈 포트에서 화면을 내주고 `/api`를 서버로 넘긴다.
- `preload.cjs` 화면에 동기화 서버 주소와 에이전트 연결 기능만 알려 준다.
- `settings.cjs` 서버 주소를 정한다.
- `agent.cjs` Claude Code에 명세용 MCP를 등록하고 지운다.

## 설치 파일

서명이 없어서 처음 열 때 경고가 뜬다.

- Mac: 앱을 응용 프로그램 폴더로 옮긴 뒤 우클릭 → 열기. 막히면 시스템 설정 → 개인정보 보호 및 보안 → "그래도 열기".
- Windows: "Windows의 PC 보호" 창에서 추가 정보 → 실행.

2026-12-18 확인: Mac(arm64) dmg에서 꺼낸 앱이 열리고, 서버·실시간 연결, 에이전트 연결, 다시 켜도 저장한 값이 남는 것까지 확인.
2026-12-19 확인: Windows 11 PC에서 `npm run dist`로 exe를 만들고, 앱이 열리고 서버·실시간에 연결되는 것, 메뉴 줄 없이 한글 글꼴이 깨끗한 것까지 확인. 맥 앱에서 Windows PC의 `node start.cjs --share` 주소로 들어가 실시간으로 그린 것이 오가는 것도 확인.
2026-12-19 확인: Windows 11 PC에서 `feat/spec`(8dcd43a)으로 만든 설치 파일(`out\StudioBridge-0.1.0-win-x64.exe`)을 `/S`로 설치하면 `%LOCALAPPDATA%\Programs\studio-bridge-desktop`에 깔리고 시작 메뉴 바로가기·제거 프로그램이 등록된다(바탕화면 바로가기는 없다). 설치한 앱이 열리고, 같은 빌드의 앱 실행 파일(`out\win-unpacked`)로 켠 명세용 MCP가 응답하고, 기본 팀 서버의 `/api/health`와 실시간 포트(1234)에 닿는 것까지 확인.
2026-12-19 확인: Mac에서도 확인(팀원 보고).
