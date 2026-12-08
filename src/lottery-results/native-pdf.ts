import { Capacitor, registerPlugin } from '@capacitor/core'
import type { Language } from '../i18n'
import type { DrawSlot } from './result-data'

export type PdfSource = 'sambad' | 'gazette' | 'sikkim-gazette'
type PdfRequest = Readonly<{
  date: string
  slot: DrawSlot
  source: PdfSource
  url?: string
  language: Language
}>

const viewer = registerPlugin<{ open(request: PdfRequest): Promise<void> }>('OrbisLotteryPdf')

export const usesNativeLotteryPdf = () => Capacitor.getPlatform() === 'android'
export const openNativeLotteryPdf = (request: PdfRequest) => viewer.open(request)
