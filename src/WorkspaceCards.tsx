import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { translations, type Language } from './i18n'
import { inLanguage } from './localize'
import { workspaceCopy, workspaceGuideCopy } from './workspace-copy'
import { WorkspaceIcon } from './WorkspaceIcon'
import type { ModuleTarget } from './ModulePicker'
import './workspace-cards.css'
import { dailyLedgerEnabled } from './daily-ledger/availability'

const defaultOrder = ['khata', 'farm', 'customer', 'lottery', 'daily', 'results'] as const
type CardId = typeof defaultOrder[number]
type Point = { x: number; y: number }
type Drag = { source: CardId; start: Point; point: Point; timer: number; active: boolean }
const holdTime = 450

function readOrder(key: string): CardId[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!Array.isArray(raw)) return [...defaultOrder]
    const ordered = raw.filter((id): id is CardId => defaultOrder.includes(id))
    return [...new Set([...ordered, ...defaultOrder])]
  } catch {
    return [...defaultOrder]
  }
}

function moveCard(order: CardId[], source: CardId, target: CardId) {
  const next = order.filter(id => id !== source)
  next.splice(order.indexOf(target), 0, source)
  return next
}

type VisibleCard = Exclude<CardId, 'farm'>
const isVisibleCard = (id: CardId): id is VisibleCard => id !== 'farm'
const groupOf = (id: CardId) => id === 'khata' || id === 'daily' ? 'main' : 'tools'
function canOpen(id: VisibleCard, signedIn: boolean, dailyWebEntry: boolean) {
  return id === 'khata' || (signedIn && (id !== 'daily' || dailyLedgerEnabled() || dailyWebEntry))
}
function readFavorite(key: string): VisibleCard | undefined {
  try {
    const raw = localStorage.getItem(key)
    return defaultOrder.includes(raw as CardId) && raw !== 'farm' ? raw as VisibleCard : undefined
  } catch { return undefined }
}


function cardAt(node: HTMLElement, point: Point): CardId | undefined {
  const card = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>('[data-workspace-card]')
  return card && node.contains(card) ? card.dataset.workspaceCard as CardId : undefined
}

function useCardDrag(root: React.RefObject<HTMLDivElement | null>, enabled: boolean, onMove: (source: CardId, target: CardId) => void) {
  const [dragging, setDragging] = useState<CardId>()
  const [hover, setHover] = useState<CardId>()
  useEffect(() => {
    const node = root.current
    if (!node || !enabled) return
    let drag: Drag | undefined
    let suppressClickUntil = 0
    function begin(target: EventTarget | null, point: Point) {
      if (drag || !(target instanceof Element)) return
      const source = target.closest<HTMLElement>('[data-workspace-card]')?.dataset.workspaceCard as CardId | undefined
      if (!source || target.closest('.workspace-card-controls')) return
      setHover(source)
      drag = { source, start: point, point, active: false, timer: window.setTimeout(() => {
        if (!drag) return
        drag.active = true
        setDragging(drag.source)
      }, holdTime) }
    }
    function finish(drop: boolean) {
      if (!drag) return
      window.clearTimeout(drag.timer)
      if (drag.active) {
        suppressClickUntil = Date.now() + 400
        const target = drop && cardAt(node!, drag.point)
        if (target && target !== drag.source) onMove(drag.source, target)
      }
      drag = undefined
      setDragging(undefined)
      setHover(undefined)
    }
    function move(point: Point, event: Event) {
      if (!drag) return
      drag.point = point
      if (drag.active) {
        if (event.cancelable) event.preventDefault()
        setHover(cardAt(node!, point))
      } else if (Math.hypot(point.x - drag.start.x, point.y - drag.start.y) > 10) {
        finish(false)
      }
    }
    function followTouch(event: TouchEvent) {
      if (event.touches.length !== 1) { finish(false); return }
      const { clientX: x, clientY: y } = event.touches[0]
      if (event.type === 'touchstart') begin(event.target, { x, y })
      else move({ x, y }, event)
    }
    function followMouse(event: PointerEvent) {
      if (event.pointerType === 'touch') return
      const point = { x: event.clientX, y: event.clientY }
      if (event.type === 'pointerdown' && event.button === 0) begin(event.target, point)
      if (event.type === 'pointermove') move(point, event)
    }
    const drop = () => finish(true)
    const cancel = () => finish(false)
    const pointerEnd = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') finish(event.type === 'pointerup')
    }
    const click = (event: MouseEvent) => {
      if (event.detail && Date.now() < suppressClickUntil) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    const menu = (event: MouseEvent) => { if (drag) event.preventDefault() }
    const scroll = window.setInterval(() => {
      if (!drag?.active) return
      const y = drag.point.y
      if (y < 55) window.scrollBy(0, -15)
      else if (y > window.innerHeight - 55) window.scrollBy(0, 15)
      else return
      setHover(cardAt(node, drag.point))
    }, 35)
    node.addEventListener('touchstart', followTouch, { passive: true })
    window.addEventListener('touchmove', followTouch, { passive: false })
    window.addEventListener('touchend', drop)
    window.addEventListener('touchcancel', cancel)
    node.addEventListener('pointerdown', followMouse)
    window.addEventListener('pointermove', followMouse)
    window.addEventListener('pointerup', pointerEnd)
    window.addEventListener('pointercancel', pointerEnd)
    node.addEventListener('click', click, true)
    node.addEventListener('contextmenu', menu)
    return () => {
      cancel()
      window.clearInterval(scroll)
      node.removeEventListener('touchstart', followTouch)
      window.removeEventListener('touchmove', followTouch)
      window.removeEventListener('touchend', drop)
      window.removeEventListener('touchcancel', cancel)
      node.removeEventListener('pointerdown', followMouse)
      window.removeEventListener('pointermove', followMouse)
      window.removeEventListener('pointerup', pointerEnd)
      window.removeEventListener('pointercancel', pointerEnd)
      node.removeEventListener('click', click, true)
      node.removeEventListener('contextmenu', menu)
    }
  }, [root, enabled, onMove])
  return { dragging, hover }
}

type CardProps = Readonly<{
  id: VisibleCard; ids: readonly VisibleCard[]; language: Language; active: boolean; arranging: boolean;
  pinned: boolean; favorite?: VisibleCard; dragging?: CardId; hover?: CardId; titleId: string;
  onOpen: (target: ModuleTarget) => void; onFavorite: (id: VisibleCard) => void;
  onReorder: (source: CardId, target: CardId) => void;
}>
function WorkspaceCard({id, ids, language, active, arranging, pinned, favorite, dragging, hover, titleId, onOpen, onFavorite, onReorder}: CardProps) {
  const c = workspaceCopy(language)
  const t = translations[language]
  const [title, description] = id === 'lottery' && !active ? [t.lot, c[id][1]] : c[id]
  const index = ids.indexOf(id)
  const move = (direction: number) => {
    const target = ids[index + direction]
    if (target) onReorder(id, target)
  }
  const contents = <><span className="r8-icon"><WorkspaceIcon name={id}/></span><span className="r8-copy">
    {pinned && <span className="r8-feature-mark"><WorkspaceIcon name="star"/>{c.pinMark}</span>}
    <strong id={titleId}>{title}</strong><small>{description}</small></span><span className="r8-arrow">
    {active ? <><WorkspaceIcon name="arrow"/><span className="r8-sr-only">{t.open}</span></> : <span className="r8-badge">{id === 'lottery' ? c.soon : c.later}</span>}
    </span></>
  return <article className="workspace-card" data-workspace-card={id} data-dragging={dragging === id || undefined} data-drop={dragging && hover === id && dragging !== id || undefined}>
    {active ? <button type="button" className="module r8-open" onClick={() => onOpen(id)}>{contents}</button> : <div className="module planned r8-open">{contents}</div>}
    {arranging && <div className="workspace-card-controls">
      <button type="button" className="r8-star" disabled={!active} aria-label={(favorite === id ? c.unfav : c.fav) + ' · ' + title}
        aria-pressed={favorite === id} onClick={() => onFavorite(id)}><WorkspaceIcon name="star"/><span>{favorite === id ? c.unfav : c.fav}</span></button>
      <button type="button" className="workspace-card-grip" aria-label={inLanguage(language, 'উপরে সরান', 'ऊपर ले जाएँ', 'Move up') + ' · ' + title} disabled={index <= 0} onClick={() => move(-1)}
        aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight" onKeyDown={event => {
          const direction = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key]
          if (direction) { event.preventDefault(); move(direction) }
        }}><WorkspaceIcon name="up"/></button>
      <button type="button" aria-label={inLanguage(language, 'নিচে সরান', 'नीचे ले जाएँ', 'Move down') + ' · ' + title} disabled={index >= ids.length - 1} onClick={() => move(1)}><WorkspaceIcon name="down"/></button>
    </div>}
  </article>
}
export function WorkspaceCards({ owner, language, onOpen, dailyWebEntry = false }: Readonly<{ owner: string | null; language: Language; onOpen: (target: ModuleTarget) => void; dailyWebEntry?: boolean }>) {
  const titleId = useId()
  const key = 'orbis.khata.workspace.cards.v1:' + (owner ?? 'guest')
  const favoriteKey = 'orbis.khata.workspace.favorite.v1:' + (owner ?? 'guest')
  const [order, setOrder] = useState(() => readOrder(key))
  const [favorite, setFavorite] = useState(() => readFavorite(favoriteKey))
  const [arranging, setArranging] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const reorder = useCallback((source: CardId, target: CardId) => {
    if (groupOf(source) === groupOf(target) && source !== favorite && target !== favorite) setOrder(current => moveCard(current, source, target))
  }, [favorite])
  const { dragging, hover } = useCardDrag(root, arranging, reorder)
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(order)) } catch { /* Keep the order for this session. */ }
  }, [key, order])
  useEffect(() => {
    try {
      if (favorite) localStorage.setItem(favoriteKey, favorite)
      else localStorage.removeItem(favoriteKey)
    } catch { /* Keep the favorite for this session. */ }
  }, [favorite, favoriteKey])
  const visible = order.filter(isVisibleCard).filter(id => owner || id === 'khata' || id === 'lottery')
  const active = (id: VisibleCard) => canOpen(id, Boolean(owner), dailyWebEntry)
  const pin = favorite && visible.includes(favorite) && active(favorite) ? favorite : undefined
  const chooseFavorite = (id: VisibleCard) => {
    if (active(id)) setFavorite(current => current === id ? undefined : id)
  }
  const c = workspaceCopy(language)
  const guide = workspaceGuideCopy(language)
  const groups = [
    {kind: 'pin', ids: pin ? [pin] : [], heading: c.pin, hint: ''},
    {kind: 'main', ids: visible.filter(id => id !== pin && groupOf(id) === 'main'), heading: c.main, hint: c.mainHint},
    {kind: 'tools', ids: visible.filter(id => id !== pin && groupOf(id) === 'tools'), heading: c.tools, hint: c.toolsHint},
  ]
  return <>
    <details className="r8-feature-guide"><summary><span className="r8-guide-icon"><WorkspaceIcon name="khata"/></span><span className="r8-guide-copy"><strong>{guide.title}</strong><small>{guide.sub}</small></span><span className="r8-guide-expand"><WorkspaceIcon name="down"/></span></summary>
      <div className="r8-guide-body">{(['khata','daily','lottery','customer','results'] as const).filter(id => visible.includes(id) && active(id)).map(id => <div key={id} className="r8-guide-row" data-guide-card={id}><span className="r8-guide-mini"><WorkspaceIcon name={id}/></span><span><strong>{guide[id][0]}</strong><small>{guide[id][1]}</small></span></div>)}</div>
    </details>
    <div className="r8-topline"><h2>{c.title}</h2><button className="r8-arrange" type="button" aria-pressed={arranging} onClick={() => setArranging(value => !value)}><WorkspaceIcon name="arrange"/>{arranging ? c.done : c.arrange}</button></div>
    {arranging && <p className="r8-hint">{c.hint}</p>}
    <div className="modules r8-modules" ref={root}>
      {groups.filter(group => group.ids.length > 0).map(group => <section key={group.kind} className="r8-section" data-workspace-group={group.kind}><div className="r8-heading"><h3>{group.heading}</h3>{group.hint && <span>{group.hint}</span>}</div>
        <div className="r8-cards">{group.ids.map(id => <WorkspaceCard key={id} id={id} ids={group.ids} language={language} active={active(id)} arranging={arranging} pinned={pin === id} favorite={favorite} dragging={dragging} hover={hover} titleId={titleId + id} onOpen={onOpen} onFavorite={chooseFavorite} onReorder={reorder}/>)}</div>
      </section>)}
    </div>
  </>
}
