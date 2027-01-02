/**
 * IlmForge desktop.
 *
 * The desktop build (VITE_DESKTOP=1) is served by IlmForge running on the
 * school's own computer. It is opened two ways:
 *   - in the IlmForge app on that computer, which adds window.ilmDesktop
 *     (backups, licence, network): `desktop` below;
 *   - in a browser on another computer or phone on the school network:
 *     `localServer` is true but `desktop` is null.
 * Either way the internet does not matter; only reaching that computer does.
 */
export const desktop = typeof window !== 'undefined' && window.ilmDesktop?.isDesktop ? window.ilmDesktop : null;
export const isDesktop = !!desktop;
export const localServer = import.meta.env.VITE_DESKTOP === '1';

/* Where the desktop app is published (GitHub Releases of the IlmForge
   repository). "latest/download/<name>" always gives the newest version:
   each release carries these two files under these fixed names, besides
   DaffodilsERP-Setup-<version>.exe and SHA256SUMS.txt (and, from 3.9.0,
   the same installer as IlmForge-Setup.exe for apps older than 3.9.0). */
const RELEASES = 'https://github.com/addboost9-hash/ilmforge-erp/releases';
export const DESKTOP_DOWNLOAD = {
  installer: `${RELEASES}/latest/download/DaffodilsERP-Setup.exe`,
  guide: `${RELEASES}/latest/download/IlmForge-Offline-Setup-Guide.pdf`,
  releases: RELEASES,
};

export const formatBytes = (n) => {
  if (!n && n !== 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
};
