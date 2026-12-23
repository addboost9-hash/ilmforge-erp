/**
 * Titles and descriptions of the public pages that need no data. Plain data
 * with no imports: utils/seo.js sets them in the browser as each page opens,
 * and vite.config.js writes them into each page's own copy of index.html at
 * build time, for link previews (WhatsApp, Facebook) and crawlers that do not
 * run JavaScript.
 */
export const SITE_NAME = 'IlmForge';

export const DESCRIPTION =
  'IlmForge is school management software for Pakistan: admissions, fee vouchers and online fee payments, ' +
  'fingerprint attendance, exams and result cards, payroll, and portals for parents, teachers and students.';

export const PUBLIC_PAGES = {
  '/': {
    title: 'IlmForge — School Management Software for Pakistan',
    description: DESCRIPTION,
  },
  '/register': {
    title: 'Register your school · IlmForge',
    description: 'Create your school\'s IlmForge account in minutes: students, fees, attendance, exams and parent portals in one place.',
  },
  '/login': {
    title: 'Sign in · IlmForge',
    description: 'Sign in to IlmForge: admin, accountant, teacher, parent, student and gatekeeper portals.',
  },
};
