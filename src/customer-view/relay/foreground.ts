import { useEffect } from 'react'
import { syncStatements } from './client'
import { clearRelayStages } from './status'
import { lotteryCommitted } from './wake'
/** Foreground only; no promise that Android executes a killed app. One request at a time. */
export function useStatementRelay(actor: string|null) {
  useEffect(()=>{
    if(!actor) return
    let active=true
    let running=false
    let queued=false
    const wake=()=>{
      if(!active || document.visibilityState==='hidden' || !navigator.onLine) return
      if(running) { queued=true;return }
      running=true
      const finished=()=>{
        running=false
        if(!active)return
        window.dispatchEvent(new Event('khata-statements-received'))
        if(queued) { queued=false;wake() }
      }
      void syncStatements(actor,()=>active).then(finished,finished)
    }
    const onCommitted = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === actor) wake()
    }
    wake()
    const timer=window.setInterval(wake,60000)
    window.addEventListener(lotteryCommitted,onCommitted)
    window.addEventListener('online',wake)
    window.addEventListener('khata-refresh',wake)
    document.addEventListener('visibilitychange',wake)
    return ()=>{active=false;clearRelayStages(actor);window.removeEventListener(lotteryCommitted,onCommitted);window.clearInterval(timer);window.removeEventListener('online',wake);window.removeEventListener('khata-refresh',wake);document.removeEventListener('visibilitychange',wake)}
  },[actor])
}
