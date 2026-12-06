import { Capacitor } from '@capacitor/core'
import type { Language } from './i18n'

const pages = {
  profile: ['অ্যাকাউন্ট ও প্রোফাইল', 'अकाउंट और प्रोफ़ाइल', 'Account & Profile', '♙'],
  'switch-account': ['অ্যাকাউন্ট বদলান', 'अकाउंट बदलें', 'Switch account', '⇄'],
  security: ['নিরাপত্তা ও সাইন-ইন', 'सुरक्षा और साइन-इन', 'Security & sign-in', '◇'],
  'drive-backup': ['ব্যাকআপ ও রিস্টোর', 'बैकअप और बहाली', 'Backup & Restore', '⇧'],
  synchronization: ['সিঙ্ক্রোনাইজেশন', 'सिंक्रनाइज़ेशन', 'Synchronization', '↻'],
  appearance: ['ডিজাইন', 'दिखावट', 'Appearance', '◐'],
  about: ['ORBIS সম্পর্কে', 'ORBIS के बारे में', 'About ORBIS', 'ⓘ'],
  help: ['সহায়তা ও টিউটোরিয়াল', 'सहायता और ट्यूटोरियल', 'Help & Tutorials', 'ⓘ'],
} as const

export type SettingsView = keyof typeof pages
export const settingsViews = Object.keys(pages) as SettingsView[]

export function isSettingsView(view: unknown): view is SettingsView {
  return typeof view === 'string' && Object.hasOwn(pages, view)
}

export function settingsLabel(view: SettingsView, language: Language) {
  if (language === 'bn') return pages[view][0]
  if (language === 'hi') return pages[view][1]
  return pages[view][2]
}

export function settingsIcon(view: SettingsView) {
  return pages[view][3]
}

export function releaseVersion() {
  if (Capacitor.isNativePlatform()) return import.meta.env.VITE_KHATA_ANDROID_RELEASE || 'Unavailable'
  return 'Web · ' + (import.meta.env.VITE_KHATA_WEB_RELEASE || 'local')
}
