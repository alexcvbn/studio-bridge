# Bonk the Boss

Studio Bridge 시연용 Roblox 게임. 기획방의 세 캔버스(1차·2차·3차 회의)에서 정한 내용을 그대로 만들었다.

> 공은 알아서 튕긴다. 나는 쏘는 방향과 스킬 타이밍만 정한다.

보스와 부딪혀 싸우고, 보스를 잡으면 떨어지는 덩어리를 기지로 들고 와 3개 모으면 그 보스의 스킬이 열린다.

> 아직 실제 Roblox Studio에서 실행해 확인하지 않았다. 아래 "검사"는 Studio 밖에서 돌린 것이다.

## 열기

1. `BonkTheBoss.rbxlx`를 더블클릭하거나 Studio의 **File → Open from File**로 연다.
2. **Play**(F5)를 누른다. 맵은 시작할 때 코드가 짓는다(편집 화면의 Workspace는 비어 있다).

place 파일이 열리지 않으면 `BonkInstaller.lua`를 로컬 플러그인 폴더(macOS `~/Documents/Roblox/Plugins`)에 넣고, 빈 Baseplate 장소에서 Plugins 탭의 **Bonk 설치**를 누른다.

## 하는 법

| 하고 싶은 것 | 방법 |
|---|---|
| 보스전 참가 | 아레나 앞의 빛나는 발판에 서 있는다. 15초마다 한 판이 시작된다 |
| 공 쏘기 | 화면을 누른 채 당겼다 놓는다. 당긴 반대쪽으로 나간다 |
| 돌진 | 공이 굴러가는 중에 같은 동작. 돌진 중에 부딪히면 강타(2배로 주고 절반만 받는다) |
| 보스 스킬 | E 또는 화면의 버튼. 화염처럼 방향이 있는 스킬은 누른 뒤 당겼다 놓는다 |
| 강화 | 내 기지의 강화대에서 E. 체력·공격력은 상한 없음, 속도는 10단계까지 |
| 덩어리 | 보스 체력의 10% 이상 깎고 이기면 아레나 옆에 떨어진다. 주워서 내 기지 진열대에 올린다 |
| 보스 스킬 바꾸기 | 내 기지의 공 거치대에서 E |

시연할 때 바로 강화해 보려면 `Config`의 `StartCoins`를 올린다.

## 구조

| 위치 | 내용 | 기획 캔버스 |
|---|---|---|
| `ReplicatedStorage/Bonk/Config` | 밸런스 숫자 전부 | 3차 |
| `ReplicatedStorage/Bonk/Combat/ArenaSim` | 충돌 규칙, 한 판의 계산 | 2차 · 충돌 규칙 |
| `ReplicatedStorage/Bonk/Combat/Bosses` | 방패 보스, 불 보스의 패턴 | 2차 · 보스 1, 2 |
| `ReplicatedStorage/Bonk/Combat/Skills` | 돌진, 순간 무적, 화염 | 2차 · 스킬 |
| `ServerScriptService/Bonk/Arena` | 15초마다 시작하는 보스전 진행과 보상 | 2차 · 보스전 한 판 |
| `ServerScriptService/Bonk/Loot` | 덩어리 떨어뜨리기, 들고 나르기 | 2차 · 보스전 한 판 |
| `ServerScriptService/Bonk/Base` | 기지: 거치대, 강화대, 진열대 | 3차 · 내 기지, 강화 |
| `ServerScriptService/Bonk/Map` | 로비 → 방패 아레나 → 불 아레나 → 잠긴 문 | 3차 · 맵 |
| `ServerScriptService/Bonk/Player` | 코인, 강화 단계, 모은 덩어리 | 3차 · 강화 |
| `StarterPlayerScripts/Bonk` | 당겼다 놓기 조준, 위에서 보는 카메라, 화면 표시 | 1차 · 한 줄 컨셉 |

## 고치기

`src/` 아래의 `.luau` 파일을 고친 뒤 다시 묶는다.

```bash
node demo/bonk-the-boss/build.cjs
```

## 검사

```bash
node demo/bonk-the-boss/test/run.cjs
```

- **전투 규칙**: 평소 충돌, 강타, 방패, 불길, 무적, 화염, 판의 끝. 자동 플레이로 본 밸런스도 찍는다.
- **전체 흐름**: 가짜 Roblox 환경(`test/mock.luau`)에서 서버와 클라이언트 스크립트를 전부 돌린다. 입장 → 보스전 → 강화 → 승리 → 덩어리 운반 → 스킬 해금 → 불 보스 → 전투 중 퇴장.

가짜 환경은 진짜 Roblox와 다르다. 화면에 어떻게 보이는지, 조작감, 여러 명이 같이 할 때의 동작은 Studio에서 직접 봐야 한다.

## 아직 없는 것

저장(서버가 꺼지면 처음부터), 운반 중 강탈 결투와 PvP, 자석·분열 보스, 잠긴 문 너머. 회의에서 "나중에"로 미룬 것들이다.
