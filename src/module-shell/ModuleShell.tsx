import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import './module-shell.css'

const paths = {
  home: 'm3 10 9-7 9 7v10h-6v-6H9v6H3z', receive: 'M19 5 5 19M5 9v10h10',
  payment: 'M5 19 19 5M9 5h10v10', reports: 'M4 20V4M4 20h16M8 16l4-5 4 2 4-7',
  budget: 'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 7h8M8 12h2m4 0h2M8 16h2m4 0h2',
  dues: 'M3 7h17l-4-4m4 4-4 4M21 17H4l4-4m-4 4 4 4',
  business: 'M3 9l2-5h14l2 5M4 9v11h16V9M9 20v-6h6v6M3 9h18',
} as const

function ShellIcon({ kind }: Readonly<{kind: keyof typeof paths | 'modules'}>) {
  return <svg viewBox="0 0 24 24" aria-hidden="true">{kind === 'modules' ?
    [[3,3],[14,3],[3,14],[14,14]].map(([x,y]) => <rect key={x+','+y} x={x} y={y} width="7" height="7" rx="1"/>) :
    <path d={paths[kind]}/>}</svg>
}

type Action = Readonly<{ label: string; run: () => void; disabled?: boolean }>
type Shortcut = Action & { icon: 'home' | 'receive' | 'payment' | 'reports'; current?: boolean }
type Group = Readonly<{ label: string; actions: readonly Action[] }>
export type Metric = Readonly<{label: string; value: string; tone?: 'green' | 'red'; symbol?: 'receive' | 'payment' | '＋' | '−'}>

function useKeyboardViewport() {
  const frame = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const viewport = window.visualViewport
    const node = frame.current
    if (!viewport || !node) return
    function resize() {
      if (!viewport || !node) return
      const editing = node.contains(document.activeElement) &&
        document.activeElement?.matches('input, textarea, [contenteditable="true"]')
      const hasKeyboard = editing && viewport.scale === 1 && window.innerHeight - viewport.height > 100
      if (hasKeyboard) node.style.setProperty('--ms-viewport', Math.floor(viewport.height)+'px')
      else node.style.removeProperty('--ms-viewport')
    }
    viewport.addEventListener('resize', resize)
    node.addEventListener('focusin', resize)
    node.addEventListener('focusout', resize)
    return () => {
      viewport.removeEventListener('resize', resize)
      node.removeEventListener('focusin', resize)
      node.removeEventListener('focusout', resize)
    }
  }, [])
  return frame
}

export function ApplicationShell({header, children, bottom, layer, page}: Readonly<{
  header: ReactNode; children: ReactNode; bottom: ReactNode; layer: ReactNode; page: string
}>) {
  const frame = useKeyboardViewport()
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0 }, [page])
  return <div className="module-shell" data-page={page} ref={frame}>
    <div className="ms-scroll" ref={scroll}><div className="ms-content">{header}{children}</div></div>
    {bottom}{layer}
  </div>
}

export function ModuleHeader({ title, menu, back }: Readonly<{title:string; menu:Action; back:Action}>) {
  return <header className="ms-header">
    <button type="button" className="ms-iconbtn" aria-label={menu.label} onClick={menu.run}>⋯</button>
    <h1 tabIndex={-1}>{title}</h1>
    <button type="button" className="ms-iconbtn" aria-label={back.label} onClick={back.run}>←</button>
  </header>
}

export function ModuleSwitcher({ action }: Readonly<{action: Action}>) {
  return <button type="button" className="ms-modules" aria-haspopup="dialog" onClick={action.run}>
    <ShellIcon kind="modules"/>{action.label}<span aria-hidden="true">⌄</span>
  </button>
}

export function PeriodSelector({ switcher, mode, month, range, date, before, after, selection, today }: Readonly<{
  switcher: ReactNode; mode: 'month' | 'range'; month:Action; range:Action; date:Action
  before:Action; after:Action; selection:string; today:ReactNode
}>) {
  return <div className="daily-home-heading ms-period-area">
    <div className="ms-toolbar">{switcher}<div className="ms-seg">
      <button type="button" aria-pressed={mode==='month'} onClick={month.run}>{month.label}</button>
      <button type="button" aria-pressed={mode==='range'} onClick={range.run}>{range.label}</button>
    </div></div>
    <div className="ms-period"><div className="ms-period-controls">
      {mode==='month' && <button type="button" aria-label={before.label} onClick={before.run}>‹</button>}
      <button type="button" aria-label={date.label+', '+selection} aria-haspopup="dialog" onClick={date.run}>{selection}{mode==='range'?' ⌄':''}</button>
      {mode==='month' && <button type="button" aria-label={after.label} disabled={after.disabled} onClick={after.run}>›</button>}
    </div><span className="ms-today">{today}</span></div>
  </div>
}

export function ShellDialog({ title, close, closeLabel, children, drawer = false }: Readonly<{
  title:string; closeLabel:string; close:() => void; children:ReactNode; drawer?:boolean
}>) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const shell = dialog.closest('.module-shell')
    const active = document.activeElement
    const opener = active instanceof HTMLElement && shell?.contains(active) ? active : null
    // Close while the dialog is still connected: unmounting an open modal does
    // not run the browser's normal focus restoration.
    dialog.setAttribute('closedby', 'any')
    dialog.showModal?.()
    return () => {
      if (dialog.open) dialog.close?.()
      if (opener?.isConnected) {
        opener.focus({preventScroll:true})
        if (document.activeElement === opener) return
      }
      shell?.querySelector<HTMLElement>('.ms-header h1')?.focus({preventScroll:true})
    }
  }, [])
  return <dialog ref={ref} open={typeof HTMLDialogElement!=='undefined' && !HTMLDialogElement.prototype.showModal ? true : undefined} className={drawer?'ms-drawer':'ms-dialog'} aria-labelledby={id}
    onCancel={event => { event.preventDefault(); close() }}>
    <div className={drawer?'ms-drawer-inner':'ms-dialog-inner'}>
      <div className="ms-dialog-head"><strong id={id}>{title}</strong>
        <button type="button" className="ms-iconbtn" aria-label={closeLabel} onClick={close}>×</button></div>
      {children}
    </div>
  </dialog>
}

export function ExpandableNavigation({groups, common}: Readonly<{
  groups: readonly Group[]; common: readonly Action[]
}>) {
  return <div className="ms-drawer-body">
    {groups.map(group => <details key={group.label}>
      <summary>{group.label}</summary>{group.actions.map(action => <NavigationAction key={action.label} action={action}/>)}
    </details>)}
    {common.map(action => <NavigationAction key={action.label} action={action} arrow/>)}
  </div>
}

export function NavigationAction({action,arrow}: Readonly<{action:Action;arrow?:boolean}>) {
  return <button type="button" disabled={action.disabled} onClick={action.run}>{action.label}{arrow?' ›':''}</button>
}

export function BottomShortcuts({label, actions, inactive}: Readonly<{label:string;actions:readonly Shortcut[];inactive?:boolean}>) {
  return <nav className="ms-bottom daily-tab-bar" aria-label={label} inert={inactive} aria-hidden={inactive || undefined}>
    {actions.map(action => <button type="button" key={action.icon} aria-current={action.current?'page':undefined}
      onClick={action.run} disabled={action.disabled}><ShellIcon kind={action.icon}/>{action.label}</button>)}
  </nav>
}

export function SummaryMetrics({cash, metrics}: Readonly<{cash:Metric;metrics:readonly Metric[]}>) {
  return <section className="ms-summary" aria-label={cash.label}>
    <div className="ms-muted">{cash.label}</div><div className="ms-cash" data-tone={cash.tone}>{cash.value}</div>
    <dl className="ms-grid">{metrics.map(metric => <div className="ms-metric" key={metric.label}>
      <dt><span aria-hidden="true" className="ms-badge" data-tone={metric.tone}>{metric.symbol==='receive'||metric.symbol==='payment' ? <ShellIcon kind={metric.symbol}/> : metric.symbol}</span>{metric.label}</dt>
      <dd data-tone={metric.tone}>{metric.value}</dd>
    </div>)}</dl>
  </section>
}

export function ModuleCard({ title, icon, stats, onOpen }: Readonly<{
  title:string; icon:'budget' | 'dues' | 'business'; stats:readonly Metric[]; onOpen:()=>void
}>) {
  return <button type="button" className="ms-card" onClick={onOpen}>
    <span className="ms-cardhead"><span className="ms-tile"><ShellIcon kind={icon}/></span>{title}
      <span className="ms-chevron" aria-hidden="true">›</span></span>
    <span className="ms-stats" data-columns={stats.length}>{stats.map(stat => <span key={stat.label}>
      <span className="ms-muted">{stat.label}</span><b data-tone={stat.tone}>{stat.value}</b></span>)}</span>
  </button>
}
