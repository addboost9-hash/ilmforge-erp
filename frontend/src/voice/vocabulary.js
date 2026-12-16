/**
 * The words voice control understands, besides what is written on screen.
 *
 * People rarely say the sidebar label ("Student Registry"); they say
 * "students", "bache", "طلبہ". PAGE_WORDS gives each admin page the names
 * people use for it in English, Roman Urdu and Urdu. Everything else on a page
 * (tabs, buttons, links) is matched by the text written on it.
 *
 * Plain data, no browser code: the matcher and its tests import it directly.
 */

export const PAGE_WORDS = {
  '/dashboard': ['dashboard', 'home', 'home page', 'main page', 'ڈیش بورڈ', 'ہوم'],
  '/mentor-ai': ['ai', 'ai copilot', 'copilot', 'mentor', 'assistant'],
  '/reports-hub': ['reports', 'report', 'insights', 'reports hub', 'رپورٹ', 'رپورٹس', 'رپورٹیں'],
  '/analytics/students': ['analytics', 'student analytics', 'charts', 'graphs'],
  '/academics': ['curriculum', 'academics', 'syllabus', 'planner', 'nisab', 'نصاب'],
  '/examination': ['exams', 'exam', 'examination', 'results', 'imtihan', 'imtehan', 'papers', 'امتحان', 'امتحانات', 'رزلٹ'],
  '/timetable': ['timetable', 'time table', 'schedule', 'class schedule', 'ٹائم ٹیبل'],
  '/homework/diary': ['homework', 'home work', 'diary', 'ہوم ورک', 'ڈائری'],
  '/online-classes': ['online classes', 'virtual classes', 'online class', 'آن لائن کلاس'],
  '/attendance-hub': ['attendance', 'haziri', 'hazri', 'hazari', 'حاضری'],
  '/behaviour': ['behaviour', 'behavior', 'discipline', 'ڈسپلن'],
  '/gate-passes': ['gate pass', 'gate passes', 'gate', 'گیٹ پاس'],
  '/visitor-desk': ['visitors', 'visitor', 'reception', 'ملاقاتی'],
  '/ptm': ['ptm', 'parent meetings', 'parent teacher meeting', 'meetings'],
  '/hub/fees': ['fee', 'fees', 'fee hub', 'invoices', 'invoicing', 'challan', 'fee collection', 'فیس', 'چالان'],
  '/accounts': ['accounts', 'account', 'ledger', 'bank', 'hisab', 'hisaab', 'اکاؤنٹس', 'اکاؤنٹ', 'حساب', 'کھاتہ'],
  '/payroll': ['payroll', 'salary', 'salaries', 'tankhwah', 'tankhwa', 'tankha', 'تنخواہ', 'تنخواہیں', 'پے رول'],
  '/expenses': ['expenses', 'expense', 'kharcha', 'kharche', 'akhrajat', 'اخراجات', 'خرچہ', 'خرچے'],
  '/students': ['students', 'student', 'student list', 'talba', 'bache', 'bachay', 'bachon', 'طلبہ', 'طالب علم', 'سٹوڈنٹس', 'اسٹوڈنٹس', 'بچے'],
  '/admissions/wizard': ['admission', 'new admission', 'admit', 'admit student', 'dakhla', 'dakhila', 'داخلہ', 'نیا داخلہ'],
  '/staff': ['staff', 'teachers', 'teacher', 'employees', 'asatiza', 'asatza', 'سٹاف', 'اسٹاف', 'اساتذہ', 'ٹیچرز', 'عملہ'],
  '/human-resource': ['hr', 'human resource', 'human resources'],
  '/hub/parents': ['parents', 'parent', 'walidain', 'والدین'],
  '/alumni': ['alumni', 'old students', 'passed out students'],
  '/announcements': ['announcements', 'announcement', 'notices', 'notice', 'notice board', 'اعلانات', 'اعلان', 'نوٹس'],
  '/notifications/sms': ['sms', 'text message', 'messages', 'ایس ایم ایس', 'میسج'],
  '/chat': ['chat', 'messenger', 'team chat', 'چیٹ'],
  '/sops': ['sops', 'sop', 'playbook', 'policies'],
  '/library': ['library', 'books', 'kitabain', 'لائبریری', 'کتب خانہ', 'کتابیں'],
  '/transport': ['transport', 'bus', 'buses', 'van', 'fleet', 'ٹرانسپورٹ', 'بس', 'وین'],
  '/stock/pos': ['store', 'shop', 'pos', 'canteen', 'point of sale', 'stock', 'دکان', 'کینٹین'],
  '/tasks': ['tasks', 'task', 'to do list', 'todo'],
  '/settings': ['settings', 'school settings', 'school profile', 'سیٹنگز', 'سیٹنگ', 'ترتیبات'],
  '/settings/payments': ['payment settings', 'bank account', 'iban'],
  '/settings/portal-links': ['portal links', 'login links'],
  '/settings/ai': ['ai keys', 'api keys'],
  '/settings/import-export': ['import', 'export', 'excel', 'import export'],
  '/settings/past-records': ['past records', 'old records', 'previous records'],
  '/launch-setup': ['quick setup', 'setup'],
  '/settings/backup': ['backup', 'restore'],
  '/settings/desktop': ['this computer'],
  '/manual': ['manual', 'user manual', 'guide'],
  '/profile': ['profile', 'my profile', 'change password', 'پروفائل'],
  '/settings/biometric': ['fingerprint', 'fingerprint machine', 'fingerprint machines', 'biometric', 'فنگر پرنٹ'],
  '/attendance/barcode': ['kiosk', 'attendance kiosk', 'scanner', 'barcode'],
  '/fees/defaulters': ['defaulters', 'defaulter', 'unpaid fees'],
};

/* Verbs around a page name: "open students", "students kholo", "طلبہ کھولو". */
export const GO_BEFORE = [
  'open', 'go to', 'goto', 'go', 'navigate to', 'navigate', 'show me', 'show', 'take me to',
  'launch', 'display', 'visit', 'switch to', 'jump to', 'bring up',
];
export const GO_AFTER = [
  'kholo', 'kholen', 'kholein', 'kholain', 'kholiye', 'khol do', 'kholdo', 'khol den', 'khol dein', 'kholna',
  'kolo', 'colo', 'khulo', 'khol',
  'open karo', 'open kro', 'open kar do', 'open kardo', 'open krdo', 'open karen', 'open karein',
  'open kar dein', 'open kijiye', 'open',
  'dikhao', 'dikhaen', 'dikhayen', 'dikhaiye', 'dikha do', 'dikhado', 'dekhao',
  'par jao', 'pe jao', 'pr jao', 'per jao', 'pay jao', 'mein jao', 'me jao', 'pe chalo', 'par chalo',
  'pe le jao', 'par le jao', 'chalo', 'chalen', 'le chalo',
  'کھولو', 'کھولیں', 'کھولئے', 'کھول دو', 'دکھاؤ', 'دکھائیں', 'دکھا دو', 'پر جاؤ', 'پہ جاؤ', 'پر چلو', 'چلو',
  'اوپن کرو', 'اوپن کریں',
];

/* Verbs for something on the page: "click save", "save dabao", "register tab". */
export const CLICK_BEFORE = [
  'click on', 'click', 'press', 'tap on', 'tap', 'hit', 'open tab', 'select tab', 'go to tab', 'tab',
];
export const CLICK_AFTER = [
  'pe click karo', 'par click karo', 'pr click karo', 'per click karo', 'py click karo', 'ko click karo',
  'pe click kro', 'par click kro', 'pr click kro', 'pe click kardo', 'pe click kar do', 'par click kar do',
  'pe click karen', 'par click karen', 'pe click karein', 'pe click kijiye', 'pe click', 'par click', 'pr click',
  'click karo', 'click kro', 'click karen', 'click karein', 'click kar do', 'click kardo', 'click krdo',
  'click kar dein', 'click kijiye', 'click',
  'ko dabao', 'dabao', 'dabaao', 'dabaen', 'dabayen', 'dabayein', 'dabaiye', 'daba do', 'dabado', 'daba dein',
  'daba den', 'press karo', 'press kro', 'press kar do', 'press', 'pe tap karo', 'tap karo',
  'tab kholo', 'tab open karo', 'tab open', 'tab',
  'پر کلک کرو', 'پر کلک کریں', 'پہ کلک کرو', 'کلک کرو', 'کلک کریں', 'کو دباؤ', 'دباؤ', 'دبائیں', 'دبا دو',
  'دبا دیں', 'ٹیب کھولو', 'ٹیب',
];

/* "Do it" said after a name, with no hint whether a page or a button is
   meant: "save karo", "print kar do", "submit کریں". Both are looked for. */
export const ACT_AFTER = [
  'karo', 'kro', 'kardo', 'krdo', 'kar do', 'kar den', 'kar dein', 'kar dijiye', 'karen', 'karein', 'kijiye',
  'kijie', 'kar', 'کرو', 'کریں', 'کر دو', 'کر دیں', 'کیجئے', 'کیجیے',
];

/* Said around a command, meaning nothing: "please …", "zara … karo", "acha …". */
export const POLITE_BEFORE = [
  'please', 'plz', 'pls', 'kindly', 'zara', 'zra', 'acha', 'achha', 'accha', 'ok', 'okay', 'hey', 'ab',
  'abhi', 'jaldi se', 'jaldi', 'can you', 'could you', 'would you', 'will you', 'i want to', 'i would like to',
  'i need to', 'mujhe', 'mjhe', 'please can you', 'ذرا', 'پلیز', 'اچھا', 'اب',
];
export const POLITE_AFTER = ['please', 'plz', 'pls', 'jaldi', 'zara', 'ji', 'jee', 'sir', 'na', 'now', 'abhi', 'پلیز', 'جی'];

/* Words that carry no meaning in a command. Single words are dropped while
   matching; phrases are cut from the spoken text first. */
export const FILLER_PHRASES = [
  'can you', 'could you', 'would you', 'i want to', 'i want', 'i would like to', 'lets', 'let us',
  'please go', 'for me', 'kar do', 'kar den', 'kar dein', 'kar dijiye', 'is page pe', 'is page par',
  'is page per', 'is page mein', 'yahan pe', 'yahan par', 'jaldi se', 'براہ کرم', 'کر دو', 'کر دیں',
];
export const FILLER_WORDS = [
  'please', 'plz', 'pls', 'kindly', 'zara', 'jaldi', 'now', 'abhi', 'the', 'a', 'an', 'my', 'me', 'mujhe',
  'mera', 'meri', 'mere', 'ji', 'jee', 'sir', 'yaar', 'ok', 'okay', 'page', 'screen', 'section', 'module',
  'wala', 'wali', 'wale', 'ka', 'ki', 'ke', 'ko', 'tab', 'button', 'link', 'option', 'icon',
  'karo', 'kro', 'kardo', 'krdo', 'karen', 'karein', 'kijiye', 'pe', 'par', 'pr', 'per', 'py', 'hai', 'hy',
  'پلیز', 'ذرا', 'مجھے', 'میرا', 'میری', 'صفحہ', 'پیج', 'والا', 'والی', 'کا', 'کی', 'کے', 'کو', 'ٹیب', 'بٹن',
  'کرو', 'کریں', 'پر', 'پہ', 'ہے',
];

/* Spoken numbers, for "show numbers" and "which one?". Ordinals too. */
export const NUMBER_WORDS = {
  zero: 0, one: 1, won: 1, two: 2, to: 2, too: 2, three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7,
  eight: 8, ate: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  ek: 1, aik: 1, do: 2, teen: 3, char: 4, chaar: 4, panch: 5, paanch: 5, chay: 6, chhe: 6, che: 6,
  saat: 7, sat: 7, aath: 8, ath: 8, nau: 9, das: 10,
  pehla: 1, pehli: 1, pehle: 1, doosra: 2, dusra: 2, doosri: 2, dusri: 2, teesra: 3, teesri: 3,
  'ایک': 1, 'دو': 2, 'تین': 3, 'چار': 4, 'پانچ': 5, 'چھ': 6, 'سات': 7, 'آٹھ': 8, 'نو': 9, 'دس': 10,
  'پہلا': 1, 'پہلی': 1, 'دوسرا': 2, 'دوسری': 2, 'تیسرا': 3, 'تیسری': 3,
};

/* Said while dictating: turned into punctuation. */
export const PUNCTUATION = [
  [/\s*\b(?:new paragraph|naya paragraph)\b\s*/gi, '\n\n'],
  [/\s*\b(?:new line|next line|nayi line|nai line)\b\s*/gi, '\n'],
  [/\s*\b(?:full stop|period)\b/gi, '.'],
  [/\s*\bcomma\b/gi, ','],
  [/\s*\bquestion mark\b/gi, '?'],
  [/\s*\bexclamation mark\b/gi, '!'],
  [/\s*\bcolon\b/gi, ':'],
  [/\s*\bhyphen\b\s*/gi, '-'],
  [/\s*(?:فل سٹاپ|ختم)\s*$/g, '۔'],
  [/\s*سوالیہ نشان/g, '؟'],
];
