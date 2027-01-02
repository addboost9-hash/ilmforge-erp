const d = window.ilmDesktop;
const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
$('message').textContent = q.get('message') || 'Something went wrong while starting.';
$('logs').onclick = () => d.openLogsFolder();
$('data').onclick = () => d.openDataFolder();
$('quit').onclick = () => d.quit();
$('again').onclick = () => { $('again').disabled = true; $('again').textContent = 'Starting…'; d.restart(); };

// When this computer has a SQL Server copy: make a new database from it.
const copy = q.get('sqlServer');
if (copy) {
  $('fromCopy').hidden = false;
  $('copyName').textContent = copy === 'saved' ? 'the saved connection' : copy;
  const say = (kind, text) => { const m = $('copyMsg'); m.className = `note ${kind}`; m.textContent = text; m.hidden = !text; };
  let armed = false;
  $('copyGo').onclick = async () => {
    if (!armed) {
      armed = true;
      $('copyGo').textContent = 'Yes, make the database again from SQL Server';
      say('warn', 'Everything in SQL Server comes back as it was at its last update. Press the button again to go ahead.');
      return;
    }
    $('copyGo').disabled = true;
    $('quit').disabled = true;
    $('again').disabled = true;
    const off = d.sqlServer.onProgress((p) => say('', p.step || ''));
    const r = await d.sqlServer.restore({ saved: true });
    off();
    if (r.ok) {
      say('good', `${r.total.toLocaleString()} records are back. Daffodils ERP opens again…`);
      setTimeout(() => d.restart(), 1500);
    } else {
      say('bad', r.message);
      $('copyGo').disabled = false;
      $('quit').disabled = false;
      $('again').disabled = false;
      armed = false;
      $('copyGo').textContent = 'Bring the records back from SQL Server';
    }
  };
}
