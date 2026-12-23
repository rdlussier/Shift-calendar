'use strict';
const TZ = 'America/Vancouver';
const $ = (s) => document.querySelector(s);
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DOW = ['S','M','T','W','T','F','S'];
const LABEL = { D: 'Day', N: 'Night', V: 'Vacation' };
const HOURS = { D: '6:00 am – 6:00 pm', N: '6:00 pm – 6:00 am (ends next morning)', V: 'Time off' };
const PRESET_TAGS = ['No Aleta', 'OT', 'R-Day'];
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
let days = {};                      // 'YYYY-MM-DD' -> D|N|V
let tags = store.get('tags', {});   // 'YYYY-MM-DD' -> [tag]
let custom = store.get('customTags', []);
let sel = new Set(), selecting = false;   // multi-select mode
let view = 'month', cur = todayParts();  // {y, m}
const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
function todayParts() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  return { y: p[0], m: p[1] - 1, d: p[2] };
}
const todayISO = () => { const t = todayParts(); return iso(t.y, t.m, t.d); };

/* ---------- crypto (matches tools/crypto.mjs) ---------- */
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64e = (u) => btoa(String.fromCharCode(...u));
async function deriveRaw(pass, salt, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, 256));
}
async function decrypt(blob, rawKey) {
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(blob.iv) }, key, b64(blob.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
async function loadBlob() {
  try { const r = await fetch('data/schedule.enc.json', { cache: 'no-cache' }); if (r.ok) { const j = await r.json(); store.set('blob', j); return j; } } catch {}
  return store.get('blob', null);
}
async function openWith(pass) {
  const blob = await loadBlob(); if (!blob) throw new Error('No schedule data found yet.');
  const raw = await deriveRaw(pass, b64(blob.salt), blob.iter);
  return decrypt(blob, raw);                       // throws on wrong passcode
}
async function unlock(pass) { const d = await openWith(pass); store.set('pass', pass); return d; }
async function tryStoredKey() {
  const p = store.get('pass', null); if (!p) return false;
  try { days = (await openWith(p)).days; return true; } catch { return false; }
}

/* ---------- rendering ---------- */
function monthCells(y, m) {
  const first = new Date(Date.UTC(y, m, 1)).getUTCDay();
  const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const start = new Date(Date.UTC(y, m, 1 - first));
  const rows = Math.ceil((first + dim) / 7);
  const out = [];
  for (let i = 0; i < rows * 7; i++) {
    const d = new Date(start.getTime() + i * 864e5);
    out.push({ y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), in: d.getUTCMonth() === m });
  }
  return { cells: out, rows };
}
function monthHTML(y, m, withTags) {
  const { cells, rows } = monthCells(y, m);
  const t = todayISO();
  let h = `<div class="month"><div class="dow">${DOW.map((x) => `<span>${x}</span>`).join('')}</div><div class="grid" style="grid-template-rows:repeat(${rows},1fr)">`;
  cells.forEach((c, i) => {
    const k = iso(c.y, c.m, c.d), s = days[k] || '', tg = withTags ? (tags[k] || []) : [];
    const at = (j) => cells[j] && cells[j].in;
    h += `<div class="cell ${s} ${c.in ? '' : 'out'} ${k === t ? 'today' : ''} ${withTags && selecting && sel.has(k) ? 'sel' : ''}" data-d="${k}">` +
      `<div class="top"><span class="n">${c.d}</span>${s ? `<span class="lab">${LABEL[s]}</span>` : ''}</div>` +
      (tg.length ? `<div class="tg">${tg.join(' · ')}</div>` : '') + '</div>';
  });
  return h + '</div></div>';
}
function yearHTML(y, withTags) {
  const t = todayISO();
  let h = '<div class="year">';
  for (let m = 0; m < 12; m++) {
    const first = new Date(Date.UTC(y, m, 1)).getUTCDay(), dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const cur_ = todayParts();
    h += `<div class="mm ${cur_.y === y && cur_.m === m ? 'cur' : ''}" data-m="${m}"><h3>${MONTHS[m].slice(0, 3)}</h3><div class="mg">`;
    for (let i = 0; i < first; i++) h += '<b class="e"></b>';
    for (let d = 1; d <= dim; d++) {
      const k = iso(y, m, d);
      h += `<b class="${days[k] || ''} ${k === t ? 't' : ''} ${withTags && (tags[k] || []).length ? 'tg' : ''}">${d}</b>`;
    }
    h += '</div></div>';
  }
  return h + '</div>';
}
function legendHTML() {
  return `<span class="lg"><i style="background:var(--day)"></i>Day</span><span class="lg"><i style="background:var(--night)"></i>Night</span><span class="lg"><i style="background:var(--vac)"></i>Vacation</span><span class="lg"><i style="background:var(--free);outline:1px solid var(--line)"></i>Off</span>`;
}
let dir = 0;
function render() {
  $('#title').textContent = view === 'month' ? `${MONTHS[cur.m]} ${cur.y}` : String(cur.y);
  $('#vMonth').classList.toggle('on', view === 'month'); $('#vYear').classList.toggle('on', view === 'year');
  const el = $('#view');
  el.innerHTML = view === 'month' ? monthHTML(cur.y, cur.m, true) : yearHTML(cur.y, true);
  if (dir) el.animate([{ transform: `translateX(${dir * 36}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  else el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 180 });
  dir = 0;
  $('#legend').innerHTML = legendHTML();
}
function step(n) {
  dir = n;
  if (view === 'month') { let m = cur.m + n, y = cur.y; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } cur = { y, m }; }
  else cur = { y: cur.y + n, m: cur.m };
  render();
}
function goToday() { const t = todayParts(); dir = (t.y * 12 + t.m) > (cur.y * 12 + cur.m) ? 1 : -1; if (t.y === cur.y && t.m === cur.m) dir = 0; cur = { y: t.y, m: t.m }; render(); }

/* ---------- sheets ---------- */
function openSheet(k, mode) {
  const [y, mo, d] = k.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  const pretty = dt.toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const s = days[k], my = tags[k] || [];
  const all = [...PRESET_TAGS, ...custom.filter((c) => !PRESET_TAGS.includes(c))];
  $('#sheet').innerHTML = `<h2>${pretty}</h2><span class="chip ${s || 'F'}">${s ? LABEL[s] : 'Day off'}</span>` +
    `<div class="hours">${s ? HOURS[s] : 'No shift'}</div>` +
    `<div class="sec">Personal tags</div><div class="tags">${all.map((t) => `<button class="tagbtn ${my.includes(t) ? 'on' : ''}" data-t="${t.replace(/"/g, '&quot;')}">${t}</button>`).join('')}</div>` +
    `<form class="addtag"><input placeholder="New tag…" maxlength="18"><button class="pill">Add</button></form>`;
  $('#sheet').dataset.k = k;
  $('#sheet').hidden = $('#sheetBack').hidden = false;
}
function closeSheet() { $('#sheet').hidden = $('#sheetBack').hidden = true; }
function toggleTag(k, t) {
  const a = tags[k] || []; const i = a.indexOf(t);
  if (i >= 0) a.splice(i, 1); else a.push(t);
  if (a.length) tags[k] = a; else delete tags[k];
  store.set('tags', tags);
}
function setTag(k, t, on) {
  const a = tags[k] || [], i = a.indexOf(t);
  if (on && i < 0) a.push(t); else if (!on && i >= 0) a.splice(i, 1);
  if (a.length) tags[k] = a; else delete tags[k];
}
$('#sheet').addEventListener('click', (e) => {
  const b = e.target.closest('.tagbtn'); if (!b) return;
  const k = $('#sheet').dataset.k; toggleTag(k, b.dataset.t); b.classList.toggle('on'); render();
});
$('#sheet').addEventListener('submit', (e) => {
  e.preventDefault(); const inp = e.target.querySelector('input'); const t = inp.value.trim(); if (!t) return;
  const k = $('#sheet').dataset.k;
  if (!PRESET_TAGS.includes(t) && !custom.includes(t)) { custom.push(t); store.set('customTags', custom); }
  if (!(tags[k] || []).includes(t)) toggleTag(k, t);
  openSheet(k); render();
});
$('#sheetBack').addEventListener('click', closeSheet);

/* ---------- multi-select ---------- */
const allTags = () => [...PRESET_TAGS, ...custom.filter((c) => !PRESET_TAGS.includes(c))];
function startSelect(k) { closeSheet(); selecting = true; sel = new Set([k]); document.body.classList.add('selecting'); renderSel(); render(); }
function endSelect() { selecting = false; sel = new Set(); document.body.classList.remove('selecting'); $('#selbar').hidden = true; render(); }
function toggleSel(k) { sel.has(k) ? sel.delete(k) : sel.add(k); renderSel(); render(); }
function renderSel() {
  const n = sel.size, keys = [...sel];
  $('#selbar').innerHTML = `<div class="selhead"><button class="pill ghost" data-a="cancel">Cancel</button>` +
    `<div class="selcount"><b>${n}</b> ${n === 1 ? 'day' : 'days'} selected</div><button class="pill" data-a="done">Done</button></div>` +
    (n ? '' : '<div class="selhint">Tap days to select them</div>') +
    `<div class="tags">${allTags().map((t) => {
      const c = keys.filter((k) => (tags[k] || []).includes(t)).length;
      const st = n && c === n ? 'on' : c ? 'part' : '';
      return `<button class="tagbtn ${st}" data-t="${t.replace(/"/g, '&quot;')}"${n ? '' : ' disabled'}>${t}${c && c < n ? ` <small>${c}/${n}</small>` : ''}</button>`;
    }).join('')}</div>` +
    `<form class="addtag"><input placeholder="New tag for all…" maxlength="18"><button class="pill"${n ? '' : ' disabled'}>Add</button></form>`;
  $('#selbar').hidden = false;
}
$('#selbar').addEventListener('click', (e) => {
  const a = e.target.closest('[data-a]');
  if (a) return endSelect();
  const b = e.target.closest('.tagbtn'); if (!b || !sel.size) return;
  const t = b.dataset.t, keys = [...sel], all = keys.every((k) => (tags[k] || []).includes(t));
  keys.forEach((k) => setTag(k, t, !all)); store.set('tags', tags);
  navigator.vibrate && navigator.vibrate(10); renderSel(); render();
});
$('#selbar').addEventListener('submit', (e) => {
  e.preventDefault(); const inp = e.target.querySelector('input'); const t = inp.value.trim(); if (!t || !sel.size) return;
  if (!PRESET_TAGS.includes(t) && !custom.includes(t)) { custom.push(t); store.set('customTags', custom); }
  [...sel].forEach((k) => setTag(k, t, true)); store.set('tags', tags); renderSel(); render();
});

/* ---------- gestures ---------- */
let pressTimer = null, sx = 0, sy = 0, moved = false, longFired = false;
const stage = $('#stage');
stage.addEventListener('touchstart', (e) => {
  const t = e.touches[0]; sx = t.clientX; sy = t.clientY; moved = false; longFired = false;
  const c = e.target.closest('.cell');
  if (c && view === 'month') pressTimer = setTimeout(() => { longFired = true; navigator.vibrate && navigator.vibrate(15); if (!selecting) startSelect(c.dataset.d); else toggleSel(c.dataset.d); }, 480);
}, { passive: true });
stage.addEventListener('touchmove', (e) => { const t = e.touches[0]; if (Math.abs(t.clientX - sx) > 8 || Math.abs(t.clientY - sy) > 8) { moved = true; clearTimeout(pressTimer); } }, { passive: true });
stage.addEventListener('touchend', (e) => {
  clearTimeout(pressTimer);
  const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
  if (moved && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) { step(dx < 0 ? 1 : -1); e.preventDefault(); }
}, { passive: false });
stage.addEventListener('click', (e) => {
  if (longFired) { longFired = false; return; }
  const c = e.target.closest('.cell'); if (c) return selecting ? toggleSel(c.dataset.d) : openSheet(c.dataset.d);
  const m = e.target.closest('.mm'); if (m) { cur = { y: cur.y, m: +m.dataset.m }; view = 'month'; dir = 1; render(); }
});
stage.addEventListener('contextmenu', (e) => { if (e.target.closest('.cell')) e.preventDefault(); });
// desktop long-press / long-click via mouse
stage.addEventListener('mousedown', (e) => { const c = e.target.closest('.cell'); if (c && view === 'month' && e.button === 0) pressTimer = setTimeout(() => { longFired = true; if (!selecting) startSelect(c.dataset.d); else toggleSel(c.dataset.d); }, 520); });
['mouseup', 'mouseleave'].forEach((n) => stage.addEventListener(n, () => clearTimeout(pressTimer)));
document.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); if (e.key === 'Escape') { closeSheet(); if (selecting) endSelect(); } });

$('#prev').onclick = () => step(-1); $('#next').onclick = () => step(1); $('#today').onclick = goToday;
$('#vMonth').onclick = () => { view = 'month'; render(); }; $('#vYear').onclick = () => { if (selecting) endSelect(); view = 'year'; render(); };

/* ---------- share mode ---------- */
let shareView = 'month';
function renderShare() {
  const wt = $('#shareTags').checked;
  const title = shareView === 'month' ? `Richard's Schedule, ${MONTHS[cur.m]}${cur.y !== todayParts().y ? ' ' + cur.y : ''}` : `Richard's Schedule, ${cur.y}`;
  $('#shareCanvas').innerHTML = `<h1>${title}</h1>` + (shareView === 'month' ? monthHTML(cur.y, cur.m, wt) : yearHTML(cur.y, wt)) + `<div class="lgrow">${legendHTML()}</div>`;
  $('#sMonth').classList.toggle('on', shareView === 'month'); $('#sYear').classList.toggle('on', shareView === 'year');
  clearTimeout(renderShare.t); renderShare.t = setTimeout(prerender, 150);
}
$('#share').onclick = () => { if (selecting) endSelect(); shareView = view; $('#shareView').hidden = false; $('#shareView').classList.remove('clean'); renderShare(); };
$('#shareTags').onchange = renderShare;
$('#sMonth').onclick = () => { shareView = 'month'; renderShare(); }; $('#sYear').onclick = () => { shareView = 'year'; renderShare(); };
/* multi-month picker */
const multiSel = new Set(), multiCache = new Map(); let multiGen = 0;
const mkey = (y, m) => y * 12 + m;
function multiBlobKey(k) { return k + (($('#shareTags').checked) ? 't' : ''); }
async function renderMonthBlob(k) {
  const ck = multiBlobKey(k); if (multiCache.has(ck)) return multiCache.get(ck);
  const y = Math.floor(k / 12), m = k % 12, wt = $('#shareTags').checked;
  const box = $('#shareBatch');
  box.innerHTML = `<h1>Richard's Schedule, ${MONTHS[m]}${y !== todayParts().y ? ' ' + y : ''}</h1>` + monthHTML(y, m, wt) + `<div class="lgrow">${legendHTML()}</div>`;
  const cv = await html2canvas(box, { scale: 2, backgroundColor: '#F4F1EC', useCORS: true, windowWidth: box.scrollWidth });
  const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
  const file = new File([blob], `schedule-${y}-${String(m + 1).padStart(2, '0')}.png`, { type: 'image/png' });
  multiCache.set(ck, file); return file;
}
function multiUpdateBtn(ready) {
  const b = $('#multiSend'), n = multiSel.size;
  b.disabled = !n || !ready; b.textContent = !n ? 'Pick a month' : ready ? `Send ${n} month${n > 1 ? 's' : ''}` : 'Preparing images...';
}
async function multiPrepare() {
  const gen = ++multiGen; multiUpdateBtn(false);
  try { for (const k of [...multiSel].sort((a, b) => a - b)) { await renderMonthBlob(k); if (gen !== multiGen) return; } }
  catch (e) { if (gen === multiGen) { $('#multiSend').textContent = 'Could not make images'; } return; }
  if (gen === multiGen) multiUpdateBtn(true);
}
function multiBuildChips() {
  const t = todayParts(), start = mkey(cur.y, cur.m);
  $('#multiChips').innerHTML = Array.from({ length: 12 }, (_, i) => { const k = start + i, y = Math.floor(k / 12), m = k % 12;
    return `<button class="chip${multiSel.has(k) ? ' on' : ''}" data-k="${k}">${MONTHS[m].slice(0, 3)}${y !== t.y ? ' ' + String(y).slice(2) : ''}</button>`; }).join('');
}
$('#shareMulti').onclick = () => { multiSel.clear(); multiSel.add(mkey(cur.y, cur.m)); multiBuildChips(); $('#multiPanel').hidden = false; multiPrepare(); };
$('#multiBack').onclick = () => { multiGen++; $('#multiPanel').hidden = true; };
$('#multiChips').addEventListener('click', (e) => {
  const c = e.target.closest('.chip'); if (!c) return; const k = +c.dataset.k;
  if (multiSel.has(k)) multiSel.delete(k); else multiSel.add(k);
  c.classList.toggle('on', multiSel.has(k)); multiPrepare();
});
$('#multiSend').onclick = async () => {
  const files = [...multiSel].sort((a, b) => a - b).map((k) => multiCache.get(multiBlobKey(k))).filter(Boolean);
  if (!files.length) return;
  try {
    if (navigator.canShare && navigator.canShare({ files })) await navigator.share({ files });
    else { files.forEach((f, i) => setTimeout(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); }, i * 400)); toast('Images saved to your downloads'); }
  } catch (err) { if (err && err.name !== 'AbortError') toast('Sharing failed: ' + err.message); }
};
$('#shareTags').addEventListener('change', () => { if (!$('#multiPanel').hidden) multiPrepare(); });
let shareBlob = null, shareName = '', shareGen = 0;
function toast(msg) { const t = $('#shareToast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3500); }
async function prerender() {
  const gen = ++shareGen; shareBlob = null;
  const b = $('#shareImg'); b.textContent = 'Preparing image...'; b.disabled = true;
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const node = $('#shareCanvas');
    const cv = await html2canvas(node, { scale: 2, backgroundColor: '#F4F1EC', useCORS: true, windowWidth: node.scrollWidth });
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    if (gen !== shareGen) return;
    shareBlob = blob;
    shareName = (shareView === 'month' ? `schedule-${cur.y}-${String(cur.m + 1).padStart(2, '0')}` : `schedule-${cur.y}`) + '.png';
    b.textContent = 'Send as image'; b.disabled = false;
  } catch (err) { if (gen === shareGen) { b.textContent = 'Send as image'; b.disabled = false; } }
}
function downloadBlob() { const a = document.createElement('a'); a.href = URL.createObjectURL(shareBlob); a.download = shareName; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
$('#shareImg').onclick = async () => {
  if (!shareBlob) { toast('Image not ready, trying again...'); await prerender(); if (!shareBlob) return toast('Could not make the image'); }
  const file = new File([shareBlob], shareName, { type: 'image/png' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file] });
    else { downloadBlob(); toast('Image saved to your downloads'); }
  } catch (err) { if (err && err.name !== 'AbortError') { downloadBlob(); toast('Share failed, saved to downloads instead'); } }
};
$('#shareClose').onclick = () => { $('#shareView').hidden = true; };

/* ---------- boot ---------- */
function start() { $('#lock').hidden = true; $('#app').hidden = false; render(); }
$('#lockForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#lockMsg').textContent = '';
  try { days = (await unlock($('#pass').value)).days; start(); }
  catch (err) { $('#lockMsg').textContent = err.message.includes('No schedule') ? err.message : 'That passcode didn’t work.'; }
});
(async () => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (await tryStoredKey()) start();
})();
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#app').hidden) { tryStoredKey().then((ok) => ok && render()); } });
