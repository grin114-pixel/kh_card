import { useCallback, useEffect, useRef, useState } from 'react'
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
    return '저장이 막혀 있어요. Supabase → SQL Editor에서 migration.sql 내용을 붙여넣고 Run 하세요.'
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
  let s = raw.replace(/[^\d,.-]/g, '')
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

function parseYearMonth(name: string): { year: number; month: number } | null {
  const m = String(name ?? '').trim().match(/^(\d{4})년\s*(\d{1,2})월/)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  if (!Number.isFinite(year) || month < 1 || month > 12) return null
  return { year, month }
}

function sortCards(cards: KhCard[]): KhCard[] {
  return [...cards].sort((a, b) => {
    const pa = parseYearMonth(a.name)
    const pb = parseYearMonth(b.name)
    if (pa && pb) {
      if (pa.year !== pb.year) return pb.year - pa.year
      if (pa.month !== pb.month) return pb.month - pa.month
    } else if (pa) return -1
    else if (pb) return 1
    return new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime()
  })
}

/**
 * DB의 rows(JSON)를 화면용으로 정리한다.
 * - date 필드는 DB에 그대로 보존하되 UI에는 표시하지 않는다.
 * - 내용이 전혀 없는 빈 자리표시 행(예전 기본 10행)은 화면에서 숨긴다.
 */
function normalizeRows(rows: TableRow[] | null | undefined): TableRow[] {
  if (!Array.isArray(rows)) return []
  return rows
    .map((r, i) => ({
      id: r.id || genId(),
      date: typeof r.date === 'string' ? r.date : '',
      content: typeof r.content === 'string' ? r.content : '',
      amount: typeof r.amount === 'number' ? r.amount : 0,
      checked: Boolean(r.checked),
      sort_order: typeof r.sort_order === 'number' ? r.sort_order : i,
    }))
    .filter((r) => r.content.trim() !== '' || r.amount !== 0 || r.date.trim() !== '' || r.checked)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((r, i) => ({ ...r, sort_order: i }))
}

function computeTotal(rows: TableRow[]): number {
  return rows.reduce((sum, r) => sum + (r.amount || 0), 0)
}

// ─── icons ──────────────────────────────────────────────────────────────────

function IconPlus() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  )
}

function IconTrash() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
      <path d="M9 6V4h6v2" />
    </svg>
  )
}

function IconBack() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="15 5 8 12 15 19" />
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
          <button className="primary-button primary-button--danger" onClick={onConfirm}>삭제</button>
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

  const now = new Date()
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [newYear, setNewYear] = useState(now.getFullYear())
  const [newMonth, setNewMonth] = useState(now.getMonth() + 1)
  const [creating, setCreating] = useState(false)
  const [createCardError, setCreateCardError] = useState('')

  const [confirmState, setConfirmState] = useState<{
    title: string; message: string; resolve: (v: boolean) => void
  } | null>(null)

  const [editingAmountRowId, setEditingAmountRowId] = useState<string | null>(null)
  const [amountDraft, setAmountDraft] = useState<string | null>(null)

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
        sortCards(
          ((data as KhCard[]) ?? []).map((card) => ({
            ...card,
            rows: normalizeRows(card.rows),
          })),
        ),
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
    const name = `${newYear}년 ${newMonth}월`
    if (!supabaseReady) {
      setDataError('Supabase가 설정되지 않았어요.')
      return
    }
    if (cards.some((c) => c.name.trim() === name)) {
      setCreateCardError(`'${name}'은 이미 있어요.`)
      return
    }
    setCreating(true)
    setCreateCardError('')
    setDataError('')
    try {
      const supabase = getSupabaseClient()

      // 가장 최근 월의 내용만 복사해 반복 내역을 이어서 입력할 수 있게 한다.
      const prevCard = cards[0]
      const rows: TableRow[] = prevCard
        ? prevCard.rows
            .filter((r) => r.content.trim() !== '')
            .map((r, i) => ({
              id: genId(),
              date: '',
              content: r.content,
              amount: 0,
              checked: false,
              sort_order: i,
            }))
        : []

      const { error } = await supabase.from('kh_card_cards').insert({
        name,
        rows,
        manual_total: null,
        created_at: new Date().toISOString(),
      })
      if (error) throw error

      await loadCards()
      setShowCreateModal(false)
      showToast(`'${name}'을 만들었어요`)
    } catch (err) {
      console.error('카드 생성 오류:', err)
      const msg = getErrorMessage(err)
      setCreateCardError(msg)
      showToast(msg)
    } finally {
      setCreating(false)
    }
  }

  async function handleDeleteCard(e: React.MouseEvent, cardId: string, cardName: string) {
    e.stopPropagation()
    const yes = await askConfirm('월 삭제', `'${cardName}'과 그 달의 모든 내역을 삭제할까요? 이 작업은 되돌릴 수 없어요.`)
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
      showToast('삭제했어요')
    } catch (err) {
      console.error('카드 삭제 오류:', err)
      showToast(getErrorMessage(err))
    }
  }

  function openDetail(card: KhCard) {
    setSelectedCard(card)
    setEditingAmountRowId(null)
    setAmountDraft(null)
    setView('detail')
    window.scrollTo(0, 0)
  }

  function goBack() {
    setView('main')
    setSelectedCard(null)
    setEditingAmountRowId(null)
    setAmountDraft(null)
    window.scrollTo(0, 0)
  }

  const scheduleRowSave = useCallback((card: KhCard) => {
    const json = JSON.stringify({ rows: card.rows, manual_total: card.manual_total })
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
            // manual_total은 기존 값을 그대로 보존한다(화면 합계는 자동 계산).
            manual_total: card.manual_total,
          })
          .eq('id', card.id)
        if (error) throw error
      } catch (err) {
        console.error('저장 오류:', err)
        showToast('저장에 실패했어요. 연결을 확인해 주세요.')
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

  async function deleteCheckedRows() {
    if (!selectedCard) return
    const checkedCount = selectedCard.rows.filter((r) => r.checked).length
    if (checkedCount === 0) return
    const yes = await askConfirm('내역 삭제', `체크한 내역 ${checkedCount}개를 삭제할까요?`)
    if (!yes) return
    updateCard((card) => ({
      ...card,
      rows: card.rows
        .filter((r) => !r.checked)
        .map((r, i) => ({ ...r, sort_order: i })),
    }))
  }

  function handleEnterMove(
    e: React.KeyboardEvent<HTMLInputElement>,
    rowId: string,
    col: 'content' | 'amount',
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
    } else {
      e.currentTarget.blur()
    }
  }

  if (!isSupabaseConfigured()) {
    return (
      <div className="auth-shell">
        <div className="pin-card">
          <div className="app-badge">
            <span>💳 경호 카드</span>
          </div>
          <section className="notice-card">
            <h2>Supabase 연결이 필요해요</h2>
            <p>
              환경변수 VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY를 설정한 뒤
              다시 실행해 주세요.
            </p>
          </section>
        </div>
      </div>
    )
  }

  if (view === 'detail' && selectedCard) {
    const sortedRows = [...selectedCard.rows].sort((a, b) => a.sort_order - b.sort_order)
    const total = computeTotal(selectedCard.rows)
    const checkedCount = sortedRows.filter((r) => r.checked).length

    return (
      <div className="app-shell app-shell--detail">
        {confirmState && (
          <ConfirmDialog
            title={confirmState.title}
            message={confirmState.message}
            onConfirm={() => handleConfirmAnswer(true)}
            onCancel={() => handleConfirmAnswer(false)}
          />
        )}
        {toastMsg ? <div className="toast-message">{toastMsg}</div> : null}

        <header className="detail-header">
          <button type="button" className="back-button" aria-label="뒤로가기" title="뒤로가기" onClick={goBack}>
            <IconBack />
          </button>
          <h1 className="detail-title">{selectedCard.name}</h1>
        </header>

        {dataError ? (
          <section className="notice-card notice-card--error">
            <h2>처리 중 문제가 생겼어요</h2>
            <p>{dataError}</p>
          </section>
        ) : null}

        <div className="table-card">
          <div className="excel-wrap">
            <div className="excel-row excel-header">
              <div className="excel-cell cell-check">
                <span className="header-cell-text">✓</span>
              </div>
              <div className="excel-cell cell-content">
                <span className="header-cell-text">내용</span>
              </div>
              <div className="excel-cell cell-amount">
                <span className="header-cell-text">금액</span>
              </div>
            </div>

            {sortedRows.map((row) => (
              <div key={row.id} className="excel-row">
                <div className="excel-cell cell-check">
                  <input
                    type="checkbox"
                    className="row-check-input"
                    checked={row.checked}
                    aria-label="내역 선택"
                    onChange={(e) => updateRow(row.id, 'checked', e.target.checked)}
                  />
                </div>
                <div className="excel-cell cell-content">
                  <input
                    className="excel-input"
                    type="text"
                    size={1}
                    value={row.content}
                    data-row-id={row.id}
                    data-col="content"
                    onChange={(e) => updateRow(row.id, 'content', e.target.value)}
                    onKeyDown={(e) => handleEnterMove(e, row.id, 'content')}
                  />
                </div>
                <div className="excel-cell cell-amount">
                  <input
                    className="excel-input excel-input--amount"
                    type="text"
                    size={1}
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
                    onFocus={() => {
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
              <div className="excel-cell cell-content">
                <span className="total-label">합계</span>
              </div>
              <div className="excel-cell cell-amount">
                <span className="total-amount">{formatAmount(total)}</span>
              </div>
            </div>
          </div>

          <div className="table-footer">
            <button
              className="icon-chip icon-chip--danger"
              title="체크한 행 삭제"
              aria-label="체크한 행 삭제"
              onClick={deleteCheckedRows}
              disabled={checkedCount === 0}
            >
              <IconTrash />
            </button>
            <button className="add-row-btn" onClick={addRow}>
              <IconPlus /> 행 추가
            </button>
          </div>
        </div>
      </div>
    )
  }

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
            <h2 className="modal-title">월 추가</h2>
            <form onSubmit={handleCreateCard} className="create-form">
              <div className="field-row">
                <div className="field">
                  <label htmlFor="card-year">연도</label>
                  <input
                    id="card-year"
                    type="number"
                    inputMode="numeric"
                    value={newYear}
                    min={2000}
                    max={2100}
                    onChange={(e) => {
                      setNewYear(Number(e.target.value))
                      if (createCardError) setCreateCardError('')
                    }}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="card-month">월</label>
                  <input
                    id="card-month"
                    type="number"
                    inputMode="numeric"
                    value={newMonth}
                    min={1}
                    max={12}
                    onChange={(e) => {
                      setNewMonth(Number(e.target.value))
                      if (createCardError) setCreateCardError('')
                    }}
                    required
                  />
                </div>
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
                <button
                  type="submit"
                  className="primary-button"
                  disabled={creating || newMonth < 1 || newMonth > 12 || !newYear}
                >
                  {creating ? '만드는 중...' : '만들기'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toastMsg ? <div className="toast-message">{toastMsg}</div> : null}

      <header className="main-header">
        <img className="main-header-icon" src="/card-icon.svg" alt="" aria-hidden="true" />
        <h1 className="main-title">경호 카드</h1>
      </header>

      {dataError ? (
        <section className="notice-card notice-card--error">
          <h2>처리 중 문제가 생겼어요</h2>
          <p>{dataError}</p>
        </section>
      ) : null}

      {loadingCards ? (
        <div className="loading-text">불러오는 중...</div>
      ) : cards.length === 0 ? (
        <div className="empty-state">
          <h2>아직 월이 없어요</h2>
          <p>오른쪽 아래 + 버튼을 눌러 첫 달을 만들어 보세요</p>
        </div>
      ) : (
        <div className="card-list">
          {cards.map((card) => (
            <div key={card.id} className="summary-card" onClick={() => openDetail(card)}>
              <p className="card-name">{card.name}</p>
              <span className="card-amount">{formatAmount(computeTotal(card.rows))}원</span>
              <button
                className="card-delete-btn"
                title="월 삭제"
                aria-label={`${card.name} 삭제`}
                onClick={(e) => handleDeleteCard(e, card.id, card.name)}
              >
                <IconTrash />
              </button>
            </div>
          ))}
        </div>
      )}

      <button
        className="fab"
        aria-label="월 추가"
        onClick={() => {
          const d = new Date()
          setNewYear(d.getFullYear())
          setNewMonth(d.getMonth() + 1)
          setCreateCardError('')
          setShowCreateModal(true)
        }}
        title="월 추가"
      >
        <IconPlus />
      </button>
    </div>
  )
}
