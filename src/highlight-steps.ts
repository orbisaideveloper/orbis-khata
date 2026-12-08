import type { Language } from './i18n'

const localized = (bn: string, hi: string, en: string) => ({ bn, hi, en })
type Step = readonly [selector: string, message: Record<Language, string>]

export const guideTitles = {
  login: localized('সাইন-ইন গাইড', 'साइन-इन गाइड', 'Sign-in guide'),
  workspace: localized('মডিউল বাছাইয়ের গাইড', 'मॉड्यूल चुनने की गाइड', 'Choose a module guide'),
  khata: localized('খাতাবই গাইড', 'खाताबही गाइड', 'Khata guide'),
  lottery: localized('লটারি হিসাব গাইড', 'लॉटरी हिसाब गाइड', 'Lottery accounts guide'),
  customer: localized('কাস্টমার ভিউ গাইড', 'कस्टमर व्यू गाइड', 'Customer View guide'),
  results: localized('লটারি রেজাল্ট গাইড', 'लॉटरी नतीजे गाइड', 'Lottery Results guide'),
  daily: localized('দৈনিক হিসাব গাইড', 'दैनिक हिसाब गाइड', 'Daily Ledger guide'),
}

export const tourCopy = {
  bn: { back: 'আগের ধাপ', skip: 'এড়িয়ে যান', next: 'পরের ধাপ', finish: 'শেষ করুন', step: (i: number, n: number) => `${n}টির মধ্যে ধাপ ${i}` },
  hi: { back: 'पिछला चरण', skip: 'छोड़ें', next: 'अगला चरण', finish: 'समाप्त करें', step: (i: number, n: number) => `चरण ${i}, कुल ${n}` },
  en: { back: 'Previous step', skip: 'Skip', next: 'Next', finish: 'Finish', step: (i: number, n: number) => `Step ${i} of ${n}` },
}

export const tours = {
  login: [
    ['.login-title', localized('আপনার ORBIS অ্যাকাউন্টে সাইন ইন করুন। নতুন হলে সাইন-আপ বেছে নিন।', 'अपने ORBIS अकाउंट में साइन इन करें। नए हैं तो साइन-अप चुनें।', 'Sign in with your ORBIS account. If you are new, choose sign up.')],
    ['.login-scene form, .login-title', localized('পাসওয়ার্ড ভুলে গেলে রিকভারি ব্যবহার করুন। সাইন ইন হলে মূল হোম খুলবে।', 'पासवर्ड भूलने पर रिकवरी इस्तेमाल करें। साइन इन के बाद मुख्य होम खुलेगा।', 'Use account recovery if you forgot your password. Sign-in opens the main home.')],
  ],
  workspace: [
    ['.workspace-scene .modules', localized('আপনার প্রয়োজন অনুযায়ী চালু থাকা যেকোনো মডিউল বেছে নিন।', 'अपनी ज़रूरत के मुताबिक कोई भी उपलब्ध मॉड्यूल चुनें।', 'Choose any available module that fits your needs.')],
    ['.workspace-header-menu summary', localized('পরে অন্য মডিউল খুলতে মূল হোমে ফিরুন। সাহায্য ও টিউটোরিয়ালে গাইড আবার চালাতে পারবেন।', 'दूसरा मॉड्यूल खोलने के लिए मुख्य होम पर लौटें। सहायता और ट्यूटोरियल से गाइड फिर शुरू कर सकते हैं।', 'Return to Main home to switch modules. You can replay a guide from Help & Tutorials.')],
  ],
  khata: [
    ['.books > form.books-form, .kh-company-modules select, .kh-company-manage, .kh-company-modules', localized('বিদ্যমান কোম্পানি বেছে নিন। নতুন হলে কোম্পানি তৈরি / বদল থেকে নাম দিয়ে কোম্পানি তৈরি করুন।', 'मौजूदा कंपनी चुनें। नई कंपनी के लिए कंपनी बनाएँ / बदलें खोलें और नाम दर्ज करें।', 'Choose an existing company. To start a new one, use Create / switch company and enter its name.')],
    ['[data-tour-bills], .kh-quick-actions', localized('প্রথম বিলের আগে পার্টি ও আইটেম যোগ করুন। বিল থেকে বিক্রি, কেনা বা খরচ বেছে নিন।', 'पहले बिल से पहले पार्टी और आइटम जोड़ें। बिल से बिक्री, खरीद या खर्च चुनें।', 'Add a party and item before your first bill. Open Bills for sales, purchases or expenses.')],
    ['[data-tour-review], .kh-bill-start .books-buttons, .kh-bottom-nav', localized('সেভের আগে পার্টি, তারিখ ও টাকার অঙ্ক মিলিয়ে নিন। জমা, পেমেন্ট ও লেজার থেকে বাকি দেখুন।', 'सहेजने से पहले पार्टी, तारीख और रकम जाँचें। जमा, भुगतान और लेजर में बकाया देखें।', 'Check the party, date and amount before saving. Use payments and ledgers to follow outstanding balances.')],
  ],
  lottery: [
    ['.lottery-module input[aria-label="Business organization name"], .lottery-company-bar select, .lottery-company-bar', localized('আগে লটারি প্রতিষ্ঠান বেছে নিন। নতুন হলে সেটআপ ফর্মে প্রতিষ্ঠানের নাম দিয়ে তৈরি করুন।', 'पहले लॉटरी संस्था चुनें। नई संस्था के लिए सेटअप फ़ॉर्म में नाम भरें।', 'Select an existing lottery organization. For a new one, enter its name in the setup form.')],
    ['.lottery-module [aria-label="Accounting workspace sections"]', localized('তারিখ বেছে দৈনিক এন্ট্রি করুন। টাকা নেওয়া বা দেওয়ার জন্য পেমেন্ট খুলুন।', 'तारीख चुनकर दैनिक एंट्री करें। पैसे लेने या देने के लिए भुगतान खोलें।', 'Choose a date for Daily Entry. Open Payments to record money received or paid.')],
    ['.lottery-module [aria-label="Accounting workspace sections"]', localized('সেভের আগে পার্টি ও অঙ্ক মিলিয়ে নিন। লেজারে জমা, দেনা ও আগের এন্ট্রি দেখুন।', 'सहेजने से पहले पार्टी और रकम जाँचें। लेजर में जमा, बकाया और पुरानी एंट्री देखें।', 'Review the party and amounts before saving. Check receipts, dues and earlier entries in Ledger.')],
  ],
  customer: [
    ['.customer-intro', localized('এখানে শুধু আপনার সঙ্গে শেয়ার করা হিসাব দেখা যায়। হিসাবের মালিকের কাছে লিঙ্ক চাইতে পারেন।', 'यहाँ केवल आपके साथ साझा किए खाते दिखते हैं। खाता मालिक से लिंक माँग सकते हैं।', 'Only accounts shared with you appear here. Ask the account owner for a link if you need one.')],
    ['.customer-period, .customer-empty, .customer-intro', localized('শেয়ার করা হিসাব খুলে সময়কাল বেছে স্টেটমেন্ট দেখুন। এখানে মালিকের এন্ট্রি বদলানো যায় না।', 'साझा खाता खोलकर अवधि चुनें और विवरण देखें। यहाँ मालिक की एंट्री नहीं बदल सकती।', 'Open a shared account and choose a period to view its statement. You cannot change the owner’s entries here.')],
    ['.customer-heading button:last-child', localized('নতুন স্টেটমেন্ট দেখতে রিফ্রেশ করুন।', 'नया विवरण देखने के लिए रीफ़्रेश करें।', 'Refresh to check for a new statement.')],
  ],
  results: [
    ['.results-controls', localized('সঠিক ড্রয়ের তারিখ ও ভারতীয় সময় বেছে নিন।', 'ड्रॉ की सही तारीख और भारतीय समय चुनें।', 'Choose the draw date and time in IST.')],
    ['.ticket-search', localized('টিকিট স্ক্যান করুন বা সিরিজ ও নম্বর লিখে ফল মিলিয়ে নিন।', 'टिकट स्कैन करें या सीरीज़ और नंबर भरकर नतीजा जाँचें।', 'Scan a ticket or enter its series and number to check the result.')],
    ['.result-sheet, .results-disclaimer', localized('ড্রয়ের PDF দেখুন। পুরস্কার দেওয়া বা দাবি করার আগে সরকারি গেজেট মিলিয়ে নিন।', 'ड्रॉ का PDF देखें। इनाम देने या दावा करने से पहले सरकारी गज़ट जाँचें।', 'Open the draw PDF. Verify with the official gazette before paying or claiming a prize.')],
  ],
  daily: [
    ['.daily-opening-panel, .daily-home-heading', localized('মাস ও তারিখ বেছে নিন। প্রয়োজন হলে শুরুর ব্যালেন্স সেট করুন।', 'महीना और तारीख चुनें। ज़रूरत हो तो शुरुआती शेष सेट करें।', 'Choose a month and date. Set an opening balance only if you need one.')],
    ['.daily-home-actions, .daily-tab-bar', localized('হোম থেকে আয়, খরচ বা ট্রান্সফার শুরু করুন। সেভের আগে অঙ্ক ও তারিখ মিলিয়ে নিন।', 'होम से आय, खर्च या ट्रांसफ़र शुरू करें। सहेजने से पहले रकम और तारीख जाँचें।', 'Start income, expense or transfer from Home. Check the amount and date before saving.')],
    ['.daily-tab-bar', localized('নিচের মেনু থেকে বাজেট, পাওনা–দেনা ও রিপোর্ট দেখুন।', 'नीचे के मेनू से बजट, लेना–देना और रिपोर्ट देखें।', 'Use the bottom menu to review budgets, dues and reports.')],
  ],
} as const satisfies Record<keyof typeof guideTitles, readonly Step[]>

export type HighlightView = keyof typeof tours
export type ModuleTour = Exclude<HighlightView, 'workspace' | 'login'>
export const moduleTours: readonly ModuleTour[] = ['khata', 'lottery', 'customer', 'daily', 'results']

export function isModuleTour(view: string): view is ModuleTour {
  const available: readonly string[] = moduleTours
  return available.includes(view)
}
