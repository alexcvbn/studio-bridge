# deploy · 서버를 클라우드에 올리기

서버(8000번)와 동기화(1234번)를 클라우드의 리눅스 가상 컴퓨터 한 대에 올려 둔다.
팀원은 데스크톱 앱의 설정 → 서버 주소에 그 컴퓨터의 IP를 넣고, 팀 키를 넣는다.

- 도메인 없이 IP로 접속한다. 그래서 **암호화가 없다(http)**. 팀 키와 캔버스 내용이 그대로 오간다. 공용 와이파이에서 쓸 때는 알고 쓴다. AI 키는 서버 밖으로 나가지 않는다.
- 웹 화면(5173번)은 올리지 않는다. 앱으로만 접속한다.
- 아래는 Google Cloud(Compute Engine) 기준이다. 다른 곳도 Ubuntu·Debian이면 2번부터 같다.

## 1. 가상 컴퓨터 만들기 (Google Cloud 콘솔)

1. Compute Engine → VM 인스턴스 → 인스턴스 만들기
   - 머신 유형: `e2-micro` (가장 작은 것. 무료 범위와 지역 조건은 가입할 때 확인)
   - 부팅 디스크: Ubuntu 24.04 LTS, 10GB 이상
2. VPC 네트워크 → IP 주소 → 외부 고정 주소 예약 → 위 인스턴스에 연결
   (고정하지 않으면 컴퓨터를 껐다 켤 때 주소가 바뀐다)
3. VPC 네트워크 → 방화벽 → 규칙 만들기
   - 방향: 수신, 대상: 이 인스턴스(또는 네트워크의 모든 인스턴스)
   - 소스 IPv4 범위: `0.0.0.0/0`
   - 프로토콜·포트: TCP `8000,1234`

## 2. 서버 올리기

인스턴스 목록의 SSH 버튼으로 들어가서:

```bash
git clone -b feat/spec https://github.com/alexcvbn/studio-bridge.git
```

```bash
cd studio-bridge && bash deploy/setup.sh
```

- 저장소가 비공개면 `git clone`이 GitHub 아이디와 토큰을 묻는다.
- 중간에 AI 키를 묻는다. 붙여 넣어도 화면에 보이지 않는다. 비워 두면 AI 정리만 꺼진 채로 켜진다.
- 끝나면 **서버 주소(IP)와 팀 키**를 보여 준다. 팀 키는 스크립트가 긴 값으로 새로 만든다.

## 3. 앱에서 접속

설정 → 서버 주소에 IP를 넣고 "저장하고 다시 시작" → 팀 키를 넣는다.

## 관리

| 할 일 | 명령 |
|---|---|
| 새 코드로 바꾸기 | `bash deploy/update.sh` |
| 저장된 내용 묶기(백업) | `bash deploy/backup.sh` |
| 켜져 있는지 보기 | `systemctl status studio-bridge-sync studio-bridge-server` |
| 기록 보기 | `sudo journalctl -u studio-bridge-server -n 50` (동기화는 `-sync`) |
| 팀 키 보기 | `grep TEAM_KEY server/.env` |
| 키를 바꾼 뒤 | `sudo systemctl restart studio-bridge-sync studio-bridge-server` |

저장되는 곳: `sync/data`(캔버스·채팅·명세), `server/uploads`(사진), `server/studio_bridge.db`.
가상 컴퓨터를 지우면 같이 사라진다. 지우기 전에 백업을 내려받는다.

## 확인한 것과 아직 아닌 것

2026-12-19: Google Cloud `e2-micro`(Ubuntu 24.04, us-central1)에서 `setup.sh`가 한 번에 끝났다.
다른 PC에서 8000·1234번 응답, 팀 키 없으면 401·있으면 200, 예시 회의 기록까지 확인.
아직 아닌 것: `update.sh`·`backup.sh`를 실제로 돌려 보는 것, 가상 컴퓨터를 껐다 켠 뒤 서버가 스스로 켜지는지, 여러 명이 오래 붙어 있을 때의 메모리.
