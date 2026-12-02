import { parseScreens, STAR_SIGNS, LISTEN_TIMES, MONTHS } from './parse.js';
import { readImages, warmUp } from './ocr.js';

const STORAGE_KEY = 'audio-twin-session';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = (tag, { dataset, ...props } = {}, children = []) => {
  const node = Object.assign(document.createElement(tag), props);
  if (dataset) Object.assign(node.dataset, dataset);
  for (const c of [].concat(children)) if (c !== null && c !== undefined && c !== false) node.append(c);
  return node;
};

// ---------- session (profile id + secret edit token) ----------
const store = {
  get() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { return null; }
  },
  set(v) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(v)); } catch { /* private mode */ }
    memory = v;
  },
  clear() {
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    memory = null;
  },
};
let memory = null; // fallback when localStorage is unavailable
const session = () => store.get() ?? memory;

async function api(path, { method = 'GET', body, auth = false } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  const s = session();
  if (auth && s) headers.Authorization = `Bearer ${s.token}`;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function show(name) {
  for (const v of $$('.view')) v.hidden = v.id !== `view-${name}`;
  $('#top-find').hidden = name === 'form'; // already there
  window.scrollTo({ top: 0 });
}

// ---------- form <-> data ----------
const OPTIONS = {
  signs: STAR_SIGNS.map((s) => [s, s]),
  listens: LISTEN_TIMES.map((s) => [s, s]),
  months: MONTHS.map((m, i) => [String(i + 1).padStart(2, '0'), m]),
};

function fillSelects() {
  for (const sel of $$('select[data-options]')) {
    const blank = sel.dataset.options === 'months' ? 'Month' : sel.required ? 'Choose…' : 'Not sure';
    sel.replaceChildren(el('option', { value: '', textContent: blank }), ...OPTIONS[sel.dataset.options].map(([v, t]) => el('option', { value: v, textContent: t })));
  }
}

const field = (path) => $(`[data-path="${path}"]`);

function setField(path, value) {
  const f = field(path);
  if (f && value !== undefined && value !== null) f.value = value;
}

function setJoined(prefix, joined) {
  const [year, month] = (joined || '').split('-');
  setField(`${prefix}.joined.year`, year ?? '');
  setField(`${prefix}.joined.month`, month ?? '');
}

function fillTwin(t = {}) {
  for (const k of ['place', 'age', 'starSign', 'listens', 'genre', 'topPercent']) setField(`twin.${k}`, t[k]);
  if (t.joined) setJoined('twin', t.joined);
  if (t.artists) t.artists.forEach((a, i) => setField(`twin.artists.${i}`, a));
  if (t.song) for (const k of ['title', 'artist', 'plays']) setField(`twin.song.${k}`, t.song[k]);
}

function fillForm(p) {
  $('#profile-form').reset();
  fillSelects();
  if (!p) return;
  setField('displayName', p.displayName);
  setField('contact', p.contact);
  for (const k of ['place', 'age', 'starSign', 'listens']) setField(`self.${k}`, p.self[k]);
  setJoined('self', p.self.joined);
  fillTwin(p.twin);
}

const val = (path) => field(path)?.value.trim() ?? '';
const num = (path) => (val(path) === '' ? undefined : Number(val(path)));
function joinedVal(prefix) {
  const y = val(`${prefix}.joined.year`);
  const m = val(`${prefix}.joined.month`);
  return y && m ? `${y}-${m}` : undefined;
}

function readForm() {
  return {
    displayName: val('displayName'),
    contact: val('contact'),
    self: {
      place: val('self.place'),
      age: num('self.age'),
      starSign: val('self.starSign'),
      listens: val('self.listens') || undefined,
      joined: joinedVal('self'),
    },
    twin: {
      place: val('twin.place') || undefined,
      age: num('twin.age'),
      starSign: val('twin.starSign') || undefined,
      listens: val('twin.listens') || undefined,
      joined: joinedVal('twin'),
      artists: [val('twin.artists.0'), val('twin.artists.1')].filter(Boolean),
      genre: val('twin.genre') || undefined,
      topPercent: num('twin.topPercent'),
      song: val('twin.song.title')
        ? { title: val('twin.song.title'), artist: val('twin.song.artist'), plays: num('twin.song.plays') }
        : undefined,
    },
  };
}

function formError(msg) {
  const box = $('#form-error');
  box.textContent = msg;
  box.hidden = !msg;
  if (msg) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ---------- screenshots ----------
const SCREEN_NAMES = { profile: 'Location, age & star sign', connection: 'How you’re connected', song: 'Song from their library' };

async function handleScreens(files) {
  if (!files.length) return;
  const status = $('#ocr-status');
  status.hidden = false;
  status.classList.remove('error');
  try {
    const { texts, failed } = await readImages(files, (i, n) => {
      status.textContent = i < n ? `Reading screenshot ${i + 1} of ${n}…` : 'Done reading.';
    });
    const clues = parseScreens(texts);
    const failNote = failed.length ? ` (Couldn't open: ${failed.join(', ')}.)` : '';
    fillTwin(clues);

    const found = $('#found');
    found.hidden = false;
    found.replaceChildren(
      ...Object.entries(SCREEN_NAMES).map(([k, label]) =>
        el('span', { className: `chip ${clues.found.includes(k) ? 'ok' : 'missing'}`, textContent: `${clues.found.includes(k) ? '✓' : '·'} ${label}` }),
      ),
    );
    const missing = Object.keys(SCREEN_NAMES).filter((k) => !clues.found.includes(k));
    status.textContent = clues.found.length
      ? missing.length
        ? 'Got it. Add the missing screenshot(s) too for a more certain match, and check the clues below.'
        : 'All three screens read. Give the clues a quick check below.'
      : "Couldn't recognise these as audio twin screens. Try clearer screenshots or type the clues below.";
    status.textContent += failNote;
    $('#clue-fields').open = true;
  } catch (err) {
    status.textContent = `${err.message} You can type the clues below instead.`;
    status.classList.add('error');
    $('#clue-fields').open = true;
  }
}

// ---------- results ----------
const STATUS_ICON = { match: '✓', close: '≈', mismatch: '✗', unknown: '?' };
const SIDE_TITLES = {
  theirs: 'Your clues fit them',
  mine: 'Their clues fit you',
  shared: 'Same "How you’re connected" story',
};

function checksBlock(checks) {
  const groups = Object.keys(SIDE_TITLES)
    .map((side) => [side, checks.filter((c) => c.side === side)])
    .filter(([, list]) => list.length);
  return el('div', { className: 'checks' }, groups.map(([side, list]) =>
    el('div', { className: 'check-group' }, [
      el('h4', { textContent: SIDE_TITLES[side] }),
      el('ul', {}, list.map((c) => el('li', { className: c.status }, [
        el('span', { className: 'icon', textContent: STATUS_ICON[c.status], ariaHidden: 'true' }),
        `${c.label}`,
        el('span', { className: 'sr', textContent: ` ${c.status}` }),
      ]))),
    ]),
  ));
}

function candidateCard(c, index) {
  const card = el('article', { className: `candidate${c.confirmed ? ' confirmed' : ''}` });

  if (c.confirmed) {
    card.append(el('div', { className: 'hero-match' }, [
      el('p', { className: 'eyebrow', textContent: 'It’s a match. You both confirmed.' }),
      el('p', { className: 'twin-name', textContent: c.twin.displayName }),
      c.twin.contact ? el('p', { className: 'contact', textContent: c.twin.contact }) : el('p', { className: 'contact', textContent: 'They didn’t leave contact details.' }),
      el('span', { className: 'twin-label', textContent: `${c.confidence}% clue match` }),
    ]));
    card.append(checksBlock(c.checks));
    return card;
  }

  card.append(el('div', { className: 'cand-head' }, [
    el('div', {}, [
      el('h3', { textContent: index === 0 ? 'Your most likely twin' : `Possible twin #${index + 1}` }),
      el('p', { className: 'muted', textContent: c.label }),
    ]),
    el('div', { className: 'ring', textContent: `${c.confidence}%`, title: 'How likely this is your Spotify twin' }),
  ]));

  if (c.theyAsked) {
    const song = c.songClue;
    card.append(el('div', { className: 'notice' }, [
      el('strong', { textContent: 'They think you’re their twin!' }),
      song ? el('p', {}, ['Their Wrapped showed this song “from your library”: ', el('strong', { textContent: song.title }), song.artist ? ` by ${song.artist}` : '', song.plays ? `, played ${song.plays} times.` : '.', ' Sound like you?']) : null,
    ]));
  }

  card.append(checksBlock(c.checks));

  const actions = el('div', { className: 'actions' });
  if (c.iAsked) {
    actions.append(
      el('p', { className: 'muted waiting', textContent: 'You said this is your twin. Waiting for them to confirm…' }),
      el('button', { className: 'btn btn-ghost btn-small', textContent: 'Undo', onclick: () => respond(c.id, false) }),
    );
  } else {
    actions.append(el('button', {
      className: 'btn btn-primary',
      textContent: c.theyAsked ? 'Yes, that’s me. Confirm!' : 'That’s my twin',
      onclick: () => respond(c.id, true),
    }));
  }
  card.append(actions);
  if (!c.iAsked) card.append(el('p', { className: 'fine', textContent: 'Names and contact details are only shown once you both confirm.' }));
  return card;
}

// ---------- "check your details" ----------
// The server flags input that may stop the twin from matching (no city, a place
// we can't find, a name in several countries, garbled artists) or that doesn't
// look like Spotify's "City, Country". Suggestions can be applied in one click.
const FOCUS_FOR = { 'self.place': 'self.place', 'twin.place': 'twin.place', 'twin.artists': 'twin.artists.0', self: 'self.joined.month', twin: 'twin.age' };

function inputCheckPanel(warnings) {
  if (!warnings?.length) return null;
  const urgent = warnings.some((w) => w.level === 'warn');
  return el('section', { className: `input-check${urgent ? ' urgent' : ''}` }, [
    el('h3', { textContent: urgent ? 'Check your details' : 'Tips for a better match' }),
    el('p', { className: 'ic-intro', textContent: 'Your twin is found by comparing what you typed with what Spotify shows. Spotify writes places as City, Country, like “Aachen, Germany” (City, State, Country works too).' }),
    el('ul', {}, warnings.map((w) => el('li', { className: w.level }, [
      el('span', { className: 'ic-badge', textContent: w.level === 'warn' ? 'Check' : 'Tip' }),
      el('div', { className: 'ic-body' }, [
        el('p', { className: 'ic-label' }, [
          el('strong', { textContent: w.label }),
          w.value ? el('span', { className: 'ic-value', textContent: `  “${w.value}”` }) : null,
        ]),
        el('p', { className: 'ic-msg', textContent: w.message }),
        el('div', { className: 'ic-actions' }, [
          ...w.suggestions.map((sug) => el('button', {
            className: 'btn btn-small btn-suggest', type: 'button', textContent: `Use “${sug}”`,
            onclick: (e) => applySuggestion(w, sug, e.currentTarget),
          })),
          el('button', { className: 'btn btn-ghost btn-small', type: 'button', textContent: w.suggestions.length ? 'Edit instead' : 'Edit', onclick: () => openForm(FOCUS_FOR[w.field]) }),
        ]),
      ]),
    ]))),
  ]);
}

async function applySuggestion(w, value, button) {
  const s = session();
  button.disabled = true;
  try {
    const { profile } = await api(`/api/profiles/${s.id}`, { auth: true });
    const body = { displayName: profile.displayName, contact: profile.contact, self: { ...profile.self }, twin: { ...profile.twin } };
    if (w.field === 'self.place') body.self.place = value;
    else if (w.field === 'twin.place') body.twin.place = value;
    else if (w.field === 'twin.artists') body.twin.artists = (body.twin.artists ?? []).map((a) => (a === w.value ? value : a));
    await api(`/api/profiles/${s.id}`, { method: 'PUT', body, auth: true });
    loadResults();
  } catch (err) {
    button.disabled = false;
    alert(err.message);
  }
}

async function respond(id, yes) {
  const s = session();
  try {
    if (yes) await api(`/api/profiles/${s.id}/requests`, { method: 'POST', body: { to: id }, auth: true });
    else await api(`/api/profiles/${s.id}/requests/${encodeURIComponent(id)}`, { method: 'DELETE', auth: true });
  } catch (err) {
    alert(err.message);
  }
  loadResults();
}

// ---------- people with your music taste ----------
function tastePerson(p) {
  const why = p.artists.length
    ? `Both into ${p.artists.join(' & ')}${p.genre ? ` · ${p.genre}` : ''}`
    : 'You’re in touch';
  let action;
  if (p.connected) action = el('span', { className: 'tp-done', textContent: 'Connected ✓' });
  else if (p.iAsked) {
    action = el('span', { className: 'tp-wait' }, [
      el('span', { className: 'muted', textContent: 'Waiting…' }),
      el('button', { className: 'btn btn-ghost btn-small', textContent: 'Undo', onclick: () => befriend(p.id, false) }),
    ]);
  } else {
    action = el('button', { className: 'btn btn-primary btn-small', textContent: p.theyAsked ? 'Accept' : 'Connect', onclick: () => befriend(p.id, true) });
  }
  return el('li', { className: `taste-person${p.connected ? ' connected' : ''}` }, [
    el('div', { className: 'tp-main' }, [
      el('strong', { textContent: p.displayName }),
      el('span', { className: 'tp-why', textContent: why }),
      p.theyAsked && !p.connected ? el('span', { className: 'tp-badge', textContent: 'Wants to connect' }) : null,
      p.connected ? el('span', { className: 'tp-contact', textContent: p.contact || 'They didn’t leave contact details.' }) : null,
    ]),
    action,
  ]);
}

function tasteCard(t) {
  if (!t) return null;
  const card = el('section', { className: 'taste' }, [el('h3', { textContent: 'People with your music taste' })]);
  if (!t.hasTaste) {
    card.append(
      el('p', { className: 'muted', textContent: 'Add the two connecting artists from your Wrapped to meet people who listen to the same music.' }),
      el('button', { className: 'btn btn-small', textContent: 'Add artists', onclick: () => openForm('twin.artists.0') }),
    );
    return card;
  }
  if (!t.open) {
    const n = t.available;
    card.append(
      el('p', { className: 'taste-lead', textContent: n
        ? `${n} ${n === 1 ? 'person who shares your artists is' : 'people who share your artists are'} open to meeting music friends.`
        : 'Meet people who share your connecting artists. Nobody with your taste has turned this on yet, so be the first.' }),
      el('button', { className: 'btn btn-primary', textContent: 'Show me people with my taste', onclick: () => setTaste(true) }),
      el('p', { className: 'fine', textContent: 'They’ll see you too, but only your name and the artists you share. Contact details only show once you both press Connect. Turn it off any time.' }),
    );
    return card;
  }
  card.append(t.people.length
    ? el('ul', { className: 'taste-list' }, t.people.map(tastePerson))
    : el('p', { className: 'muted', textContent: 'Nobody with your taste has turned this on yet. They’ll show up here as they join.' }));
  card.append(el('p', { className: 'fine' }, [
    'People with your taste can see your name and shared artists. ',
    el('button', { className: 'linklike', textContent: 'Turn off', onclick: () => {
      if (confirm('Stop showing people with your taste? This also removes your music-friend connections.')) setTaste(false);
    } }),
  ]));
  return card;
}

async function setTaste(open) {
  try {
    await api(`/api/profiles/${session().id}/taste`, { method: 'PUT', body: { open }, auth: true });
  } catch (err) {
    alert(err.message);
  }
  loadResults({ keepScroll: true });
}

async function befriend(id, yes) {
  const s = session();
  try {
    if (yes) await api(`/api/profiles/${s.id}/friends`, { method: 'POST', body: { to: id }, auth: true });
    else await api(`/api/profiles/${s.id}/friends/${encodeURIComponent(id)}`, { method: 'DELETE', auth: true });
  } catch (err) {
    alert(err.message);
  }
  loadResults({ keepScroll: true });
}

// The share block normally sits below the results; with no match yet it moves
// into the "isn't here yet" card, right where people are looking.
let shareBlock = null;
let shareHome = null;
function placeShare(card) {
  shareBlock ??= $('.share-social');
  shareHome ??= { parent: shareBlock.parentNode, next: shareBlock.nextSibling };
  if (card) card.append(shareBlock);
  else shareHome.parent.insertBefore(shareBlock, shareHome.next);
  shareBlock.classList.toggle('in-empty', Boolean(card));
}

// Share heading: "your twin has to be here too" only makes sense without a match.
const SHARE_COPY = {
  none: ['Your twin has to be here too. Share it:', true],
  likely: ['Found a likely twin? Help your friends find theirs:', false],
  confirmed: ['You found your twin! Share it so your friends can find theirs:', false],
};
function setShareCopy(state) {
  const [title, showWhy] = SHARE_COPY[state];
  $('.share-title').textContent = title;
  $('.share-why').hidden = !showWhy;
}

async function loadResults({ keepScroll = false } = {}) {
  placeShare(null); // back home before the results area is cleared
  const box = $('#results');
  const y = window.scrollY;
  if (keepScroll) box.style.minHeight = `${box.offsetHeight}px`; // no jump while reloading
  else box.replaceChildren(el('p', { className: 'lead', textContent: 'Looking for your twin…' }));
  show('results');
  if (keepScroll) window.scrollTo({ top: y });
  const s = session();
  setupSharing();
  $('#private-link').value = `${location.origin}/#k=${s.id}.${s.token}`;

  loadStats();
  try {
    const data = await api(`/api/profiles/${s.id}/matches`, { auth: true });
    const { candidates } = data;
    // Problems that may hide the twin go first; mere format tips after the results.
    const check = inputCheckPanel(data.warnings);
    const urgent = data.warnings?.some((w) => w.level === 'warn');
    box.replaceChildren();
    // With no match, the share card goes first so its buttons are on screen
    // without scrolling; otherwise problems that may hide the twin go first.
    if (check && urgent && candidates.length) box.append(check);
    if (!candidates.length) {
      const card = el('div', { className: 'empty' }, [
        el('h2', { textContent: 'Your twin isn’t here yet' }),
        el('p', { className: 'lead small', textContent: `None of the ${Math.max(0, data.poolSize - 1)} other people match your clues. Your profile is saved: as soon as your twin joins, they’ll find you and show up here.` }),
        el('p', { className: 'empty-share', textContent: 'They can only find you if they hear about this too. Share it in one tap:' }),
      ]);
      box.append(card);
      placeShare(card);
      if (check && urgent) box.append(check);
      setShareCopy('none');
    } else {
      const confirmed = candidates.filter((c) => c.confirmed);
      const pending = candidates.filter((c) => !c.confirmed);
      confirmed.forEach((c, i) => box.append(candidateCard(c, i)));
      if (confirmed.length && pending.length) box.append(el('h3', { className: 'section-title', textContent: 'Other candidates' }));
      pending.forEach((c, i) => box.append(candidateCard(c, i)));
      setShareCopy(confirmed.length ? 'confirmed' : 'likely');
    }
    const taste = tasteCard(data.taste);
    if (taste) box.append(taste);
    if (check && !urgent) box.append(check);
    box.style.minHeight = '';
  } catch (err) {
    if (err.status === 403 || err.status === 404) {
      store.clear();
      return showLanding('Your profile was not found. It may have been deleted.');
    }
    box.style.minHeight = '';
    box.replaceChildren(el('p', { className: 'error', textContent: err.message }));
  }
}

// ---------- stats ----------
function meterRows(list, ul, total) {
  ul.replaceChildren(...list.map((row) => {
    const pct = total ? (row.count / total) * 100 : 0;
    const fill = el('i');
    fill.style.width = `${Math.max(pct, 1.5)}%`;
    return el('li', { className: row.other ? 'other' : '', title: `${row.name}: ${row.count.toLocaleString()} (${pct.toFixed(0)}%)` }, [
      el('span', { className: 'meter-name', textContent: row.name }),
      el('span', { className: 'meter-bar', ariaHidden: 'true' }, fill),
      el('span', { className: 'meter-value', textContent: row.count.toLocaleString() }),
    ]);
  }));
}

// Fills every stats panel on the page (main page and results page share one template).
async function loadStats() {
  const panels = $$('.stats');
  try {
    const s = await api('/api/stats');
    for (const panel of panels) {
      const part = (name) => $(`[data-stat="${name}"]`, panel);
      part('found').textContent = s.twinsFound.toLocaleString();
      part('found-label').textContent = s.twinsFound === 1 ? 'twin match made' : 'twin matches made';
      const possible = s.possibleMatches ?? 0;
      part('possible').textContent = possible.toLocaleString();
      part('possible-label').textContent = possible === 1 ? 'possible match' : 'possible matches';
      const mf = s.musicFriends ?? { open: 0, connected: 0 };
      part('friends').hidden = !mf.open;
      part('friends').textContent = `🎧 ${mf.connected.toLocaleString()} music ${mf.connected === 1 ? 'friend' : 'friends'} connected · ${mf.open.toLocaleString()} open to meeting people with their taste`;
      part('total').textContent = s.total.toLocaleString();
      part('total-label').textContent = s.total === 1 ? 'person searching' : 'people searching';
      meterRows(s.continents, part('continents'), s.total);
      meterRows(s.countries, part('countries'), s.total);
      part('note').textContent = `A match is two people who both confirmed they're each other's twin. Possible matches are people who share both connecting artists, or one artist and their top genre, with someone here who isn't their twin. Regions come from the "nearest city" people entered; countries with fewer than ${s.minCount} people are grouped under "Other countries". Updates every minute.`;
      panel.hidden = s.total === 0;
    }
  } catch {
    for (const panel of panels) panel.hidden = true;
  }
}

// ---------- navigation ----------
async function openForm(focus) {
  formError('');
  $('#ocr-status').hidden = true;
  $('#found').hidden = true;
  $('#clue-fields').open = false;
  const s = session();
  if (s) {
    try {
      const { profile } = await api(`/api/profiles/${s.id}`, { auth: true });
      fillForm(profile);
      $('#clue-fields').open = true;
      $('#cancel-edit').hidden = false;
      $('#submit-btn').textContent = 'Save';
      show('form');
      const target = typeof focus === 'string' ? field(focus) : null; // from "Check your details"
      if (target) {
        target.scrollIntoView({ block: 'center' });
        target.focus({ preventScroll: true });
        target.classList.add('flash');
        setTimeout(() => target.classList.remove('flash'), 1600);
      }
      return;
    } catch {
      store.clear();
    }
  }
  fillForm(null);
  $('#cancel-edit').hidden = true;
  $('#submit-btn').textContent = 'Find my twin';
  show('form');
  warmUp();
}

function showLanding(message = '') {
  const notice = $('#landing-notice');
  notice.hidden = !message;
  notice.textContent = message;
  show('landing');
  loadStats();
}

// Sharing always uses the public site address, never the private #k= link
// (that one lets anyone edit or delete the profile).
const SHARE_TEXT = 'Find your Spotify Wrapped audio twin 🎧 Type in the clues from your Wrapped and see if your twin is here too';
const SHARE_TAGS = '#SpotifyWrapped #AudioTwin';

function setupSharing() {
  const url = location.origin + '/';
  const enc = encodeURIComponent;
  $('#share-link').value = url;
  const links = {
    x: `https://x.com/intent/tweet?text=${enc(SHARE_TEXT)}&url=${enc(url)}&hashtags=SpotifyWrapped,AudioTwin`,
    threads: `https://www.threads.net/intent/post?text=${enc(`${SHARE_TEXT} ${url}`)}`,
    bluesky: `https://bsky.app/intent/compose?text=${enc(`${SHARE_TEXT} ${url}`)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`,
    whatsapp: `https://wa.me/?text=${enc(`${SHARE_TEXT} ${url}`)}`,
    reddit: `https://www.reddit.com/submit?url=${enc(url)}&title=${enc('Find your Spotify Wrapped audio twin')}`,
  };
  for (const a of document.querySelectorAll('[data-share]')) a.href = links[a.dataset.share];
  $('#share-native').hidden = !navigator.share;
}

// Count a share-button click (anonymous: just the button and where it was).
function logShare(platform) {
  const placement = $('.share-social')?.classList.contains('in-empty') ? 'no-match' : 'results';
  const body = JSON.stringify({ platform, placement });
  try {
    if (navigator.sendBeacon?.('/api/share-events', new Blob([body], { type: 'application/json' }))) return;
  } catch { /* fall through */ }
  fetch('/api/share-events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
}

async function nativeShare() {
  try {
    await navigator.share({ title: 'Audio Twin Finder', text: SHARE_TEXT, url: location.origin + '/' });
    logShare('native');
    return true;
  } catch (err) {
    return err?.name === 'AbortError'; // closing the share sheet isn't a failure
  }
}

// TikTok and Instagram have no "share a link" web address: use the phone's
// share sheet (which lists them when installed), or copy a ready caption.
async function shareToApps() {
  logShare('tiktok-instagram');
  if (navigator.share && matchMedia('(pointer: coarse)').matches && await nativeShare()) return;
  const caption = `${SHARE_TEXT} ${location.origin}/ ${SHARE_TAGS}`;
  const hint = $('#share-hint');
  try {
    await navigator.clipboard.writeText(caption);
    hint.textContent = 'Caption and link copied. Paste them into your TikTok or Instagram post, story or bio.';
  } catch {
    hint.textContent = `Copy this into your TikTok or Instagram post, story or bio: ${caption}`;
  }
  hint.hidden = false;
}

function wire() {
  $('#share-native').addEventListener('click', nativeShare);
  $('#share-tiktok').addEventListener('click', shareToApps);
  for (const a of document.querySelectorAll('[data-share]')) a.addEventListener('click', () => logShare(a.dataset.share));
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-go="form"]')) openForm();
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      const input = $(`#${copy.dataset.copy}`);
      if (copy.dataset.copy === 'share-link') logShare('copy-link');
      navigator.clipboard?.writeText(input.value).catch(() => {});
      input.select();
      copy.textContent = 'Copied!';
      setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
    }
  });

  const dz = $('#dropzone');
  $('#screens').addEventListener('change', (e) => {
    handleScreens([...e.target.files]);
    e.target.value = ''; // allow picking the same files again
  });
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('over');
    handleScreens([...e.dataTransfer.files].filter((f) => f.type.startsWith('image/')));
  });

  $('#profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = readForm();
    const clueCount = ['place', 'age', 'starSign', 'listens', 'joined', 'genre', 'topPercent'].filter((k) => body.twin[k] !== undefined).length + (body.twin.artists.length ? 1 : 0);
    if (clueCount < 3) {
      $('#clue-fields').open = true;
      return formError('Upload your audio twin screenshots, or type at least 3 clues about your twin.');
    }
    if (!body.self.place || !body.self.age || !body.self.starSign) return formError('Add your nearest city, age and star sign so your twin can find you.');
    if (!body.displayName) return formError('Add a name your twin will see once you both confirm.');
    formError('');

    const btn = $('#submit-btn');
    btn.disabled = true;
    try {
      const s = session();
      if (s && !$('#cancel-edit').hidden) {
        await api(`/api/profiles/${s.id}`, { method: 'PUT', body, auth: true });
      } else {
        const { profile, editToken } = await api('/api/profiles', { method: 'POST', body });
        store.set({ id: profile.id, token: editToken });
      }
      await loadResults();
    } catch (err) {
      formError(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  $('#cancel-edit').addEventListener('click', loadResults);
  $('#refresh').addEventListener('click', loadResults);
  $('#edit-profile').addEventListener('click', () => openForm());
  $('#delete-profile').addEventListener('click', async () => {
    if (!confirm('Delete your profile? Your twin won’t be able to find you anymore.')) return;
    try {
      await api(`/api/profiles/${session().id}`, { method: 'DELETE', auth: true });
    } catch (err) {
      if (err.status !== 404 && err.status !== 403) return alert(err.message);
    }
    store.clear();
    showLanding('Your profile has been deleted.');
  });
}

function init() {
  // Private link: /#k=<id>.<token> (fragment never reaches the server or referrers)
  const m = location.hash.match(/^#k=([\w-]+)\.([\w-]+)$/);
  if (m) {
    store.set({ id: m[1], token: m[2] });
    history.replaceState(null, '', '/');
  }
  if (session()) loadResults();
  else showLanding();
}

// Shared templates: example screenshots (main page + form), stats panel (main page + results)
for (const slot of $$('[data-examples]')) slot.replaceWith($('#examples-tpl').content.cloneNode(true));
for (const slot of $$('[data-stats]')) slot.replaceWith($('#stats-tpl').content.cloneNode(true));

fillSelects();
wire();
init();
