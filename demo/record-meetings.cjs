#!/usr/bin/env node
/**
 * 예시 게임 "Bonk the Boss"의 기획 회의를 Studio Bridge에 기록한다. (발표 시연용 예시 데이터)
 *
 *     node demo/record-meetings.cjs 1      # 1차 회의가 끝난 상태
 *     node demo/record-meetings.cjs 2      # 2차 회의가 끝난 상태 (1차 캔버스의 미결 사항도 정리된다)
 *     node demo/record-meetings.cjs 3      # 3차 회의가 끝난 상태
 *     node demo/record-meetings.cjs clear  # 기록한 예시를 모두 지운다
 *
 * - 켜져 있는 동기화 서버에 접속해 캔버스·항목·채팅을 쓴다. 기본 주소는 ws://127.0.0.1:1234, 다른 주소는 SYNC_URL로.
 * - 팀 키가 있으면 STUDIO_BRIDGE_TEAM_KEY로 준다. 값은 출력하지 않는다.
 * - 이 스크립트가 만든 것(ID가 bonk-로 시작)만 고친다. 직접 만든 캔버스와 항목은 건드리지 않는다.
 * - 몇 번을 돌려도 결과가 같다. 화면에서 옮기거나 고친 예시 항목은 다시 돌리면 원래대로 돌아간다.
 */

const path = require('node:path')
const SYNC = path.join(__dirname, '..', 'sync')
const Y = require(SYNC + '/node_modules/yjs')
const { WebsocketProvider } = require(SYNC + '/node_modules/y-websocket')
const WS = require(SYNC + '/node_modules/ws')

const URL = process.env.SYNC_URL || 'ws://127.0.0.1:1234'
const ROOM = 'studio-bridge/main'
const KEY = (process.env.STUDIO_BRIDGE_TEAM_KEY || '').trim()
const PREFIX = 'bonk-'

// 화면(web/src/features/plan/store.ts, shared/me.ts)과 같은 색.
const FILL = { yellow: '#fff3bf', orange: '#ffd8c9', green: '#d5edd9', blue: '#d2e4f8', purple: '#e5dbf6', white: '#ffffff', gray: '#e9e5dc' }
const INK = { black: '#25221e', red: '#d9482b', green: '#2e7d5b', blue: '#2f6fb7', purple: '#7a4fc0', gray: '#948c7f' }
const WHO = {
  jm: { name: '재민', color: '#7a4fc0' },
  hy: { name: '하영', color: '#2e7d5b' },
  ss: { name: '성수', color: '#2f6fb7' },
  sh: { name: '승호', color: '#b7791f' },
}
const at = (day, hour, minute) => new Date(2026, 11, day, hour, minute).getTime()

/** 한 캔버스에 올릴 항목을 순서대로 모은다. 먼저 넣은 것이 뒤에 깔린다. */
function canvas(id) {
  const items = []
  const add = (key, fields) => {
    items.push({ id: `${PREFIX}${id}-${key}`, canvas: `${PREFIX}${id}`, rot: 0, color: '', text: '', w: 0, h: 0, ...fields })
    return `${PREFIX}${id}-${key}`
  }
  // 글자 너비를 어림해 줄이 바뀌지 않을 만큼 넓게 잡는다. (한글은 글자 크기만큼, 그 밖은 0.6배)
  const widthOf = (line, size) => [...line].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e7f ? size : size * 0.6), 0)
  return {
    items,
    text: (key, x, y, text, { size = 16, color = INK.black } = {}) => {
      const lines = text.split('\n')
      const w = Math.ceil(Math.max(...lines.map((l) => widthOf(l, size))) * 1.08) + 16
      return add(key, { type: 'text', x, y, w, h: Math.ceil(lines.length * size * 1.35) + 8, text, size, color })
    },
    shape: (key, x, y, w, h, text, { color = FILL.white, shape = 'round' } = {}) => add(key, { type: 'shape', x, y, w, h, text, color, shape }),
    section: (key, x, y, w, h, text, { color = FILL.gray } = {}) => add(key, { type: 'section', x, y, w, h, text, color }),
    comment: (key, x, y, who, when, text, { replies = [], resolved = false, color = FILL.yellow } = {}) =>
      add(key, {
        type: 'comment',
        x,
        y,
        w: 260,
        text,
        color,
        author: WHO[who],
        at: when,
        resolved,
        replies: replies.map(([by, time, body], i) => ({ id: `${PREFIX}${id}-${key}-r${i}`, author: WHO[by], text: body, at: time })),
      }),
    arrow: (key, from, to, { color = INK.black } = {}) =>
      add(key, { type: 'arrow', x: 0, y: 0, from: { item: `${PREFIX}${id}-${from}` }, to: { item: `${PREFIX}${id}-${to}` }, color }),
  }
}

// ---------------------------------------------------------------------------------------------
// 1차 회의 (12/9): 컨셉과 핵심 루프
// ---------------------------------------------------------------------------------------------
function meeting1(stage) {
  const c = canvas('1')
  const named = stage >= 3

  c.text('title', 40, 16, named ? 'Bonk the Boss' : '보스 공 훔치기 (가제)', { size: 30 })
  c.text('sub', 43, 62, '1차 회의 · 12/9 · 컨셉과 핵심 루프', { size: 14, color: INK.gray })

  c.section('s-concept', 40, 136, 620, 104, '한 줄 컨셉', { color: FILL.yellow })
  c.shape('concept', 58, 152, 584, 72, '공은 알아서 튕긴다.\n나는 쏘는 방향과 스킬 타이밍만 정한다.', { color: FILL.yellow })

  c.section('s-loop', 40, 296, 620, 284, '핵심 루프')
  c.shape('l1', 62, 322, 168, 76, '① 공을 쏜다\n방향은 내가 정한다', { color: FILL.blue })
  c.shape('l2', 266, 322, 168, 76, '② 보스 공과\n부딪혀 싸운다', { color: FILL.blue })
  c.shape('l3', 470, 322, 168, 76, '③ 보스를\n쓰러뜨린다', { color: FILL.blue })
  c.shape('l4', 470, 478, 168, 76, '④ 보스 덩어리를\n훔쳐 온다', { color: FILL.orange })
  c.shape('l5', 266, 478, 168, 76, stage >= 2 ? '⑤ 3개 모으면\n보스 스킬이 열린다' : '⑤ 몇 개 모으면\n보스 능력을 공에 넣는다', { color: FILL.orange })
  c.shape('l6', 62, 478, 168, 76, '⑥ 공을 강화해\n더 센 보스에게', { color: FILL.green })
  for (const [a, b] of [['l1', 'l2'], ['l2', 'l3'], ['l3', 'l4'], ['l4', 'l5'], ['l5', 'l6'], ['l6', 'l1']]) c.arrow(`a-${a}`, a, b)

  c.section('s-decided', 700, 136, 400, 150, '정한 것', { color: FILL.green })
  c.text(
    'decided',
    714,
    150,
    [
      '· 아바타는 따로 있다. 공은 팽이처럼 쏘아 넣는다',
      '· 싸움은 2D로 납작하게, 위에서 내려다본다',
      '· 보스 하나에 여러 명이 같이 덤빈다 (PvE)',
      '· 스킬은 두 칸: 기본 스킬 + 보스 스킬',
      '· PvP는 나중에',
    ].join('\n'),
    { size: 14 },
  )

  c.section('s-open', 700, 342, 400, 238, stage >= 2 ? '1차에서 못 정한 것 → 2차에서 정함' : '아직 못 정한 것', { color: FILL.gray })
  if (stage >= 2) {
    c.shape('open1', 718, 362, 364, 66, '강화 → 무기를 빼고 공 자체를 강화\n체력 · 속도 · 공격력', { color: FILL.green })
    c.shape('open2', 718, 444, 364, 66, '첫 보스 → 방패 보스\n보상은 순간 무적', { color: FILL.green })
    c.text('open-note', 720, 530, '자세한 규칙은 "2차 · 전투 규칙과 보스" 캔버스에', { size: 13, color: INK.gray })
  } else {
    c.shape('open1', 718, 362, 364, 66, '강화는 무기를 올리나, 공 자체를 올리나?', { color: FILL.white })
    c.shape('open2', 718, 444, 364, 66, '첫 보스는 어떤 녀석?\n보스의 능력이 곧 보상이다', { color: FILL.white })
    c.text('open-note', 720, 530, '다음 회의에서 정한다', { size: 13, color: INK.gray })
  }

  c.comment('c1', 1140, 110, 'jm', at(9, 20, 6), '그냥 기다리기만 하는 공 싸움은 싫음. 처음 쏘는 방향이랑 스킬 쓰는 순간은 플레이어가 정해야 함', {
    replies: [
      ['ss', at(9, 20, 8), '동의. 조작이 그 두 가지뿐이면 배우기도 쉬워요'],
      ['hy', at(9, 20, 9), '보는 재미랑 누르는 재미 둘 다 챙기는 걸로'],
    ],
  })
  c.comment('c2', 1140, 396, 'hy', at(9, 20, 14), '플레이어가 공이 되는 건가요, 아바타가 따로 있나요?', {
    resolved: true,
    replies: [['jm', at(9, 20, 15), '아바타 있음. 공은 팽이처럼 쏘고 밖에서 지켜봄']],
  })
  c.comment('c3', 1140, 486, 'ss', at(9, 20, 31), '무기를 달면 무기 공격력만 올리게 돼서, 타이밍 싸움이 아니라 수치 싸움이 되지 않을까요?', {
    color: FILL.orange,
    resolved: stage >= 2,
    replies: [
      ['jm', at(9, 20, 33), '나도 그게 걱정. 근데 강해져서 옛날 보스를 쉽게 잡는 쾌감도 필요함. 다음에 정하자'],
      ...(stage >= 2 ? [['jm', at(10, 21, 12), '2차 결론: 무기 빼고 공 자체 강화. 돌진 중 강타 규칙으로 타이밍을 살림']] : []),
    ],
  })

  const chat = [
    ['jm', at(9, 20, 1), '생각하던 공 게임이 있음. 훔치기 게임 감성인데 훔치는 방법이 보스랑 싸워 이기는 거'],
    ['ss', at(9, 20, 2), '보스전은 혼자 하나요?'],
    ['jm', at(9, 20, 2), 'ㄴㄴ 보스 하나에 여러 명이 같이. 공이 알아서 튕기면서 싸우는 그 공 싸움 영상 느낌'],
    ['hy', at(9, 20, 4), '그럼 플레이어는 보기만 해요?'],
    ['jm', at(9, 20, 5), '그게 핵심임. 움직임은 자동인데 처음 방향이랑 스킬 타이밍은 내가 정함'],
    ['sh', at(9, 20, 11), '보스 잡으면 뭘 주죠?'],
    ['jm', at(9, 20, 12), '보스 덩어리. 몇 개 모으면 그 보스의 특수 능력을 내 공에 넣을 수 있음'],
    ['hy', at(9, 20, 20), '싸움 화면은 3D보다 납작한 2D가 읽기 쉬울 것 같아요'],
    ['jm', at(9, 20, 21), 'ㅇㅇ 걍 납작하게'],
    ['sh', at(9, 20, 26), '스킬은 기본 하나 + 보스 스킬 하나, 두 칸이면 충분해 보여요'],
    ['jm', at(9, 20, 27), '좋다. 기본 스킬이 중요하고 보스 스킬은 재밌어야 함'],
    ['jm', at(9, 20, 40), '강화랑 첫 보스는 다음 회의에서. 오늘은 여기까지'],
  ]
  return { id: '1', name: '1차 · 컨셉과 핵심 루프', created: at(9, 20, 0), items: c.items, chat }
}

// ---------------------------------------------------------------------------------------------
// 2차 회의 (12/10): 전투 규칙과 보스
// ---------------------------------------------------------------------------------------------
function meeting2(stage) {
  const c = canvas('2')

  c.text('title', 40, 16, '전투 규칙과 보스', { size: 30 })
  c.text('sub', 43, 62, '2차 회의 · 12/10 · 충돌 규칙, 스킬, 보스 둘, 보스전 진행', { size: 14, color: INK.gray })

  c.section('s-hit', 40, 136, 520, 210, '충돌 규칙')
  c.shape('hit1', 56, 156, 220, 84, '평소 충돌\n서로 상대의 공격력만큼 깎인다', { color: FILL.white })
  c.shape('hit2', 324, 156, 220, 84, '돌진 중 충돌 = 강타\n주는 피해 2배 · 받는 피해 절반', { color: FILL.orange })
  c.text('hit-note', 58, 258, '수치가 커져도 타이밍을 맞힌 쪽이 네 배 이득이다.\n옛 보스는 들이받기만 해도 잡히고, 새 보스는 강타를 맞혀야 잡힌다.', { size: 13 })

  c.section('s-skill', 590, 136, 520, 210, '스킬: 두 칸', { color: FILL.purple })
  c.shape('skill1', 606, 156, 220, 84, '기본 스킬: 돌진\n누르고 당겨 조준, 놓으면 튄다', { color: FILL.purple })
  c.shape('skill2', 874, 156, 220, 84, '보스 스킬: 한 칸\n기지에서 갈아 끼운다', { color: FILL.purple })
  c.text('skill-note', 608, 258, '처음 공을 쏘는 것도, 돌진도, 불도 전부 "당겼다 놓기".\n방향이 필요 없는 스킬(순간 무적)은 그냥 누른다.', { size: 13 })

  c.section('s-boss1', 40, 402, 520, 270, '보스 1 · 방패', { color: FILL.blue })
  c.shape('b1-a', 56, 424, 220, 84, '패턴\n주기적으로 방패를 든다\n들기 전에 예고가 보인다', { color: FILL.blue })
  c.shape('b1-b', 324, 424, 220, 84, '방패 중에 부딪히면\n피해 0, 내 공만 튕겨 나간다', { color: FILL.blue })
  c.shape('b1-c', 324, 566, 220, 84, '공략\n방패가 내려간 틈에\n돌진을 맞힌다', { color: FILL.white })
  c.shape('b1-d', 56, 566, 220, 84, '보상 (덩어리 3개)\n순간 무적', { color: FILL.yellow, shape: 'rect' })
  c.arrow('b1-x', 'b1-a', 'b1-b')
  c.arrow('b1-y', 'b1-b', 'b1-c')
  c.arrow('b1-z', 'b1-c', 'b1-d')

  c.section('s-boss2', 590, 402, 520, 270, '보스 2 · 불', { color: FILL.orange })
  c.shape('b2-a', 606, 424, 220, 84, '패턴\n예고선이 보인 뒤\n한 방향으로 불을 뿜는다', { color: FILL.orange })
  c.shape('b2-b', 874, 424, 220, 84, '보스 앞쪽은 위험\n뒤쪽은 안전', { color: FILL.orange })
  c.shape('b2-c', 874, 566, 220, 84, '공략\n뒤에서 쫓아가며 때린다\n순간 무적이면 불길을 뚫는다', { color: FILL.white })
  c.shape('b2-d', 606, 566, 220, 84, '보상 (덩어리 3개)\n화염: 당겨서 방향, 2초', { color: FILL.yellow, shape: 'rect' })
  c.arrow('b2-x', 'b2-a', 'b2-b')
  c.arrow('b2-y', 'b2-b', 'b2-c')
  c.arrow('b2-z', 'b2-c', 'b2-d')

  c.section('s-flow', 1140, 136, 272, 536, '보스전 한 판', { color: FILL.green })
  const flow = [
    ['f1', stage >= 3 ? '아레나 앞에서 대기\n15초마다 한 판 시작' : '아레나 앞에서 대기\n(시작 간격은 미정)', FILL.white],
    ['f2', '공을 쏘아 넣고 싸운다', FILL.white],
    ['f3', '쓰러지면 그 판은 끝\n재투입 없음', FILL.orange],
    ['f4', '보스 처치\n기여도만큼 코인', FILL.green],
    ['f5', '10% 이상 깎았으면\n내 덩어리가 떨어진다', FILL.green],
    ['f6', '직접 들고\n기지 진열대로', FILL.yellow],
  ]
  flow.forEach(([key, text, color], i) => c.shape(key, 1156, 156 + i * 86, 240, 62, text, { color }))
  for (let i = 0; i < flow.length - 1; i++) c.arrow(`f-a${i}`, flow[i][0], flow[i + 1][0])

  c.comment('c1', 1450, 110, 'jm', at(10, 21, 24), '쓰러지면 다시 들어오게 할까, 그 판은 끝으로 할까. 고민됨', {
    resolved: true,
    replies: [
      ['sh', at(10, 21, 26), '타이밍 게임은 실수의 대가가 있어야 긴장이 살아요. 대신 한 판을 1분 30초 안쪽으로 짧게'],
      ['jm', at(10, 21, 27), 'ㅇㅋ 재투입 없음. 대신 때린 만큼은 받는 걸로 (기여도)'],
    ],
  })
  c.comment('c2', 1450, 196, 'ss', at(10, 21, 41), '불은 공이 굴러가는 방향으로 나가게 할까요? 버튼이 안 늘어서 좋은데', {
    resolved: true,
    replies: [
      ['jm', at(10, 21, 42), 'ㄴㄴ 공은 얼굴이 없음. 돌진처럼 당겼다 놓아서 방향을 줘야 함'],
      ['ss', at(10, 21, 43), '그럼 조작이 전부 같은 손동작이 되네요. 반영했습니다'],
    ],
  })
  c.comment('c3', 1450, 282, 'jm', at(10, 21, 33), '덩어리 들고 오는데 누가 공 대결 걸어서 뺏어 가는 것도 웃길 듯', {
    color: FILL.purple,
    replies: [['sh', at(10, 21, 35), '그걸 PvP 들어가는 문으로 쓰면 좋겠어요. 별도 모드 없이. 이번엔 안 만들고 적어만 둡니다']],
  })
  c.comment('c4', 1450, 500, 'hy', at(10, 21, 50), '다음 보스 후보로 남겨 둠: 자석 보스(끌어당김), 분열 보스(쪼개짐)', { color: FILL.purple })

  const chat = [
    ['jm', at(10, 21, 2), '강화 정리함. 무기 달면 무기 강화 게임이 돼버림. 무기 빼고 공 자체로 가자. 체력, 속도, 부딪힐 때 공격력'],
    ['ss', at(10, 21, 4), '그러면 서로 깎기만 해서 더 수치 싸움이 되는데, 규칙 하나 제안할게요'],
    ['ss', at(10, 21, 5), '돌진 중에 부딪히면 주는 피해 2배, 받는 피해 절반. 기본 스킬을 돌진으로 두고요'],
    ['jm', at(10, 21, 7), '오 그러면 쿨타임 동안 참았다가 보스 올 때 쓰는 맛이 있겠네'],
    ['hy', at(10, 21, 9), '처음 공 쏘는 거랑 돌진이 같은 동작이면 튜토리얼도 필요 없겠어요'],
    ['jm', at(10, 21, 15), '첫 보스는 방패 보스 어때. 순간 무적 주는 거'],
    ['sh', at(10, 21, 16), '좋아요. 돌진은 공격 타이밍, 무적은 방어 타이밍이라 역할이 안 겹쳐요'],
    ['jm', at(10, 21, 30), '덩어리는 3개 모으면 스킬 열리는 걸로'],
    ['jm', at(10, 21, 38), '두번째는 불 쏘는 보스. 돌진 낭비한 상대를 따라가면서 불로 조지는 감성'],
    ['hy', at(10, 21, 39), 'ㅋㅋㅋ 보스 앞은 위험하고 뒤는 안전한 거네요'],
    ['ss', at(10, 21, 45), '보스 스킬은 한 칸만 장착하고 기지에서 갈아 끼우는 걸로 할게요. 방패 끼고 불 보스 잡으러 가는 식'],
    ['jm', at(10, 21, 52), 'ㅇㅇ 오늘 많이 정했다. 다음엔 강화 수치랑 맵'],
  ]
  return { id: '2', name: '2차 · 전투 규칙과 보스', created: at(10, 21, 0), items: c.items, chat }
}

// ---------------------------------------------------------------------------------------------
// 3차 회의 (12/11): 성장, 맵, 만들 범위
// ---------------------------------------------------------------------------------------------
function meeting3() {
  const c = canvas('3')

  c.text('title', 40, 16, 'Bonk the Boss', { size: 30 })
  c.text('sub', 43, 62, '3차 회의 · 12/11 · 성장, 맵, 이번에 만들 범위', { size: 14, color: INK.gray })

  c.section('s-map', 40, 136, 860, 170, '맵: 뒤로 갈수록 센 보스')
  c.shape('m1', 58, 158, 180, 70, '로비 · 내 기지', { color: FILL.green })
  c.shape('m2', 268, 158, 180, 70, '방패 아레나', { color: FILL.blue })
  c.shape('m3', 478, 158, 180, 70, '불 아레나', { color: FILL.orange })
  c.shape('m4', 688, 158, 180, 70, '잠긴 문\n(다음 보스)', { color: FILL.gray })
  c.arrow('m-a', 'm1', 'm2')
  c.arrow('m-b', 'm2', 'm3')
  c.arrow('m-c', 'm3', 'm4')
  c.text('m-note', 60, 250, '보스마다 아레나가 따로 있다. 깊은 보스일수록 덩어리를 들고 올 길이 길다.', { size: 13 })

  c.section('s-base', 40, 362, 415, 200, '내 기지', { color: FILL.green })
  c.shape('base1', 56, 384, 119, 76, '공 거치대', { color: FILL.white })
  c.shape('base2', 187, 384, 119, 76, '강화대', { color: FILL.white })
  c.shape('base3', 318, 384, 119, 76, '진열대\n보스마다 3칸', { color: FILL.yellow })
  c.text('base-note', 58, 482, '덩어리를 들고 와 진열대에 올린다.\n3칸이 차면 그 보스의 스킬이 열린다.\n지나가는 사람도 내 전리품을 볼 수 있다.', { size: 13 })

  c.section('s-up', 485, 362, 415, 200, '강화', { color: FILL.blue })
  c.shape('up1', 501, 384, 119, 76, '체력\n상한 없음', { color: FILL.white })
  c.shape('up2', 632, 384, 119, 76, '공격력\n상한 없음', { color: FILL.white })
  c.shape('up3', 763, 384, 119, 76, '속도\n10단계까지', { color: FILL.orange })
  c.text('up-note', 503, 482, '코인은 기여도로 번다.\n체력과 공격력은 숫자만 커지지만,\n속도는 조작감을 바꾸기 때문에 막는다.', { size: 13 })

  c.section('s-now', 930, 136, 360, 170, '이번에 만든다', { color: FILL.green })
  c.text(
    'now',
    944,
    150,
    ['· 로비와 기지 (거치대 · 강화대 · 진열대)', '· 방패 아레나, 불 아레나', '· 돌진, 순간 무적, 화염', '· 강화 3종, 코인, 기여도', '· 덩어리 운반과 진열', '· 15초마다 보스전 시작'].join('\n'),
    { size: 14 },
  )

  c.section('s-later', 930, 362, 360, 200, '나중에', { color: FILL.gray })
  c.text(
    'later',
    944,
    378,
    ['· 운반 중 강탈 결투 (PvP)', '· PvP에서는 양쪽 수치를 맞춘다', '· 자석 보스, 분열 보스', '· 더 깊은 아레나'].join('\n'),
    { size: 14 },
  )

  c.comment('c1', 1330, 110, 'jm', at(11, 20, 44), '강화는 PvE라 무한으로 가야 할 것 같은데, 그러면 타이밍이 의미 없어질까 봐 고민', {
    resolved: true,
    replies: [
      ['sh', at(11, 20, 47), '강타가 배수라서 숫자가 커져도 타이밍 가치는 그대로예요. 다만 속도는 게임 자체가 바뀌니 10단계로 막죠'],
      ['jm', at(11, 20, 48), 'ㅇㅋ 체력·공격력 무한, 속도만 10단계'],
    ],
  })
  c.comment('c2', 1330, 196, 'hy', at(11, 20, 36), '이름 후보: Bonk the Boss / Steal a Boss Ball / Boss Ball Brawl / Spin to Steal', {
    resolved: true,
    replies: [['jm', at(11, 20, 37), 'Bonk the Boss 좋다. 이걸로']],
  })
  c.comment('c3', 1330, 282, 'sh', at(11, 20, 38), '할 일: 같은 이름의 게임이 이미 있는지 로블록스에서 검색해 보기', { color: FILL.orange })
  c.comment('c4', 1330, 420, 'hy', at(11, 20, 55), '할 일: 방패 예고와 불 예고선이 한눈에 구분되게 색을 정하기 (방패 파랑, 불 주황?)', { color: FILL.orange })

  const chat = [
    ['jm', at(11, 20, 31), '아레나는 보스별로 따로. 훔치기 게임처럼 뒤로 갈수록 센 보스가 나오게'],
    ['sh', at(11, 20, 32), '그럼 초보는 앞쪽 아레나에 모이고 고수는 뒤로 가니까 실력 차이 문제도 풀리네요'],
    ['hy', at(11, 20, 34), '깊은 보스 덩어리는 들고 올 길이 길어서, 나중에 강탈 결투 넣으면 더 쫄깃하겠어요'],
    ['jm', at(11, 20, 37), '이름은 Bonk the Boss'],
    ['ss', at(11, 20, 40), '기지에는 공 거치대, 강화대, 진열대 세 가지만 둘게요. 강화는 자기 기지에서'],
    ['jm', at(11, 20, 41), '진열대가 뭐임'],
    ['ss', at(11, 20, 42), '훔쳐 온 덩어리 올려 두는 곳이요. 보스마다 3칸, 다 차면 스킬이 열려요'],
    ['jm', at(11, 20, 43), 'ㅇㅎ 좋네'],
    ['jm', at(11, 20, 51), '보스전은 15초마다 시작으로'],
    ['hy', at(11, 20, 57), '이번에 만들 범위는 캔버스 오른쪽에 정리했어요. PvP는 "나중에"로 뺐습니다'],
    ['jm', at(11, 20, 58), '굿. 이제 만들자'],
  ]
  return { id: '3', name: '3차 · 성장, 맵, 만들 범위', created: at(11, 20, 30), items: c.items, chat }
}

function build(stage) {
  const meetings = []
  if (stage >= 1) meetings.push(meeting1(stage))
  if (stage >= 2) meetings.push(meeting2(stage))
  if (stage >= 3) meetings.push(meeting3())
  return meetings
}

// ---------------------------------------------------------------------------------------------
async function main() {
  const arg = process.argv[2]
  const stage = arg === 'clear' ? 0 : Number(arg)
  if (![0, 1, 2, 3].includes(stage) || arg === undefined || arg === '0') {
    console.error('쓰는 법: node demo/record-meetings.cjs <1|2|3|clear>')
    process.exit(1)
  }

  const doc = new Y.Doc()
  const provider = new WebsocketProvider(URL, ROOM, doc, { WebSocketPolyfill: WS, disableBc: true, params: KEY ? { key: KEY } : {} })
  const synced = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 6000)
    provider.on('sync', (ok) => {
      if (!ok) return
      clearTimeout(timer)
      resolve(true)
    })
  })
  if (!synced) {
    console.error(`동기화 서버(${URL})에 연결하지 못했습니다. 서버가 켜져 있는지, 공유 모드라면 STUDIO_BRIDGE_TEAM_KEY를 줬는지 확인하세요.`)
    process.exit(1)
  }

  const canvases = doc.getMap('v2.canvases')
  const items = doc.getMap('v2.items')
  const chat = doc.getArray('v2.chat')
  const meetings = build(stage)

  doc.transact(() => {
    // 캔버스: 직접 만든 캔버스들 뒤에 순서대로 놓는다.
    const others = [...canvases.values()].filter((cv) => !cv.id.startsWith(PREFIX))
    const base = others.reduce((max, cv) => Math.max(max, cv.order), -1) + 1
    const wanted = new Set(meetings.map((m) => PREFIX + m.id))
    for (const id of [...canvases.keys()]) if (id.startsWith(PREFIX) && !wanted.has(id)) canvases.delete(id)
    meetings.forEach((m, i) => canvases.set(PREFIX + m.id, { id: PREFIX + m.id, name: m.name, order: base + i, created_at: m.created }))

    // 항목: 이번 상태에 없는 예시 항목은 지우고, 있는 것은 새로 쓴다.
    const next = new Map(meetings.flatMap((m) => m.items.map((item, z) => [item.id, { ...item, z: z + 1 }])))
    for (const id of [...items.keys()]) if (id.startsWith(PREFIX) && !next.has(id)) items.delete(id)
    for (const [id, fields] of next) {
      const map = new Y.Map()
      for (const [key, value] of Object.entries(fields)) if (key !== 'id' && value !== undefined) map.set(key, value)
      items.set(id, map)
    }

    // 채팅: 예시 메시지를 걷어내고 시간 순서대로 다시 넣는다.
    for (let i = chat.length - 1; i >= 0; i--) if (String(chat.get(i).id).startsWith(PREFIX)) chat.delete(i, 1)
    const messages = meetings.flatMap((m) =>
      m.chat.map(([who, time, text], i) => ({ id: `${PREFIX}${m.id}-chat-${i}`, canvas: PREFIX + m.id, author: WHO[who], text, at: time })),
    )
    if (messages.length > 0) chat.push(messages)
  })

  // 서버가 받아 적을 시간을 준다.
  await new Promise((resolve) => setTimeout(resolve, 800))
  provider.destroy()

  if (stage === 0) console.log('예시 회의 기록을 모두 지웠습니다.')
  else {
    for (const m of meetings) console.log(`${m.name}: 항목 ${m.items.length}개, 채팅 ${m.chat.length}개`)
    console.log(`${stage}차 회의가 끝난 상태로 기록했습니다.`)
  }
  process.exit(0)
}

main()
