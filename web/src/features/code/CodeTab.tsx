import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRight, ChevronRight, FolderTree, Info, Plus, Sparkles, StickyNote, Trash2, X } from 'lucide-react'
import { useCanvases } from '../plan/store'
import { AiSuggest } from './AiSuggest'
import {
  addFolder,
  addGroups,
  deleteGroup,
  followTree,
  linkCanvas,
  nameOf,
  namesOf,
  patchGroup,
  removeFolder,
  useGroups,
  type Group,
} from './groups'
import { Splitter } from '../../shared/Splitter'
import { SourceView } from './SourceView'
import { buildIndex, EMPTY_TREE } from './tree'
import { fetchLatestSyncId, fetchTree, type StudioTreeData } from './treeApi'
import { TreeView } from './TreeView'

const POLL_MS = 10_000

function when(iso: string): string {
  const d = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })
}

function GroupCard({
  group,
  chosen,
  missing,
  onChoose,
  onOpenCanvas,
}: {
  group: Group
  chosen: boolean
  missing: Set<string>
  onChoose: () => void
  onOpenCanvas: (id: string) => void
}) {
  const canvases = useCanvases()
  const linked = canvases.filter((c) => group.canvases.includes(c.id))
  const unlinked = canvases.filter((c) => !group.canvases.includes(c.id))
  const lost = group.folders.filter((f) => missing.has(f.path)).length

  if (!chosen) {
    return (
      <li className="group" style={{ ['--mark' as string]: group.color }}>
        <button className="group-head" onClick={onChoose}>
          <b>
            <i className="dot" style={{ background: group.color }} />
            {group.name || '이름 없는 묶음'}
          </b>
          {group.summary && <p>{group.summary}</p>}
          <small>
            폴더 {group.folders.length}개{lost > 0 && <em> · {lost}개 찾을 수 없음</em>}
            {linked.length > 0 && ` · 캔버스 ${linked.map((c) => c.name).join(', ')}`}
          </small>
        </button>
      </li>
    )
  }

  return (
    <li className="group" data-chosen style={{ ['--mark' as string]: group.color }}>
      <div className="group-edit">
        <input
          key={`name-${group.name}`}
          className="group-name"
          defaultValue={group.name}
          maxLength={60}
          placeholder="묶음 이름"
          aria-label="묶음 이름"
          onBlur={(e) => patchGroup(group.id, { name: e.target.value.trim() || group.name })}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget.blur()}
        />
        <textarea
          key={`summary-${group.summary}`}
          defaultValue={group.summary}
          maxLength={300}
          rows={2}
          placeholder="한 줄 설명 (예: 보스와 싸우는 흐름 전체)"
          aria-label="묶음 설명"
          onBlur={(e) => patchGroup(group.id, { summary: e.target.value.trim() })}
        />
      </div>

      <h4>기획 캔버스</h4>
      {linked.length === 0 && <p className="group-none">아직 연결한 캔버스가 없습니다.</p>}
      <ul className="group-canvases">
        {linked.map((c) => (
          <li key={c.id}>
            <button className="go" onClick={() => onOpenCanvas(c.id)} title="기획방에서 이 캔버스 열기">
              <StickyNote aria-hidden />
              <span>{c.name}</span>
              <ArrowRight aria-hidden />
            </button>
            <button className="icon" title="연결 해제" aria-label={`${c.name} 연결 해제`} onClick={() => linkCanvas(group.id, c.id, false)}>
              <X />
            </button>
          </li>
        ))}
      </ul>
      {unlinked.length > 0 && (
        <select
          value=""
          aria-label="캔버스 연결"
          onChange={(e) => {
            if (e.target.value) linkCanvas(group.id, e.target.value, true)
          }}
        >
          <option value="">+ 캔버스 연결…</option>
          {unlinked.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}

      <h4>폴더 {group.folders.length}개</h4>
      {group.folders.length === 0 && <p className="group-none">오른쪽 트리에서 폴더 옆의 '넣기'를 누르세요.</p>}
      <ul className="group-folders">
        {group.folders.map((f) => {
          const names = namesOf(f.path)
          return (
            <li key={f.path} data-missing={missing.has(f.path) || undefined}>
              <span>
                <small>{names.slice(0, -1).join(' / ')}</small>
                <b>{names.at(-1)}</b>
                {missing.has(f.path) ? (
                  <em>찾을 수 없음 · Studio에서 이름과 내용이 함께 바뀌었을 수 있습니다. 트리에서 다시 넣어 주세요.</em>
                ) : (
                  f.was && f.was !== nameOf(f.path) && <em className="followed">'{f.was}'에서 이름이 바뀐 것으로 보여 따라갔습니다</em>
                )}
              </span>
              <button className="icon" title="묶음에서 빼기" aria-label={`${names.at(-1)} 빼기`} onClick={() => removeFolder(group.id, f.path)}>
                <X />
              </button>
            </li>
          )
        })}
      </ul>
      <button
        className="group-delete"
        onClick={() => {
          if (confirm(`'${group.name}' 묶음을 지울까요? Studio의 폴더와 기획 캔버스는 그대로 남습니다.`)) deleteGroup(group.id)
        }}
      >
        <Trash2 /> 묶음 삭제
      </button>
    </li>
  )
}

/** 코드 트리: 왼쪽에 의미 묶음, 오른쪽에 나누지 않은 원본 Studio 트리. 스크립트를 누르면 그 하나의 원문을 읽기 전용으로 보여 준다. */
export function CodeTab({
  groupId,
  onChooseGroup,
  onOpenCanvas,
}: {
  groupId: string | null
  onChooseGroup: (id: string | null) => void
  onOpenCanvas: (id: string) => void
}) {
  const groups = useGroups()
  const [data, setData] = useState<StudioTreeData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ai, setAi] = useState(false)
  // 원문 칸에 연 스크립트. 노드 번호는 동기화마다 바뀌므로 경로로 들고 있는다.
  const [openPath, setOpenPath] = useState<string | null>(null)
  const closeSource = useCallback(() => setOpenPath(null), [])

  const load = useCallback(async () => {
    try {
      setData(await fetchTree())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : '트리를 불러오지 못했습니다.')
    }
  }, [])

  // 처음 한 번 불러오고, 그 뒤로는 새 동기화가 왔는지만 가볍게 확인한다.
  const loadedId = data?.sync?.sync_id ?? null
  useEffect(() => {
    let alive = true
    const check = async () => {
      try {
        const latest = await fetchLatestSyncId()
        if (alive && latest !== loadedId) await load()
      } catch {
        if (alive && loadedId === null) setError('서버에 연결하지 못해 트리를 불러오지 못했습니다.')
      }
    }
    void check()
    const timer = setInterval(check, POLL_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [loadedId, load])

  const tree = useMemo(() => (data ? buildIndex(data.nodes) : EMPTY_TREE), [data])
  const reloadTree = useCallback(() => void load(), [load])

  // 새 트리가 오면 이름이 바뀐 폴더를 따라간다.
  const sync = data?.sync ?? null
  useEffect(() => {
    if (sync) followTree(tree, sync)
  }, [tree, sync, groups])

  const missing = useMemo(() => {
    const set = new Set<string>()
    if (tree.nodes.length === 0) return set
    for (const g of groups) for (const f of g.folders) if (!tree.byPath.has(f.path)) set.add(f.path)
    return set
  }, [tree, groups])

  const chosen = groups.find((g) => g.id === groupId) ?? null
  // 새 트리에서 같은 경로를 찾는다. 스크립트가 지워졌거나 이름이 바뀌었으면 칸을 닫는다.
  const openIndex = openPath === null ? undefined : tree.byPath.get(openPath)
  const sourceOpen = sync !== null && openIndex !== undefined

  return (
    <div className="code">
      <aside className="sidebar groups" aria-label="의미 묶음">
        <header>
          <h2>의미 묶음</h2>
          <button className="side-action" disabled={!sync} onClick={() => setAi(true)} title="AI가 묶음을 제안합니다">
            <Sparkles /> AI로 정리
          </button>
          <button className="icon" title="묶음 추가" aria-label="묶음 추가" onClick={() => onChooseGroup(addGroups([{ name: '새 묶음' }])[0])}>
            <Plus />
          </button>
        </header>
        {ai && sync && (
          <AiSuggest tree={tree} syncId={sync.sync_id} groups={groups} onClose={() => setAi(false)} onStale={() => void load()} />
        )}
        {groups.length === 0 && !ai && (
          <p className="groups-empty">
            Studio의 폴더를 "전투", "상점"처럼 뜻으로 묶어 두는 곳입니다. 묶음을 만들고 오른쪽 트리에서 폴더를 넣은 뒤, 기획 캔버스를 연결하세요.
          </p>
        )}
        <ul className="group-list">
          {groups.map((group) => (
            <GroupCard
              key={group.id}
              group={group}
              chosen={group.id === groupId}
              missing={missing}
              onChoose={() => onChooseGroup(group.id)}
              onOpenCanvas={onOpenCanvas}
            />
          ))}
        </ul>
      </aside>
      <Splitter
        className="split-side"
        axis="x"
        label="왼쪽 목록 너비"
        storageKey="side.code"
        cssVar="--side"
        target={() => document.querySelector<HTMLElement>('.app')}
        measure={() => document.querySelector('.sidebar')?.getBoundingClientRect().width ?? 0}
        min={260}
        max={() => Math.min(640, window.innerWidth * 0.45)}
      />

      <section className="editor tree-pane">
        <div className="editor-tabs" role="tablist" aria-label="열린 화면">
          <button role="tab" aria-selected>
            <FolderTree aria-hidden />
            <span>Studio 트리</span>
          </button>
        </div>
        <div className="crumbs">
          {sync ? (
            <>
              <b>{sync.place_name || '이름 없는 장소'}</b>
              <ChevronRight aria-hidden />
              <span>
                항목 {sync.node_count.toLocaleString()}개 · 스크립트 {sync.script_count.toLocaleString()}개
                {sync.truncated && <em> · 너무 커서 일부만 받았습니다</em>}
              </span>
              <span className="crumbs-side">{when(sync.received_at)}에 받음</span>
            </>
          ) : (
            <span>{error ?? (data ? '아직 받은 트리가 없습니다.' : '불러오는 중…')}</span>
          )}
        </div>
        {chosen ? (
          <p className="tree-hint" data-picking>
            <i className="dot" style={{ background: chosen.color }} />
            <span>
              <b>{chosen.name}</b> 묶음을 고르는 중입니다. 폴더 줄에 마우스를 올려 넣거나 뺍니다.
            </span>
            <button onClick={() => onChooseGroup(null)}>고르기 끝</button>
          </p>
        ) : (
          sync && (
            <p className="tree-hint">
              <Info aria-hidden />
              <span>왼쪽에서 묶음을 고르면 그 폴더가 여기에서 펼쳐지고 강조됩니다. 스크립트 이름을 누르면 원문이 열립니다.</span>
            </p>
          )
        )}
        {sync ? (
          <div className="tree-split" data-split={sourceOpen || undefined}>
            <TreeView
              tree={tree}
              syncId={sync.sync_id}
              groups={groups}
              selected={chosen}
              openPath={sourceOpen ? openPath : null}
              onPut={(index) => chosen && addFolder(chosen.id, tree.paths[index], tree.sigs[index])}
              onTake={(path) => chosen && removeFolder(chosen.id, path)}
              onOpen={(path) => setOpenPath(path === openPath ? null : path)}
            />
            {sourceOpen && (
              <Splitter
                className="split-source"
                axis="x"
                label="트리와 원문 칸 경계"
                storageKey="tree"
                cssVar="--tree-w"
                target={() => document.querySelector<HTMLElement>('.tree-split')}
                measure={() => document.querySelector('.tree-split > .tree')?.getBoundingClientRect().width ?? 0}
                min={220}
                max={() => (document.querySelector('.tree-split')?.getBoundingClientRect().width ?? 800) - 320}
              />
            )}
            {sourceOpen && (
              <SourceView tree={tree} syncId={sync.sync_id} index={openIndex} onClose={closeSource} onStale={reloadTree} />
            )}
          </div>
        ) : (
          data && (
            <div className="tree-empty">
              <p>Roblox Studio에서 Studio Bridge 플러그인의 <b>보내기</b>를 누르면 장소 전체가 여기에 나타납니다.</p>
              <p>한 번 보낸 장소는 다음부터 Studio를 열 때 자동으로 다시 보냅니다.</p>
            </div>
          )
        )}
      </section>
    </div>
  )
}
