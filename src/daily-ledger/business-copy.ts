import type { Language } from '../i18n'

const copy = {
  receivedFrom: ['যাঁর কাছ থেকে পেলাম', 'किससे मिला', 'Received from'],
  paidTo: ['যাঁকে দিলাম', 'किसे दिया', 'Paid to'],
  lastBalance: ['আগের ব্যালেন্স', 'पिछला शेष', 'Last Balance'],
  findParty: ['নাম লিখে খুঁজুন', 'नाम से खोजें', 'Search by name'],
  addParty: ['পার্টি যোগ করুন', 'पक्ष जोड़ें', 'Add party'],
  detail: ['একই নাম হলে আলাদা পরিচয় লিখুন', 'समान नाम होने पर अलग पहचान लिखें', 'Distinguishing detail for a shared name'],
  addCategory: ['ক্যাটাগরি যোগ করুন', 'श्रेणी जोड़ें', 'Add category'],
  addSubcategory: ['সাব-ক্যাটাগরি যোগ করুন', 'उपश्रेणी जोड़ें', 'Add sub-category'],
  category: ['ক্যাটাগরি', 'श्रेणी', 'Category'],
  subcategory: ['সাব-ক্যাটাগরি (ঐচ্ছিক)', 'उपश्रेणी (वैकल्पिक)', 'Sub-category (Optional)'],
  selectCategory: ['ক্যাটাগরি বাছুন', 'श्रेणी चुनें', 'Select category'],
  selectSubcategory: ['সাব-ক্যাটাগরি বাছুন', 'उपश्रेणी चुनें', 'Select sub-category'],
  note: ['নোট (ঐচ্ছিক)', 'नोट (वैकल्पिक)', 'Note (Optional)'],
  reference: ['বিল / রেফারেন্স (ঐচ্ছিক)', 'बिल / संदर्भ (वैकल्पिक)', 'Bill / Reference No. (Optional)'],
  noteHint: ['সংক্ষিপ্ত বিবরণ লিখুন', 'संक्षिप्त विवरण लिखें', 'Write a short description'],
  referenceHint: ['থাকলে লিখুন', 'हो तो दर्ज करें', 'Enter only if available'],
  saveReceipt: ['জমা সেভ করুন', 'प्राप्ति सहेजें', 'Save receipt'],
  savePayment: ['খরচ সেভ করুন', 'भुगतान सहेजें', 'Save payment'],
  saveChanges: ['পরিবর্তন সেভ করুন', 'बदलाव सहेजें', 'Save changes'],
  retrySave: ['একই এন্ট্রি আবার যাচাই করুন', 'उसी एंट्री को फिर जाँचें', 'Retry the same entry'],
  intentStorage: ['আগের এন্ট্রি যাচাই করা যাচ্ছে না। আবার যাচাই করুন।', 'पिछली एंट्री की पुष्टि नहीं हो सकी। फिर जाँचें।', 'Could not check the saved entry. Try checking again.'],
  duplicate: ['এই নামে একই পরিচয় আগে থেকেই আছে।', 'इस नाम और पहचान की एंट्री पहले से है।', 'This name and detail already exist.'],
  invalid: ['তারিখ, পার্টি, ক্যাটাগরি ও পরিমাণ যাচাই করুন।', 'तारीख़, पक्ष, श्रेणी और राशि जाँचें।', 'Check the date, party, category and amount.'],
  failed: ['সেভ নিশ্চিত হয়নি। নতুন এন্ট্রি না করে একই চেষ্টা আবার করুন।', 'सहेजने की पुष्टि नहीं हुई। नई एंट्री के बजाय वही फिर आज़माएँ।', 'Save not confirmed. Retry the same entry rather than creating a new one.'],
  renameMaster: ['নাম বদলান', 'नाम बदलें', 'Rename'],
  retireMaster: ['নিষ্ক্রিয় করুন', 'निष्क्रिय करें', 'Retire'],
  masterName: ['নতুন নাম', 'नया नाम', 'New name'],
  retireMasterImpact: ['নতুন এন্ট্রিতে আর দেখা যাবে না। পুরোনো হিসাব অক্ষত থাকবে।', 'नई एंट्री में नहीं दिखेगा। पुराना हिसाब सुरक्षित रहेगा।', 'Hide from new entries; keep existing accounts and history.'],
  masterConflict: ['নাম বা অবস্থা ইতিমধ্যে বদলেছে। ফের খুলুন।', 'नाम या स्थिति पहले ही बदल गई है। फिर खोलें।', 'Name or status changed. Reopen the entry.'],
  masterChildren: ['আগে সক্রিয় সাব-ক্যাটাগরি নিষ্ক্রিয় করুন।', 'पहले सक्रिय उपश्रेणियाँ निष्क्रिय करें।', 'Retire active sub-categories first.'],
  edit: ['সম্পাদনা', 'संपादित करें', 'Edit'],
  delete: ['মুছুন', 'हटाएँ', 'Delete'],
  deleteQuestion: ['ব্যবসার এই এন্ট্রি বাতিল করবেন?', 'क्या यह व्यवसाय एंट्री रद्द करें?', 'Delete this business entry?'],
  deleteImpact: ['টাকার হিসাব থেকে বাদ যাবে। পুরোনো রেকর্ড ইতিহাসে থাকবে।', 'राशि का असर हटेगा। पिछली एंट्री इतिहास में रहेगी।', 'Reverse the cash effect and retain the original in history.'],
  continue: ['এগিয়ে যান', 'आगे बढ़ें', 'Continue'],
  cancel: ['বাতিল', 'रद्द करें', 'Cancel'],
  add: ['যোগ করুন', 'जोड़ें', 'Add'],
} as const

export function businessText(language: Language, key: keyof typeof copy) {
  const index = { bn: 0, hi: 1, en: 2 } as const
  return copy[key][index[language]]
}
