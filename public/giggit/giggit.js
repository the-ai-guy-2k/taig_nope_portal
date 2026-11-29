'use strict';
/* Giggit MVP front-end. Accounts are normal signups now (first name,
   last name, email, phone, password 1234 for the test) — "Testing as"
   still picks a Gigger for the test, and the account signs you in. */

let meta = null;
let gigs = [];
let giggers = [];
let whoAmI = localStorage.getItem('giggit-whoami') || '';
let currentTab = 'gigs';
let detailId = null;

/* Role views (the drawing's three lanes): Gigger (phone), Client (phone),
   Admin (desktop). Each role gets its own tabs; the role sticks in
   localStorage. */
let role = localStorage.getItem('giggit-role') || 'gigger';
const GIG = 'Gig';
const ROLE_TABS = {
  gigger: [['gigs', 'Find work'], ['wallet', 'My wallet'], ['giggers', GIG + 'gers'], ['about', 'About']],
  client: [['post', 'Post a gig'], ['mygigs', 'My gigs'], ['about', 'About']],
  admin: [['admin', 'All gigs'], ['overview', 'Overview'], ['giggers', GIG + 'gers'], ['about', 'About']],
};
const ALL_VIEWS = ['gigs', 'post', 'giggers', 'wallet', 'about', 'mygigs', 'admin', 'overview', 'signup'];
let clientName = localStorage.getItem('giggit-client-name') || '';
let clientPhone = localStorage.getItem('giggit-client-phone') || '';
let adminGigs = [];

/* ---- Normal signup (Fix Round 1): one normal account page is the
   front door for both roles. Step 1 = the account. Step 2, Giggers
   only = "complete your Gigger profile". Clients go straight in. */
let signupRole = localStorage.getItem('giggit-signup-role') || 'gigger';
let signupAccountPhone = localStorage.getItem('giggit-account-phone') || '';
let signupAccountName = localStorage.getItem('giggit-account-name') || '';
let signupAccountEmail = localStorage.getItem('giggit-account-email') || '';

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

async function api(path, opts) {
  const headers = { 'Content-Type': 'application/json' };
  const adminToken = localStorage.getItem('giggit-admin-token') || '';
  if (adminToken) headers['x-giggit-admin-token'] = adminToken;
  const merged = Object.assign({}, opts || {}, { headers: Object.assign(headers, (opts && opts.headers) || {}) });
  const res = await fetch(path, merged);
  const data = await res.json().catch(() => ({}));
  /* The resolve stub answers with `reason`, not `error` — surface it
     too, so the refusal reads in plain words, not "Request failed". */
  if (!res.ok) throw new Error(data.error || data.reason || ('Request failed (' + res.status + ')'));
  return data;
}

function saveAdminToken() {
  const token = ($('admin-token') || {}).value || '';
  if (token) localStorage.setItem('giggit-admin-token', token);
  else localStorage.removeItem('giggit-admin-token');
  showMsg('admin-token-msg', token ? 'Token saved on this device.' : 'Token cleared.', true);
  renderAdmin();
}

function clearAdminToken() {
  localStorage.removeItem('giggit-admin-token');
  renderAdmin();
}

function showMsg(id, text, ok) {
  const el = $(id);
  el.textContent = text;
  el.className = 'msg ' + (ok ? 'ok' : 'err');
  el.style.display = 'block';
}

function statusLabel(status) {
  return {
    open: 'Open',
    accepted: 'Accepted — escrow held',
    in_progress: 'In progress',
    completion_requested: 'Done — waiting for customer code',
    completed: 'Completed — in dispute window',
    released: 'Released — paid',
    disputed: 'Disputed — escrow frozen',
    cancelled: 'Cancelled',
  }[status] || status;
}

function timeLeft(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return 'releasing now…';
  const mins = Math.round(ms / 60000);
  if (mins < 60) return 'releases in ~' + mins + ' min';
  return 'releases in ~' + Math.round(mins / 60) + ' h';
}

/* ---- Currency display (EC$ default, US$ toggle) ---- */
let displayCurrency = localStorage.getItem('giggit-currency') || 'XCD';

function usdRate() {
  return (meta && Number(meta.usdRate)) || 2.70;
}

function moneyText(g) {
  if (g.pricingMode === 'quote' && g.priceEC == null) return 'Asking for quotes';
  if (displayCurrency === 'USD') {
    const usd = g.priceUSD != null ? g.priceUSD : (Number(g.priceEC) / usdRate());
    return 'US$' + Number(usd).toFixed(2);
  }
  return 'EC$' + Number(g.priceEC).toFixed(2);
}

function moneyEC(ec) {
  if (displayCurrency === 'USD') return 'US$' + (Number(ec) / usdRate()).toFixed(2);
  return 'EC$' + Number(ec).toFixed(2);
}

function windowText() {
  const mins = (meta && meta.disputeWindowMinutes) || 60;
  if (mins === 60) return '1-hour dispute window';
  if (mins === 1440) return '24-hour dispute window';
  if (mins < 60) return mins + '-minute dispute window';
  return (mins / 60) + '-hour dispute window';
}

function setCurrency(cur) {
  displayCurrency = cur === 'USD' ? 'USD' : 'XCD';
  localStorage.setItem('giggit-currency', displayCurrency);
  $('curr-xcd').classList.toggle('active', displayCurrency === 'XCD');
  $('curr-usd').classList.toggle('active', displayCurrency === 'USD');
  renderCurrentTab();
  if (detailId) openGig(detailId);
  if (currentTab === 'wallet') renderWallet();
}

function renderTabs() {
  $('tabs').innerHTML = ROLE_TABS[role].map(([name, label]) =>
    '<button id="tab-' + name + '" onclick="showTab(\'' + name + '\')">' + esc(label) + '</button>').join('');
}

function applyRole() {
  ['gigger', 'client', 'admin'].forEach((r) => {
    const btn = $('role-' + r);
    if (btn) btn.classList.toggle('active', r === role);
  });
  $('whoami-box').classList.toggle('hidden', role !== 'gigger');
  $('client-box').classList.toggle('hidden', role !== 'client');
}

function setRole(next) {
  role = ['gigger', 'client', 'admin'].includes(next) ? next : 'gigger';
  localStorage.setItem('giggit-role', role);
  applyRole();
  renderTabs();
  showTab(ROLE_TABS[role][0][0]);
  if (role === 'client') fillClientIdentity();
}

function renderCurrentTab() {
  if (currentTab === 'gigs') renderGigs();
  else if (currentTab === 'mygigs') renderMyGigs();
  else if (currentTab === 'admin') renderAdmin();
  else if (currentTab === 'overview') renderOverview();
  else if (currentTab === 'giggers') renderGiggers();
  else if (currentTab === 'wallet') renderWallet();
}

function showTab(tab) {
  currentTab = tab;
  detailId = null;
  ALL_VIEWS.forEach((name) => {
    const view = $('view-' + name);
    if (view) view.classList.toggle('hidden', name !== tab);
    const btn = $('tab-' + name);
    if (btn) btn.classList.toggle('active', name === tab);
  });
  $('gig-detail').innerHTML = '';
  renderCurrentTab();
}

function setWhoAmI(id) {
  whoAmI = id || '';
  if (whoAmI) localStorage.setItem('giggit-whoami', whoAmI);
  else localStorage.removeItem('giggit-whoami');
  updateWhoAmI();
  renderCurrentTab();
  if (detailId) openGig(detailId);
}

function accountStatusText(status) {
  if (status === 'pending') return 'pending approval';
  if (status === 'rejected') return 'not approved';
  return 'approved';
}

function updateWhoAmI() {
  const sel = $('whoami');
  sel.innerHTML = '<option value="">— Pick who you are (MVP test, no accounts yet) —</option>'
    + giggers.map((g) => '<option value="' + esc(g.id) + '"' + (g.id === whoAmI ? ' selected' : '') + '>'
      + esc(g.name) + ' — ' + esc(g.skills.join(', ')) + '</option>').join('');
  const me = giggers.find((g) => g.id === whoAmI);
  $('whoami-label').textContent = me ? (me.name + ' (Level ' + me.tier + ', ' + accountStatusText(me.status) + ', ' + esc(me.parish) + ')') : 'nobody yet';
}

let pendingPhoto = null;
let pendingGallery = [];

function handleGalleryInput(event) {
  const files = Array.from(event.target.files || []);
  const status = $('gallery-status');
  if (!files.length) return;
  let added = 0;
  let rejected = 0;
  const readNext = (index) => {
    if (index >= files.length) {
      status.textContent = added ? added + ' photo' + (added > 1 ? 's' : '') + ' attached (up to 6).' : '';
      if (rejected) status.textContent += ' ' + rejected + ' skipped (over 2 MB or not a JPEG/PNG/WebP).';
      $('gallery-previews').innerHTML = pendingGallery.map((p) => '<img class="thumb small" src="' + esc(p.dataUrl) + '" alt="">').join('');
      event.target.value = '';
      return;
    }
    const file = files[index];
    if (pendingGallery.length >= 6 || file.size > 2 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type)) {
      rejected++;
      readNext(index + 1);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      pendingGallery.push({ name: file.name, type: file.type, dataUrl: reader.result });
      added++;
      readNext(index + 1);
    };
    reader.readAsDataURL(file);
  };
  readNext(0);
}

function captureLocation(prefix) {
  const status = $(prefix + '-loc-status');
  if (!navigator.geolocation) {
    status.textContent = 'Location is not available in this browser — matching falls back to area.';
    return;
  }
  status.textContent = 'Getting your location…';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      $(prefix + '-lat').value = pos.coords.latitude;
      $(prefix + '-lng').value = pos.coords.longitude;
      status.textContent = 'Location saved (' + pos.coords.latitude.toFixed(4) + ', ' + pos.coords.longitude.toFixed(4) + ').';
    },
    () => { status.textContent = 'Could not get your location — matching falls back to area.'; },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
  );
}

function handlePhotoInput(event) {
  const file = event.target.files && event.target.files[0];
  const status = $('photo-status');
  pendingPhoto = null;
  $('photo-preview').classList.add('hidden');
  if (!file) {
    status.textContent = '';
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    status.textContent = 'That photo is over 2 MB — pick a smaller one.';
    event.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    pendingPhoto = { name: file.name, type: file.type, dataUrl: reader.result };
    $('photo-preview').src = reader.result;
    $('photo-preview').classList.remove('hidden');
    status.textContent = 'Photo attached (' + Math.round(file.size / 1024) + ' KB).';
  };
  reader.readAsDataURL(file);
}

async function loadAll() {
  try {
    meta = await api('/api/giggit/meta');
  } catch (err) {
    meta = null;
  }
  await refreshData();
  buildForms();
  updateWhoAmI();
  renderTabs();
  applyRole();
  fillClientIdentity();
  showTab(ROLE_TABS[role][0][0]);
  $('gig-photo').addEventListener('change', handlePhotoInput);
  $('reg-gallery').addEventListener('change', handleGalleryInput);
}

async function refreshData() {
  try {
    const [gigRes, ggrRes] = await Promise.all([
      api('/api/giggit/gigs'),
      api('/api/giggit/giggers'),
    ]);
    gigs = gigRes.gigs || [];
    giggers = ggrRes.giggers || [];
  } catch (err) {
    const cached = localStorage.getItem('giggit-gigs-cache');
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        gigs = parsed.gigs || [];
        giggers = parsed.giggers || [];
      } catch (e) { /* ignore */ }
    }
  }
  localStorage.setItem('giggit-gigs-cache', JSON.stringify({ gigs, giggers }));
}

function buildForms() {
  if (!meta) return;
  $('gig-category').innerHTML = meta.categories.map((c) => '<option>' + esc(c) + '</option>').join('');
  $('reg-skills').innerHTML = meta.categories.map((c) =>
    '<label><input type="checkbox" name="skill" value="' + esc(c) + '"> ' + esc(c) + '</label>').join('');
  const updateHint = () => {
    const cat = $('gig-category').value;
    const range = meta.priceGuide[cat];
    $('price-hint').textContent = range
      ? 'Suggested for ' + cat + ' in Castries: EC$' + range[0] + ' – EC$' + range[1] + ' (guide only).'
      : '';
  };
  $('gig-category').addEventListener('change', updateHint);
  updateHint();
  $('usd-rate-note').textContent = 'Converted at EC$' + usdRate().toFixed(2) + ' per US$1 (the EC$ peg).';
  $('curr-rate').textContent = 'EC$' + usdRate().toFixed(2) + ' = US$1';
  $('curr-xcd').classList.toggle('active', displayCurrency === 'XCD');
  $('curr-usd').classList.toggle('active', displayCurrency === 'USD');
  pricingChanged();
  renderCategoryGrid();
}

/* ---- Home with categories (engine-match reskin): the customer home
   is a tile grid, like the demo's home screen. A tap picks the
   service in the form below and jumps to the title. Our own tiles,
   Giggit colours — no lifted assets. */
function renderCategoryGrid() {
  const grid = $('category-grid');
  if (!grid || !meta) return;
  const palette = ['#EAF6DF', '#FFF6E8', '#E8F5E9', '#FDF2F2', '#EFF8E6', '#FFF3E0'];
  grid.innerHTML = (meta.categories || []).map((c, i) => {
    const range = meta.priceGuide && meta.priceGuide[c];
    return '<button type="button" class="cat-tile" data-cat="' + esc(c) + '" style="background:' + palette[i % palette.length] + '" onclick="pickCategory(\'' + esc(c) + '\')"><span class="cat-name">' + esc(c) + '</span><span class="cat-hint">' + (range ? 'EC$' + range[0] + '–' + range[1] + ' guide' : 'Tap to pick') + '</span></button>';
  }).join('');
}

function pickCategory(cat) {
  const sel = $('gig-category');
  if (sel) sel.value = cat;
  const range = meta && meta.priceGuide && meta.priceGuide[cat];
  const hint = $('price-hint');
  if (hint) {
    hint.textContent = range
      ? 'Suggested for ' + cat + ' in Castries: EC$' + range[0] + ' – EC$' + range[1] + ' (guide only).'
      : '';
  }
  document.querySelectorAll('.cat-tile').forEach((t) => t.classList.toggle('picked', t.dataset.cat === cat));
  const title = $('gig-title');
  if (title) title.focus();
}

function pricingChanged() {
  const mode = (document.querySelector('input[name="pricing"]:checked') || {}).value || 'budget';
  $('budget-box').classList.toggle('hidden', mode !== 'budget');
  $('quote-hint').classList.toggle('hidden', mode !== 'quote');
  $('gig-price').required = mode === 'budget';
}

function whenChanged() {
  const mode = (document.querySelector('input[name="when-mode"]:checked') || {}).value || 'asap';
  $('schedule-box').classList.toggle('hidden', mode !== 'later');
  $('gig-scheduled').required = mode === 'later';
}

function gigCard(g) {
  const me = giggers.find((entry) => entry.id === whoAmI);
  const canAccept = role === 'gigger' && g.status === 'open' && me && me.status === 'approved' && me.skills.includes(g.category) && g.pricingMode !== 'quote';
  const canReject = role === 'gigger' && g.status === 'open' && me && me.status === 'approved' && me.skills.includes(g.category) && g.pricingMode !== 'quote';
  const passed = me && (g.rejections || []).some((r) => r.giggerId === me.id);
  const acceptHint = role === 'gigger' && g.status === 'open' && whoAmI && !canAccept && g.pricingMode !== 'quote'
    ? '<div class="hint">You do not list ' + esc(g.category) + ' — add the skill to accept this one.</div>' : '';
  /* Pro test script: a pending account sees plainly why it cannot
     accept — the admin has not approved it yet. */
  const pendingHint = role === 'gigger' && g.status === 'open' && me && me.status !== 'approved'
    ? '<div class="hint">Your account is ' + esc(accountStatusText(me.status)) + ' — you cannot accept gigs until the admin approves you.</div>' : '';
  const quoteHint = role === 'gigger' && g.status === 'open' && g.pricingMode === 'quote' && me && me.skills.includes(g.category)
    ? '<div class="hint">This gig is asking for quotes — open it to send yours.</div>' : '';
  return '<div class="card">'
    + '<h3>' + esc(g.title) + ' ' + (g.sample ? '<span class="badge sample">SAMPLE</span>' : '') + '</h3>'
    + '<div class="meta">' + esc(g.category) + ' • ' + esc(g.parish) + (g.area ? ' — ' + esc(g.area) : '')
    + (g.when ? ' • ' + esc(g.when) : '')
    + (g.scheduledAt ? ' • Scheduled ' + esc(new Date(g.scheduledAt).toLocaleString()) : '') + '</div>'
    + '<div class="price">' + esc(moneyText(g)) + ' <small>' + (g.pricingMode === 'quote' && g.priceEC == null ? 'quotes welcome' : 'per gig') + '</small></div>'
    + (g.promoCode ? '<div><span class="badge">PROMO ' + esc(g.promoCode) + ' −' + esc(moneyEC(g.discountEC)) + '</span></div>' : '')
    + (g.status === 'open' ? '<div class="ring-note">Ring ' + (g.ring != null ? g.ring : 0) + ' — ' + (g.ring === 2 ? 'every matching Gigger has the first look.' : 'the ' + (g.ring === 1 ? 'closest 6' : 'closest 3') + ' Giggers have the first look.') + '</div>' : '')
    + (g.hasPhoto ? '<img class="thumb small" src="/api/giggit/gigs/' + esc(g.id) + '/photo" alt="Photo of the problem" loading="lazy">' : '')
    + '<p>' + esc(g.description) + '</p>'
    + '<p><span class="status ' + esc(g.status) + '">' + esc(statusLabel(g.status)) + '</span>'
    + (g.giggerName ? ' • <b>' + esc(g.giggerName) + '</b>' : '') + '</p>'
    + acceptHint + pendingHint + quoteHint
    + '<button class="btn small" type="button" onclick="openGig(\'' + esc(g.id) + '\')">Open</button> '
    + (canAccept ? '<button class="btn small leaf" type="button" onclick="acceptGig(\'' + esc(g.id) + '\')">Accept this gig</button>' : '')
    + (canReject && !passed ? ' <button class="btn small ghost" type="button" onclick="rejectGig(\'' + esc(g.id) + '\')">Pass on this gig</button>' : '')
    + (passed ? '<div class="hint">You passed on this gig — it stays open for other ' + GIG + 'gers.</div>' : '')
    + '</div>';
}

function renderGigs() {
  const el = $('view-gigs');
  const open = gigs.filter((g) => g.status === 'open');
  const mine = whoAmI ? gigs.filter((g) => g.giggerId === whoAmI && g.status !== 'open' && g.status !== 'cancelled') : [];
  const done = gigs.filter((g) => ['released', 'completed', 'disputed'].includes(g.status));
  let html = '<div id="notif-box-gigger"></div>';
  if (mine.length) {
    html += '<h3>My gigs</h3>' + mine.map(gigCard).join('');
  }
  html += '<h3>Open gigs in Castries</h3>';
  html += open.length ? open.map(gigCard).join('') : '<div class="card">No open gigs right now. Post one, or check back soon.</div>';
  if (done.length) {
    html += '<h3>Finished &amp; in escrow</h3>' + done.map(gigCard).join('');
  }
  el.innerHTML = html;
  if (whoAmI) fillNotificationsBox('notif-box-gigger', { giggerId: whoAmI });
}

/* ---- In-app notifications inbox (demo test flow, Nov 28) ----
   The PRETEND notification: saved on the server, so a refresh shows
   it again. Tapping one marks it read and opens the gig. */
async function fillNotificationsBox(boxId, who) {
  const box = $(boxId);
  if (!box) return;
  try {
    const params = new URLSearchParams();
    if (who.giggerId) params.set('giggerId', who.giggerId);
    if (who.customerPhone) params.set('customerPhone', who.customerPhone);
    const data = await api('/api/giggit/notifications?' + params.toString());
    const list = data.notifications || [];
    let html = '<div class="card notif-box"><h3>Notifications' + (data.unreadCount ? ' <span class="badge">' + data.unreadCount + ' new</span>' : '') + '</h3>';
    if (!list.length) {
      html += '<p class="meta">No notifications yet — post a gig and the matched Giggers get one here. Refresh the page and it is still here.</p>';
    } else {
      html += list.slice(0, 10).map((n) =>
        '<div class="notif' + (n.read ? '' : ' unread') + '"><button type="button" onclick="openNotification(\'' + esc(n.id) + '\', \'' + esc(n.gigId || '') + '\', \'' + esc(who.giggerId || '') + '\', \'' + esc(who.customerPhone || '') + '\')">' + esc(n.text) + '<br><span class="meta">' + esc(new Date(n.at).toLocaleString()) + '</span></button></div>').join('');
    }
    box.innerHTML = html + '</div>';
  } catch (err) {
    box.innerHTML = '<div class="card notif-box"><h3>Notifications</h3><p class="meta">Could not load notifications — ' + esc(err.message) + '</p></div>';
  }
}

async function openNotification(id, gigId, giggerId, customerPhone) {
  try {
    await api('/api/giggit/notifications/' + encodeURIComponent(id) + '/read', {
      method: 'POST', body: JSON.stringify({ giggerId, customerPhone }),
    });
  } catch (err) { /* still open the gig */ }
  if (gigId) openGig(gigId);
  else renderCurrentTab();
}

function renderGiggers() {
  /* Fix Round 1: step 2 needs the account from step 1 — say whose
     account this profile hangs on, or send them to step 1 first. */
  const regLine = $('reg-account-line');
  if (regLine) {
    regLine.textContent = signupAccountPhone
      ? 'Signed up as ' + (signupAccountName || signupAccountPhone) + ' — this is Step 2 of 2. Your name and phone already ride on your account.'
      : 'Step 1 first — create your account, then come back here to finish your Gigger profile.';
  }
  $('gigger-list').innerHTML = '<h3>Registered Giggers</h3>'
    + (giggers.length ? giggers.map((g) =>
      '<div class="card"><h3>' + esc(g.name) + ' '
      + (g.sample ? '<span class="badge sample">SAMPLE</span>' : '')
      + ' <span class="badge tier">LEVEL ' + g.tier + '</span>'
      + ' <span class="badge">' + esc(accountStatusText(g.status)) + '</span></h3>'
      + '<div class="meta">' + esc(g.parish) + (g.area ? ' — ' + esc(g.area) : '')
      + (g.ratingAvg != null ? ' • ★ ' + g.ratingAvg + ' (' + g.ratingCount + ')' : '')
      + ' • ' + g.gigsCompleted + ' gigs done</div>'
      + g.skills.map((s) => '<span class="tag">' + esc(s) + '</span>').join('')
      + ((g.certifications || []).length ? '<br>' + g.certifications.map((c) => '<span class="tag cert">★ ' + esc(c.name) + (c.issuer ? ' — ' + esc(c.issuer) : '') + '</span>').join('') : '')
      + '<br><button class="btn small" type="button" onclick="openGigger(\'' + esc(g.id) + '\')">View profile</button>'
      + '</div>').join('') : '<div class="card">No Giggers yet — be the first.</div>');
}

/* ---- Provider profiles (slice 3) ---- */
async function openGigger(id) {
  let data;
  try {
    data = await api('/api/giggit/giggers/' + encodeURIComponent(id));
  } catch (err) {
    $('gigger-detail').innerHTML = '<div class="msg err" style="display:block">' + esc(err.message) + '</div>';
    return;
  }
  const g = data.gigger;
  const ratings = data.ratings || [];
  const isMine = g.id === whoAmI;
  let html = '<div class="card"><h3>' + esc(g.name) + ' '
    + (g.sample ? '<span class="badge sample">SAMPLE</span>' : '')
    + ' <span class="badge tier">LEVEL ' + g.tier + '</span>' + (g.pro ? ' <span class="badge tier">PRO</span>' : '')
    + ' <span class="badge">' + esc(accountStatusText(g.status)) + '</span></h3>'
    + '<div class="meta">' + esc(g.parish) + (g.area ? ' — ' + esc(g.area) : '')
    + (g.ratingAvg != null ? ' • ★ ' + g.ratingAvg + ' (' + g.ratingCount + ' ratings)' : ' • No ratings yet')
    + ' • ' + g.gigsCompleted + ' gigs done</div>'
    + (g.bio ? '<p>' + esc(g.bio) + '</p>' : '<p class="meta">No bio yet.</p>')
    + g.skills.map((s) => '<span class="tag">' + esc(s) + '</span>').join('')
    + ((g.certifications || []).length ? '<br>' + g.certifications.map((c) => '<span class="tag cert">★ ' + esc(c.name) + (c.issuer ? ' — ' + esc(c.issuer) : '') + '</span>').join('') : '');
  if (g.galleryCount) {
    html += '<h3>Work photos (' + g.galleryCount + ')</h3><div class="gallery-grid">'
      + Array.from({ length: g.galleryCount }, (_, i) =>
        '<div class="gallery-item"><img class="thumb" src="/api/giggit/giggers/' + esc(g.id) + '/gallery/' + i + '" alt="Profile photo ' + (i + 1) + '" loading="lazy">'
        + (isMine ? '<br><button class="btn small ghost" type="button" onclick="removeGiggerPhoto(\'' + esc(g.id) + '\', ' + i + ')">Remove</button>' : '')
        + '</div>').join('') + '</div>';
  } else {
    html += '<p class="meta">No photos yet.</p>';
  }
  if (ratings.length) {
    html += '<h3>Customer ratings</h3>' + ratings.map((r) =>
      '<p>★'.repeat(r.stars) + '☆'.repeat(5 - r.stars) + ' — ' + esc(r.gigTitle) + (r.comment ? ': ' + esc(r.comment) : '') + ' <span class="meta">(' + esc(new Date(r.at).toLocaleDateString()) + ')</span></p>').join('');
  }
  if (isMine) {
    html += '<h3>Edit my profile</h3>'
      + '<label for="profile-bio">About you</label><textarea id="profile-bio" maxlength="500">' + esc(g.bio) + '</textarea>'
      + '<button class="btn small leaf" type="button" onclick="saveGiggerBio(\'' + esc(g.id) + '\')">Save bio</button> '
      + '<label for="profile-photo">Add a photo (up to 6)</label><input type="file" id="profile-photo" accept="image/*">'
      + '<div class="hint" id="profile-photo-status"></div>'
      + '<div id="profile-msg" class="msg"></div>';
  }
  /* Pro test script: the admin moves a Gigger's tier by hand from the
     profile. Tier 1 is ID only; 2 adds skills + reference; 3 adds a
     background check + portfolio. */
  if (role === 'admin') {
    html += '<h3>Admin — verification tier</h3>'
      + '<p class="meta">Level 1: ID only. Level 2: + skills &amp; reference. Level 3: + background check &amp; portfolio. Tier moves by hand — nothing here auto-verifies a document.</p>'
      + '<label for="tier-select-' + esc(g.id) + '">Tier</label><select id="tier-select-' + esc(g.id) + '">'
      + [1, 2, 3].map((t) => '<option value="' + t + '"' + (g.tier === t ? ' selected' : '') + '>Level ' + t + '</option>').join('')
      + '</select> <button class="btn small leaf" type="button" onclick="setGiggerTierAdmin(\'' + esc(g.id) + '\')">Set tier</button> '
      + (g.status === 'pending' ? '<button class="btn small leaf" type="button" onclick="approveGigger(\'' + esc(g.id) + '\')">Approve account</button> <button class="btn small danger" type="button" onclick="rejectGigger(\'' + esc(g.id) + '\')">Reject</button>' : '');
  }
  html += '<p><button class="btn ghost small" type="button" onclick="closeGiggerDetail()">Back to Giggers</button></p></div>';
  $('gigger-detail').innerHTML = html;
  $('gigger-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  const photoInput = $('profile-photo');
  if (photoInput) photoInput.addEventListener('change', (event) => addGiggerPhoto(id, event));
}

function closeGiggerDetail() {
  $('gigger-detail').innerHTML = '';
}

async function saveGiggerBio(id) {
  try {
    await api('/api/giggit/giggers/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify({ bio: $('profile-bio').value }) });
    await refreshData();
    renderGiggers();
    openGigger(id);
  } catch (err) {
    showMsg('profile-msg', err.message, false);
  }
}

async function addGiggerPhoto(id, event) {
  const file = event.target.files && event.target.files[0];
  const status = $('profile-photo-status');
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) {
    status.textContent = 'That photo is over 2 MB — pick a smaller one.';
    event.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      await api('/api/giggit/giggers/' + encodeURIComponent(id) + '/gallery', {
        method: 'POST', body: JSON.stringify({ photo: { name: file.name, type: file.type, dataUrl: reader.result } }),
      });
      await refreshData();
      renderGiggers();
      openGigger(id);
    } catch (err) {
      showMsg('profile-msg', err.message, false);
    }
  };
  reader.readAsDataURL(file);
}

async function removeGiggerPhoto(id, index) {
  if (!confirm('Remove this photo from your profile?')) return;
  try {
    await api('/api/giggit/giggers/' + encodeURIComponent(id) + '/gallery/' + index, { method: 'DELETE' });
    await refreshData();
    renderGiggers();
    openGigger(id);
  } catch (err) {
    alert(err.message);
  }
}

/* ---- Client view: my gigs (matched by the phone saved in the client box) ---- */
async function renderMyGigs() {
  const el = $('view-mygigs');
  if (!clientPhone) {
    el.innerHTML = '<div class="card"><h3>My gigs</h3><p>Save your name and phone in “You are the customer” above — your gigs are matched by phone.</p></div>';
    return;
  }
  let mine = [];
  try {
    mine = (await api('/api/giggit/gigs?customerPhone=' + encodeURIComponent(clientPhone))).gigs || [];
  } catch (err) {
    el.innerHTML = '<div class="msg err" style="display:block">Could not load your gigs — check the connection and try again.</div>';
    return;
  }
  el.innerHTML = '<div id="notif-box-customer"></div><h3>My gigs</h3>'
    + (mine.length ? mine.map(gigCard).join('') : '<div class="card">No gigs under this phone yet — post one and it will show here.</div>');
  fillNotificationsBox('notif-box-customer', { customerPhone: clientPhone });
}

function saveClientIdentity() {
  /* Fix Round 1: the client box is a doorway to the normal signup —
     the name and phone ride on the account, not on this box. */
  showSignup('client');
}

async function signupCustomer() {
  try {
    /* Fix Round 1: with an account, the customer record comes from
       it; without one (old demo flow), name + phone as before. */
    const body = signupAccountPhone
      ? { accountPhone: signupAccountPhone }
      : { name: clientName, phone: clientPhone };
    const data = await api('/api/giggit/customers/signup', {
      method: 'POST', body: JSON.stringify(body),
    });
    const status = data.customer.status;
    const el = $('client-status');
    if (el) {
      el.textContent = status === 'approved'
        ? 'Account: approved — you can post.'
        : status === 'rejected'
          ? 'Account: not approved — contact the operator.'
          : 'Account: pending approval — the admin approves it, then you can post.';
    }
    return data;
  } catch (err) {
    const el = $('client-status');
    if (el) el.textContent = 'Could not create the account — ' + err.message;
    throw err;
  }
}

async function refreshClientStatus() {
  const el = $('client-status');
  if (!el) return;
  if (!clientPhone) { el.textContent = ''; return; }
  try {
    const data = await api('/api/giggit/customer-status?phone=' + encodeURIComponent(clientPhone));
    const status = data.customer.status;
    el.textContent = status === 'approved'
      ? 'Account: approved — you can post.'
      : status === 'rejected'
        ? 'Account: not approved — contact the operator.'
        : 'Account: pending approval — the admin approves it, then you can post.';
  } catch (err) {
    el.textContent = 'No customer account under this phone yet — create one above.';
  }
}

function fillClientIdentity() {
  const formName = $('gig-name');
  if (formName && clientName) formName.value = clientName;
  const formPhone = $('gig-phone');
  if (formPhone && clientPhone) formPhone.value = clientPhone;
  const text = $('client-box-text');
  if (text) {
    text.textContent = clientPhone
      ? 'Signed in as ' + clientName + ' — ' + clientPhone + '. Your gigs are matched by phone.'
      : 'Create a normal account first — first name, last name, email, phone, password 1234 for the test. Then post your gig.';
  }
  const btn = $('client-signup-btn');
  if (btn) btn.classList.toggle('hidden', !!clientPhone);
  refreshClientStatus();
}

/* ---- Admin view: all gigs table (desktop) + overview ---- */
let adminFilter = { status: '', category: '', q: '' };

async function renderAdmin() {
  const el = $('view-admin');
  try {
    adminGigs = (await api('/api/giggit/gigs?contacts=1')).gigs || [];
  } catch (err) {
    adminGigs = gigs;
  }
  let promos = [];
  try {
    promos = (await api('/api/giggit/promos')).promos || [];
  } catch (err) {
    promos = [];
  }
  let settings = null;
  try {
    settings = await api('/api/giggit/settings');
  } catch (err) {
    settings = null;
  }
  /* Earnings + heat map (engine-match): operator-only endpoints, so a
     missing token leaves these cards with a plain hint, not an error. */
  let earnings = null;
  try {
    earnings = await api('/api/giggit/earnings');
  } catch (err) {
    earnings = null;
  }
  let heat = null;
  try {
    heat = await api('/api/giggit/heatmap');
  } catch (err) {
    heat = null;
  }
  /* Approvals + disputes (pro test script): operator-only endpoints,
     so a missing token leaves these cards with a plain hint. */
  let approvals = null;
  try {
    approvals = await api('/api/giggit/admin/approvals');
  } catch (err) {
    approvals = null;
  }
  let disputes = null;
  try {
    disputes = (await api('/api/giggit/admin/disputes')).gigs || [];
  } catch (err) {
    disputes = null;
  }
  const tokenSaved = !!(localStorage.getItem('giggit-admin-token') || '');
  const approvalsHtml = approvals === null
    ? '<p class="meta">Approvals need the operator token — save it above.</p>'
    : ((approvals.giggers.length + approvals.customers.length) === 0
      ? '<p class="meta">No accounts waiting — every signup is approved or rejected.</p>'
      : (approvals.giggers.map((g) => '<div class="approval-row"><b>' + esc(g.name) + '</b> — Gigger, Level ' + g.tier + ', ' + esc(g.parish) + (g.area ? ' — ' + esc(g.area) : '') + ' • ' + esc(g.skills.join(', '))
        + '<br><span class="meta">ID: ' + esc(g.idType || '—') + ' ' + esc(g.idNumber || '') + (g.email ? ' • Email: ' + esc(g.email) : '') + (g.proofOfAddress ? ' • Proof of address: ' + esc(g.proofOfAddress) : '') + (g.taxReg ? ' • Tax reg: ' + esc(g.taxReg) : '') + (g.reference ? ' • Reference: ' + esc(g.reference) : '') + (g.backgroundCheck ? ' • Background check: ' + esc(g.backgroundCheck) : '') + '</span>'
        + '<br><button class="btn small leaf" type="button" onclick="approveGigger(\'' + esc(g.id) + '\')">Approve</button> <button class="btn small danger" type="button" onclick="rejectGigger(\'' + esc(g.id) + '\')">Reject</button></div>').join('')
        + approvals.customers.map((c) => '<div class="approval-row"><b>' + esc(c.name || '—') + '</b> — Customer, ' + esc(c.phone) + (c.email ? ' • ' + esc(c.email) : '')
        + '<br><button class="btn small leaf" type="button" onclick="approveCustomer(\'' + esc(c.phone) + '\')">Approve</button> <button class="btn small danger" type="button" onclick="rejectCustomer(\'' + esc(c.phone) + '\')">Reject</button></div>').join('')));
  const disputesHtml = disputes === null
    ? '<p class="meta">Disputes need the operator token — save it above.</p>'
    : (disputes.length === 0
      ? '<p class="meta">No disputed gigs — nothing frozen right now.</p>'
      : disputes.map((g) => '<div class="dispute-row"><b>' + esc(g.title) + '</b> — ' + esc(g.category) + ' • ' + esc(moneyEC(g.escrow ? g.escrow.amountEC : g.priceEC)) + ' frozen'
        + '<br><span class="meta">Customer: ' + esc(g.customerName || '—') + ' • Gigger: ' + esc(g.giggerName || '—') + '</span>'
        + (g.dispute ? '<br><b>Reason (' + esc(g.dispute.by) + '):</b> ' + esc(g.dispute.reason)
          + (g.dispute.hasPhoto ? '<br><img class="thumb" src="/api/giggit/gigs/' + esc(g.id) + '/dispute-photo' + (g.customerPhone ? '?customerPhone=' + encodeURIComponent(g.customerPhone) : '') + '" alt="Photo of the problem">' : '<br><span class="meta">No photo attached.</span>') : '')
        + '<br><span class="meta">Resolve: release / refund / split / redo — decided by Musty admin, Tee operator, or both (Tee’s call). Not wired in this build.</span> '
        + '<button class="btn small ghost" type="button" onclick="tryResolve(\'' + esc(g.id) + '\')">Try resolve</button></div>').join(''));
  const cats = (meta && meta.categories) || [];
  let rows = adminGigs.slice();
  if (adminFilter.status) rows = rows.filter((g) => g.status === adminFilter.status);
  if (adminFilter.category) rows = rows.filter((g) => g.category === adminFilter.category);
  if (adminFilter.q) {
    const needle = adminFilter.q.trim().toLowerCase();
    rows = rows.filter((g) => (g.title + ' ' + g.description).toLowerCase().includes(needle));
  }
  el.innerHTML = '<div class="card"><h3>Operator access</h3>'
    + '<p class="meta">Admin work (approvals, disputes, settings, promos) and the phone-number lane need the operator token. Enter it once — it stays on this device until you clear it.</p>'
    + '<div class="row"><div><label>Operator token</label><input type="password" id="admin-token" maxlength="100" value="' + esc(localStorage.getItem('giggit-admin-token') || '') + '" placeholder="Paste the operator token"></div></div>'
    + '<p><button class="btn small leaf" type="button" onclick="saveAdminToken()">Save token</button> <button class="btn small ghost" type="button" onclick="clearAdminToken()">Clear token</button></p>'
    + '<div id="admin-token-msg" class="msg"></div>'
    + (tokenSaved ? '<p class="hint">Token saved on this device — approvals and disputes below are live.</p>' : '<p class="hint">No token saved — the approvals and disputes cards below will say so.</p>')
    + '</div>'
    + '<div class="card"><h3>Pending approvals — accounts waiting (' + (approvals ? (approvals.giggers.length + approvals.customers.length) : '—') + ')</h3>'
    + '<p class="meta">New Giggers and new customers start pending. Approve them and they can match and post; reject them and they cannot. Existing accounts are already approved.</p>'
    + approvalsHtml + '</div>'
    + '<div class="card"><h3>Disputes — frozen escrow (' + (disputes ? disputes.length : '—') + ')</h3>'
    + '<p class="meta">A customer marking a gig unsat freezes the money here. The admin sees the reason + photo + frozen amount. Resolve itself is not built — Tee decides who resolves and how.</p>'
    + disputesHtml + '</div>'
    + '<div class="card"><h3>All gigs (' + rows.length + ')</h3>'
    + '<div class="row"><div><label>Status</label><select id="admin-status" onchange="adminFilterChanged()">'
    + '<option value="">All statuses</option>'
    + ['open', 'accepted', 'in_progress', 'completion_requested', 'completed', 'released', 'disputed', 'cancelled'].map((s) => '<option value="' + s + '"' + (adminFilter.status === s ? ' selected' : '') + '>' + statusLabel(s) + '</option>').join('')
    + '</select></div><div><label>Category</label><select id="admin-category" onchange="adminFilterChanged()">'
    + '<option value="">All categories</option>'
    + cats.map((c) => '<option' + (adminFilter.category === c ? ' selected' : '') + '>' + esc(c) + '</option>').join('')
    + '</select></div><div><label>Search</label><input type="text" id="admin-q" value="' + esc(adminFilter.q) + '" placeholder="Title or description" oninput="adminFilterChanged()"></div></div>'
    + '<p class="hint">Tap a row to open the gig — open gigs can be edited from there. The admin sees both phone numbers on every gig.</p></div>'
    + (rows.length ? '<div class="table-wrap"><table class="admin-table"><thead><tr><th>Gig</th><th>Category</th><th>Customer</th><th>Gigger</th><th>Status</th><th>Price</th><th>Posted</th></tr></thead><tbody>'
      + rows.map((g) => '<tr onclick="openGig(\'' + esc(g.id) + '\')"><td><b>' + esc(g.title) + '</b>' + (g.sample ? ' <span class="badge sample">SAMPLE</span>' : '') + '</td><td>' + esc(g.category) + '</td><td>' + esc(g.customerName || '—') + '</td><td>' + esc(g.giggerName || '—') + '</td><td><span class="status ' + esc(g.status) + '">' + esc(statusLabel(g.status)) + '</span></td><td>' + esc(moneyText(g)) + '</td><td>' + esc(new Date(g.createdAt).toLocaleDateString()) + '</td></tr>').join('')
      + '</tbody></table></div>' : '<div class="card">No gigs match those filters.</div>')
    + '<div class="card"><h3>Promo codes</h3>'
    + (promos.length ? promos.map((p) => '<p><b>' + esc(p.code) + '</b> — ' + p.percentOff + '% off • used ' + p.uses + (p.maxUses != null ? ' / ' + p.maxUses : ' (unlimited)') + (p.note ? ' • ' + esc(p.note) : '') + '</p>').join('') : '<p class="meta">No promo codes yet — create one below and hand it out.</p>')
    + '<div class="row"><div><label>Code</label><input type="text" id="promo-code" maxlength="20" placeholder="SAVE10"></div>'
    + '<div><label>Discount % (5–50)</label><input type="number" id="promo-percent" min="5" max="50" step="1" placeholder="10"></div>'
    + '<div><label>Max uses (blank = unlimited)</label><input type="number" id="promo-max" min="1" max="1000" step="1"></div></div>'
    + '<label>Note (optional)</label><input type="text" id="promo-note" maxlength="120" placeholder="e.g. Launch week">'
    + '<p><button class="btn small leaf" type="button" onclick="createPromo()">Create promo code</button></p>'
    + '<div id="promo-msg" class="msg"></div></div>'
    + '<div class="card"><h3>SOS — emergency contact</h3>'
    + '<p class="meta">The number shown on the SOS panel inside a live job. Leave blank if there is no number yet.</p>'
    + '<div class="row"><div><label>Emergency number</label><input type="tel" id="sos-phone" maxlength="40" value="' + esc(settings && settings.sosPhone ? settings.sosPhone : '') + '" placeholder="+1 758 …"></div>'
    + '<div><label>Label</label><input type="text" id="sos-label" maxlength="60" value="' + esc(settings && settings.sosLabel ? settings.sosLabel : 'Giggit emergency contact') + '"></div></div>'
    + '<p><button class="btn small leaf" type="button" onclick="saveSosSettings()">Save SOS contact</button></p>'
    + '<div id="sos-msg" class="msg"></div></div>'
    + '<div class="card"><h3>Earnings (simulated)</h3>'
    + (earnings
      ? '<p class="meta">Simulated money — no real money moves in this test build.</p>'
        + '<p>Total earned: <b>' + esc(moneyEC(earnings.totals.earnedEC)) + '</b> • Commission: ' + esc(moneyEC(earnings.totals.feesEC)) + ' • Gigs completed: ' + earnings.totals.gigsCompleted + '</p>'
        + (earnings.byMonth.length ? earnings.byMonth.map((m) => '<p><b>' + esc(m.month) + '</b> — earned ' + esc(moneyEC(m.earnedEC)) + ', fees ' + esc(moneyEC(m.feesEC)) + ', ' + m.gigsCompleted + ' gig' + (m.gigsCompleted === 1 ? '' : 's') + '</p>').join('') : '<p class="meta">No earnings yet.</p>')
        + (earnings.byGigger.length ? '<h3>By Gigger</h3>' + earnings.byGigger.map((g) => '<p><b>' + esc(g.giggerName) + '</b> — earned ' + esc(moneyEC(g.earnedEC)) + ', fees ' + esc(moneyEC(g.feesEC)) + ', ' + g.gigsCompleted + ' gig' + (g.gigsCompleted === 1 ? '' : 's') + '</p>').join('') : '')
      : '<p class="meta">Earnings need the operator token — save it above.</p>')
    + '</div>'
    + '<div class="card"><h3>Demand heat map</h3>'
    + (heat
      ? '<p class="meta">' + esc(heat.note) + '</p>'
        + (heat.parishes.length ? heat.parishes.map((p) => '<p><b>' + esc(p.parish) + '</b> — ' + p.count + ' gig' + (p.count === 1 ? '' : 's') + '</p><div class="heat-bar"><div class="heat-fill" style="width:' + Math.max(4, Math.round((p.count / heat.totalGigs) * 100)) + '%"></div></div>' + p.areas.map((a) => '<p class="meta">↳ ' + esc(a.area) + ' — ' + a.count + '</p>').join('')).join('') : '<p class="meta">No gigs posted yet.</p>')
      : '<p class="meta">Heat map needs the operator token — save it above.</p>')
    + '</div>';
}

/* ---- Admin approvals + dispute resolve stub (pro test script) ----
   Approve/reject flips an account's status. tryResolve is the stub:
   it calls the real endpoint and shows the refusal in plain words —
   resolve is Tee's call, not this build's. */
async function approveGigger(id) {
  try {
    await api('/api/giggit/admin/giggers/' + encodeURIComponent(id) + '/approve', { method: 'POST' });
    await loadGiggers();
    renderAdmin();
  } catch (err) {
    alert('Approve failed — ' + err.message);
  }
}

async function rejectGigger(id) {
  if (!confirm('Reject this Gigger account? They will not be able to accept gigs.')) return;
  try {
    await api('/api/giggit/admin/giggers/' + encodeURIComponent(id) + '/reject', { method: 'POST' });
    await loadGiggers();
    renderAdmin();
  } catch (err) {
    alert('Reject failed — ' + err.message);
  }
}

async function approveCustomer(phone) {
  try {
    await api('/api/giggit/admin/customers/' + encodeURIComponent(phone) + '/approve', { method: 'POST' });
    renderAdmin();
  } catch (err) {
    alert('Approve failed — ' + err.message);
  }
}

async function rejectCustomer(phone) {
  if (!confirm('Reject this customer account? They will not be able to post gigs.')) return;
  try {
    await api('/api/giggit/admin/customers/' + encodeURIComponent(phone) + '/reject', { method: 'POST' });
    renderAdmin();
  } catch (err) {
    alert('Reject failed — ' + err.message);
  }
}

async function tryResolve(id) {
  try {
    await api('/api/giggit/gigs/' + encodeURIComponent(id) + '/dispute/resolve', { method: 'POST' });
    alert('Resolve went through — unexpected. Tell the operator.');
  } catch (err) {
    alert(err.message || 'Resolve is not built yet.');
  }
}

async function setGiggerTierAdmin(id) {
  const tier = Number(($('tier-select-' + id) || {}).value || 0);
  if (![1, 2, 3].includes(tier)) return;
  try {
    await api('/api/giggit/admin/giggers/' + encodeURIComponent(id) + '/tier', { method: 'POST', body: JSON.stringify({ tier }) });
    await loadGiggers();
    renderGiggers();
    openGigger(id);
  } catch (err) {
    alert('Tier change failed — ' + err.message);
  }
}

async function saveSosSettings() {
  try {
    await api('/api/giggit/settings', {
      method: 'PUT',
      body: JSON.stringify({ sosPhone: ($('sos-phone') || {}).value || '', sosLabel: ($('sos-label') || {}).value || '' }),
    });
    meta = await api('/api/giggit/meta');
    renderAdmin();
  } catch (err) {
    showMsg('sos-msg', err.message, false);
  }
}

async function createPromo() {
  const body = {
    code: ($('promo-code') || {}).value || '',
    percentOff: Number(($('promo-percent') || {}).value || 0),
    maxUses: ($('promo-max') || {}).value || '',
    note: ($('promo-note') || {}).value || '',
  };
  try {
    await api('/api/giggit/promos', { method: 'POST', body: JSON.stringify(body) });
    renderAdmin();
  } catch (err) {
    showMsg('promo-msg', err.message, false);
  }
}

function adminFilterChanged() {
  adminFilter = {
    status: ($('admin-status') || {}).value || '',
    category: ($('admin-category') || {}).value || '',
    q: ($('admin-q') || {}).value || '',
  };
  const hadFocus = document.activeElement && document.activeElement.id === 'admin-q';
  renderAdmin();
  if (hadFocus) {
    const q = $('admin-q');
    q.focus();
    q.setSelectionRange(q.value.length, q.value.length);
  }
}

async function renderOverview() {
  const el = $('view-overview');
  el.innerHTML = '<div class="card"><p class="meta">Loading stats…</p></div>';
  try {
    const [stats, evts] = await Promise.all([
      api('/api/giggit/stats'),
      api('/api/giggit/events?limit=20'),
    ]);
    const s = stats;
    el.innerHTML = '<h3>Overview</h3><div class="stat-grid">'
      + '<div class="card stat"><div class="stat-num">' + s.demand.gigsPosted + '</div><div class="meta">Gigs posted (real)</div></div>'
      + '<div class="card stat"><div class="stat-num">' + s.supply.giggers + '</div><div class="meta">Giggers (real)</div></div>'
      + '<div class="card stat"><div class="stat-num">' + esc(moneyEC(s.money.escrowHeldEC)) + '</div><div class="meta">Escrow held</div></div>'
      + '<div class="card stat"><div class="stat-num">' + (s.matching.medianSecondsToFirstAccept != null ? s.matching.medianSecondsToFirstAccept + 's' : '—') + '</div><div class="meta">Median seconds to first accept</div></div>'
      + '<div class="card stat"><div class="stat-num">' + s.matching.zeroResponseCount + ' / ' + s.matching.gigsOldEnoughToJudge + '</div><div class="meta">Zero-response gigs</div></div>'
      + '<div class="card stat"><div class="stat-num">' + (s.trust.completionRate != null ? Math.round(s.trust.completionRate * 100) + '%' : '—') + '</div><div class="meta">Completion rate</div></div>'
      + '<div class="card stat"><div class="stat-num">' + s.trust.disputedCount + '</div><div class="meta">Disputed now</div></div>'
      + '<div class="card stat"><div class="stat-num">' + esc(moneyEC(s.money.totalCommissionEC)) + '</div><div class="meta">Commission so far</div></div>'
      + '</div><h3>Recent events</h3>'
      + ((evts.events || []).length ? '<div class="card">' + evts.events.map((e) => '<p><span class="meta">' + esc(new Date(e.at).toLocaleString()) + '</span> — <b>' + esc(e.group) + ' / ' + esc(e.type) + '</b>' + (e.gigId ? ' • ' + esc(e.gigId) : '') + '</p>').join('') + '</div>' : '<div class="card">No events yet.</div>');
  } catch (err) {
    el.innerHTML = '<div class="msg err" style="display:block">' + esc(err.message) + '</div>';
  }
}

async function openGig(id) {
  detailId = id;
  let g;
  try {
    const params = new URLSearchParams();
    if (role === 'admin') params.set('contacts', '1');
    if (clientPhone) params.set('customerPhone', clientPhone);
    if (whoAmI) params.set('giggerId', whoAmI);
    const qs = params.toString();
    g = (await api('/api/giggit/gigs/' + encodeURIComponent(id) + (qs ? '?' + qs : ''))).gig;
  } catch (err) {
    $('gig-detail').innerHTML = '<div class="msg err" style="display:block">' + esc(err.message) + '</div>';
    return;
  }
  const me = giggers.find((entry) => entry.id === whoAmI);
  const isMine = me && g.giggerId === me.id;
  let html = '<div class="card"><h3>' + esc(g.title) + ' ' + (g.sample ? '<span class="badge sample">SAMPLE</span>' : '') + '</h3>'
    + '<div class="meta">' + esc(g.category) + ' • ' + esc(g.parish) + (g.area ? ' — ' + esc(g.area) : '')
    + (g.when ? ' • ' + esc(g.when) : '')
    + (g.scheduledAt ? ' • Scheduled ' + esc(new Date(g.scheduledAt).toLocaleString()) : '') + '</div>'
    + '<div class="price">' + esc(moneyText(g)) + '</div>'
    + (g.promoCode ? '<p class="promo-line">Promo ' + esc(g.promoCode) + ': ' + esc(moneyEC(g.priceBeforePromoEC)) + ' − ' + esc(moneyEC(g.discountEC)) + ' = ' + esc(moneyEC(g.priceEC)) + '</p>' : '')
    + paymentMethodHtml(g)
    + '<p>' + esc(g.description) + '</p>'
    + '<p><span class="status ' + esc(g.status) + '">' + esc(statusLabel(g.status)) + '</span></p>';
  if (lastActionNote) {
    html += '<div class="hint">' + esc(lastActionNote) + '</div>';
    lastActionNote = '';
  }
  html += progressSteps(g);
  /* Pro test script: the Gigger's waiting state, in plain words —
     not just a status label. At completion_requested the job is done
     and the customer has to verify; at completed it is verified and
     the money is counting down the dispute window. */
  if (isMine && g.status === 'completion_requested') {
    html += '<div class="waiting-banner"><b>Waiting for the customer to verify.</b> You marked the job done — the customer enters the completion code to confirm it is satisfactory. The money stays in escrow until then.</div>';
  }
  if (isMine && g.status === 'completed') {
    html += '<div class="waiting-banner"><b>Verified satisfactory — funds release after the dispute window.</b> The customer confirmed the job. The money releases ' + esc(timeLeft(g.escrow && g.escrow.releaseAt)) + ' — check your wallet then.</div>';
  }
  /* Live job (engine-match reskin): the demo's Call / Message row.
     Message is the in-app chat (real). Call is a direct device call
     to the other side's number (real) — number masking is coming
     soon, said plainly underneath, never faked as working. */
  const liveParty = ['accepted', 'in_progress', 'completion_requested'].includes(g.status)
    && (isMine || (clientPhone && g.customerPhone === clientPhone) || role === 'admin');
  if (liveParty) {
    const links = [];
    if ((isMine || role === 'admin') && g.customerPhone) links.push({ label: 'Call the customer', phone: g.customerPhone });
    if (((clientPhone && g.customerPhone === clientPhone) || role === 'admin') && g.giggerPhone) links.push({ label: 'Call the Gigger', phone: g.giggerPhone });
    html += '<div class="card live-job"><h3>Live job</h3>'
      + '<div class="row"><button class="btn leaf" type="button" onclick="messageGig()">Message</button> '
      + links.map((l) => '<a class="btn" href="tel:' + esc(l.phone.replace(/[^+0-9]/g, '')) + '">' + esc(l.label) + '</a>').join(' ')
      + '</div><p class="meta">Calls are direct for now — number masking is coming soon (provider TBD, not Twilio).</p></div>';
  }
  const sosLive = ['accepted', 'in_progress', 'completion_requested'].includes(g.status)
    && (role === 'admin' || (me && g.giggerId === me.id) || (clientPhone && g.customerPhone === clientPhone));
  if (sosLive) {
    const isGigger = me && g.giggerId === me.id;
    const isCustomer = clientPhone && g.customerPhone === clientPhone;
    const links = [];
    if ((isGigger || role === 'admin') && g.customerPhone) {
      links.push({ label: 'Call the customer', phone: g.customerPhone });
    }
    if ((isCustomer || role === 'admin') && g.giggerPhone) {
      links.push({ label: 'Call the Gigger', phone: g.giggerPhone });
    }
    html += '<div class="sos-panel"><h3>SOS — need help now?</h3>'
      + links.map((l) => '<p><a class="btn danger" href="tel:' + esc(l.phone.replace(/[^+0-9]/g, '')) + '">' + esc(l.label) + ' — ' + esc(l.phone) + '</a></p>').join('')
      + '<p class="meta">Job: ' + esc(g.title) + ' • ' + esc(g.parish) + (g.area ? ' — ' + esc(g.area) : '') + '</p>'
      + ((meta && meta.sosPhone) ? '<p><a class="btn danger" href="tel:' + esc(String(meta.sosPhone).replace(/[^+0-9]/g, '')) + '">Call ' + esc(meta.sosLabel || 'Giggit emergency contact') + ' — ' + esc(meta.sosPhone) + '</a></p>' : '<p class="meta">No emergency number set yet — the admin sets it in the Admin view.</p>')
      + '</div>';
  }
  if (g.customerName) {
    html += '<p><b>Customer:</b> ' + esc(g.customerName)
      + (g.customerPhone ? ' • ' + esc(g.customerPhone) : '') + '</p>';
  }
  if (g.giggerName) {
    html += '<p><b>Gigger:</b> ' + esc(g.giggerName)
      + (g.giggerPhone ? ' • ' + esc(g.giggerPhone) : '') + '</p>';
  }
  if (g.escrow) {
    html += '<div class="escrow"><b>Escrow: ' + esc(moneyEC(g.escrow.amountEC)) + ' — ' + esc(g.escrow.status) + '</b>'
      + (g.escrow.status === 'held' && g.escrow.releaseAt ? '<br>' + esc(timeLeft(g.escrow.releaseAt)) + ' (' + esc(windowText()) + ' after completion).' : '')
      + (g.escrow.status === 'released'
        ? '<br>Paid out ' + esc(moneyEC(g.escrow.payoutEC)) + ' to the Gigger, commission ' + esc(moneyEC(g.escrow.commissionEC)) + ' (' + Math.round((g.escrow.commissionRate || 0) * 100) + '%).'
        : '')
      + '</div>';
  }
  /* Dispute detail (pro test script): the UNSAT, in the open — the
     client's reason, the photo if one was attached, and the frozen
     escrow amount. What happens next is the admin's call, not this
     page's: resolve is not wired. */
  if (g.status === 'disputed' && g.dispute) {
    html += '<div class="dispute-detail"><h3>Disputed — escrow frozen</h3>'
      + '<p><b>From:</b> ' + esc(g.dispute.by) + ' • ' + esc(new Date(g.dispute.at).toLocaleString()) + '</p>'
      + '<p><b>Reason:</b> ' + esc(g.dispute.reason) + '</p>'
      + (g.dispute.hasPhoto ? '<p><img class="thumb" src="/api/giggit/gigs/' + esc(g.id) + '/dispute-photo' + disputePhotoQs(g) + '" alt="Photo of the problem"></p>' : '<p class="meta">No photo attached.</p>')
      + (g.escrow ? '<p><b>Frozen escrow:</b> ' + esc(moneyEC(g.escrow.amountEC)) + '</p>' : '')
      + '<p class="meta">Resolve is not wired in this build — the admin decides release, refund, split or redo (Tee’s call). The money stays frozen until then.</p></div>';
  }
  /* Invoice (engine-match reskin): the demo's receipt screen — job
     total, promo, commission, payout. Simulated money, said so. */
  if (g.status === 'released' && g.escrow) {
    html += '<div class="card invoice"><h3>Invoice — paid via escrow (simulated)</h3>'
      + '<p>Job: <b>' + esc(g.title) + '</b></p>'
      + (g.priceBeforePromoEC != null ? '<p>Price before promo: ' + esc(moneyEC(g.priceBeforePromoEC)) + '<br>Promo ' + esc(g.promoCode) + ': −' + esc(moneyEC(g.discountEC)) + '</p>' : '')
      + '<p>Job total: <b>' + esc(moneyEC(g.escrow.amountEC)) + '</b></p>'
      + '<p>Giggit commission (' + Math.round((g.escrow.commissionRate || 0) * 100) + '%): ' + esc(moneyEC(g.escrow.commissionEC)) + '</p>'
      + '<p>Paid to the Gigger: <b>' + esc(moneyEC(g.escrow.payoutEC)) + '</b></p>'
      + '<p class="meta">Simulated money — no real money moves in this test build.</p></div>';
  }
  if (g.pricingMode === 'quote' && g.status === 'open') {
    html += '<h3>Quotes</h3>';
    if (g.quotes && g.quotes.length) {
      html += g.quotes.map((q) =>
        '<div class="quote-row"><span><b>' + esc(q.giggerName) + '</b> — ' + esc(moneyEC(q.amountEC))
        + (q.postedIn === 'USD' ? ' <span class="meta">(posted US$' + Number(q.postedAmount).toFixed(2) + ')</span>' : '') + '</span>'
        + (role !== 'gigger' ? '<button class="btn small leaf" type="button" onclick="acceptQuote(\'' + esc(g.id) + '\', \'' + esc(q.giggerId) + '\')">Accept this quote</button>' : '') + '</div>').join('');
    } else {
      html += '<p class="meta">No quotes yet — matching Giggers will send theirs here.</p>';
    }
  }
  if (g.pricingMode === 'quote' && g.status === 'open' && me && me.skills.includes(g.category)) {
    html += '<label for="quote-amount">Your quote</label>'
      + '<input type="number" id="quote-amount" min="1" max="10000" step="0.01" placeholder="150"> '
      + '<label><input type="checkbox" id="quote-usd"> In US$</label> '
      + '<button class="btn leaf" type="button" onclick="submitQuote(\'' + esc(g.id) + '\')">Send quote</button>';
  }
  if (g.completionCode && (g.status === 'accepted' || g.status === 'in_progress' || g.status === 'completion_requested')) {
    html += '<p>Completion code (customer gives this to the Gigger when the work is done):<br><span class="code">' + esc(g.completionCode) + '</span></p>';
  }
  if (g.hasPhoto) {
    html += '<img class="thumb" src="/api/giggit/gigs/' + esc(g.id) + '/photo" alt="Photo of the problem">';
  }
  if (role === 'gigger' && g.status === 'open' && me && me.skills.includes(g.category) && g.pricingMode !== 'quote') {
    html += '<button class="btn leaf" type="button" onclick="acceptGig(\'' + esc(g.id) + '\')">Accept this gig</button> ';
    const passedHere = (g.rejections || []).some((r) => r.giggerId === me.id);
    if (!passedHere) html += '<button class="btn ghost" type="button" onclick="rejectGig(\'' + esc(g.id) + '\')">Pass on this gig</button> ';
    else html += '<span class="hint">You passed on this gig — it stays open for other ' + GIG + 'gers.</span> ';
  }
  if (role === 'admin' && g.status === 'open') {
    html += '<button class="btn" type="button" onclick="showEditForm(\'' + esc(g.id) + '\')">Edit gig</button> ';
  }
  if (g.rejections && g.rejections.length) {
    html += '<p class="meta">Passed on this gig: ' + g.rejections.map((r) => esc(r.giggerName) + ' (' + esc(new Date(r.at).toLocaleDateString()) + ')').join(', ') + '</p>';
  }
  if (isMine && g.status === 'accepted' && !g.arrivedAt) {
    html += '<button class="btn" type="button" onclick="gigAction(\'' + esc(g.id) + '\', \'arrived\', {giggerId: whoAmI})">I’ve arrived at the job</button> ';
  }
  if (isMine && g.status === 'accepted') {
    html += '<button class="btn" type="button" onclick="gigAction(\'' + esc(g.id) + '\', \'start\', {giggerId: whoAmI})">Start the job</button> ';
  }
  if (isMine && (g.status === 'accepted' || g.status === 'in_progress')) {
    html += '<button class="btn leaf" type="button" onclick="gigAction(\'' + esc(g.id) + '\', \'request-complete\', {giggerId: whoAmI})">Job done — ask customer to confirm</button> ';
  }
  if (g.status === 'completion_requested') {
    html += '<label for="confirm-code">Customer: enter the completion code</label>'
      + '<input type="text" id="confirm-code" maxlength="6" inputmode="numeric" placeholder="6 digits"> '
      + '<button class="btn leaf" type="button" onclick="confirmComplete(\'' + esc(g.id) + '\')">Confirm — release to escrow window</button>';
  }
  if (g.status === 'completed' && clientPhone && g.customerPhone === clientPhone) {
    html += '<p>' + esc(timeLeft(g.escrow && g.escrow.releaseAt)) + '</p>'
      + '<div class="dispute-form"><h3>Not satisfied? Say so — this freezes the money.</h3>'
      + '<label for="dispute-reason">What went wrong?</label>'
      + '<textarea id="dispute-reason" maxlength="500" placeholder="e.g. The lawn was only half cut, and the gate is still broken."></textarea>'
      + '<label for="dispute-photo">Photo of the problem (optional)</label>'
      + '<input type="file" id="dispute-photo" accept="image/jpeg,image/png,image/webp" onchange="handleDisputePhotoInput(event)">'
      + '<div class="hint" id="dispute-photo-status"></div>'
      + '<button class="btn danger" type="button" onclick="submitDispute(\'' + esc(g.id) + '\')">Mark unsat — dispute this gig</button> '
      + '<span class="hint">Disputing freezes the escrow. The admin sees your reason + photo and decides what happens next — release, refund, split or redo.</span></div>';
  }
  if (['open', 'accepted', 'in_progress', 'completion_requested'].includes(g.status)) {
    html += '<button class="btn ghost" type="button" onclick="cancelGig(\'' + esc(g.id) + '\')">Cancel gig</button>';
  }
  if (g.status === 'released') {
    html += '<div id="rate-box"><p><b>Rate this gig</b> (both sides, 1–5 stars; under 3 stars needs a comment):</p>'
      + '<div class="stars" id="rate-stars">'
      + [1, 2, 3, 4, 5].map((n) => '<button type="button" onclick="pickStars(' + n + ')" data-n="' + n + '">★</button>').join('')
      + '</div>'
      + '<input type="text" id="rate-comment" maxlength="500" placeholder="What went well — or what did not"> '
      + '<button class="btn small" type="button" onclick="rateGig(\'' + esc(g.id) + '\')">Send rating</button></div>';
  }
  if (g.ratings && g.ratings.length) {
    html += '<h3>Ratings</h3>' + g.ratings.map((r) =>
      '<p>★'.repeat(r.stars) + '☆'.repeat(5 - r.stars) + ' — ' + esc(r.by) + (r.comment ? ': ' + esc(r.comment) : '') + '</p>').join('');
  }
  const chatStatuses = ['accepted', 'in_progress', 'completion_requested', 'completed', 'released', 'disputed'];
  const chatParty = chatStatuses.includes(g.status)
    && (role === 'admin' || (me && g.giggerId === me.id) || (clientPhone && g.customerPhone === clientPhone));
  if (chatParty) {
    html += '<div id="chat-box"><p class="meta">Loading chat…</p></div>';
  }
  html += '<div id="matches-box"><p class="meta">Finding the closest Giggers…</p></div>';
  html += '<div id="profile-box"></div>';
  html += '<div id="edit-box"></div>';
  html += '<p><button class="btn ghost small" type="button" onclick="closeDetail()">Back to gigs</button></p></div>';
  $('gig-detail').innerHTML = html;
  $('gig-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  renderMatches(id);
  renderChat(id, g);
}

/* ---- In-app chat (slice 2) ---- */
function chatIdentity(g) {
  if (role === 'admin') return { by: 'admin', giggerId: '', customerPhone: '' };
  const me = giggers.find((entry) => entry.id === whoAmI);
  if (me && g.giggerId === me.id) return { by: 'gigger', giggerId: me.id, customerPhone: '' };
  if (clientPhone && g.customerPhone === clientPhone) return { by: 'customer', giggerId: '', customerPhone: clientPhone };
  return null;
}

async function renderChat(id, g) {
  const box = $('chat-box');
  if (!box) return;
  const who = chatIdentity(g);
  if (!who) {
    box.innerHTML = '';
    return;
  }
  let messages = [];
  try {
    const params = new URLSearchParams({ by: who.by, giggerId: who.giggerId, customerPhone: who.customerPhone });
    messages = (await api('/api/giggit/gigs/' + encodeURIComponent(id) + '/messages?' + params.toString())).messages || [];
  } catch (err) {
    box.innerHTML = '<div class="msg err" style="display:block">' + esc(err.message) + '</div>';
    return;
  }
  const canSend = who.by !== 'admin';
  box.innerHTML = '<h3>Chat — inside this job</h3>'
    + (messages.length ? messages.map((m) =>
      '<div class="chat-msg ' + (m.by === who.by ? 'mine' : 'theirs') + '"><b>' + (m.by === 'customer' ? 'Customer' : 'Gigger') + '</b> <span class="meta">' + esc(new Date(m.at).toLocaleString()) + '</span><br>' + esc(m.text) + '</div>').join('')
      : '<p class="meta">No messages yet — say hello, confirm the details.</p>')
    + (canSend
      ? '<div class="row"><input type="text" id="chat-input" maxlength="1000" placeholder="Message the ' + (who.by === 'customer' ? 'Gigger' : 'customer') + '…">'
        + '<button class="btn small leaf" type="button" onclick="sendChat(\'' + esc(id) + '\')">Send</button></div>'
      : '<p class="meta">Admin is read-only here.</p>')
    + '<div id="chat-msg" class="msg"></div>';
  const input = $('chat-input');
  if (input) input.addEventListener('keydown', (event) => { if (event.key === 'Enter') sendChat(id); });
}

async function sendChat(id) {
  const input = $('chat-input');
  const text = (input && input.value || '').trim();
  if (!text) return;
  let g;
  try {
    g = (await api('/api/giggit/gigs/' + encodeURIComponent(id))).gig;
  } catch (err) {
    showMsg('chat-msg', err.message, false);
    return;
  }
  const who = chatIdentity(g);
  if (!who || who.by === 'admin') return;
  try {
    await api('/api/giggit/gigs/' + encodeURIComponent(id) + '/messages', {
      method: 'POST', body: JSON.stringify({ by: who.by, giggerId: who.giggerId, customerPhone: who.customerPhone, text }),
    });
    renderChat(id, g);
  } catch (err) {
    showMsg('chat-msg', err.message, false);
  }
}

async function renderMatches(id) {
  const box = $('matches-box');
  if (!box) return;
  try {
    const data = await api('/api/giggit/gigs/' + encodeURIComponent(id) + '/matches');
    if (!data.matches.length) {
      box.innerHTML = '<p class="meta">No matching Gigger in the pool yet for this one.</p>';
      return;
    }
    const me = giggers.find((entry) => entry.id === whoAmI);
    let html = '';
    const ringNames = ['closest 3', 'closest 6', 'every matching Gigger'];
    if (data.gig.status === 'open' && data.currentRing != null) {
      html += '<div class="ring-note"><b>Ring ' + data.currentRing + ' of 2</b> — the ' + ringNames[data.currentRing] + ' get this gig first. The ring widens every ' + data.ringWindowMinutes + ' minutes with no accept.</div>';
    }
    if (me && data.matches[0].gigger.id === me.id && data.gig.status === 'open') {
      html += '<div class="closest-banner"><b>You are the closest Gigger for this job.</b> It came to you first — accept it above.</div>';
    }
    html += '<h3>Providers near you</h3>' + data.matches.map((m, i) =>
      '<div class="provider-card' + (m.inCurrentRing === false ? ' out-of-ring' : '') + (m.rejected ? ' passed' : '') + '">'
      + '<div class="provider-top"><span class="avatar">' + esc((m.gigger.name || '?').trim().charAt(0).toUpperCase()) + '</span>'
      + '<span><b>' + esc(m.gigger.name) + '</b> <span class="ring">RING ' + m.ring + '</span><br>'
      + '<span class="meta">' + esc(m.gigger.skills.join(', ')) + '</span><br>'
      + (m.gigger.ratingAvg != null ? '<span class="stars-line">★ ' + m.gigger.ratingAvg + ' (' + m.gigger.ratingCount + ')</span> ' : '<span class="meta">No ratings yet</span> ')
      + '<span class="dist">' + (m.distanceKm != null ? m.distanceKm + ' km away' : m.basis === 'same-area' ? 'same area' : m.basis === 'same-parish' ? 'same parish' : 'no location yet') + '</span></span></div>'
      + '<div class="provider-actions"><button class="btn small" type="button" onclick="openGiggerInDetail(\'' + esc(m.gigger.id) + '\')">View profile</button>'
      + (m.rejected ? ' <span class="badge">PASSED</span>' : '')
      + (m.inCurrentRing === false ? ' <span class="meta">Ring ' + m.ring + ' — not yet their turn</span>' : '')
      + '</div></div>').join('');
    box.innerHTML = html;
  } catch (err) {
    box.innerHTML = '';
  }
}

function closeDetail() {
  detailId = null;
  $('gig-detail').innerHTML = '';
  renderCurrentTab();
}

/* ---- Provider profile inside the gig (engine-match reskin): the
   customer taps a provider card and the profile opens right here,
   like the demo's profile screen — bio, ratings, certs, photos
   count. Booking stays the engine's way: the closest Giggers accept
   from the gig; there is no fake "book this one" button. */
async function openGiggerInDetail(id) {
  const box = $('profile-box');
  if (!box) return;
  box.innerHTML = '<p class="meta">Loading profile…</p>';
  let data;
  try {
    data = await api('/api/giggit/giggers/' + encodeURIComponent(id));
  } catch (err) {
    box.innerHTML = '<div class="msg err" style="display:block">' + esc(err.message) + '</div>';
    return;
  }
  const g = data.gigger;
  const ratings = data.ratings || [];
  box.innerHTML = '<div class="card provider-profile"><h3>' + esc(g.name) + ' '
    + (g.sample ? '<span class="badge sample">SAMPLE</span>' : '')
    + ' <span class="badge tier">LEVEL ' + g.tier + '</span>' + (g.pro ? ' <span class="badge tier">PRO</span>' : '') + '</h3>'
    + '<div class="meta">' + esc(g.parish) + (g.area ? ' — ' + esc(g.area) : '')
    + (g.ratingAvg != null ? ' • ★ ' + g.ratingAvg + ' (' + g.ratingCount + ' ratings)' : ' • No ratings yet')
    + ' • ' + g.gigsCompleted + ' gigs done</div>'
    + (g.bio ? '<p>' + esc(g.bio) + '</p>' : '<p class="meta">No bio yet.</p>')
    + g.skills.map((s) => '<span class="tag">' + esc(s) + '</span>').join('')
    + ((g.certifications || []).length ? '<br>' + g.certifications.map((c) => '<span class="tag cert">★ ' + esc(c.name) + (c.issuer ? ' — ' + esc(c.issuer) : '') + '</span>').join('') : '')
    + (g.galleryCount ? '<p class="meta">' + g.galleryCount + ' work photo' + (g.galleryCount === 1 ? '' : 's') + ' on the full profile.</p>' : '')
    + (ratings.length ? '<h3>Customer ratings</h3>' + ratings.slice(0, 3).map((r) =>
      '<p>' + '★'.repeat(r.stars) + '☆'.repeat(5 - r.stars) + ' — ' + esc(r.gigTitle) + (r.comment ? ': ' + esc(r.comment) : '') + '</p>').join('') : '')
    + '<p class="meta">They accept from the gig — the closest Giggers see it first.</p>'
    + '<p><button class="btn ghost small" type="button" onclick="closeProfileBox()">Close profile</button></p></div>';
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closeProfileBox() {
  const box = $('profile-box');
  if (box) box.innerHTML = '';
}

/* Live-job Message button: jumps to the in-app chat for this gig. */
function messageGig() {
  const box = $('chat-box');
  if (box) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const input = $('chat-input');
  if (input) input.focus();
}

/* ---- Fake payment card (demo test flow, Nov 28) ----
   TEST card form on the booking review. Any numbers work; the form
   pretends to process, then the back end saves only the last 4. */
function paymentMethodHtml(g) {
  if (g.paymentMethod) {
    return '<div class="card pay-saved"><h3>Payment <span class="pay-test-badge">TEST — FAKE MONEY</span></h3>'
      + '<p><b>TEST •••• ' + esc(g.paymentMethod.last4) + '</b> — expires ' + esc(String(g.paymentMethod.expMonth)) + '/' + esc(String(g.paymentMethod.expYear)) + (g.paymentMethod.cardholderName ? ' — ' + esc(g.paymentMethod.cardholderName) : '') + '</p>'
      + '<p class="meta">Fake money only — no real money moves, and no real payment provider is involved.</p></div>';
  }
  if (g.status !== 'open') return '';
  const isCustomer = clientPhone && g.customerPhone === clientPhone;
  if (!isCustomer) {
    return '<div class="card pay-saved"><h3>Payment <span class="pay-test-badge">TEST — FAKE MONEY</span></h3><p class="meta">No TEST card saved yet — the customer adds one at booking.</p></div>';
  }
  return '<div class="card pay-card-form"><h3>Payment <span class="pay-test-badge">TEST — FAKE MONEY</span></h3>'
    + '<p class="meta">TEST card — any numbers work (try 1234 5678 1234 5678). Fake money only: nothing is charged, and no real payment provider is involved. Only the last 4 digits are saved.</p>'
    + '<div id="pay-msg" class="msg"></div>'
    + '<label for="pay-card">Card number</label><input type="text" id="pay-card" inputmode="numeric" autocomplete="off" maxlength="23" placeholder="1234 5678 1234 5678">'
    + '<div class="row"><div><label for="pay-exp">Expiry (MM/YY)</label><input type="text" id="pay-exp" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="12/28"></div>'
    + '<div><label for="pay-cvv">CVV</label><input type="text" id="pay-cvv" inputmode="numeric" autocomplete="off" maxlength="4" placeholder="123"></div></div>'
    + '<label for="pay-name">Name on card (optional)</label><input type="text" id="pay-name" maxlength="100" placeholder="Test Customer">'
    + '<p><button class="btn leaf" type="button" id="pay-save-btn" onclick="saveTestPayment(\'' + esc(g.id) + '\')">Save TEST card</button></p></div>';
}

async function saveTestPayment(id) {
  const btn = $('pay-save-btn');
  const card = ($('pay-card') || {}).value || '';
  const expParts = (($('pay-exp') || {}).value || '').split('/');
  const expMonth = Number((expParts[0] || '').trim());
  const expYear = Number((expParts[1] || '').trim());
  const cvv = ($('pay-cvv') || {}).value || '';
  const name = ($('pay-name') || {}).value || '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>Processing TEST payment…';
  }
  /* The pretend processing loop: a beat of "working", then the save. */
  await new Promise((resolve) => setTimeout(resolve, 1500));
  try {
    await api('/api/giggit/gigs/' + encodeURIComponent(id) + '/payment-method', {
      method: 'POST', body: JSON.stringify({ customerPhone: clientPhone, cardNumber: card, expMonth, expYear, cvv, name }),
    });
    await refreshData();
    openGig(id);
  } catch (err) {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Save TEST card';
    }
    showMsg('pay-msg', err.message, false);
  }
}

/* ---- Job progress steps (slice 4): Posted → Accepted → Arrived →
   Started → Marked done → Verified → Released, like the GoferHandy
   video's customer side. Arrival is optional — a Gigger can start
   without tapping it — so it shows done only when it happened. */
function progressSteps(g) {
  const steps = [
    { label: 'Posted', at: g.createdAt, required: true },
    { label: 'Accepted — escrow held', at: g.acceptedAt, required: true },
    { label: 'Gigger arrived', at: g.arrivedAt, required: false },
    { label: 'Job started', at: g.startedAt, required: true },
    { label: 'Marked done', at: g.doneRequestedAt, required: true },
    { label: 'Verified', at: g.completedAt, required: true },
    { label: 'Released — paid', at: g.escrow && g.escrow.releasedAt, required: true },
  ];
  const live = !['cancelled', 'disputed'].includes(g.status);
  let currentFound = false;
  const rows = steps.map((step) => {
    let state = 'pending';
    if (step.at) state = 'done';
    else if (live && step.required && !currentFound) {
      state = 'current';
      currentFound = true;
    }
    const mark = state === 'done' ? '✓' : state === 'current' ? '●' : '○';
    return '<div class="step ' + state + '"><span class="step-mark">' + mark + '</span> <b>' + esc(step.label) + '</b>'
      + (step.at ? ' <span class="meta">' + esc(new Date(step.at).toLocaleString()) + '</span>' : '')
      + (state === 'current' ? ' <span class="meta">— next</span>' : '') + '</div>';
  }).join('');
  const tail = g.status === 'cancelled'
    ? '<div class="step cancelled-step"><span class="step-mark">✕</span> <b>Cancelled</b>' + (g.cancelReason ? ' — ' + esc(g.cancelReason) : '') + '</div>'
    : g.status === 'disputed'
      ? '<div class="step disputed-step"><span class="step-mark">!</span> <b>Disputed — escrow frozen</b></div>'
      : '';
  return '<div class="steps"><h3>Job progress</h3>' + rows + tail + '</div>';
}

let pickedStars = 0;
let lastActionNote = '';
function pickStars(n) {
  pickedStars = n;
  document.querySelectorAll('#rate-stars button').forEach((btn) => {
    btn.classList.toggle('lit', Number(btn.dataset.n) <= n);
  });
}

async function gigAction(id, action, body) {
  try {
    const data = await api('/api/giggit/gigs/' + encodeURIComponent(id) + '/' + action, {
      method: 'POST', body: JSON.stringify(body || {}),
    });
    if (data.escrowNotified) {
      lastActionNote = data.escrowNotified.notified
        ? 'Gigger notified — escrow is held, they can start.'
        : 'Escrow held. ' + (data.escrowNotified.reason || '');
    } else if (data.verifyNotified) {
      lastActionNote = data.verifyNotified.notified
        ? 'Customer notified — the job is marked done, they can verify.'
        : 'Marked done. ' + (data.verifyNotified.reason || '');
    } else {
      lastActionNote = '';
    }
    await refreshData();
    openGig(id);
    renderCurrentTab();
  } catch (err) {
    showMsg('post-msg', err.message, false);
    alert(err.message);
  }
}

async function acceptGig(id) {
  if (!whoAmI) {
    alert('Pick who you are first — choose a Gigger in “Testing as” at the top.');
    return;
  }
  await gigAction(id, 'accept', { giggerId: whoAmI });
}

async function rejectGig(id) {
  if (!whoAmI) {
    alert('Pick who you are first — choose a Gigger in “Testing as” at the top.');
    return;
  }
  await gigAction(id, 'reject', { giggerId: whoAmI });
}

let editingGig = null;

async function showEditForm(id) {
  let g;
  try {
    g = (await api('/api/giggit/gigs/' + encodeURIComponent(id) + '?contacts=1')).gig;
  } catch (err) {
    alert(err.message);
    return;
  }
  editingGig = g;
  const cats = (meta && meta.categories) || [];
  $('edit-box').innerHTML = '<div class="card edit-box"><h3>Edit gig (open gigs only)</h3>'
    + '<label>Title</label><input type="text" id="edit-title" maxlength="120" value="' + esc(g.title) + '">'
    + '<label>Description</label><textarea id="edit-desc" maxlength="2000">' + esc(g.description) + '</textarea>'
    + '<label>Category</label><select id="edit-category">' + cats.map((c) => '<option' + (c === g.category ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select>'
    + '<div class="row"><div><label>Area</label><input type="text" id="edit-area" maxlength="80" value="' + esc(g.area || '') + '"></div>'
    + '<div><label>When</label><input type="text" id="edit-when" maxlength="120" value="' + esc(g.when || '') + '"></div></div>'
    + (g.pricingMode === 'budget' ? '<label>Budget (EC$)</label><input type="number" id="edit-price" min="1" max="10000" step="0.01" value="' + Number(g.priceEC).toFixed(2) + '">' : '<p class="meta">Quote gig — the price comes from the accepted quote, so it cannot be edited here.</p>')
    + '<p><button class="btn leaf" type="button" onclick="saveEdit(\'' + esc(g.id) + '\')">Save changes</button> '
    + '<button class="btn ghost" type="button" onclick="closeEditForm()">Cancel</button></p>'
    + '<div id="edit-msg" class="msg"></div></div>';
  $('edit-box').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closeEditForm() {
  editingGig = null;
  const box = $('edit-box');
  if (box) box.innerHTML = '';
}

async function saveEdit(id) {
  const body = {
    title: $('edit-title').value,
    description: $('edit-desc').value,
    category: $('edit-category').value,
    area: $('edit-area').value,
    when: $('edit-when').value,
  };
  const priceEl = $('edit-price');
  if (priceEl) body.priceEC = Number(priceEl.value);
  try {
    await api('/api/giggit/gigs/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(body) });
    await refreshData();
    openGig(id);
    renderCurrentTab();
  } catch (err) {
    showMsg('edit-msg', err.message, false);
  }
}

async function submitQuote(id) {
  if (!whoAmI) {
    alert('Pick who you are first — choose a Gigger in “Testing as” at the top.');
    return;
  }
  const amount = Number(($('quote-amount') || {}).value || 0);
  const currency = ($('quote-usd') || {}).checked ? 'USD' : 'XCD';
  await gigAction(id, 'quotes', { giggerId: whoAmI, amount, currency });
}

async function acceptQuote(id, giggerId) {
  await gigAction(id, 'accept-quote', { giggerId, customerPhone: clientPhone || '' });
}

async function confirmComplete(id) {
  const code = ($('confirm-code') || {}).value || '';
  await gigAction(id, 'confirm-complete', { code });
}

/* ---- UNSAT / dispute with a photo (pro test script) ----
   Same photo rule as gig photos: JPEG/PNG/WebP, under 2 MB. The
   reason is required; the photo is optional. Disputing freezes the
   escrow — resolve stays a stub (Tee's call). */
let pendingDisputePhoto = null;

function handleDisputePhotoInput(event) {
  const file = event.target.files && event.target.files[0];
  const status = $('dispute-photo-status');
  pendingDisputePhoto = null;
  if (!file) {
    if (status) status.textContent = '';
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    if (status) status.textContent = 'That photo is over 2 MB — pick a smaller one.';
    event.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    pendingDisputePhoto = { name: file.name, type: file.type, dataUrl: reader.result };
    if (status) status.textContent = 'Photo attached (' + Math.round(file.size / 1024) + ' KB).';
  };
  reader.readAsDataURL(file);
}

async function submitDispute(id) {
  const reason = (($('dispute-reason') || {}).value || '').trim();
  if (!reason) {
    alert('Say what went wrong first — the admin needs the reason.');
    return;
  }
  const by = whoAmI ? 'gigger' : 'customer';
  await gigAction(id, 'dispute', { by, reason, photo: pendingDisputePhoto, giggerId: whoAmI || '', customerPhone: clientPhone || '' });
  pendingDisputePhoto = null;
}

/* Query string for the dispute-photo <img>: the endpoint only serves
   the photo to a party of the gig (or the admin, by header — an <img>
   cannot send a header, so the admin view passes the gig's customer
   phone instead). */
function disputePhotoQs(g) {
  const params = new URLSearchParams();
  if (role === 'admin') {
    if (g.customerPhone) params.set('customerPhone', g.customerPhone);
  } else {
    if (clientPhone) params.set('customerPhone', clientPhone);
    if (whoAmI) params.set('giggerId', whoAmI);
  }
  const qs = params.toString();
  return qs ? '?' + qs : '';
}

async function cancelGig(id) {
  if (!confirm('Cancel this gig? Escrow held on it goes back.')) return;
  const by = whoAmI ? 'gigger' : 'customer';
  await gigAction(id, 'cancel', { by, reason: 'Cancelled in the app', giggerId: whoAmI || '', customerPhone: clientPhone || '' });
}

async function rateGig(id) {
  if (!pickedStars) {
    alert('Pick 1 to 5 stars first.');
    return;
  }
  const by = whoAmI ? 'gigger' : 'customer';
  const comment = ($('rate-comment') || {}).value || '';
  await gigAction(id, 'rate', { by, stars: pickedStars, comment, giggerId: whoAmI || '', customerPhone: clientPhone || '' });
  pickedStars = 0;
}

async function postGig(event) {
  event.preventDefault();
  const body = {
    category: $('gig-category').value,
    title: $('gig-title').value,
    description: $('gig-desc').value,
    parish: 'Castries',
    area: $('gig-area').value,
    pricingMode: (document.querySelector('input[name="pricing"]:checked') || {}).value || 'budget',
    priceEC: Number($('gig-price').value),
    currency: $('gig-usd').checked ? 'USD' : 'XCD',
    promoCode: $('gig-promo').value,
    scheduledAt: ((document.querySelector('input[name="when-mode"]:checked') || {}).value === 'later') ? $('gig-scheduled').value : '',
    when: $('gig-when').value,
    customerName: $('gig-name').value,
    customerPhone: $('gig-phone').value,
    photo: pendingPhoto,
    lat: $('gig-lat').value ? Number($('gig-lat').value) : null,
    lng: $('gig-lng').value ? Number($('gig-lng').value) : null,
  };
  try {
    const data = await api('/api/giggit/gigs', { method: 'POST', body: JSON.stringify(body) });
    let note = data.gig.pricingMode === 'quote'
      ? 'Gig posted — Giggers will send quotes, you pick one on the gig page.'
      : 'Gig posted — Giggers in Castries can see it now.';
    if (data.closest) {
      note += ' Closest: ' + data.closest.gigger.name
        + (data.closest.distanceKm != null ? ' (' + data.closest.distanceKm + ' km away)' : '')
        + (data.notified && data.notified.notified ? ' — they were notified.' : ' — they have no push on yet, so it is listed for them.');
    }
    showMsg('post-msg', note, true);
    clientName = body.customerName;
    clientPhone = body.customerPhone;
    localStorage.setItem('giggit-client-name', clientName);
    localStorage.setItem('giggit-client-phone', clientPhone);
    pendingPhoto = null;
    $('photo-preview').classList.add('hidden');
    $('gig-photo').value = '';
    $('gig-lat').value = '';
    $('gig-lng').value = '';
    $('gig-loc-status').textContent = 'No location yet — matching falls back to area.';
    $('post-form').reset();
    await refreshData();
    detailId = data.gig.id;
    showTab('gigs');
    openGig(data.gig.id);
  } catch (err) {
    showMsg('post-msg', err.message, false);
  }
}

/* ---- Normal signup (Fix Round 1) ----
   One normal account page is the front door for both roles. The
   password is the shared test password 1234 — the page says so in
   plain words, and the field stays so the signup looks and flows
   like a real one. Inline validation: each field is checked on blur
   and re-checked as you fix it; the error sits next to the field
   that failed. */

function signupFieldError(id, msg) {
  const err = $(id + '-err');
  const input = $(id);
  if (err) err.textContent = msg || '';
  if (input) {
    input.classList.toggle('invalid', !!msg);
    input.classList.toggle('valid', !msg && input.value.trim() !== '');
  }
  return !msg;
}

function validateSignupField(id) {
  const el = $(id);
  const v = el ? el.value : '';
  const t = v.trim();
  switch (id) {
    case 'su-firstname': return signupFieldError(id, t.length < 2 ? 'First name needs at least 2 characters.' : '');
    case 'su-lastname': return signupFieldError(id, t.length < 2 ? 'Last name needs at least 2 characters.' : '');
    case 'su-email': return signupFieldError(id, /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? '' : 'That email does not look right — name@example.com.');
    case 'su-phone': return signupFieldError(id, t.length < 7 ? 'Give a phone number so we can reach you.' : '');
    case 'su-password': return signupFieldError(id, v !== '1234' ? 'For the test, the password is 1234 — type 1234.' : '');
    case 'su-confirm': return signupFieldError(id, v === '' || v !== ($('su-password') || {}).value ? 'Passwords must match — type 1234 in both boxes.' : '');
    case 'su-dob': {
      if (!t) return signupFieldError(id, '');
      const at = new Date(t);
      return signupFieldError(id, Number.isNaN(at.getTime()) || at.getTime() > Date.now() ? 'That date does not look right — pick a date in the past, or leave it blank.' : '');
    }
    default: return true;
  }
}

/* Re-check only once the field has already shown an error — no
   nagging while you are still typing the first time. */
function revalidateSignupField(id) {
  const input = $(id);
  if (input && input.classList.contains('invalid')) validateSignupField(id);
  else if (input) input.classList.remove('valid');
}

function showSignup(role) {
  signupRole = role === 'client' ? 'client' : 'gigger';
  localStorage.setItem('giggit-signup-role', signupRole);
  ALL_VIEWS.forEach((name) => { const view = $('view-' + name); if (view) view.classList.add('hidden'); });
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.remove('active'));
  $('view-signup').classList.remove('hidden');
  $('signup-step-1').classList.remove('hidden');
  $('signup-success').classList.add('hidden');
  $('pill-1').classList.add('active');
  $('pill-1').classList.remove('done');
  $('pill-2').classList.remove('active', 'done');
  $('pill-2-label').textContent = signupRole === 'gigger' ? 'Gigger profile' : 'Post a gig';
  $('signup-role-name').textContent = signupRole === 'gigger' ? 'Gigger' : 'Customer';
  $('signup-role-line').textContent = signupRole === 'gigger'
    ? 'A normal account — first name, last name, email, phone, and a password. After this, Step 2 asks for your Gigger profile: ID, documents, skills.'
    : 'A normal account — first name, last name, email, phone, and a password. After this you are straight in — post your first gig once the admin approves you.';
  /* Returning device: prefill from the account already on it. */
  if (signupAccountPhone) {
    const parts = (signupAccountName || '').split(' ');
    if (parts[0]) $('su-firstname').value = parts[0];
    if (parts.length > 1) $('su-lastname').value = parts.slice(1).join(' ');
    if (signupAccountEmail) $('su-email').value = signupAccountEmail;
    $('su-phone').value = signupAccountPhone;
    $('signup-submit').textContent = 'Continue with this account';
  } else {
    $('signup-submit').textContent = 'Create my account';
  }
  currentTab = 'signup';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function switchSignupRole() {
  showSignup(signupRole === 'gigger' ? 'client' : 'gigger');
}

async function submitSignup(event) {
  event.preventDefault();
  const fields = ['su-firstname', 'su-lastname', 'su-email', 'su-phone', 'su-password', 'su-confirm', 'su-dob'];
  const ok = fields.map(validateSignupField).every(Boolean);
  if (!ok) {
    const firstBad = fields.find((id) => $(id) && $(id).classList.contains('invalid'));
    if (firstBad) $(firstBad).focus();
    showMsg('signup-msg', 'Check the fields above — the ones in red need fixing.', false);
    return;
  }
  const body = {
    firstName: $('su-firstname').value.trim(),
    lastName: $('su-lastname').value.trim(),
    email: $('su-email').value.trim(),
    phone: $('su-phone').value.trim(),
    password: $('su-password').value,
    confirmPassword: $('su-confirm').value,
    dob: $('su-dob').value,
    address: $('su-address').value.trim(),
  };
  try {
    const data = await api('/api/giggit/accounts', { method: 'POST', body: JSON.stringify(body) });
    signupAccountPhone = data.account.phone;
    signupAccountName = data.account.name;
    signupAccountEmail = data.account.email;
    localStorage.setItem('giggit-account-phone', signupAccountPhone);
    localStorage.setItem('giggit-account-name', signupAccountName);
    localStorage.setItem('giggit-account-email', signupAccountEmail);
    if (signupRole === 'client') {
      /* The customer record is the account's role record — it starts
         PENDING, like every new signup. */
      clientName = data.account.name;
      clientPhone = data.account.phone;
      localStorage.setItem('giggit-client-name', clientName);
      localStorage.setItem('giggit-client-phone', clientPhone);
      await signupCustomer();
      fillClientIdentity();
    }
    renderSignupSuccess(data.account);
  } catch (err) {
    showMsg('signup-msg', err.message, false);
  }
}

function renderSignupSuccess(account) {
  $('signup-step-1').classList.add('hidden');
  $('signup-success').classList.remove('hidden');
  $('pill-1').classList.add('done');
  $('pill-1').classList.remove('active');
  $('pill-2').classList.add('active');
  $('signup-success-title').textContent = 'Welcome, ' + account.firstName + ' — your account is created';
  if (signupRole === 'gigger') {
    $('signup-success-text').textContent = 'Your account is PENDING approval: the admin checks your documents, then approves you. Next: complete your Gigger profile (Step 2) — your ID, your documents, your skills.';
    $('signup-next').textContent = 'Continue — complete your Gigger profile';
  } else {
    $('signup-success-text').textContent = 'Your account is PENDING approval: the admin approves it, then you can post. You are in — post your first gig when you are approved.';
    $('signup-next').textContent = 'Continue — post your first gig';
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function signupNext() {
  if (signupRole === 'gigger') {
    showTab('giggers');
  } else {
    setRole('client');
    showTab('post');
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function registerGigger(event) {
  event.preventDefault();
  /* Step 2 needs the account from Step 1 — the name and phone ride
     on it, never re-typed here. */
  if (!signupAccountPhone) {
    showMsg('reg-msg', 'Create your account first (Step 1) — it takes a minute, then come back here to finish your Gigger profile.', false);
    setTimeout(() => showSignup('gigger'), 1200);
    return;
  }
  const skills = Array.from(document.querySelectorAll('#reg-skills input:checked')).map((el) => el.value);
  const body = {
    accountPhone: signupAccountPhone,
    parish: 'Castries',
    area: $('reg-area').value,
    idType: $('reg-idtype').value,
    idNumber: $('reg-idnum').value,
    proofOfAddress: $('reg-proof').value,
    taxReg: $('reg-taxreg').value,
    reference: $('reg-reference').value,
    backgroundCheck: $('reg-bgcheck').value,
    skills,
    certifications: $('reg-certs').value.split(',').map((s) => s.trim()).filter(Boolean),
    bio: $('reg-bio').value,
    gallery: pendingGallery,
    lat: $('reg-lat').value ? Number($('reg-lat').value) : null,
    lng: $('reg-lng').value ? Number($('reg-lng').value) : null,
  };
  try {
    const data = await api('/api/giggit/giggers', { method: 'POST', body: JSON.stringify(body) });
    /* Demo test flow: signing up puts you straight in — no picker
       needed. You are now Testing as the Gigger you just made, and
       Find work shows the gigs you can accept. */
    setWhoAmI(data.gigger.id);
    /* Pro test script: a new account is PENDING — say so plainly, with
       the next step (admin approval) in the same line. */
    showMsg('reg-msg', 'Welcome in, ' + data.gigger.name + ' — you are Level 1 and signed in as yourself. Your account is PENDING approval: the admin checks your ID and documents, then approves you — then you can accept gigs on Find work.', true);
    $('reg-form').reset();
    pendingGallery = [];
    $('gallery-previews').innerHTML = '';
    $('gallery-status').textContent = '';
    await refreshData();
    updateWhoAmI();
    renderGiggers();
    /* Give the welcome a beat to read, then land on Find work — the
       gigs this Gigger can accept. */
    setTimeout(() => showTab('gigs'), 1600);
  } catch (err) {
    showMsg('reg-msg', err.message, false);
  }
}

/* ---- Demo test flow (Nov 28): the testing link on the landing page.
   One tap puts you in the right view — the normal signup first, then
   the role step. Both views are reachable from the landing page, no
   picker needed. */
function startDemoTest(asRole) {
  setRole(asRole);
  if (asRole === 'client') showSignup('client');
  else if (asRole === 'admin') showTab('admin');
  else showSignup('gigger');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function renderWallet() {
  const el = $('view-wallet');
  if (!whoAmI) {
    el.innerHTML = '<div class="card"><h3>My wallet</h3><p>Pick who you are in “Testing as” at the top to see your Giggit Wallet.</p></div>';
    return;
  }
  try {
    const w = await api('/api/giggit/wallet/' + encodeURIComponent(whoAmI));
    /* Earnings by month (engine-match): the operator-only breakdown
       for this Gigger, plus a jump to the full report in Admin view. */
    let earnHtml = '';
    try {
      const e = await api('/api/giggit/earnings/' + encodeURIComponent(whoAmI));
      earnHtml = '<h3>Earnings by month</h3><p class="meta">Simulated money — no real money moves in this test build.</p>'
        + (e.byMonth.length ? e.byMonth.map((m) => '<p><b>' + esc(m.month) + '</b> — earned ' + esc(moneyEC(m.earnedEC)) + ', fees ' + esc(moneyEC(m.feesEC)) + ', ' + m.gigsCompleted + ' gig' + (m.gigsCompleted === 1 ? '' : 's') + '</p>').join('') : '<p class="meta">No earnings yet.</p>')
        + '<p><a href="#" onclick="setRole(\'admin\'); return false;">Full earnings report — Admin view</a></p>';
    } catch (err) {
      earnHtml = '<p class="meta">Earnings breakdown needs the operator token — ask the operator, or save it in the Admin view.</p>';
    }
    el.innerHTML = '<div class="card"><h3>' + esc(w.gigger.name) + ' — Giggit Wallet</h3>'
      + '<div class="meta">Simulated ledger — no real money moves in this test build.</div>'
      + '<div class="price">' + esc(moneyEC(w.availableEC)) + ' <small>available</small></div>'
      + '<p>Held in escrow: <b>' + esc(moneyEC(w.heldEC)) + '</b> • Commission paid so far: ' + esc(moneyEC(w.feesEC)) + '</p>'
      + (w.entries.length ? '<h3>Ledger</h3>' + w.entries.map((e) =>
        '<p>' + esc(new Date(e.at).toLocaleString()) + ' — ' + esc(e.type) + ' ' + esc(moneyEC(e.amountEC)) + ' <span class="meta">' + esc(e.note || '') + '</span></p>').join('')
        : '<p>No wallet activity yet.</p>')
      + earnHtml
      + '</div>';
  } catch (err) {
    el.innerHTML = '<div class="msg err" style="display:block">' + esc(err.message) + '</div>';
  }
}

/* ---- Service worker: update fix + offline ---- */

let swRegistration = null;
let waitingSW = null;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { scope: './' }).then((reg) => {
      swRegistration = reg;
      /* Check for updates on load and every 30 minutes — this is the
         fix for the "app never updates" lag: the new worker is found
         fast, and the banner below lets the user apply it now. */
      reg.update();
      setInterval(() => reg.update(), 30 * 60 * 1000);
      if (reg.waiting) {
        waitingSW = reg.waiting;
        $('update-banner').classList.add('show');
      }
      reg.addEventListener('updatefound', () => {
        const next = reg.installing;
        if (!next) return;
        next.addEventListener('statechange', () => {
          if (next.state === 'installed' && navigator.serviceWorker.controller) {
            waitingSW = next;
            $('update-banner').classList.add('show');
          }
        });
      });
    }).catch(() => { /* PWA offline/update features unavailable — app still works online. */ });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      window.location.reload();
    });
  });
  $('update-btn').addEventListener('click', () => {
    if (waitingSW) waitingSW.postMessage({ type: 'SKIP_WAITING' });
  });
}

window.addEventListener('online', () => $('offline-banner').classList.remove('show'));
window.addEventListener('offline', () => $('offline-banner').classList.add('show'));
if (!navigator.onLine) $('offline-banner').classList.add('show');

/* ---- Web push ---- */

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function enablePush() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      throw new Error('Push is not supported in this browser.');
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Notifications were not allowed — turn them on in the browser settings and try again.');
    const reg = await navigator.serviceWorker.ready;
    const { publicKey } = await api('/api/giggit/push/vapid-public-key');
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
    await api('/api/giggit/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: sub, giggerId: whoAmI || null, customerPhone: clientPhone || null }) });
    showMsg('push-msg', 'Notifications on — Giggers get pinged about new gigs and escrow, customers get pinged when their gig is marked done. (iPhone: add Giggit to your Home Screen first.)', true);
  } catch (err) {
    showMsg('push-msg', err.message, false);
  }
}

async function testPush() {
  try {
    await api('/api/giggit/push/test', { method: 'POST', body: JSON.stringify({}) });
    showMsg('push-msg', 'Test notification sent — it should arrive in a few seconds.', true);
  } catch (err) {
    showMsg('push-msg', err.message, false);
  }
}

document.addEventListener('DOMContentLoaded', loadAll);
