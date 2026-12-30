/**
 * Titles and descriptions of the public pages that need no data. Plain data
 * with no imports: utils/seo.js sets them in the browser as each page opens,
 * and vite.config.js writes them into each page's own copy of index.html at
 * build time, for link previews (WhatsApp, Facebook) and crawlers that do not
 * run JavaScript.
 */
export const SITE_NAME = 'Daffodils Foundation ERP';

export const DESCRIPTION =
  'Daffodils Foundation ERP runs Daffodils Foundation School: admissions, fee vouchers and online fee payments, ' +
  'fingerprint attendance, exams and result cards, payroll, and portals for parents, teachers and students.';

export const PUBLIC_PAGES = {
  '/': {
    title: 'Daffodils Foundation ERP — Learning for Life',
    description: DESCRIPTION,
  },
  '/register': {
    title: 'Register your school · Daffodils Foundation ERP',
    description: 'Create your school\'s Daffodils Foundation ERP account in minutes: students, fees, attendance, exams and parent portals in one place.',
  },
  '/login': {
    title: 'Sign in · Daffodils Foundation ERP',
    description: 'Sign in to Daffodils Foundation ERP: admin, accountant, teacher, parent, student and gatekeeper portals.',
  },
};
