import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { SITE_NAME, DESCRIPTION, PUBLIC_PAGES } from './seoPages';

/**
 * What search engines and link previews (WhatsApp, Facebook, X) read for
 * each page: title, description, canonical address, social image, and
 * whether the page may be indexed at all.
 *
 * index.html carries the defaults for crawlers that do not run JavaScript
 * (the build gives /register and /login their own copy, vite.config.js).
 * <RouteSeo> (App.jsx) sets them for every route as it opens; a public page
 * that knows more (a school's own page) calls useSeo() to add its details.
 * Everything behind a sign-in is marked noindex.
 */

export const SITE_URL = (import.meta.env.VITE_SITE_URL || 'https://ilmforge-erp.vercel.app').replace(/\/$/, '');
const NAME = SITE_NAME;
const IMAGE = `${SITE_URL}/og-image.jpg`;

/** Titles and descriptions of the public pages that need no data (seoPages.js). */
const PUBLIC = PUBLIC_PAGES;

/** A school's own public pages: /s/<slug>, /s/<slug>/apply, /s/<slug>/fees. */
const SCHOOL_PAGE = /^\/s\/[^/]+(\/(apply|fees))?\/?$/;

/**
 * Browser-tab titles of the pages that stay out of search results and set
 * none of their own. Without these a page kept the title of the one opened
 * before it ("Sign in" on the forgot-password page, the home page's title on
 * a portal), which is what a bookmark, the tab strip and the history show.
 * The admin pages set theirs in AdminLayout. `school` adds the school's name
 * to a portal's title: a parent with two schools' portals open can tell them
 * apart.
 */
const TITLES = {
  '/forgot-password': 'Forgot password',
  '/reset-password': 'Choose a new password',
  '/verify-phone': 'Verify your email',
  '/change-password-required': 'Change your password',
  '/setup': 'Set up your school',
  '/kiosk': 'Visitor kiosk',
  '/platform-control': 'Platform Control',
  '/suspended': 'Account suspended',
  '/apply-admission': 'Admission application',
  '/fee-voucher': 'Fee voucher',
  '/messenger': { title: 'Messages', school: true },
  '/parent-portal': { title: 'Parent Portal', school: true },
  '/teacher-portal': { title: 'Teacher Portal', school: true },
  '/student-portal': { title: 'Student Portal', school: true },
  '/accountant-portal': { title: 'Accountant Portal', school: true },
  '/gatekeeper-portal': { title: 'Gatekeeper Portal', school: true },
  '/gatekeeper-portal/visitors': { title: 'Visitors', school: true },
  '/gatekeeper-portal/face': { title: 'Face attendance', school: true },
};

function schoolName() {
  try { return JSON.parse(localStorage.getItem('school') || 'null')?.name || ''; } catch { return ''; }
}

/** The tab title for a page that is not indexed, or '' to leave it alone. */
export function privateTitle(path) {
  const t = TITLES[path];
  if (!t) return '';
  const { title, school } = typeof t === 'string' ? { title: t } : t;
  const name = school && schoolName();
  return `${title} · ${name || NAME}`;
}

function meta(attr, key, content) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (content == null) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function canonical(href) {
  let el = document.head.querySelector('link[rel="canonical"]');
  if (!href) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('link');
    el.rel = 'canonical';
    document.head.appendChild(el);
  }
  el.href = href;
}

function structuredData(data) {
  const id = 'page-ld';
  let el = document.getElementById(id);
  if (!data) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('script');
    el.type = 'application/ld+json';
    el.id = id;
    document.head.appendChild(el);
  }
  el.textContent = JSON.stringify(data);
}

/**
 * Apply one page's details. Leave `title` out to keep the one already set
 * (pages behind sign-in set their own). `noindex` hides the page from
 * search results and drops the canonical link.
 */
export function applySeo({ path = '/', title, description, image, noindex = false, jsonLd = null } = {}) {
  if (title) document.title = title;
  const url = `${SITE_URL}${path === '/' ? '/' : path.replace(/\/$/, '')}`;
  meta('name', 'robots', noindex ? 'noindex, nofollow' : 'index, follow');
  canonical(noindex ? null : url);
  structuredData(noindex ? null : jsonLd);
  if (noindex) return;
  const desc = description || DESCRIPTION;
  const img = image || IMAGE;
  meta('name', 'description', desc);
  meta('property', 'og:title', title || document.title);
  meta('property', 'og:description', desc);
  meta('property', 'og:url', url);
  meta('property', 'og:image', img);
  meta('name', 'twitter:title', title || document.title);
  meta('name', 'twitter:description', desc);
  meta('name', 'twitter:image', img);
}

const tidy = (path) => (path.length > 1 ? path.replace(/\/$/, '') : '/');
const indexable = (path) => Boolean(PUBLIC[path]) || SCHOOL_PAGE.test(path);

/**
 * For a public page that knows its own details (e.g. a school's page).
 * The same page reached without the school in its address (/fee-voucher,
 * /apply-admission) stays out of search results.
 */
export function useSeo({ title, description, image, noindex = false, jsonLd = null }) {
  const { pathname } = useLocation();
  const ld = jsonLd ? JSON.stringify(jsonLd) : '';
  useEffect(() => {
    const path = tidy(pathname);
    applySeo({
      path, title, description, image,
      noindex: noindex || !indexable(path),
      jsonLd: ld ? JSON.parse(ld) : null,
    });
  }, [pathname, title, description, image, noindex, ld]);
}

/**
 * Search details for a school's own pages. `page` is 'home', 'apply' or
 * 'fees'. An uploaded logo stored inline (data:) is not a usable link, so
 * only a web address is offered as the image.
 */
export function schoolSeo(school, page = 'home') {
  if (!school?.name) return {};
  const where = school.city ? `, ${school.city}` : '';
  const logo = /^https?:\/\//.test(school.logoUrl || '') ? school.logoUrl : undefined;
  const home = `${SITE_URL}/s/${encodeURIComponent(school.slug || '')}`;
  const pages = {
    home: {
      title: `${school.name}${where}`,
      description: `${school.name}${where}: apply for admission online, download fee vouchers, and sign in to the parent, student and staff portals.`,
    },
    apply: {
      title: `Admission — ${school.name}`,
      description: `Apply online for admission to ${school.name}${where}. Fill in the form and the school will contact you.`,
    },
    fees: {
      title: `Fee voucher — ${school.name}`,
      description: `Download and print a ${school.name} fee voucher with the student's roll number.`,
    },
  };
  return {
    ...pages[page],
    image: logo,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'School',
      name: school.name,
      url: home,
      ...(logo && { logo, image: logo }),
      ...(school.phone && { telephone: school.phone }),
      ...(school.email && { email: school.email }),
      ...((school.address || school.city) && {
        address: {
          '@type': 'PostalAddress',
          ...(school.address && { streetAddress: school.address }),
          ...(school.city && { addressLocality: school.city }),
          addressCountry: 'PK',
        },
      }),
    },
  };
}

/** Sets every route's defaults as it opens. Rendered once, inside the router. */
export function RouteSeo() {
  const { pathname } = useLocation();
  useEffect(() => {
    const path = tidy(pathname);
    const page = PUBLIC[path];
    if (page) applySeo({ path, ...page });
    else if (SCHOOL_PAGE.test(path)) applySeo({ path }); // the page adds its school's name
    else applySeo({ path, noindex: true, title: privateTitle(path) || undefined });
  }, [pathname]);
  return null;
}
