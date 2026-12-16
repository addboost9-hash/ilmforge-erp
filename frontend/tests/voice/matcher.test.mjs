// Voice control: understanding what was said.
// Run: node --test frontend/tests/voice
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalize, prepare, similarity, rank, decide, parseCommand, parseNumber, stripWake, punctuate, sound, unpolite, ACCEPT,
} from '../../src/voice/matcher.js';
import { PAGE_WORDS } from '../../src/voice/vocabulary.js';

/* The admin pages as commands.js builds them (the sidebar labels here are
   the real ones from layouts/navigation.js). */
const SIDEBAR = {
  '/dashboard': 'Smart Dashboard', '/students': 'Student Registry', '/hub/fees': 'Invoicing Hub',
  '/accounts': 'Accounts Ledger', '/payroll': 'Payroll Manager', '/expenses': 'Expense Tracker',
  '/attendance-hub': 'Attendance Tracker', '/examination': 'Exam Vault', '/staff': 'Staff Directory',
  '/hub/parents': 'Parent Network', '/library': 'Library System', '/transport': 'Fleet Manager',
  '/settings': 'School Settings', '/timetable': 'Class Schedule', '/homework/diary': 'Homework Diary',
};
const pages = Object.entries(PAGE_WORDS).map(([path, words]) => ({
  key: `go:${path}`, path, label: SIDEBAR[path] || words[0],
  phrases: [SIDEBAR[path], ...words].filter(Boolean).map(prepare),
}));
const top = (said, list = pages) => rank(said, list)[0];
const opens = (said) => {
  const d = decide(rank(prepare(said), pages));
  return d.action === 'run' ? d.best.item.path : `(${d.action})`;
};

test('page names in English, Roman Urdu and Urdu', () => {
  assert.equal(opens('students'), '/students');
  assert.equal(opens('student registry'), '/students');
  assert.equal(opens('fees'), '/hub/fees');
  assert.equal(opens('tankhwah'), '/payroll');
  assert.equal(opens('hazri'), '/attendance-hub');
  assert.equal(opens('kharcha'), '/expenses');
  assert.equal(opens('طلبہ'), '/students');
  assert.equal(opens('فیس'), '/hub/fees');
  assert.equal(opens('حاضری'), '/attendance-hub');
  assert.equal(opens('تنخواہ'), '/payroll');
  assert.equal(opens('fingerprint'), '/settings/biometric');
});

test('misheard and run-together words still find the page', () => {
  assert.equal(opens('dash board'), '/dashboard');
  assert.equal(opens('attendence'), '/attendance-hub');
  assert.equal(opens('acounts'), '/accounts');
  assert.equal(opens('time table'), '/timetable');
});

test('English words written in Urdu script match by sound', () => {
  assert.equal(sound('dashboard'), sound(normalize('ڈیشبورڈ')));
  assert.equal(opens('سٹوڈنٹس'), '/students');
  assert.equal(opens('ڈیش بورڈ'), '/dashboard');
  assert.equal(opens('ٹرانسپورٹ'), '/transport');
  assert.equal(opens('لائبریری'), '/library');
});

test('sound matching does not join unrelated English words', () => {
  // "print" and "parent" have the same consonants: only spelling counts in English.
  const r = top('print');
  assert.ok(!r || r.score < ACCEPT || r.item.path !== '/hub/parents', `print → ${r?.item.path} ${r?.score}`);
});

test('the fuller name wins: "fee register" is the tab, not the fee page', () => {
  const list = [
    ...pages,
    { key: 'el:1', label: 'Fee Register', phrases: [prepare('Fee Register')] },
    { key: 'el:2', label: 'Collect Fee', phrases: [prepare('💰 Collect Fee')] },
  ];
  assert.equal(top('fee register', list).item.key, 'el:1');
  assert.equal(top('collect fee', list).item.key, 'el:2');
});

test('spoken numbers match written ones', () => {
  assert.ok(similarity(prepare('class paanch'), prepare('Class 5')) >= 0.98);
  assert.equal(similarity(prepare('second term'), prepare('Second Term')), 1);
  assert.ok(similarity(prepare('class 5'), prepare('Class 6')) < ACCEPT);
  assert.ok(similarity(prepare('class 1'), prepare('Class 10')) < ACCEPT);
});

test('decide: one winner, same-name twins, close guesses, nothing', () => {
  const edit = (k) => ({ key: k, label: 'Edit', twin: 'n:edit', phrases: [prepare('Edit')] });
  assert.equal(decide(rank('edit', [edit('a'), edit('b'), edit('c')])).action, 'pick');
  assert.equal(decide(rank('edit', [edit('a')])).action, 'run');
  const near = [
    { key: 'x', label: 'Fee Defaulters', phrases: [prepare('Fee Defaulters')] },
    { key: 'y', label: 'Fee Structure', phrases: [prepare('Fee Structure')] },
  ];
  assert.equal(decide(rank('fee', near)).action, 'suggest');
  assert.equal(decide(rank('zebra crossing', pages)).action, 'none');
  // Two names for one page count once.
  const same = [{ key: 'go:/a', phrases: [prepare('alpha')] }, { key: 'go:/a', phrases: [prepare('alpha')] }];
  assert.equal(decide(rank('alpha', same)).action, 'run');
});

test('commands: open, click, search, type, fill, select', () => {
  const p = (t) => { const { text, ...rest } = parseCommand(t); return rest; };
  assert.deepEqual(p('Open students.'), { type: 'go', target: 'students' });
  assert.deepEqual(p('students kholo'), { type: 'go', target: 'students' });
  assert.deepEqual(p('fee dikhao'), { type: 'go', target: 'fee' });
  assert.deepEqual(p('طلبہ کھولو'), { type: 'go', target: 'طلبہ' });
  assert.deepEqual(p('فیس دکھاؤ'), { type: 'go', target: 'فیس' });
  assert.deepEqual(p('register tab'), { type: 'click', target: 'register' });
  assert.deepEqual(p('save dabao'), { type: 'click', target: 'save' });
  assert.deepEqual(p('click advanced search'), { type: 'click', target: 'advanced search' });
  assert.deepEqual(p('open tab fee register'), { type: 'click', target: 'fee register' });
  assert.deepEqual(p('search for Ali Khan'), { type: 'search', query: 'Ali Khan' });
  assert.deepEqual(p('Ali search karo'), { type: 'search', query: 'Ali' });
  assert.deepEqual(p('type hello world'), { type: 'type', value: 'hello world' });
  assert.deepEqual(p('fill name with Ali Khan'), { type: 'fill', field: 'name', value: 'Ali Khan' });
  assert.deepEqual(p('name mein Ali likho'), { type: 'fill', field: 'name', value: 'Ali' });
  assert.deepEqual(p('select class 5'), { type: 'select', target: 'class 5' });
  assert.deepEqual(p('students'), { type: 'auto', target: 'students' });
});

test('commands: Roman Urdu "do it" words and polite words', () => {
  const p = (t) => { const { text, ...rest } = parseCommand(t); return rest; };
  assert.deepEqual(p('save karo'), { type: 'auto', target: 'save' });
  assert.deepEqual(p('print kar do'), { type: 'auto', target: 'print' });
  assert.deepEqual(p('submit kardo'), { type: 'auto', target: 'submit' });
  assert.deepEqual(p('محفوظ کریں'), { type: 'auto', target: 'محفوظ' });
  assert.deepEqual(p('save pe click karo'), { type: 'click', target: 'save' });
  assert.deepEqual(p('add student ko click karo'), { type: 'click', target: 'add student' });
  assert.deepEqual(p('save dabaao'), { type: 'click', target: 'save' });
  assert.deepEqual(p('please click save'), { type: 'click', target: 'save' });
  assert.deepEqual(p('zara students kholo'), { type: 'go', target: 'students' });
  assert.deepEqual(p('acha fee dikhao please'), { type: 'go', target: 'fee' });
  assert.deepEqual(p('please scroll down'), { type: 'scroll', to: 'down' });
  assert.deepEqual(p('ok'), { type: 'yes' }); // alone it is an answer, not a polite word
  assert.deepEqual(p('band karo'), { type: 'close' });
  assert.deepEqual(p('saaf karo'), { type: 'clear' });
  assert.equal(unpolite('please'), 'please'); // nothing left: kept as said
  assert.equal(unpolite('jaldi se attendance kholo ji'), 'attendance kholo');
});

test('on-screen names: exact first, part of a card, "karo" ignored', () => {
  // "Admissions" said: the card reading "Admissions" beats the "Admission" link.
  const items = [
    { key: 'a', label: 'Admission', phrases: [prepare('Admission')] },
    { key: 'b', label: 'Admissions', phrases: [prepare('Admissions')] },
  ];
  assert.equal(decide(rank('admissions', items)).best.item.key, 'b');
  // Part of a longer name, in order.
  assert.ok(similarity(prepare('net this month'), prepare('Net this month Rs 0 income less expenses')) >= ACCEPT);
  assert.ok(similarity(prepare('ali khan'), prepare('Ali Khan Class 5 Roll 12')) >= ACCEPT);
  // One misheard word inside a long name counts less than an exact one.
  assert.ok(similarity(prepare('attendence'), prepare('Attendance kiosk')) < similarity(prepare('attendance'), prepare('Attendance kiosk')));
  // "karo" left in a target does not spoil it.
  assert.equal(similarity(prepare('save karo'), prepare('Save')), similarity(prepare('save'), prepare('Save')) - 0.015);
  // Digits still decide: "class 5" is not inside "Class 15 fees".
  assert.ok(similarity(prepare('class 5'), prepare('Class 15 fees')) < ACCEPT);
});

test('commands: moving around and listening', () => {
  const t = (s) => parseCommand(s).type;
  assert.equal(t('go back'), 'back');
  assert.equal(t('wapas'), 'back');
  assert.equal(t('واپس'), 'back');
  assert.deepEqual([t('scroll down'), parseCommand('neeche').to, parseCommand('نیچے').to], ['scroll', 'down', 'down']);
  assert.equal(parseCommand('sab se upar').to, 'top');
  assert.equal(t('show numbers'), 'numbers');
  assert.equal(t('stop'), 'stop');
  assert.equal(t('bas'), 'stop');
  assert.equal(t('help'), 'help');
  assert.equal(t('hands free'), 'handsFree');
  assert.equal(t('haan'), 'yes');
  assert.equal(t('nahi'), 'no');
  assert.equal(t('where am i'), 'where');
  assert.equal(t('refresh'), 'refresh');
  assert.equal(t('dictation'), 'dictate');
  assert.equal(t(''), 'none');
});

test('numbers, only when a number is expected', () => {
  assert.equal(parseNumber('five'), 5);
  assert.equal(parseNumber('number 12'), 12);
  assert.equal(parseNumber('paanch'), 5);
  assert.equal(parseNumber('پانچ'), 5);
  assert.equal(parseNumber('۷'), 7);
  assert.equal(parseNumber('twenty one'), 21);
  assert.equal(parseNumber('second'), 2);
  assert.equal(parseNumber('save'), null);
  assert.equal(parseCommand('five', { expectNumber: true }).type, 'pick');
  assert.equal(parseCommand('five').type, 'auto');
});

test('wake word', () => {
  assert.deepEqual(stripWake('OK IlmForge, open students'), { woke: true, rest: 'open students' });
  assert.deepEqual(stripWake('computer scroll down'), { woke: true, rest: 'scroll down' });
  assert.equal(stripWake('open students').woke, false);
  assert.equal(stripWake('IlmForge').rest, '');
});

test('dictation punctuation', () => {
  assert.equal(
    punctuate('dear parents comma school will remain closed tomorrow full stop new line thanks'),
    'dear parents, school will remain closed tomorrow.\nthanks',
  );
  assert.equal(punctuate('is it ready question mark'), 'is it ready?');
});
