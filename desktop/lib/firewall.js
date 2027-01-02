/**
 * Windows Firewall and the network's kind, for "School network": so other
 * computers, phones and fingerprint machines in Cloud Server mode can reach
 * Daffodils ERP on this computer without anyone opening Windows settings.
 *
 *   check()   reads only (no permission needed): is Daffodils ERP allowed in, is
 *             it blocked (someone pressed Cancel on Windows' question once),
 *             and is this network marked Public (Windows then lets nothing in)
 *   fix()     one Windows permission prompt (UAC): allows Daffodils ERP in on
 *             private networks, removes the block, marks this connected
 *             network Private. Nothing else is changed.
 *
 * Machines read over the network (port 4370, Daffodils ERP asking them) need none
 * of this: Windows lets answers to this computer's own questions in.
 */
const { execFile } = require('child_process');

// The rule's name in Windows Firewall (versions before 3.9 named it IlmForge).
const RULE = 'Daffodils ERP';
const ps = (script, { timeout = 20000 } = {}) => new Promise((resolve) => {
  if (process.platform !== 'win32') { resolve({ ok: false, out: '' }); return; }
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { timeout, windowsHide: true }, (err, out, errOut) => {
    resolve({ ok: !err, out: String(out || ''), err: String(errOut || (err && err.message) || '') });
  });
});
const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;

async function check(exe = process.execPath) {
  const r = await ps(`
$exe = ${quote(exe)}
$rules = Get-NetFirewallApplicationFilter -ErrorAction SilentlyContinue | Where-Object { $_.Program -eq $exe } | Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { $_.Enabled -eq 'True' -and $_.Direction -eq 'Inbound' }
$allow = @($rules | Where-Object { $_.Action -eq 'Allow' }).Count
$block = @($rules | Where-Object { $_.Action -eq 'Block' }).Count
$public = @(Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.NetworkCategory -eq 'Public' -and $_.IPv4Connectivity -ne 'Disconnected' }).Count
"allow=$allow;block=$block;public=$public"`);
  const m = /allow=(\d+);block=(\d+);public=(\d+)/.exec(r.out);
  if (!m) return { known: false };
  const [allow, block, publicNets] = m.slice(1).map(Number);
  return { known: true, allowed: allow > 0, blocked: block > 0, publicNetwork: publicNets > 0, ready: allow > 0 && block === 0 && publicNets === 0 };
}

/* The script run with Windows' permission. */
function fixScript(exe) {
  return `
$exe = ${quote(exe)}
$mine = Get-NetFirewallApplicationFilter -ErrorAction SilentlyContinue | Where-Object { $_.Program -eq $exe } | Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { $_.Direction -eq 'Inbound' }
$mine | Where-Object { $_.Action -eq 'Block' } | Remove-NetFirewallRule -ErrorAction SilentlyContinue
# A rule for this program (by its path, not its name: an older rule may name
# a program that was installed somewhere else, or no longer exists).
if (-not @($mine | Where-Object { $_.Action -eq 'Allow' -and $_.Enabled -eq 'True' }).Count) {
  New-NetFirewallRule -DisplayName ${quote(RULE)} -Description 'Daffodils Foundation ERP: other computers, phones and fingerprint machines in the school' -Direction Inbound -Program $exe -Action Allow -Profile Private,Domain | Out-Null
}
Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.NetworkCategory -eq 'Public' -and $_.IPv4Connectivity -ne 'Disconnected' } | Set-NetConnectionProfile -NetworkCategory Private -ErrorAction SilentlyContinue
`;
}

/* Ask Windows once (UAC); false when the person said No or it failed. */
async function fix(exe = process.execPath) {
  const encoded = Buffer.from(fixScript(exe), 'utf16le').toString('base64');
  await ps(`try { Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand','${encoded}' } catch { exit 1 }`, { timeout: 120000 });
  return check(exe);
}

/* Ready, or made ready with one prompt. */
async function ensure(exe = process.execPath) {
  const before = await check(exe);
  if (!before.known || before.ready) return { ...before, asked: false };
  const after = await fix(exe);
  return { ...after, asked: true };
}

module.exports = { check, fix, ensure, fixScript };
