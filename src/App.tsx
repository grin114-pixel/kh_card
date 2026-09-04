import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import './App.css'
import { getSupabaseClient, isSupabaseConfigured, type KhCard, type TableRow } from './lib/supabase'

// ─── helpers ────────────────────────────────────────────────────────────────

function getErrorMessage(error: unknown) {
  let msg: string
  if (error instanceof Error) msg = error.message
  else if (typeof error === 'object' && error !== null && 'message' in error) {
    msg = String((error as { message: string }).message)
  } else {
    return '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.'
  }
  if (msg.includes('row-level security') || msg.includes('RLS')) {
    return '저장이 막혀 있어요. Supabase → SQL Editor에서 kh_card/migration.sql 내용을 붙여넣고 Run 하세요.'
  }
  return msg
}

function genId() {
  return crypto.randomUUID()
}

function formatAmount(n: number): string {
  return n.toLocaleString('ko-KR')
}

function parseAmountInput(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim()
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null
  const n = parseFloat(cleaned)
  return isNaN(n) ? null : n
}

function sanitizeAmountInput(raw: string): string {
  let s = raw.replace(/[^\d,.\-]/g, '')
  const negative = s.startsWith('-')
  s = s.replace(/-/g, '')
  if (negative) s = '-' + s
  const dotIdx = s.indexOf('.')
  if (dotIdx !== -1) {
    s = s.slice(0, dotIdx + 1) + s.slice(dotIdx + 1).replace(/\./g, '')
  }
  return s
}

function formatAmountDisplay(amount: number): string {
  if (amount === 0) return ''
  return formatAmount(amount)
}

function extractYear(cardName: string): number | null {
  const m = String(cardName ?? '').trim().match(/^(\d{4})년/)
  if (!m) return null
  const y = Number(m[1])
  return Number.isFinite(y) ? y : null
}

function pickLatestCard(cards: KhCard[]) {
  if (cards.length === 0) return null
  const sorted = [...cards].sort((a, b) => {
    const aCreated = new Date(a.created_at ?? 0).getTime()
    const bCreated = new Date(b.created_at ?? 0).getTime()
    if (aCreated && bCreated && aCreated !== bCreated) return bCreated - aCreated
    return 0
  })
  return sorted[0] ?? null
}

function makeDefaultRows(count = 10): TableRow[] {
  return Array.from({ length: count }, (_, i) => ({
    id: genId(),
    date: '',
    content: '',
    amount: 0,
    checked: false,
    sort_order: i,
  }))
}

function normalizeRows(rows: TableRow[] | null | undefined): TableRow[] {
  if (!Array.isArray(rows)) return makeDefaultRows(10)
  return rows.map((r, i) => ({
    id: r.id || genId(),
    date: typeof r.date === 'string' ? r.date : '',
    content: typeof r.content === 'string' ? r.content : '',
    amount: typeof r.amount === 'number' ? r.amount : 0,
    checked: Boolean(r.checked),
    sort_order: typeof r.sort_order === 'number' ? r.sort_order : i,
  }))
}

function computeTotal(rows: TableRow[]): number {
  return rows.reduce((sum, r) => sum + (r.amount || 0), 0)
}

function cardDisplayTotal(card: KhCard) {
  if (card.manual_total !== null) return card.manual_total
  return computeTotal(card.rows)
}

/** 가장 긴 금액 표시에 맞춰 금액 열 너비(ch) 산출 */
function amountColumnCh(rows: TableRow[], totalDisplay: string, draft?: string | null): number {
  let maxLen = 2 // "금액" / "0" 최소
  for (const row of rows) {
    const shown = formatAmountDisplay(row.amount) || '0'
    if (shown.length > maxLen) maxLen = shown.length
  }
  if (totalDisplay.length > maxLen) maxLen = totalDisplay.length
  if (draft && draft.length > maxLen) maxLen = draft.length
  return Math.min(Math.max(maxLen + 1, 4), 16)
}

/** 날짜 열: 헤더·입력값 기준 한 줄 너비 (한글 대비 em) */
function dateColumnEm(rows: TableRow[]): number {
  let maxLen = 2 // "날짜"
  for (const row of rows) {
    const shown = (row.date || '').trim()
    if (shown.length > maxLen) maxLen = shown.length
  }
  return Math.min(Math.max(maxLen * 1.05, 2.2), 8)
}

// ─── icons ──────────────────────────────────────────────────────────────────

function IconCard() {
  const uid = useId().replace(/:/g, '')
  const face = `card-face-${uid}`
  const shine = `card-shine-${uid}`

  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={face} x1="8" y1="6" x2="40" y2="42" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fff8fb" />
          <stop offset="0.5" stopColor="#f7d0de" />
          <stop offset="1" stopColor="#e89bb8" />
        </linearGradient>
        <linearGradient id={shine} x1="12" y1="8" x2="28" y2="24" gradientUnits="userSpaceOnUse">
          <stop stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="7" y="10" width="34" height="28" rx="6" fill={`url(#${face})`} />
      <rect x="7" y="16" width="34" height="6" fill="#e89bb8" opacity="0.55" />
      <rect x="12" y="28" width="14" height="3.5" rx="1.5" fill="#ffffff" opacity="0.7" />
      <path
        d="M12 14c2-2.5 4.5-3.8 6.5-3.8 1.1 0 1.8.7 1.4 2.1-.5 2.1-2.5 4-4.8 5-.8.35-1.6-.55-1.6-1.6 0-.6.2-1.2.5-1.7Z"
        fill={`url(#${shine})`}
      />
    </svg>
  )
}

function IconPlus() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  )
}

function IconTrash() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
      <path d="M9 6V4h6v2" />
    </svg>
  )
}

function IconEdit() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z" />
    </svg>
  )
}

// ─── ConfirmDialog ───────────────────────────────────────────────────────────

interface ConfirmDialogProps {
  title: string
  message: string
  onConfirm: () => void
  onCancel: () => void
}

function ConfirmDialog({ title, message, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <p className="confirm-title">{title}</p>
        <p className="confirm-message">{message}</p>
        <div className="modal-actions">
          <button className="secondary-button" onClick={onCancel}>취소</button>
          <button className="primary-button" style={{ background: 'var(--pink-mid)', boxShadow: 'none' }} onClick={onConfirm}>삭제</button>
        </div>
      </div>
    </div>
  )
}

// ─── Main App ────────────────────────────────────────────────────────────────

export default function App() {
  const [dataError, setDataError] = useState('')
  const [view, setView] = useState<'main' | 'detail'>('main')
  const [cards, setCards] = useState<KhCard[]>([])
  const [selectedCard, setSelectedCard] = useState<KhCard | null>(null)
  const [loadingCards, setLoadingCards] = useState(false)
  const [toastMsg, setToastMsg] = useState('')
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [showCreateModal, setShowCreateModal] = useState(false)
  const [newCardName, setNewCardName] = useState('')
  const [creating, setCreating] = useState(false)
  const [createCardError, setCreateCardError] = useState('')

  const [showRenameModal, setShowRenameModal] = useState(false)
  const [renameCardId, setRenameCardId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [renameError, setRenameError] = useState('')

  const [confirmState, setConfirmState] = useState<{
    title: string; message: string; resolve: (v: boolean) => void
  } | null>(null)

  const [selectedRowId, setSelectedRowId] = useState<string | null>(null)
  const [editingAmountRowId, setEditingAmountRowId] = useState<string | null>(null)
  const [amountDraft, setAmountDraft] = useState<string | null>(null)
  const [editingTotal, setEditingTotal] = useState(false)
  const [totalDraft, setTotalDraft] = useState<string | null>(null)

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSavedJson = useRef<string>('')

  const supabaseReady = isSupabaseConfigured()

  function showToast(msg: string) {
    setToastMsg(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToastMsg(''), 2400)
  }

  function askConfirm(title: string, message: string): Promise<boolean> {
    return new Promise((resolve) => {
      setConfirmState({ title, message, resolve })
    })
  }

  function handleConfirmAnswer(answer: boolean) {
    confirmState?.resolve(answer)
    setConfirmState(null)
  }

  const loadCards = useCallback(async () => {
    if (!supabaseReady) {
      setDataError('Supabase 환경 변수가 설정되지 않았어요.')
      return
    }
    setLoadingCards(true)
    setDataError('')
    try {
      const supabase = getSupabaseClient()
      const { data, error } = await supabase
        .from('kh_card_cards')
        .select('*')
        .order('created_at', { ascending: false })
      if (error) throw error
      setCards(
        ((data as KhCard[]) ?? []).map((card) => ({
          ...card,
          rows: normalizeRows(card.rows),
        })),
      )
    } catch (err) {
      setDataError(getErrorMessage(err))
      console.error('카드 로딩 오류:', err)
    } finally {
      setLoadingCards(false)
    }
  }, [supabaseReady])

  useEffect(() => {
    if (!supabaseReady) return
    void loadCards()
  }, [loadCards, supabaseReady])

  async function handleCreateCard(e: React.FormEvent) {
    e.preventDefault()
    const name = newCardName.trim()
    if (!name) return
    if (!supabaseReady) {
      setDataError('Supabase가 설정되지 않았어요.')
      return
    }
    setCreating(true)
    setCreateCardError('')
    setDataError('')
    try {
      const supabase = getSupabaseClient()

      let rows: TableRow[]
      if (cards.length > 0) {
        const prevCard = pickLatestCard(cards) ?? cards[0]
        rows = prevCard.rows.map((r) => ({
          id: genId(),
          date: '',
          content: r.content,
          amount: 0,
          checked: false,
          sort_order: r.sort_order,
        }))
      } else {
        rows = makeDefaultRows(10)
      }

      const { error } = await supabase.from('kh_card_cards').insert({
        name,
        rows,
        manual_total: null,
        created_at: new Date().toISOString(),
      })
      if (error) throw error

      await loadCards()
      setShowCreateModal(false)
      setNewCardName('')
      showToast(`'${name}' 카드를 만들었어요`)
    } catch (err) {
      console.error('카드 생성 오류:', err)
      const msg = getErrorMessage(err)
      setCreateCardError(msg)
      showToast(msg)
    } finally {
      setCreating(false)
    }
  }

  async function handleRenameCardSubmit(e: React.FormEvent) {
    e.preventDefault()
    const nextName = renameValue.trim()
    if (!renameCardId) return
    if (!nextName) {
      setRenameError('카드 이름을 입력해 주세요.')
      return
    }
    if (!supabaseReady) {
      setRenameError('Supabase가 설정되지 않았어요.')
      return
    }
    setRenaming(true)
    setRenameError('')
    try {
      const supabase = getSupabaseClient()
      const { error } = await supabase.from('kh_card_cards').update({ name: nextName }).eq('id', renameCardId)
      if (error) throw error

      await loadCards()
      setShowRenameModal(false)
      setRenameCardId(null)
      setRenameValue('')
      showToast('카드 이름을 수정했어요')
    } catch (err) {
      const msg = getErrorMessage(err)
      setRenameError(msg)
      showToast(msg)
    } finally {
      setRenaming(false)
    }
  }

  async function handleDeleteCard(e: React.MouseEvent, cardId: string, cardName: string) {
    e.stopPropagation()
    const yes = await askConfirm('카드 삭제', `'${cardName}' 카드를 삭제할까요? 이 작업은 되돌릴 수 없어요.`)
    if (!yes) return
    try {
      const supabase = getSupabaseClient()
      const { error } = await supabase.from('kh_card_cards').delete().eq('id', cardId)
      if (error) throw error
      setCards((prev) => prev.filter((c) => c.id !== cardId))
      if (selectedCard?.id === cardId) {
        setSelectedCard(null)
        setView('main')
      }
      showToast('카드를 삭제했어요')
    } catch (err) {
      console.error('카드 삭제 오류:', err)
    }
  }

  function openDetail(card: KhCard) {
    setSelectedCard(card)
    setSelectedRowId(null)
    setEditingAmountRowId(null)
    setAmountDraft(null)
    setEditingTotal(false)
    setTotalDraft(null)
    setView('detail')
    window.scrollTo(0, 0)
  }

  function goBack() {
    setView('main')
    setSelectedCard(null)
    setSelectedRowId(null)
    setEditingAmountRowId(null)
    setAmountDraft(null)
    setEditingTotal(false)
    setTotalDraft(null)
  }

  function goHome() {
    goBack()
    window.scrollTo(0, 0)
  }

  const scheduleRowSave = useCallback((card: KhCard) => {
    const json = JSON.stringify({
      rows: card.rows,
      manual_total: card.manual_total,
      name: card.name,
    })
    if (json === lastSavedJson.current) return
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      lastSavedJson.current = json
      try {
        const supabase = getSupabaseClient()
        const { error } = await supabase
          .from('kh_card_cards')
          .update({
            rows: card.rows,
            manual_total: card.manual_total,
          })
          .eq('id', card.id)
        if (error) throw error
      } catch (err) {
        console.error('저장 오류:', err)
      }
    }, 600)
  }, [])

  function updateCard(updater: (card: KhCard) => KhCard) {
    if (!selectedCard) return
    const updated = updater(selectedCard)
    setSelectedCard(updated)
    setCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
    scheduleRowSave(updated)
  }

  function updateRow(rowId: string, field: keyof TableRow, value: string | number | boolean) {
    updateCard((card) => ({
      ...card,
      rows: card.rows.map((r) => (r.id === rowId ? { ...r, [field]: value } : r)),
    }))
  }

  function addRow() {
    updateCard((card) => {
      const maxOrder = card.rows.reduce((m, r) => Math.max(m, r.sort_order), -1)
      const newRow: TableRow = {
        id: genId(),
        date: '',
        content: '',
        amount: 0,
        checked: false,
        sort_order: maxOrder + 1,
      }
      return { ...card, rows: [...card.rows, newRow] }
    })
  }

  async function deleteSelectedRow() {
    if (!selectedRowId || !selectedCard) return
    if (selectedCard.rows.length <= 1) {
      showToast('마지막 행은 삭제할 수 없어요')
      return
    }
    const yes = await askConfirm('행 삭제', '선택한 행을 삭제할까요?')
    if (!yes) return
    updateCard((card) => ({
      ...card,
      rows: card.rows
        .filter((r) => r.id !== selectedRowId)
        .map((r, i) => ({ ...r, sort_order: i })),
    }))
    setSelectedRowId(null)
  }

  function handleTotalDraftChange(raw: string) {
    const sanitized = sanitizeAmountInput(raw)
    setTotalDraft(sanitized)
    if (sanitized.replace(/,/g, '').trim() === '') {
      updateCard((card) => ({ ...card, manual_total: null }))
      return
    }
    const n = parseAmountInput(sanitized)
    if (n !== null) {
      updateCard((card) => ({ ...card, manual_total: n }))
    }
  }

  function commitTotalDraft() {
    const cleaned = (totalDraft ?? '').replace(/,/g, '').trim()
    if (cleaned === '' || cleaned === '-') {
      updateCard((card) => ({ ...card, manual_total: null }))
    } else {
      const n = parseAmountInput(totalDraft ?? '')
      if (n !== null) {
        updateCard((card) => ({ ...card, manual_total: n }))
      }
    }
    setEditingTotal(false)
    setTotalDraft(null)
  }

  function handleEnterMove(
    e: React.KeyboardEvent<HTMLInputElement>,
    rowId: string,
    col: 'date' | 'content' | 'amount',
  ) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (!selectedCard) return
    const sorted = [...selectedCard.rows].sort((a, b) => a.sort_order - b.sort_order)
    const idx = sorted.findIndex((r) => r.id === rowId)
    const next = sorted[idx + 1]
    if (next) {
      const nextInput = document.querySelector<HTMLInputElement>(
        `[data-row-id="${next.id}"][data-col="${col}"]`,
      )
      nextInput?.focus()
    }
  }

  if (!isSupabaseConfigured()) {
    const urlMissing = !String(import.meta.env.VITE_SUPABASE_URL ?? '').trim()
    const keyMissing = !String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()
    return (
      <div className="auth-shell">
        <div className="pin-card">
          <div className="app-badge">
            <IconCard />
            <span>경호 카드</span>
          </div>
          <section className="notice-card" style={{ margin: 0, border: '1px solid #f9c2d4', background: '#fff5f8' }}>
            <h2 style={{ margin: '0 0 8px', fontSize: '1rem' }}>Supabase 연결이 필요해요</h2>
            <p style={{ margin: 0, color: '#9d4a6b', fontSize: '0.92rem' }}>
              `.env`에 VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY를 넣은 뒤
              개발 서버를 끄고 다시 실행해 주세요.
              {urlMissing || keyMissing ? (
                <>
                  <br />
                  지금 비어 있는 값: {[urlMissing && 'URL', keyMissing && 'ANON_KEY'].filter(Boolean).join(', ')}
                </>
              ) : null}
            </p>
          </section>
        </div>
      </div>
    )
  }

  if (view === 'detail' && selectedCard) {
    const sortedRows = [...selectedCard.rows].sort((a, b) => a.sort_order - b.sort_order)
    const autoTotal = computeTotal(selectedCard.rows)
    const totalDisplay =
      editingTotal && totalDraft !== null
        ? totalDraft
        : selectedCard.manual_total !== null
          ? formatAmount(selectedCard.manual_total)
          : formatAmount(autoTotal)
    const amountCh = amountColumnCh(
      sortedRows,
      totalDisplay,
      editingAmountRowId && amountDraft !== null ? amountDraft : null,
    )
    const dateEm = dateColumnEm(sortedRows)

    return (
      <div className="app-shell">
        {confirmState && (
          <ConfirmDialog
            title={confirmState.title}
            message={confirmState.message}
            onConfirm={() => handleConfirmAnswer(true)}
            onCancel={() => handleConfirmAnswer(false)}
          />
        )}
        {toastMsg ? <div className="toast-message">{toastMsg}</div> : null}

        <header className="topbar topbar--detail">
          <button
            type="button"
            className="topbar-title topbar-title--home topbar-title--detail"
            aria-label="홈"
            title="홈"
            onClick={goHome}
          >
            <span className="app-icon app-icon--home app-icon--image">
              <img src="/kh-card-icon.jpg" alt="" className="app-icon-img" />
            </span>
            <div className="detail-topbar-center">
              <h1>{selectedCard.name}</h1>
            </div>
          </button>
        </header>

        {dataError ? (
          <section className="notice-card" style={{ borderColor: 'rgba(239, 68, 68, 0.18)' }}>
            <h2>처리 중 문제가 생겼어요</h2>
            <p>{dataError}</p>
          </section>
        ) : null}

        <div className="table-card">
          <div
            className="excel-wrap"
            style={
              {
                '--amount-col': `${amountCh}ch`,
                '--date-col': `${dateEm}em`,
              } as React.CSSProperties
            }
          >
            <div className="excel-row excel-header">
              <div className="excel-cell cell-check">
                <span className="header-cell-text header-cell-text--center">✓</span>
              </div>
              <div className="excel-cell cell-date">
                <span className="header-cell-text header-cell-text--center">날짜</span>
              </div>
              <div className="excel-cell cell-content">
                <span className="header-cell-text header-cell-text--center">내용</span>
              </div>
              <div className="excel-cell cell-amount">
                <span className="header-cell-text" style={{ width: '100%', textAlign: 'right', paddingRight: 4 }}>금액</span>
              </div>
            </div>

            {sortedRows.map((row, idx) => (
              <div
                key={row.id}
                className={`excel-row${selectedRowId === row.id ? ' excel-row--selected' : ''}`}
                onClick={() => setSelectedRowId(row.id)}
              >
                <div className="excel-cell cell-check">
                  <input
                    type="checkbox"
                    className={`row-check-input${idx === 0 ? ' row-check-input--center' : ''}`}
                    checked={selectedRowId === row.id}
                    onChange={() => {
                      setSelectedRowId((prev) => (prev === row.id ? null : row.id))
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onFocus={() => setSelectedRowId(row.id)}
                  />
                </div>
                <div className="excel-cell cell-date">
                  <input
                    className="excel-input excel-input--date"
                    type="text"
                    value={row.date || ''}
                    data-row-id={row.id}
                    data-col="date"
                    onChange={(e) => updateRow(row.id, 'date', e.target.value)}
                    onKeyDown={(e) => handleEnterMove(e, row.id, 'date')}
                    onClick={(e) => e.stopPropagation()}
                    onFocus={() => setSelectedRowId(row.id)}
                  />
                </div>
                <div className="excel-cell cell-content">
                  <input
                    className="excel-input"
                    type="text"
                    value={row.content}
                    data-row-id={row.id}
                    data-col="content"
                    onChange={(e) => updateRow(row.id, 'content', e.target.value)}
                    onKeyDown={(e) => handleEnterMove(e, row.id, 'content')}
                    onClick={(e) => e.stopPropagation()}
                    onFocus={() => setSelectedRowId(row.id)}
                  />
                </div>
                <div className="excel-cell cell-amount">
                  <input
                    className="excel-input excel-input--amount"
                    type="text"
                    inputMode="numeric"
                    value={
                      editingAmountRowId === row.id && amountDraft !== null
                        ? amountDraft
                        : formatAmountDisplay(row.amount)
                    }
                    placeholder="0"
                    data-row-id={row.id}
                    data-col="amount"
                    onChange={(e) => {
                      const sanitized = sanitizeAmountInput(e.target.value)
                      setAmountDraft(sanitized)
                      const n = parseAmountInput(sanitized)
                      if (n !== null) updateRow(row.id, 'amount', n)
                    }}
                    onKeyDown={(e) => handleEnterMove(e, row.id, 'amount')}
                    onClick={(e) => e.stopPropagation()}
                    onFocus={() => {
                      setSelectedRowId(row.id)
                      setEditingAmountRowId(row.id)
                      setAmountDraft(row.amount === 0 ? '' : String(row.amount))
                    }}
                    onBlur={() => {
                      if (editingAmountRowId === row.id) {
                        const n = parseAmountInput(amountDraft ?? '')
                        updateRow(row.id, 'amount', n ?? 0)
                        setAmountDraft(null)
                        setEditingAmountRowId(null)
                      }
                    }}
                  />
                </div>
              </div>
            ))}

            <div className="excel-row excel-row--total">
              <div className="excel-cell cell-check" />
              <div className="excel-cell cell-date" />
              <div className="excel-cell cell-content">
                <span className="total-label">합계</span>
              </div>
              <div className="excel-cell cell-amount">
                <input
                  className="total-amount-input"
                  type="text"
                  inputMode="numeric"
                  value={
                    editingTotal && totalDraft !== null
                      ? totalDraft
                      : selectedCard.manual_total !== null
                        ? formatAmount(selectedCard.manual_total)
                        : formatAmount(autoTotal)
                  }
                  placeholder={formatAmount(autoTotal)}
                  onChange={(e) => handleTotalDraftChange(e.target.value)}
                  onFocus={() => {
                    setEditingTotal(true)
                    const base = selectedCard.manual_total !== null
                      ? selectedCard.manual_total
                      : autoTotal
                    setTotalDraft(base === 0 ? '' : String(base))
                  }}
                  onBlur={commitTotalDraft}
                  title={`자동 계산: ${formatAmount(autoTotal)}원 / 직접 입력 가능`}
                />
              </div>
            </div>
          </div>

          <div className="table-footer">
            <div className="row-actions">
              <button
                className="icon-chip icon-chip--danger"
                title="행 삭제"
                onClick={deleteSelectedRow}
                disabled={!selectedRowId}
              >
                <IconTrash />
              </button>
            </div>
            <button className="add-row-btn" onClick={addRow}>
              <IconPlus /> 행 추가
            </button>
          </div>
        </div>
      </div>
    )
  }

  const sortedCardsLatest = (() => {
    const list = [...cards]
    list.sort((a, b) => {
      const aCreated = new Date(a.created_at ?? 0).getTime()
      const bCreated = new Date(b.created_at ?? 0).getTime()
      if (aCreated && bCreated && aCreated !== bCreated) return bCreated - aCreated
      return 0
    })
    return list
  })()

  return (
    <div className="app-shell">
      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          message={confirmState.message}
          onConfirm={() => handleConfirmAnswer(true)}
          onCancel={() => handleConfirmAnswer(false)}
        />
      )}
      {showCreateModal && (
        <div
          className="modal-overlay"
          onClick={() => {
            setShowCreateModal(false)
            setCreateCardError('')
          }}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 className="modal-title">새 카드 만들기</h2>
            <form onSubmit={handleCreateCard} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="field">
                <label htmlFor="card-name">카드 이름</label>
                <input
                  id="card-name"
                  type="text"
                  value={newCardName}
                  onChange={(e) => {
                    setNewCardName(e.target.value)
                    if (createCardError) setCreateCardError('')
                  }}
                  autoFocus
                  required
                />
              </div>
              {createCardError ? <p className="error-text">{createCardError}</p> : null}
              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setShowCreateModal(false)
                    setCreateCardError('')
                  }}
                >
                  취소
                </button>
                <button type="submit" className="primary-button" disabled={creating || !newCardName.trim()}>
                  {creating ? '만드는 중...' : '만들기'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showRenameModal && (
        <div
          className="modal-overlay"
          onClick={() => {
            setShowRenameModal(false)
            setRenameError('')
          }}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 className="modal-title">카드 이름 수정</h2>
            <form onSubmit={handleRenameCardSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="field">
                <label htmlFor="rename-card-name">카드 이름</label>
                <input
                  id="rename-card-name"
                  type="text"
                  value={renameValue}
                  onChange={(e) => {
                    setRenameValue(e.target.value)
                    if (renameError) setRenameError('')
                  }}
                  autoFocus
                  required
                />
              </div>
              {renameError ? <p className="error-text">{renameError}</p> : null}
              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setShowRenameModal(false)
                    setRenameError('')
                  }}
                >
                  취소
                </button>
                <button type="submit" className="primary-button" disabled={renaming || !renameValue.trim()}>
                  {renaming ? '저장 중...' : '저장'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toastMsg ? <div className="toast-message">{toastMsg}</div> : null}

      <header className="topbar">
        <div className="topbar-left">
          <button type="button" className="topbar-title topbar-title--home" aria-label="홈" title="홈" onClick={goHome}>
            <span className="app-icon app-icon--home app-icon--image">
              <img src="/kh-card-icon.jpg" alt="" className="app-icon-img" />
            </span>
            <div className="topbar-title-text">
              <h1>경호 카드</h1>
            </div>
          </button>
        </div>
      </header>

      {dataError ? (
        <section className="notice-card" style={{ borderColor: 'rgba(239, 68, 68, 0.18)' }}>
          <h2>처리 중 문제가 생겼어요</h2>
          <p>{dataError}</p>
        </section>
      ) : null}

      {loadingCards ? (
        <div style={{ textAlign: 'center', color: 'var(--pink-mid)', padding: '40px 0', fontWeight: 600 }}>
          불러오는 중...
        </div>
      ) : cards.length === 0 ? (
        <div className="empty-state">
          <div className="empty-illustration"><IconCard /></div>
          <h2>카드가 없어요</h2>
          <p>오른쪽 아래 + 버튼을 눌러 첫 카드를 만들어 보세요</p>
        </div>
      ) : (
        <div className="card-list">
          {sortedCardsLatest.map((card, i) => {
            const total = cardDisplayTotal(card)
            const prevYear = i > 0 ? extractYear(sortedCardsLatest[i - 1]?.name ?? '') : null
            const year = extractYear(card.name)
            const showYearGap = i > 0 && year !== null && prevYear !== null && year !== prevYear
            return (
              <div key={card.id}>
                {showYearGap ? <div className="year-gap" aria-hidden="true" /> : null}
                <div
                  className={`summary-card${i === 0 ? ' summary-card--latest' : ''}`}
                  onClick={() => openDetail(card)}
                >
                  <div className="card-header">
                    <p className="card-name">{card.name}</p>
                    <span className="card-amount">{formatAmount(total)}원</span>
                    <button
                      className="card-edit-btn"
                      title="카드 이름 수정"
                      onClick={(e) => {
                        e.stopPropagation()
                        setRenameCardId(card.id)
                        setRenameValue(card.name ?? '')
                        setRenameError('')
                        setShowRenameModal(true)
                      }}
                    >
                      <IconEdit />
                    </button>
                    <button
                      className="card-delete-btn"
                      title="카드 삭제"
                      onClick={(e) => handleDeleteCard(e, card.id, card.name)}
                    >
                      <IconTrash />
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <button
        className="fab"
        onClick={() => {
          setNewCardName('')
          setCreateCardError('')
          setShowCreateModal(true)
        }}
        title="새 카드 만들기"
      >
        <IconPlus />
      </button>
    </div>
  )
}
