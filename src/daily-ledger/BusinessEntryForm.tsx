import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react'
import { Store } from 'lucide-react'
import { today } from '../accounting/model'
import type { Language } from '../i18n'
import { BusinessIntentRejected, businessPartyBalance, businessHistory, projectBusinessMasters, type MasterState } from './business-accounts'
import { businessText } from './business-copy'
import { displayAmount, label } from './copy'
import { normalize, parseAmount, validDate, type BusinessCash, type BusinessMasterChange, type BusinessCategory, type BusinessDirection, type BusinessParty, type Entry, type Command } from './journal'
import type { BusinessIntentRecovery } from './business-intent'
import type { PartyCorrection } from './party-correction'
import { shellText } from './shell-copy'
import './business-entry.css'

export type BusinessDraft = Readonly<{ direction: BusinessDirection; original?: BusinessCash }>
type Write = (command: Command, correction?: PartyCorrection, retrying?: boolean) => Promise<void>
type Save = Readonly<{ command: Command; correction?: PartyCorrection; success: () => void }>
type Inline = 'party' | 'category' | 'subcategory'

function readText(fields: FormData, name: string) {
  const value = fields.get(name)
  return typeof value === 'string' ? value : ''
}

function cashCorrection(original: BusinessCash, command: BusinessCash): PartyCorrection {
  return { reversal: { version: 1, kind: 'reversal', id: crypto.randomUUID(), originalId: original.id,
    date: original.date, note: '' }, replacement: command }
}

function businessPartyName(party:BusinessParty) {
  return party.name + (party.detail ? ' · ' + party.detail : '')
}

function BusinessBalance({label,amount,language}:Readonly<{label:string;amount?:bigint;language:Language}>) {
  let tone: 'green' | 'red' | undefined
  if (amount !== undefined && amount !== 0n) tone = amount > 0n ? 'green' : 'red'
  return <output aria-label={label} data-tone={tone}>{amount===undefined?'—':displayAmount(amount,language).replace(/\.00$/u,'')}</output>
}

export function BusinessEntryForm({ draft, entries, language, onDirection, write, onDone, intents, masterLifecycle = false }: Readonly<{
  draft: BusinessDraft; entries: readonly Entry[]; language: Language;
  onDirection: (direction: BusinessDirection) => void; write: Write; onDone: () => void; intents?: BusinessIntentRecovery; masterLifecycle?: boolean
}>) {
  const original = draft.original
  const day = today()
  const { direction } = draft
  const [date, setDate] = useState(original?.date ?? day)
  const [partyId, setPartyId] = useState(original?.partyId ?? '')
  const [search, setSearch] = useState('')
  const [suggest, setSuggest] = useState(!original)
  const [amount, setAmount] = useState(original ? (BigInt(original.amountMinor) / 100n).toString() + '.' + original.amountMinor.padStart(3, '0').slice(-2) : '')
  const [categoryId, setCategoryId] = useState(original?.categoryId ?? '')
  const [subcategoryId, setSubcategoryId] = useState(original?.subcategoryId ?? '')
  const [inline, setInline] = useState<Inline>()
  const [formDirection, setFormDirection] = useState(direction)
  const [name, setName] = useState('')
  const [detail, setDetail] = useState('')
  const [masterEdit, setMasterEdit] = useState<{ target: MasterState; action: 'rename' | 'retire' }>()
  const [masterName, setMasterName] = useState('')
  const { busy, error, setError, pending, execute, retry, loading, recovery, retryRead } =
    useBusinessSave(write, intents, onDone)
  // A direction change from either nav discards only direction-specific controls.
  if (direction !== formDirection) {
    setFormDirection(direction)
    setCategoryId('')
    setSubcategoryId('')
    setInline(undefined)
    setMasterEdit(undefined)
  }
  const b = (key: Parameters<typeof businessText>[1]) => businessText(language, key)
  const s = (key: Parameters<typeof shellText>[1]) => shellText(language, key)
  const masters = projectBusinessMasters(entries)
  const parties = masters.filter((row): row is Extract<MasterState,{kind:'businessParty'}> => row.kind === 'businessParty' && (!row.retired || row.id === original?.partyId))
  const selected = parties.find(row => row.id === partyId)
  const categories = masters.filter((row): row is Extract<MasterState,{kind:'businessCategory'}> => row.kind === 'businessCategory' && row.direction === direction &&
    (!row.retired || row.id === original?.categoryId || row.id === original?.subcategoryId))
  const activeParty = selected && !selected.retired ? selected : undefined
  const selectedCategory = categories.find(row => row.id === categoryId && !row.retired)
  const selectedSubcategory = categories.find(row => row.id === subcategoryId && !row.retired)
  const balance = selected && validDate(date) && date <= day
    ? businessPartyBalance(businessHistory(entries), selected.id, date, original?.id) : undefined
  const options = parties.filter(row => (row.name + ' ' + (row.detail ?? '')).toLowerCase().includes(search.trim().toLowerCase())).slice(0, 20)

  function confirmInline() {
    if (!inline || !name.trim() || pending.current) return
    const header = { version: 1 as const, id: crypto.randomUUID(), date: day, note: '' }
    const command = inline === 'party'
      ? { ...header, kind: 'businessParty' as const, name, ...(detail.trim() && { detail }) }
      : { ...header, kind: 'businessCategory' as const, direction, name, ...(inline === 'subcategory' && { parentId: categoryId }) }
    try {
      const normalized = normalize(command)
      void execute({ command: normalized, success: () => {
        if (inline === 'party') { setPartyId(command.id); setSuggest(false); setSearch('') }
        else if (inline === 'category') { setCategoryId(command.id); setSubcategoryId('') }
        else setSubcategoryId(command.id)
        setInline(undefined)
      } })
    } catch { setError('invalid') }
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (loading || pending.current || inline || masterEdit) return
    const fields = new FormData(event.currentTarget)
    if (!selected || !categoryId || !validDate(date) || date > day) { setError('invalid'); return }
    try {
      const reference = readText(fields, 'reference')
      const command: BusinessCash = { version: 1, kind: 'businessCash', id: crypto.randomUUID(), direction, date, partyId,
        amountMinor: original && /^[0০०]+(?:\.[0০०]{1,2})?$/u.test(amount.trim()) ? '0' : parseAmount(amount),
        categoryId, ...(subcategoryId && { subcategoryId }), note: readText(fields, 'note'),
        ...(reference.trim() && { reference }),
        ...(original && { correctionOf: original.id }) }
      normalize(command)
      void execute({ command, ...(original && { correction: cashCorrection(original, command) }), success: onDone })
    } catch { setError('invalid') }
  }
  function beginMasterEdit(target: MasterState, action: 'rename' | 'retire') {
    if (pending.current) return
    setInline(undefined)
    setMasterName(target.name)
    setMasterEdit({ target, action })
  }
  function confirmMasterEdit() {
    if (!masterEdit || pending.current) return
    const { target, action } = masterEdit
    const common = { version: 1 as const, id: crypto.randomUUID(), date: day, note: '',
      kind: 'businessMasterChange' as const, targetId: target.id, previousId: target.revisionId }
    const input: BusinessMasterChange = action === 'rename' ? { ...common, action, name: masterName } : { ...common, action }
    try {
      void execute({ command: normalize(input), success: () => {
        if (action === 'retire') {
          if (target.id === partyId) { setPartyId(''); setSearch(''); setSuggest(true) }
          if (target.id === categoryId) { setCategoryId(''); setSubcategoryId('') }
          if (target.id === subcategoryId) setSubcategoryId('')
        }
        setMasterEdit(undefined)
      } })
    } catch { setError('invalid') }
  }
  function openInline(target: Inline) {
    setMasterEdit(undefined)
    setName(target === 'party' ? search : '')
    setDetail('')
    setInline(target)
  }
  function chooseCategory(value: string, sub: boolean) {
    setMasterEdit(undefined)
    if (value === 'add') { openInline(sub ? 'subcategory' : 'category'); return }
    if (sub) setSubcategoryId(value)
    else { setCategoryId(value); setSubcategoryId(''); setInline(undefined) }
  }
  const fieldTitle = direction === 'receive' ? b('receivedFrom') : b('paidTo')
  const partyName = selected ? businessPartyName(selected) : ''
  const inlineLabels = {party:'addParty',category:'addCategory',subcategory:'addSubcategory'} as const
  const createTitle = b(inlineLabels[inline ?? 'party'])
  const saveKey = direction === 'receive' ? 'saveReceipt' : 'savePayment'

  return <form className="dl-business-entry" onSubmit={submit} aria-label={s('business')}
    data-pending-nav={busy || (!intents && error === 'failed')}>
    <strong className="dl-be-title"><Store size={18} aria-hidden="true"/>{s('business')}</strong>
    <fieldset disabled={loading || busy || error==='failed' || error==='intentStorage'}>
      <fieldset className="dl-be-direction-group" aria-label={s('businessType')}>
        <div className="ms-seg dl-be-directions">
          {(['receive','payment'] as const).map(value => <button key={value} type="button" aria-pressed={value === direction}
            onClick={() => onDirection(value)}>{s(value)}</button>)}
        </div>
      </fieldset>
      <label className="dl-be-field">{s('businessDate')}<input type="date" required max={day} value={date}
        onChange={event => setDate(event.target.value)}/></label>
      <BusinessPartyField title={fieldTitle} find={b('findParty')} add={b('addParty')} expanded={suggest}
        value={suggest ? search : partyName} options={options.filter(row => !row.retired)}
        onType={value => { setMasterEdit(undefined);setPartyId(''); setSearch(value); setSuggest(true) }}
        onToggle={() => { setSearch(''); setSuggest(value => !value) }}
        onSelect={id=>{ setMasterEdit(undefined);setPartyId(id); setSuggest(false); setInline(undefined) }} onAdd={()=>openInline('party')}/>
      {inline === 'party' && renderAdd()}
      {renderMasterActions(activeParty)}
      <div className="dl-be-amount">
        <label className="dl-be-field">{s('businessAmount')} (₹)<input required inputMode="decimal"
          value={amount} onChange={event => setAmount(event.target.value)}/></label>
        <div className="dl-be-field"><span>{b('lastBalance')}</span>
          <BusinessBalance label={b('lastBalance')} amount={balance} language={language}/></div>
      </div>
      <BusinessCategoryField title={b('category')} value={categoryId} add={b('addCategory')}
        placeholder={b('selectCategory')} options={categories.filter(row=>!row.parentId && (!row.retired || row.id===categoryId))} onChange={value=>chooseCategory(value,false)}/>
      {inline === 'category' && renderAdd()}
      {renderMasterActions(selectedCategory)}
      <BusinessCategoryField title={b('subcategory')} value={subcategoryId} add={b('addSubcategory')} disabled={!categoryId}
        placeholder={b('selectSubcategory')} options={categories.filter(row=>row.parentId===categoryId && (!row.retired || row.id===subcategoryId))} onChange={value=>chooseCategory(value,true)}/>
      {inline === 'subcategory' && renderAdd()}
      {renderMasterActions(selectedSubcategory)}
      <label className="dl-be-field">{b('note')}<textarea name="note" placeholder={b('noteHint')} maxLength={240} defaultValue={original?.note}/></label>
      <label className="dl-be-field">{b('reference')}<input name="reference" placeholder={b('referenceHint')} maxLength={80} defaultValue={original?.reference}/></label>
      <button className="dl-be-save" type="submit" disabled={Boolean(inline || masterEdit)}>{b(original ? 'saveChanges' : saveKey)}</button>
    </fieldset>
    {error && <p role="alert">{b(error)}</p>}
    {recovery && <p>{recovery.command.date} · {s(recovery.command.direction)} · {displayAmount(BigInt(recovery.command.amountMinor), language)}</p>}
    {(error === 'failed' || error === 'intentStorage') && <button type="button" className="dl-be-save"
      disabled={loading || busy} onClick={error === 'intentStorage' ? retryRead : retry}>{b('retrySave')}</button>}
    {(busy || loading) && <output>{label(language, 'loading')}</output>}
  </form>

  function renderMasterActions(target?: MasterState) {
    if (!masterLifecycle || !target || original || inline) return null
    const open = masterEdit?.target.id === target.id
    return <div className="dl-be-inline">
      {!open && <>
        <button type="button" onClick={() => beginMasterEdit(target, 'rename')}>{b('renameMaster')} · {target.name}</button>
        <button type="button" onClick={() => beginMasterEdit(target, 'retire')}>{b('retireMaster')} · {target.name}</button>
      </>}
      {open && <>
        {masterEdit.action === 'rename'
          ? <label className="dl-be-field">{b('masterName')}<input value={masterName} maxLength={80}
            onChange={event => setMasterName(event.target.value)}/></label>
          : <p>{b('retireMasterImpact')} · {target.name}</p>}
        <button type="button" disabled={masterEdit.action === 'rename' && !masterName.trim()}
          onClick={confirmMasterEdit}>{b(masterEdit.action === 'rename' ? 'saveChanges' : 'retireMaster')}</button>
        <button type="button" onClick={() => setMasterEdit(undefined)}>{b('cancel')}</button>
      </>}
    </div>
  }

  function renderAdd() {
    return <InlineBusinessFields title={createTitle} name={name} detail={detail}
      detailLabel={inline==='party'?b('detail'):undefined}
      parent={inline==='subcategory'?categories.find(row=>row.id===categoryId)?.name:undefined}
      add={b('add')} cancel={b('cancel')} onName={setName} onDetail={setDetail} onConfirm={confirmInline}
      onCancel={()=>setInline(undefined)}/>
  }
}

function InlineBusinessFields({ title, name, detail, detailLabel, parent, add, cancel, onName, onDetail, onConfirm, onCancel }: Readonly<{
  title:string; name:string; detail:string; detailLabel?:string; parent?:string; add:string; cancel:string
  onName:(value:string)=>void; onDetail:(value:string)=>void; onConfirm:()=>void; onCancel:()=>void
}>) {
  return <div className="dl-be-inline">
    <label className="dl-be-field">{title}<input value={name} maxLength={80} onChange={event=>onName(event.target.value)}/></label>
    {detailLabel && <label className="dl-be-field">{detailLabel}<input value={detail} maxLength={80}
      onChange={event=>onDetail(event.target.value)}/></label>}
    {parent && <p>{parent}</p>}
    <button type="button" disabled={!name.trim()} onClick={onConfirm}>{add}</button>
    <button type="button" onClick={onCancel}>{cancel}</button>
  </div>
}

function useBusinessSave(write: Write, intents: BusinessIntentRecovery | undefined, onDone: () => void) {
  const complete = useRef(onDone)
  useEffect(() => { complete.current = onDone }, [onDone])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'failed' | 'invalid' | 'duplicate' | 'intentStorage' | 'masterConflict' | 'masterChildren'>()
  const [loaded, setLoaded] = useState(!intents)
  const [attempt, setAttempt] = useState(0)
  const [recovery, setRecovery] = useState<Awaited<ReturnType<BusinessIntentRecovery['read']>>>()
  const pending = useRef<Save | undefined>(undefined)
  const running = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    if (!intents) return
    let current = true
    void intents.read().then(intent => {
      if (!current) return
      pending.current = intent ? { ...intent, success: () => complete.current() } : undefined
      setRecovery(intent)
      setError(intent ? 'failed' : undefined)
      setLoaded(true)
    }, () => {
      if (!current) return
      setError('intentStorage')
      setLoaded(true)
    })
    return () => { current = false }
  }, [intents, attempt])

  async function stageCash(intent: Save, retrying: boolean) {
    if (!intents || intent.command.kind !== 'businessCash' || retrying) return true
    try {
      if (await intents.stage({ command: intent.command, correction: intent.correction })) return true
      retryRead()
    } catch { setError('intentStorage') }
    return false
  }

  function finish(intent: Save) {
    if (intents && intent.command.kind === 'businessCash') intents.acknowledge(intent.command.id)
    pending.current = undefined
    setRecovery(undefined)
    intent.success()
  }

  async function reject(intent: Save, reason: unknown) {
    if (intents && reason instanceof BusinessIntentRejected) {
      try {
        await intents.clear(intent.command.id)
        pending.current = undefined
        setRecovery(undefined)
        setError('invalid')
      } catch { setError('failed') }
      return
    }
    if ((!intents || intent.command.kind !== 'businessCash') && reason instanceof Error &&
        ['DAILY_BUSINESS_DUPLICATE', 'DAILY_REFERENCE_INVALID', 'DAILY_COMMAND_INVALID',
          'DAILY_DATE_INVALID', 'DAILY_AMOUNT_INVALID', 'DAILY_BUSINESS_MASTER_CONFLICT', 'DAILY_BUSINESS_MASTER_CHILDREN'].includes(reason.message)) {
      pending.current = undefined
      if (reason.message === 'DAILY_BUSINESS_MASTER_CHILDREN') setError('masterChildren')
      else if (reason.message === 'DAILY_BUSINESS_MASTER_CONFLICT') setError('masterConflict')
      else setError(reason.message === 'DAILY_BUSINESS_DUPLICATE' ? 'duplicate' : 'invalid')
    } else setError('failed')
  }

  async function execute(intent: Save, retrying = false) {
    if (running.current || !loaded) return
    pending.current = intent
    running.current = true
    setBusy(true)
    setError(undefined)
    try {
      if (!await stageCash(intent, retrying) || !mounted.current) return
      await write(intent.command, intent.correction, retrying)
      if (mounted.current) finish(intent)
    } catch (reason) {
      if (mounted.current) await reject(intent, reason)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  function retryRead() { setLoaded(false); setAttempt(value => value + 1) }
  return { busy, error, setError, pending, execute, loading: !loaded, recovery, retryRead,
    retry: () => { if (pending.current) void execute(pending.current, true) } }
}

function BusinessPartyField({ title, find, add, expanded, value, options, onType, onToggle, onSelect, onAdd }: Readonly<{
  title: string; find: string; add: string; expanded: boolean; value: string; options: readonly BusinessParty[];
  onType: (value: string) => void; onToggle: () => void; onSelect: (id: string) => void; onAdd: () => void
}>) {
  const inputId = useId()
  const choices = useId()
  return <>
    <div className="dl-be-field">
      <label htmlFor={inputId}>{title}</label>
      <div className="dl-be-party">
        <input id={inputId} type="search" autoComplete="off" maxLength={80} placeholder={find} value={value}
          onChange={event=>onType(event.target.value)}/>
        <button type="button" aria-expanded={expanded} aria-controls={choices} aria-label={find} onClick={onToggle}>⌄</button>
      </div>
    </div>
    <div id={choices} className="dl-be-options" hidden={!expanded}>
      {options.map(row => <button type="button" key={row.id}
        onClick={()=>onSelect(row.id)}>{businessPartyName(row)}</button>)}
      <button type="button" onClick={onAdd}>+ {add}</button>
    </div>
  </>
}

function BusinessCategoryField({title,value,add,placeholder,options,disabled,onChange}:Readonly<{
  title:string;value:string;add:string;placeholder:string;options:readonly BusinessCategory[];disabled?:boolean;
  onChange:(value:string)=>void
}>) {
  const fieldId=useId()
  return <div className="dl-be-field">
    <label htmlFor={fieldId}>{title}</label>
    <select id={fieldId} disabled={disabled} value={value} onChange={event=>onChange(event.target.value)}>
      <option value="add">+ {add}</option>
      <option value="">{placeholder}</option>
      {options.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
    </select>
  </div>
}
