/**
 * Daffodils ERP Desktop app.
 *
 * Start-up: licence → database ready (created, or updated with a backup
 * first) → server on this computer → first-run setup if no school yet →
 * the Daffodils ERP window. Everything works with no internet; the school's data
 * stays in its own folder, untouched by installing, upgrading or removing
 * the program.
 */
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, shell, clipboard, nativeImage, Notification } = require('electron');

app.setAppUserModelId('com.ilmforge.desktop');
// Before the single-instance lock, which belongs to the data folder. The
// school's files stay in AppData\Roaming\IlmForge, the folder every version
// has used, whatever the app is called (Electron would otherwise pick a new,
// empty folder named after the app).
if (process.env.ILMFORGE_DATA_DIR) app.setPath('userData', path.resolve(process.env.ILMFORGE_DATA_DIR));
else app.setPath('userData', path.join(app.getPath('appData'), 'IlmForge'));
// The browser's own caches in one sub-folder, apart from the school's files.
app.setPath('sessionData', path.join(app.getPath('userData'), 'browser'));
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  const paths = require('./lib/paths');
  const config = require('./lib/config');
  const license = require('./lib/license');
  const server = require('./lib/server');
  const backup = require('./lib/backup');
  const log = require('./lib/log');
  const sqlServer = require('./lib/sqlServer');
  const updates = require('./lib/updates');
  const firewall = require('./lib/firewall');
  const os = require('os');
  // The same reader of connection strings the server uses (plain JS).
  const sqlUrl = () => require(path.join(paths.backendDir, 'src', 'utils', 'sqlServerUrl.js'));

  // Windows picks the right size for the title bar and taskbar from the .ico
  // (each size drawn on its own: scripts/make-icon.js).
  const ICON = path.join(__dirname, 'pages', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
  const PAGES = path.join(__dirname, 'pages');
  let splash = null;
  let mainWin = null;
  let pageWin = null;
  let tray = null;
  let quitting = false;
  // Opened by Windows at sign-in ("Open when Windows starts"): start quietly
  // in the taskbar corner; the window opens from there, or by opening the app.
  const BACKGROUND = process.argv.includes('--background');
  const waits = new WeakMap(); // page window -> { resolve, quitOnClose }

  const status = (text) => { log.app(text); for (const w of [splash, pageWin]) { if (w && !w.isDestroyed()) w.webContents.send('status', text); } };

  /* ─── windows ──────────────────────────────────────────────── */
  function showSplash() {
    splash = new BrowserWindow({
      width: 520, height: 340, frame: false, resizable: false, show: false, center: true, icon: ICON,
      backgroundColor: '#0d2056', webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true },
    });
    splash.loadFile(path.join(PAGES, 'splash.html'));
    splash.once('ready-to-show', () => splash.show());
  }

  function showPage(name, { width = 880, height = 680, query = {}, wait = null } = {}) {
    if (pageWin && !pageWin.isDestroyed()) { waits.delete(pageWin); pageWin.close(); }
    const w = new BrowserWindow({
      width, height, show: false, center: true, icon: ICON, title: 'Daffodils ERP', autoHideMenuBar: true,
      backgroundColor: '#F1F5F9', webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true },
    });
    if (wait) waits.set(w, wait);
    w.setMenuBarVisibility(false);
    w.loadFile(path.join(PAGES, `${name}.html`), { query });
    w.once('ready-to-show', () => { w.show(); if (splash && !splash.isDestroyed()) splash.hide(); });
    w.on('closed', () => {
      if (pageWin === w) pageWin = null;
      const pending = waits.get(w);
      waits.delete(w);
      if (!pending || quitting) return;
      // Closing the licence or setup window at start-up ends the app;
      // closing a licence renewal opened from the app just goes back.
      if (pending.quitOnClose) { quitting = true; app.quit(); } else pending.resolve(null);
    });
    pageWin = w;
    return w;
  }

  /* A page that something waits on: resolved by finishPage(), or by being
     closed (then the app quits, unless quitOnClose is false). */
  function waitForPage(name, opts = {}) {
    return new Promise((resolve) => showPage(name, { ...opts, wait: { resolve, quitOnClose: opts.quitOnClose !== false } }));
  }
  const waiting = () => !!(pageWin && waits.has(pageWin));
  function finishPage(value) {
    const w = pageWin;
    const pending = w && waits.get(w);
    if (!pending) return;
    waits.delete(w);
    w.close();
    pending.resolve(value);
  }

  function openMain() {
    const cfg = config.load();
    const w = cfg.window || {};
    mainWin = new BrowserWindow({
      width: w.width || 1360, height: w.height || 860, minWidth: 1000, minHeight: 640, show: false, icon: ICON, title: 'Daffodils ERP',
      backgroundColor: '#F1F5F9',
      // autoplayPolicy: the attendance kiosk says "Thank you, attendance
      // marked" for a fingerprint punch with nobody clicking the screen first.
      webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, spellcheck: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    const origin = server.url();
    mainWin.loadURL(`${origin}/`);
    mainWin.once('ready-to-show', () => {
      if (BACKGROUND) {
        ensureTray();
        tray?.displayBalloon?.({ title: 'Daffodils ERP is running', content: 'Fingerprint attendance, backups and the school network work in the background. Double-click the icon here to open it.' });
      } else {
        if (w.maximized !== false) mainWin.maximize();
        mainWin.show();
      }
      if (splash && !splash.isDestroyed()) splash.close();
      warnSoonExpiring();
    });
    // Print windows (about:blank) open inside the app; web links in the browser.
    mainWin.webContents.setWindowOpenHandler(({ url }) => {
      if (!url || url === 'about:blank' || url.startsWith(server.url())) {
        return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: ICON, width: 1000, height: 820 } };
      }
      if (/^(https?|mailto|tel|whatsapp):/i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    mainWin.webContents.on('will-navigate', (e, url) => {
      if (!url.startsWith(server.url())) { e.preventDefault(); if (/^(https?|mailto|tel):/i.test(url)) shell.openExternal(url); }
    });
    const keepBounds = () => {
      if (!mainWin || mainWin.isDestroyed()) return;
      const maximized = mainWin.isMaximized();
      const b = maximized ? (config.load().window || {}) : mainWin.getBounds();
      config.save({ window: { width: b.width, height: b.height, maximized } });
    };
    mainWin.on('resize', keepBounds);
    mainWin.on('close', (e) => {
      keepBounds();
      if (quitting) return;
      const cfg = config.load();
      // Other computers are using this one, or the school chose to keep it
      // running (fingerprint attendance, backups): keep going from the tray.
      if (cfg.lan || cfg.keepRunning === true) {
        e.preventDefault();
        hideToTray();
        return;
      }
      if (cfg.keepRunning === false) return;
      // First time: ask once.
      e.preventDefault();
      dialog.showMessageBox(mainWin, {
        type: 'question', title: 'Close Daffodils ERP?', buttons: ['Keep running in the background', 'Quit'], defaultId: 0, cancelId: 0, noLink: true,
        message: 'Keep Daffodils ERP running when this window is closed?',
        detail: 'Then the USB fingerprint reader keeps marking attendance, the daily backup is made, and Daffodils ERP opens by itself when Windows starts. Quit it any time from its icon in the taskbar corner (or File → Quit).\n\nYou can change this later in the File menu.',
      }).then(({ response }) => {
        if (response === 0) {
          config.save({ keepRunning: true });
          if (config.load().startWithWindows == null) setStartWithWindows(true);
          buildMenu();
          hideToTray();
        } else {
          config.save({ keepRunning: false });
          quitting = true;
          app.quit();
        }
      });
    });
    mainWin.on('closed', () => { mainWin = null; });
    buildMenu();
  }

  /* A small window over the main one (password reset). */
  function openTool(name, { width = 640, height = 560 } = {}) {
    const w = new BrowserWindow({
      width, height, parent: mainWin || undefined, modal: !!mainWin, show: false, icon: ICON, title: 'Daffodils ERP', autoHideMenuBar: true,
      backgroundColor: '#F1F5F9', webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true },
    });
    w.setMenuBarVisibility(false);
    w.loadFile(path.join(PAGES, `${name}.html`));
    w.once('ready-to-show', () => w.show());
    return w;
  }

  function showMain(route) {
    if (!mainWin) return;
    if (route) mainWin.loadURL(`${server.url()}${route}`);
    if (!mainWin.isVisible() && (config.load().window || {}).maximized !== false) mainWin.maximize();
    mainWin.show();
    mainWin.focus();
  }

  function hideToTray() {
    if (!mainWin || mainWin.isDestroyed()) return;
    mainWin.hide();
    ensureTray();
    tray?.displayBalloon?.({ title: 'Daffodils ERP is still running', content: 'Fingerprint attendance, backups and other computers keep working. Double-click the icon here to open it; right-click it to quit.' });
  }

  /* "Open when Windows starts": Windows runs the app at sign-in, quietly
     (--background). Only for the installed app, never a development copy. */
  function setStartWithWindows(on) {
    config.save({ startWithWindows: !!on });
    if (!app.isPackaged) return;
    try { app.setLoginItemSettings({ openAtLogin: !!on, path: process.execPath, args: ['--background'] }); } catch (e) { log.app(`start with Windows: ${e.message}`); }
  }

  function ensureTray() {
    if (tray) return;
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
    tray.setToolTip('Daffodils ERP — school management');
    const addrs = () => server.lanAddresses().map((a) => `http://${a}:${server.port}`);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Daffodils ERP', click: () => showMain() },
      { label: 'Address for other computers', enabled: false },
      ...addrs().map((a) => ({ label: `   ${a}`, click: () => clipboard.writeText(a) })),
      { type: 'separator' },
      { label: 'Quit Daffodils ERP', click: () => { quitting = true; app.quit(); } },
    ]));
    tray.on('double-click', () => showMain());
  }

  /* ─── menu ─────────────────────────────────────────────────── */
  function buildMenu() {
    const cfg = config.load();
    const template = [
      {
        label: '&File',
        submenu: [
          { label: 'Back up now', accelerator: 'CmdOrCtrl+Shift+B', click: () => doBackupNow(mainWin) },
          { label: 'Save a backup copy to…', click: () => doBackupSaveAs(mainWin) },
          { label: 'Restore from a backup…', click: () => doRestore(mainWin) },
          { type: 'separator' },
          { label: 'SQL Server copy…', click: () => showMain('/settings/desktop#sql-server') },
          { type: 'separator' },
          { label: 'Open the school data folder', click: () => shell.openPath(paths.userData) },
          { type: 'separator' },
          {
            label: 'Keep running when this window is closed', type: 'checkbox', checked: !!(cfg.keepRunning || cfg.lan), enabled: !cfg.lan,
            click: (item) => { config.save({ keepRunning: item.checked }); buildMenu(); },
          },
          {
            label: 'Open when Windows starts', type: 'checkbox', checked: !!cfg.startWithWindows,
            click: (item) => { setStartWithWindows(item.checked); buildMenu(); },
          },
          { type: 'separator' },
          { label: 'Quit', accelerator: 'Alt+F4', click: () => { quitting = true; app.quit(); } },
        ],
      },
      {
        label: '&View',
        submenu: [
          { label: 'Home', accelerator: 'Alt+Home', click: () => showMain('/') },
          { role: 'reload' }, { type: 'separator' },
          { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' },
          { role: 'togglefullscreen' },
        ],
      },
      {
        label: '&School network',
        submenu: [
          {
            label: 'Let other computers and phones in the school use Daffodils ERP', type: 'checkbox', checked: !!cfg.lan,
            click: (item) => setLan(item.checked, mainWin),
          },
          { label: 'Show the address for other computers', enabled: !!cfg.lan, click: () => showLanAddresses(mainWin) },
        ],
      },
      {
        label: '&Help',
        submenu: [
          { label: 'This computer (backups, licence, network)', click: () => showMain('/settings/desktop') },
          { label: 'Reset a password…', click: () => openTool('reset') },
          { label: 'User manual', click: () => showMain('/manual') },
          { label: 'Licence…', click: () => showLicenseInfo(mainWin) },
          { type: 'separator' },
          { label: 'Check for updates…', click: () => showMain('/settings/desktop#updates') },
          { type: 'separator' },
          { label: 'Open the logs folder', click: () => shell.openPath(paths.logsDir) },
          { type: 'separator' },
          { label: 'Developer tools', accelerator: 'CmdOrCtrl+Shift+I', click: () => mainWin?.webContents.toggleDevTools() },
          { label: `About Daffodils ERP ${app.getVersion()}`, click: () => showAbout(mainWin) },
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  /* ─── actions ──────────────────────────────────────────────── */
  async function doBackupNow(win) {
    try {
      const r = await backup.automatic({ force: true });
      dialog.showMessageBox(win, { type: 'info', title: 'Backup made', message: 'A complete backup of the school was made.', detail: r?.file || '' });
      return r;
    } catch (e) { dialog.showErrorBox('Backup failed', e.message); throw e; }
  }

  async function doBackupSaveAs(win) {
    const school = (await server.api('/desktop/status').catch(() => ({}))).school;
    const name = `${(school?.slug || 'school')}-${new Date().toISOString().slice(0, 10)}.ilmbackup`;
    const r = await dialog.showSaveDialog(win, {
      title: 'Save a backup of the school', defaultPath: path.join(app.getPath('documents'), name),
      filters: [{ name: 'Daffodils ERP backup', extensions: ['ilmbackup'] }],
    });
    if (r.canceled || !r.filePath) return null;
    try {
      const out = await backup.saveTo(r.filePath);
      dialog.showMessageBox(win, { type: 'info', title: 'Backup saved', message: 'The backup was saved.', detail: `${r.filePath}\n\nKeep it somewhere safe, away from this computer (a USB drive, for example).` });
      return out;
    } catch (e) { dialog.showErrorBox('Backup failed', e.message); throw e; }
  }

  async function doRestore(win, file) {
    if (!file) {
      const r = await dialog.showOpenDialog(win, {
        title: 'Choose the backup to put back', defaultPath: paths.backupsDir, properties: ['openFile'],
        filters: [{ name: 'Daffodils ERP backup', extensions: ['ilmbackup', 'db'] }],
      });
      if (r.canceled || !r.filePaths[0]) return null;
      file = r.filePaths[0];
    }
    const ok = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Put this backup back', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Restore a backup',
      message: 'Replace the school\'s current data with this backup?',
      detail: `${file}\n\nEverything entered after this backup was made will be replaced. The current data is kept as a backup first, so this can be undone.`,
    });
    if (ok.response !== 0) return null;
    try {
      const out = await backup.restore(file, (t) => log.app(t));
      // The restored data may have other users and roles: everyone signs in again.
      if (mainWin) {
        await mainWin.webContents.executeJavaScript("['accessToken', 'refreshToken', 'user', 'school', 'campusId'].forEach((k) => localStorage.removeItem(k))", true).catch(() => {});
        mainWin.loadURL(`${server.url()}/login`);
      }
      dialog.showMessageBox(win, { type: 'info', title: 'Backup restored', message: 'The backup was put back. Sign in again.', detail: `Your previous data was kept in:\n${out.kept}` });
      return out;
    } catch (e) { dialog.showErrorBox('Restore failed', `${e.message}\n\nThe school's data was left as it was.`); throw e; }
  }

  async function setLan(on, win) {
    config.save({ lan: !!on });
    const before = server.port;
    await server.stop();
    const s = await server.start();
    buildMenu();
    if (on) ensureTray(); else if (tray && !config.load().keepRunning) { tray.destroy(); tray = null; }
    // Others depend on this computer now: it opens by itself after a restart
    // or a power cut (unless the school turned that off before).
    if (on && config.load().startWithWindows == null) { setStartWithWindows(true); buildMenu(); }
    // This computer keeps using 127.0.0.1: only a new port needs a new page.
    if (mainWin && s.port !== before) mainWin.loadURL(`${server.url()}/`);
    if (on) showLanAddresses(win, s.lan);
    // Windows Firewall and a network marked Public would keep everyone out:
    // put right with one Windows permission prompt (lib/firewall.js).
    if (on) openTheDoor(win);
    return { lan: !!on, addresses: s.lan.map((a) => `http://${a}:${s.port}`) };
  }

  async function openTheDoor(win) {
    try {
      const r = await firewall.ensure();
      log.app(`firewall: ${JSON.stringify(r)}`);
      if (r.known && !r.ready && r.asked) {
        dialog.showMessageBox(win, {
          type: 'warning', title: 'Windows is still keeping others out',
          message: 'Windows did not allow Daffodils ERP in (the permission was not given).',
          detail: 'Other computers and fingerprint machines in Cloud Server mode cannot reach this computer until it is allowed. Turn "School network" off and on again to be asked again. (Machines that Daffodils ERP reads over the network work anyway.)',
        });
      }
    } catch (e) { log.app(`firewall check failed: ${e.message}`); }
  }

  /* Quietly (no prompt): is Windows still letting the others in? If not, say
     so once and offer the one-prompt fix. */
  async function checkTheDoor() {
    try {
      const r = await firewall.check();
      log.app(`firewall at start: ${JSON.stringify(r)}`);
      if (!r.known || r.ready) return;
      const why = r.publicNetwork ? 'Windows marks this network as Public, so it lets nothing in.' : r.blocked ? 'Windows Firewall is blocking Daffodils ERP.' : 'Windows Firewall does not allow Daffodils ERP in yet (for example after an update).';
      const { response } = await dialog.showMessageBox(mainWin && mainWin.isVisible() ? mainWin : undefined, {
        type: 'warning', title: 'Other computers cannot reach this one', buttons: ['Fix now (one Windows prompt)', 'Later'], defaultId: 0, cancelId: 1, noLink: true,
        message: 'Other computers, phones and fingerprint machines in the school cannot reach Daffodils ERP on this computer.',
        detail: `${why}\n\nFix now asks Windows once for permission, then allows Daffodils ERP on private networks. Nothing else is changed.`,
      });
      if (response === 0) openTheDoor(mainWin);
    } catch (e) { log.app(`firewall check at start failed: ${e.message}`); }
  }

  function showLanAddresses(win, list = server.lanAddresses()) {
    const urls = list.map((a) => `http://${a}:${server.port}`);
    dialog.showMessageBox(win, {
      type: 'info', title: 'Other computers in the school',
      message: urls.length ? 'On another computer, tablet or phone on the same school Wi-Fi or network, open:' : 'This computer is not connected to a network.',
      detail: urls.length
        ? `${urls.join('\n')}\n\nKeep Daffodils ERP running on this computer while others use it. If Windows asks about the firewall, choose "Allow" for private networks.`
        : 'Connect it to the school Wi-Fi or network cable, then try again.',
    });
  }

  function showLicenseInfo(win) {
    const r = license.check();
    const p = r.payload || {};
    dialog.showMessageBox(win, {
      type: r.valid ? 'info' : 'warning', title: 'Daffodils ERP licence', buttons: ['OK', 'Enter a new licence'], defaultId: 0,
      message: r.valid ? `Licensed to ${p.school}` : r.message,
      detail: `${r.valid ? `Plan: ${p.plan}\nValid until: ${p.expires} (${r.daysLeft} days)\n` : ''}This computer's ID: ${r.machine}`,
    }).then((x) => { if (x.response === 1) waitForPage('license', { width: 840, height: 720, quitOnClose: false }).then(() => buildMenu()); });
  }

  function showAbout(win) {
    dialog.showMessageBox(win, {
      type: 'info', title: 'About Daffodils ERP',
      message: `Daffodils Foundation ERP ${app.getVersion()}`,
      detail: `Desktop edition: works on this computer without internet.\n\nSchool data: ${paths.dataDir}\nBackups: ${paths.backupsDir}\n\nSupport: WhatsApp 0346-5146609`,
    });
  }

  function warnSoonExpiring() {
    const r = license.check();
    if (r.valid && r.daysLeft <= 14 && mainWin) {
      dialog.showMessageBox(mainWin, {
        type: 'warning', title: 'Licence ending soon',
        message: `The Daffodils ERP licence ends in ${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'} (${r.payload.expires}).`,
        detail: `Ask for a renewal on WhatsApp 0346-5146609 and enter it in Help → Licence. Your data stays on this computer either way.\n\nThis computer's ID: ${r.machine}`,
      });
    }
  }

  /* ─── the SQL Server copy ──────────────────────────────────── */
  /* What the school typed (a pasted connection string, or the form), or the
     connection saved on this computer → { url, parts, shown }. */
  function readConnection(input = {}) {
    const u = sqlUrl();
    if (input.saved) {
      const url = sqlServer.savedUrl();
      if (!url) throw new Error('No SQL Server connection is saved on this computer.');
      const parts = u.parse(url);
      return { url, parts, shown: u.describe(parts) };
    }
    const parts = input.text ? u.parse(String(input.text)) : u.fromForm(input.form || {});
    return { url: u.toUrl(parts), parts, shown: u.describe(parts), ignored: parts.ignored || [] };
  }
  const sqlApi = (route, body) => server.api(`/desktop/sql-server/${route}`, { method: body ? 'POST' : 'GET', body });
  const result = (p) => p.then((data) => ({ ok: true, ...data }), (err) => ({ ok: false, message: err.message }));

  /* Every record back from SQL Server (the server is stopped meanwhile). */
  let restoring = false;
  async function restoreFromSqlServer(sender, input) {
    if (restoring) return { ok: false, message: 'Already bringing the records back.' };
    const send = (p) => { if (sender && !sender.isDestroyed()) sender.send('sqlServer:progress', p); };
    let c;
    try { c = readConnection(input); } catch (e) { return { ok: false, message: e.message }; }
    restoring = true;
    const hadDb = fs.existsSync(paths.dbFile);
    try {
      send({ step: 'Closing the school database on this computer…' });
      await server.stop();
      let hash = null;
      const r = await sqlServer.restoreInto({
        url: c.url,
        pushSchema: async (file) => { hash = await server.pushSchemaTo(file); },
        onProgress: send,
        copyDb: server.copyDb,
      });
      config.save({ schemaHash: hash });
      // Keep copying to the same database from now on.
      sqlServer.remember({ url: c.url, shown: c.shown, enabled: true });
      log.app(`brought back from SQL Server (${c.shown.text}): ${r.total} records`);
      send({ step: 'Starting Daffodils ERP…' });
      await server.start();
      if (mainWin) {
        await mainWin.webContents.executeJavaScript("['accessToken', 'refreshToken', 'user', 'school', 'campusId'].forEach((k) => localStorage.removeItem(k))", true).catch(() => {});
        mainWin.loadURL(`${server.url()}/login`);
      }
      return { ok: true, total: r.total, counts: r.counts, kept: r.kept };
    } catch (e) {
      log.app(`bringing back from SQL Server failed: ${e.message}`);
      if (hadDb) await server.start().catch((err) => log.app(`server did not start again: ${err.message}`));
      return { ok: false, message: e.message, kind: e.kind };
    } finally {
      restoring = false;
    }
  }

  /* ─── updates ──────────────────────────────────────────────── */
  let updating = false;
  async function installAndClose(file) {
    // A backup first; then the installer runs and Daffodils ERP closes so it can
    // be replaced. The school's data folder is not touched by installing.
    try { await backup.automatic({ force: true }); } catch (e) { log.app(`backup before the update failed: ${e.message}`); }
    // Only once the installer has really started (an antivirus may have
    // removed the file): otherwise say so and stay open.
    await updates.launch(file);
    quitting = true;
    setTimeout(() => app.quit(), 600);
  }
  /* Once a day, quietly: tell the school once about each new version. */
  async function autoCheckForUpdates() {
    const cfg = config.load();
    if (cfg.lastUpdateCheck && Date.now() - new Date(cfg.lastUpdateCheck).getTime() < 20 * 3600 * 1000) return;
    try {
      const r = await updates.check();
      config.save({ lastUpdateCheck: r.checkedAt });
      if (!r.newer || cfg.updateOffered === r.latest.version || !mainWin) return;
      config.save({ updateOffered: r.latest.version });
      const x = await dialog.showMessageBox(mainWin, {
        type: 'info', buttons: ['See the update', 'Later'], defaultId: 0, cancelId: 1, title: 'A new version of Daffodils ERP',
        message: `Daffodils ERP ${r.latest.version} is available (this computer has ${r.current}).`,
        detail: 'Updating keeps all the school\'s records; a backup is made first.',
      });
      if (x.response === 0) showMain('/settings/desktop#updates');
    } catch (e) { log.app(`update check: ${e.message}`); }
  }

  /* ─── IPC from the pages ───────────────────────────────────── */
  ipcMain.handle('sqlServer:status', async () => {
    const s = sqlServer.settings();
    let live;
    try { live = await sqlApi('status'); } catch (e) { live = { phase: 'off', available: false, error: { message: e.message } }; }
    return {
      ...live, enabled: s.enabled, shown: s.shown, hasSaved: s.hasSaved, since: s.since,
      computer: os.hostname(), windowsUser: `${process.env.USERDOMAIN || os.hostname()}\\${process.env.USERNAME || os.userInfo().username}`,
      helper: fs.existsSync(paths.sqlServerHelper),
    };
  });
  ipcMain.handle('sqlServer:read', (_e, input) => { try { const c = readConnection(input); return { ok: true, shown: c.shown, ignored: c.ignored || [] }; } catch (err) { return { ok: false, message: err.message }; } });
  ipcMain.handle('sqlServer:test', (_e, input) => { try { return result(sqlApi('test', { url: readConnection(input).url })); } catch (err) { return { ok: false, message: err.message }; } });
  ipcMain.handle('sqlServer:createDatabase', (_e, input) => { try { return result(sqlApi('create-database', { url: readConnection(input).url })); } catch (err) { return { ok: false, message: err.message }; } });
  ipcMain.handle('sqlServer:start', async (_e, input, opts = {}) => {
    try {
      const c = readConnection(input);
      const st = await sqlApi('start', { url: c.url, replace: !!opts.replace });
      sqlServer.remember({ url: c.url, shown: c.shown, enabled: true });
      log.app(`SQL Server copy on: ${c.shown.text}${opts.replace ? ' (replacing what was there)' : ''}`);
      return { ok: true, ...st };
    } catch (err) { return { ok: false, message: err.message }; }
  });
  ipcMain.handle('sqlServer:stop', async (_e, opts = {}) => {
    try {
      await sqlApi('stop', {});
      if (opts.forget) sqlServer.forget(); else sqlServer.remember({ enabled: false });
      log.app(`SQL Server copy off${opts.forget ? ' (connection forgotten)' : ''}`);
      return { ok: true };
    } catch (err) { return { ok: false, message: err.message }; }
  });
  ipcMain.handle('sqlServer:syncNow', () => result(sqlApi('sync-now', {})));
  ipcMain.handle('sqlServer:copyAll', () => result(sqlApi('copy-all', {})));
  ipcMain.handle('sqlServer:compare', () => result(sqlApi('compare')));
  ipcMain.handle('sqlServer:prepareComputer', (_e, opts) => sqlServer.prepareThisComputer(opts || {}));
  ipcMain.handle('sqlServer:restore', (e, input) => restoreFromSqlServer(e.sender, input));
  ipcMain.handle('updates:check', async () => {
    try { const r = await updates.check(); config.save({ lastUpdateCheck: r.checkedAt }); return { ok: true, ...r }; } catch (err) { return { ok: false, message: err.message, offline: !!err.offline }; }
  });
  ipcMain.handle('updates:install', async (e) => {
    if (updating) return { ok: false, message: 'The update is already downloading.' };
    updating = true;
    try {
      const r = await updates.check();
      if (!r.newer) return { ok: false, message: `Daffodils ERP ${r.current} is already the newest version.` };
      const file = await updates.download(r.latest, (p) => { if (!e.sender.isDestroyed()) e.sender.send('updates:progress', p); });
      await installAndClose(file);
      return { ok: true, version: r.latest.version };
    } catch (err) { return { ok: false, message: err.message }; } finally { updating = false; }
  });
  ipcMain.handle('updates:fromFile', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const pick = await dialog.showOpenDialog(win, { title: 'Choose the Daffodils ERP installer (DaffodilsERP-Setup-….exe)', properties: ['openFile'], filters: [{ name: 'Daffodils ERP installer', extensions: ['exe'] }] });
    if (pick.canceled || !pick.filePaths[0]) return null;
    let it;
    try { it = updates.readInstaller(pick.filePaths[0]); } catch (err) { return { ok: false, message: err.message }; }
    const current = app.getVersion();
    const ask = await dialog.showMessageBox(win, {
      type: it.newer ? 'question' : 'warning', buttons: [it.newer ? 'Install' : 'Install anyway', 'Cancel'], defaultId: it.newer ? 0 : 1, cancelId: 1, title: 'Install an update',
      message: it.newer ? `Install Daffodils ERP ${it.version}? (This computer has ${current}.)`
        : it.same ? `This is the version this computer already has (${it.version}). Install it again?`
          : `This is an older version (${it.version}) than this computer has (${current}). An older version may not open a database a newer one has updated. Install it anyway?`,
      detail: 'A backup is made first. Daffodils ERP closes while the installer runs; the school\'s data stays as it is.',
    });
    if (ask.response !== 0) return null;
    try {
      // Copied off the USB drive first: it may be pulled out while installing.
      fs.mkdirSync(paths.updatesDir, { recursive: true });
      const local = path.join(paths.updatesDir, it.name);
      if (path.resolve(pick.filePaths[0]).toLowerCase() !== path.resolve(local).toLowerCase()) fs.copyFileSync(pick.filePaths[0], local);
      await installAndClose(local);
      return { ok: true, version: it.version };
    } catch (err) { return { ok: false, message: err.message }; }
  });
  ipcMain.handle('app:restart', async () => { quitting = true; await server.stop().catch(() => {}); app.relaunch(); app.exit(0); });
  ipcMain.handle('app:info', async () => {
    const cfg = config.load();
    const r = license.check();
    let dbSize = 0;
    try { dbSize = fs.statSync(paths.dbFile).size + (fs.existsSync(`${paths.dbFile}-wal`) ? fs.statSync(`${paths.dbFile}-wal`).size : 0); } catch { dbSize = 0; }
    return {
      version: app.getVersion(),
      dataDir: paths.userData, dbFile: paths.dbFile, dbSize, backupsDir: paths.backupsDir,
      lan: !!cfg.lan, port: server.port, addresses: cfg.lan ? server.lanAddresses().map((a) => `http://${a}:${server.port}`) : [],
      lastAutoBackupAt: cfg.lastAutoBackupAt,
      lastUpdateCheck: cfg.lastUpdateCheck || null,
      sqlServer: { enabled: !!cfg.sqlServer?.enabled, shown: cfg.sqlServer?.shown || null, hasSaved: !!cfg.sqlServer?.url },
      license: { valid: r.valid, message: r.message, machine: r.machine, ...(r.payload ? { school: r.payload.school, plan: r.payload.plan, expires: r.payload.expires, daysLeft: r.daysLeft, lid: r.payload.lid, boundToComputer: !!r.payload.machine } : {}) },
    };
  });
  ipcMain.handle('license:check', () => license.check());
  ipcMain.handle('license:activate', (_e, text) => {
    const r = license.activate(text);
    if (r.valid && waiting()) setTimeout(() => finishPage(r), 900);
    return r;
  });
  ipcMain.handle('license:open', async () => {
    await waitForPage('license', { width: 840, height: 720, quitOnClose: false });
    buildMenu();
    return license.check();
  });
  ipcMain.handle('license:fromFile', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const r = await dialog.showOpenDialog(win, { title: 'Choose the licence file', properties: ['openFile'], filters: [{ name: 'Licence', extensions: ['txt', 'ilmlicense', 'lic'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return fs.readFileSync(r.filePaths[0], 'utf8').trim();
  });
  ipcMain.handle('setup:create', async (_e, form) => server.api('/desktop/setup', { method: 'POST', body: form }).then((d) => ({ ok: true, ...d }), (err) => ({ ok: false, message: err.message, errors: err.errors })));
  ipcMain.handle('setup:import', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const r = await dialog.showOpenDialog(win, { title: 'Choose the file downloaded from Daffodils ERP online', properties: ['openFile'], filters: [{ name: 'Daffodils ERP transfer file', extensions: ['ilmforge'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    e.sender.send('status', 'Bringing in the school\'s records… a large school can take a few minutes.');
    log.app(`importing ${r.filePaths[0]}`);
    return server.api('/desktop/import', { method: 'POST', body: { filePath: r.filePaths[0] } }).then((d) => {
      log.app(`imported ${d.school?.name}: ${d.total} records`);
      return { ok: true, ...d };
    }, (err) => ({ ok: false, message: err.message }));
  });
  ipcMain.handle('setup:restore', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const r = await dialog.showOpenDialog(win, { title: 'Choose a Daffodils ERP backup', properties: ['openFile'], filters: [{ name: 'Daffodils ERP backup', extensions: ['ilmbackup', 'db'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    try {
      await backup.restore(r.filePaths[0], status);
      const st = await server.api('/desktop/status');
      if (!st.schools) return { ok: false, message: 'That backup has no school in it. Choose another backup, or start a new school.' };
      return { ok: true, school: st.school };
    } catch (err) { return { ok: false, message: err.message }; }
  });
  ipcMain.handle('admins:list', () => server.api('/desktop/admins').then((users) => ({ ok: true, users }), (err) => ({ ok: false, message: err.message })));
  ipcMain.handle('password:reset', (_e, userId, password) => server.api('/desktop/reset-password', { method: 'POST', body: { userId, password } })
    .then((d) => { log.app(`password reset for user ${userId}`); return { ok: true, ...d }; }, (err) => ({ ok: false, message: err.message })));
  ipcMain.handle('password:open', () => { openTool('reset'); return true; });
  ipcMain.handle('setup:done', () => { finishPage(true); return true; });
  ipcMain.handle('setup:status', () => server.api('/desktop/status'));
  ipcMain.handle('backup:now', (e) => doBackupNow(BrowserWindow.fromWebContents(e.sender)));
  ipcMain.handle('backup:saveAs', (e) => doBackupSaveAs(BrowserWindow.fromWebContents(e.sender)));
  ipcMain.handle('backup:list', () => backup.list());
  ipcMain.handle('backup:restore', (e, file) => doRestore(BrowserWindow.fromWebContents(e.sender), file));
  ipcMain.handle('data:openFolder', () => shell.openPath(paths.userData));
  ipcMain.handle('logs:openFolder', () => shell.openPath(paths.logsDir));
  ipcMain.handle('lan:set', (e, on) => setLan(on, BrowserWindow.fromWebContents(e.sender)));
  ipcMain.handle('clipboard:write', (_e, text) => { clipboard.writeText(String(text || '')); return true; });
  ipcMain.handle('app:quit', () => { quitting = true; app.quit(); });

  /* ─── start-up ─────────────────────────────────────────────── */
  async function boot() {
    if (!BACKGROUND) showSplash();
    try {
      status('Checking the licence…');
      let lic = license.check();
      if (!lic.valid) {
        await waitForPage('license', { width: 840, height: 720 });
        if (quitting) return;
        lic = license.check();
        if (splash && !splash.isDestroyed()) splash.show();
      }
      status('Getting the school database ready…');
      await server.prepareDatabase(status);
      status('Starting Daffodils ERP…');
      const s = await server.start();
      if (s.lan.length) ensureTray();
      // The school network is on: make sure Windows still lets the others in
      // (after an update, a new router or a network Windows marks Public).
      if (config.load().lan) setTimeout(() => { checkTheDoor(); }, 8000);
      const st = await server.api('/desktop/status');
      if (!st.schools) {
        await waitForPage('setup', { width: 980, height: 760 });
        if (quitting) return;
      }
      // The day's backup, once there is a school to back up.
      backup.automatic().catch((e) => log.app(`automatic backup failed: ${e.message}`));
      openMain();
      setTimeout(() => { autoCheckForUpdates(); }, 60 * 1000);
    } catch (e) {
      log.app(`start-up failed: ${e.stack || e.message}`);
      const copy = sqlServer.settings();
      showPage('error', { width: 680, height: copy.hasSaved ? 600 : 460, query: { message: e.message, sqlServer: copy.hasSaved ? (copy.shown?.text || 'saved') : '' } });
      if (splash && !splash.isDestroyed()) splash.close();
      return;
    }

    // Keep checking: the licence each hour (and online twice a day), a
    // backup each day.
    setInterval(() => {
      const r = license.check();
      if (!r.valid && mainWin && !waiting()) {
        mainWin.hide();
        waitForPage('license', { width: 840, height: 720 }).then(() => showMain());
      }
      backup.automatic().catch(() => {});
    }, 60 * 60 * 1000);
    const online = () => license.checkOnline().then((r) => {
      if (!r.valid && r.reason === 'suspended' && mainWin && !waiting()) {
        mainWin.hide();
        waitForPage('license', { width: 840, height: 720 }).then(() => showMain());
      }
    }).catch(() => {});
    setTimeout(online, 20 * 1000);
    setInterval(online, 12 * 60 * 60 * 1000);
  }

  server.on((type, e) => {
    if (type === 'failed') {
      log.app(`server failed: ${e.message}`);
      dialog.showErrorBox('Daffodils ERP stopped', `${e.message}\n\nClose Daffodils ERP and open it again. If it keeps happening, contact support (WhatsApp 0346-5146609) and send the files in Help → Open the logs folder.`);
    }
    if (type === 'restarted' && mainWin) mainWin.reload();
    if (type === 'notice' && e?.title) {
      try { if (Notification.isSupported()) new Notification({ title: e.title, body: String(e.body || '') }).show(); } catch (err) { log.app(`notice: ${err.message}`); }
      log.app(`${e.title}: ${e.body || ''}`);
    }
  });

  app.on('second-instance', () => {
    const w = mainWin || pageWin || splash;
    if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
  });
  app.on('window-all-closed', () => {
    const cfg = config.load();
    if (!(cfg.lan || cfg.keepRunning) || quitting) app.quit();
  });
  let finalised = false;
  app.on('before-quit', (e) => {
    quitting = true;
    if (finalised) return;
    e.preventDefault();
    finalised = true;
    (async () => {
      await server.stop();
      // A last backup when the day's work was not yet backed up.
      const last = config.load().lastAutoBackupAt;
      if (fs.existsSync(paths.dbFile) && (!last || Date.now() - new Date(last).getTime() > 4 * 3600 * 1000)) {
        try {
          const file = path.join(paths.autoBackupsDir, `DaffodilsERP-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.ilmbackup`);
          server.copyDb(paths.dbFile, file);
          config.save({ lastAutoBackupAt: new Date().toISOString() });
        } catch (err) { log.app(`backup on quit failed: ${err.message}`); }
      }
    })().finally(() => app.quit());
  });

  app.whenReady().then(boot);
}
