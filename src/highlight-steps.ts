export type Copy = readonly [string, string, string]
type Step = readonly [selector: string, copy: Copy]
export const tours = {
  workspace: [
    ['.workspace-header select.lang', ['এখানে অ্যাপের ভাষা বদলাতে পারবেন।', 'यहाँ ऐप की भाषा बदल सकते हैं।', 'Change the app language here.']],
    ['.workspace-scene button.module', ['যে হিসাব নিয়ে কাজ করবেন, সেই মডিউল খুলুন।', 'जिस खाते पर काम करना है, उसका मॉड्यूल खोलें।', 'Open the module you want to work in.']],
  ],
  khata: [
    ['.kh-company-modules select', ['আগে সঠিক কোম্পানি বেছে নিন।', 'पहले सही कंपनी चुनें।', 'Choose the right company first.']],
    ['[data-tour-bills]', ['বিল খুলে বিক্রি, কেনা বা খরচ বেছে নিন।', 'बिल खोलकर बिक्री, खरीद या खर्च चुनें।', 'Open Bills and choose sale, purchase or expense.']],
    ['[data-tour-review], .kh-bill-start .books-buttons, [data-tour-bills]', ['বিলে পার্টি, তারিখ ও টাকা মিলিয়ে তারপর যাচাই করুন। গাইড নিজে বিল সেভ করে না।', 'बिल में पार्टी, तारीख और रकम मिलाकर जाँचें। गाइड बिल सेव नहीं करती।', 'Check the party, date and amount before reviewing the bill. The guide never saves it.']],
  ],
  lottery: [
    ['.lottery-module .lottery-company-bar select', ['সঠিক লটারি প্রতিষ্ঠান বেছে নিন।', 'सही लॉटरी संस्था चुनें।', 'Choose the correct lottery organization.']],
    ['.lottery-module [aria-label="Accounting workspace sections"]', ['দৈনিক এন্ট্রি, পেমেন্ট বা লেজার এখান থেকে খুলুন।', 'दैनिक एंट्री, भुगतान या लेजर यहाँ से खोलें।', 'Open Daily Entry, Payment or Ledger here.']],
  ],
  customer: [
    ['.customer-intro', ['এখানে শুধু আপনার সঙ্গে শেয়ার করা হিসাব দেখা যায়।', 'यहाँ केवल आपके साथ साझा किए गए खाते दिखते हैं।', 'Only accounts shared with you appear here.']],
    ['.customer-heading button:last-child', ['নতুন স্টেটমেন্ট দেখতে রিফ্রেশ করুন।', 'नया स्टेटमेंट देखने के लिए रीफ़्रेश करें।', 'Refresh to check for a new statement.']],
  ],
  results: [
    ['.results-controls', ['সঠিক ড্রয়ের তারিখ ও সময় বেছে নিন।', 'ड्रॉ की सही तारीख और समय चुनें।', 'Choose the correct draw date and time.']],
    ['.results-disclaimer', ['পুরস্কারের টাকা দেওয়া বা দাবি করার আগে সরকারি গেজেট মিলিয়ে নিন।', 'इनाम देने या दावा करने से पहले सरकारी गज़ट से मिलाएँ।', 'Check the official gazette before paying or claiming a prize.']],
  ],
  daily: [
    ['.daily-home-actions, .daily-tab-bar', ['হোমে আয় বা খরচ বেছে নতুন এন্ট্রি শুরু করুন।', 'होम पर आय या खर्च चुनकर एंट्री शुरू करें।', 'From Home, choose Income or Expense to start an entry.']],
    ['.daily-tab-bar', ['নিচের মেনু দিয়ে বাজেট ও রিপোর্ট দেখুন।', 'नीचे के मेनू से बजट और रिपोर्ट देखें।', 'Use the bottom menu to open Budget or Reports.']],
  ],
} as const satisfies Record<string, readonly Step[]>

export type HighlightView = keyof typeof tours
export function isHighlightView(view: string): view is HighlightView {
  return Object.hasOwn(tours, view)
}

export function isModuleTour(view: string): view is Exclude<HighlightView, 'workspace'> {
  return view !== 'workspace' && isHighlightView(view)
}
