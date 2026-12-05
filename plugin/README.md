# Studio Bridge 플러그인

Roblox Studio 장소 전체를 Studio Bridge로 보낸다. 패널에는 **보내기** 버튼 하나와 **마지막으로 보낸 시각** 한 줄만 있다.

- **보내기**를 누르면 Explorer 트리 전체와 스크립트 내용이 서버로 간다.
- 한 번이라도 보낸 장소는 다음부터 Studio에서 열 때 자동으로 한 번 보낸다.
- 서버 주소와 팀 키는 접힌 **설정** 안에 있다. 서버가 같은 PC에 있으면 건드릴 일이 없다.
- Studio 안에서는 결정·변경사항을 보여주지 않는다. 프로그램에서 본다.

파일은 `StudioBridge.lua` 하나다.

> 이 버전은 아직 실제 Studio에서 실행해 확인하지 않았다. 서버가 받는 쪽은 `server/scripts/check_tree_sync.py`로 확인했다.

## 설치

1. 서버를 켠다. (`server/README.md`)
2. Studio 상단 **Plugins** 탭 → **Plugins Folder**를 눌러 로컬 플러그인 폴더를 연다.
   - Windows: `%LOCALAPPDATA%\Roblox\Plugins`
   - macOS: `~/Documents/Roblox/Plugins`
3. `plugin/StudioBridge.lua`를 그 폴더에 복사한다.
4. Studio를 다시 열면 Plugins 탭에 **Studio Bridge** 툴바(보내기 · 패널)가 생긴다.

macOS, 저장소 최상위 폴더에서:

```bash
mkdir -p ~/Documents/Roblox/Plugins && cp plugin/StudioBridge.lua ~/Documents/Roblox/Plugins/
```

Windows PowerShell, 저장소 최상위 폴더에서:

```powershell
Copy-Item plugin\StudioBridge.lua "$env:LOCALAPPDATA\Roblox\Plugins\"
```

플러그인 코드를 고친 뒤에는 다시 복사하고 Studio를 다시 연다.

## HTTP 허용

- 처음 보낼 때 Studio가 이 플러그인의 `localhost` 접속을 허용할지 묻는다. **허용**을 누른다.
- 거절했다면 Plugins 탭 → **Manage Plugins** → Studio Bridge의 HTTP 권한에서 다시 허용한다.
- 그래도 안 되면 Game Settings → Security → **Allow HTTP Requests**를 켜 본다.
- `localhost`로 안 되면 설정의 서버 주소를 `http://127.0.0.1:8000`으로 바꿔 본다.

## 사용

1. Plugins 탭 → Studio Bridge → **보내기**. (패널의 큰 버튼도 같다)
2. 패널에 `마지막으로 보낸 시각`과 장소 이름·항목 수·스크립트 수가 나온다.
3. 프로그램의 **코드 트리** 탭에 같은 트리가 보인다. 열어 둔 화면은 10초 안에 따라온다.

| 상황 | 패널 표시 |
|---|---|
| 읽는 중 / 보내는 중 | 노란 `장소를 읽는 중...`, `보내는 중... (2/3)` |
| 끝까지 보냄 | 초록 `마지막으로 보낸 시각`과 장소 이름·항목 수·스크립트 수. 자동이면 `(자동)` |
| 서버 꺼짐·HTTP 거절·주소 오류 | 빨간 `보내지 못했습니다`와 이유, 그리고 전에 보낸 시각 |
| 팀 키 없음·틀림 (401) | 빨간 `서버 오류 401`과 "설정에 팀 키를 넣으세요" |
| 아직 게시하지 않은 장소 | 보내기는 되지만 `자동으로 보내지 않습니다` 안내가 붙는다 |

실패한 전송은 서버에 반쯤 저장되지 않는다. 서버는 마지막 조각까지 받아야 최신본을 바꾼다.

## 자동으로 보내는 조건

"이 장소를 보낸 적이 있다"는 장소(PlaceId)마다 따로 기억한다. 다른 게임을 열었을 때 그 트리가 프로젝트를 덮어쓰지 않게 하기 위해서다.

- 보낸 적 있는 장소: Studio에서 열고 약 5초 뒤 한 번 보낸다. 그 뒤로는 바뀔 때마다 **보내기**를 누른다.
- 보낸 적 없는 장소: 자동으로 보내지 않는다.
- 아직 게시하지 않은 장소(PlaceId 0): 서로 구분할 수 없어 기억하지 않는다. 매번 버튼으로 보낸다.

## 무엇을 보내는가

Explorer에 보이는 서비스와 그 아래 전부다: Workspace, Players, Lighting, MaterialService, ReplicatedFirst, ReplicatedStorage, ServerScriptService, ServerStorage, StarterGui, StarterPack, StarterPlayer, Teams, SoundService, TextChatService.

| 값 | 내용 |
|---|---|
| 부모·이름·클래스 | 모든 항목. 이름은 80자를 넘으면 자른다 |
| 줄 수·지문 | 스크립트만. 편집기에서 저장하지 않은 수정까지 포함한 현재 내용 기준 |
| 스크립트 내용 | 스크립트당 256KB까지. 넘거나 읽을 수 없으면 내용 없이 구조만 보낸다 |

**스크립트 내용은 프로그램 화면에 나오지 않는다.** 서버만 보관하고(가장 최근에 보낸 것만), 누군가 코드 트리에서 "AI로 정리"를 실행할 때 AI에게만 넘어간다.

보내지 않는 것: 위치·크기·색 같은 속성, attribute, 편집 화면의 카메라.

## 그 밖의 동작

- 플레이 테스트(Play·Run) 중에는 동작하지 않는다.
- 큰 장소는 여러 요청으로 나눠 보낸다(요청 하나에 항목 5,000개 또는 약 700KB까지). 항목은 100,000개까지 보낸다.
- 팀 키는 이 PC의 플러그인 설정에만 저장하고 헤더(`X-StudioBridge-Key`)로만 보낸다. 화면에 다시 보여주지 않는다.

## 알려진 한계

- Studio 항목에는 고정 ID가 없다. 이름 변경·이동은 프로그램이 폴더 안의 내용을 보고 알아맞힌다. (`web/README.md`의 코드 트리)
