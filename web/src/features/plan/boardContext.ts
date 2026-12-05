import { createContext } from 'react'

/** 지금 글을 고치고 있는 항목. 캔버스에서 한 번에 하나만 고친다. */
export const BoardContext = createContext<{
  editingId: string | null
  setEditingId: (id: string | null) => void
}>({ editingId: null, setEditingId: () => {} })
