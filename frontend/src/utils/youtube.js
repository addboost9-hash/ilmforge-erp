/** The video's id when the link is a YouTube link (for its thumbnail), else null. */
export function youTubeId(url) {
  try {
    const u = new URL(url);
    if (u.hostname === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
    if (/(^|\.)youtube\.com$/.test(u.hostname)) {
      if (u.searchParams.get('v')) return u.searchParams.get('v');
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/);
      return m ? m[1] : null;
    }
  } catch { /* not a link */ }
  return null;
}
