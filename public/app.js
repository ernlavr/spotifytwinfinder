'use strict';

const STORAGE_KEY = 'audio-twin-profile';
const START_ROWS = 5;
const MAX_ROWS = 10;

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, { dataset, ...props } = {}, children = []) => {
  const node = Object.assign(document.createElement(tag), props);
  if (dataset) Object.assign(node.dataset, dataset);
  for (const c of [].concat(children)) node.append(c);
  return node;
};

// ---------- local "session": profile id + edit token ----------
const store = {
  get() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { return null; }
  },
  set(value) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* private mode */ }
  },
  clear() {
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  },
};

async function api(path, { method = 'GET', body, auth = false } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  const session = store.get();
  if (auth && session) headers.Authorization = `Bearer ${session.token}`;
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

// ---------- views ----------
function show(name) {
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== `view-${name}`;
  window.scrollTo({ top: 0 });
}

const state = {
  config: { spotifyEnabled: false, totalProfiles: 0 },
  invitedGroup: null, // group from ?g= link
  profile: null, // own profile when editing
  source: 'manual',
};

// ---------- form rows ----------
function addArtistRow(value = '') {
  const list = $('#artists-list');
  if (list.children.length >= MAX_ROWS) return;
  list.append(el('li', {}, el('input', { value, maxLength: 80, placeholder: 'Artist', ariaLabel: `Artist #${list.children.length + 1}` })));
}

function addTrackRow(track = { title: '', artist: '' }) {
  const list = $('#tracks-list');
  if (list.children.length >= MAX_ROWS) return;
  const n = list.children.length + 1;
  list.append(el('li', {}, el('div', { className: 'pair' }, [
    el('input', { value: track.title, maxLength: 80, placeholder: 'Song title', ariaLabel: `Song #${n} title`, dataset: { f: 'title' } }),
    el('input', { value: track.artist, maxLength: 80, placeholder: 'Artist', ariaLabel: `Song #${n} artist`, dataset: { f: 'artist' } }),
  ])));
}

function fillForm(data = {}) {
  const form = $('#profile-form');
  form.displayName.value = data.displayName ?? form.displayName.value;
  form.contact.value = data.contact ?? form.contact.value;
  form.genres.value = (data.genres ?? []).join(', ');
  form.minutes.value = data.minutes ?? '';

  $('#artists-list').replaceChildren();
  $('#tracks-list').replaceChildren();
  const artists = data.artists ?? [];
  const tracks = data.tracks ?? [];
  for (let i = 0; i < Math.max(START_ROWS, artists.length); i++) addArtistRow(artists[i]);
  for (let i = 0; i < Math.max(START_ROWS, tracks.length); i++) addTrackRow(tracks[i]);

  const groupCode = data.groupCode ?? state.invitedGroup?.code ?? '';
  form.groupCode.value = groupCode;
  form.poolType.value = groupCode ? 'group' : 'public';
  $('#group-fields').hidden = !groupCode;
}

function readForm() {
  const form = $('#profile-form');
  const artists = [...$('#artists-list').querySelectorAll('input')].map((i) => i.value.trim()).filter(Boolean);
  const tracks = [...$('#tracks-list').children]
    .map((li) => ({ title: $('[data-f=title]', li).value.trim(), artist: $('[data-f=artist]', li).value.trim() }))
    .filter((t) => t.title);
  const genres = form.genres.value.split(',').map((g) => g.trim()).filter(Boolean).slice(0, 5);
  return {
    displayName: form.displayName.value.trim(),
    contact: form.contact.value.trim(),
    artists,
    tracks,
    genres,
    minutes: form.minutes.value ? Number(form.minutes.value) : null,
    groupCode: form.poolType.value === 'group' ? form.groupCode.value.trim().toUpperCase() : null,
    source: state.source,
  };
}

function showFormError(msg) {
  const box = $('#form-error');
  box.textContent = msg;
  box.hidden = !msg;
  if (msg) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ---------- results ----------
const BREAKDOWN_LABELS = { artists: 'Artists', tracks: 'Songs', genres: 'Genres', minutes: 'Minutes' };

function sharedChips(shared) {
  const chips = [];
  for (const a of shared.artists) chips.push(el('span', { className: 'chip artist', textContent: a }));
  for (const t of shared.tracks) chips.push(el('span', { className: 'chip track', textContent: `♪ ${t.title}` }));
  for (const g of shared.genres) chips.push(el('span', { className: 'chip genre', textContent: `#${g}` }));
  return el('div', { className: 'shared' }, chips);
}

function heroCard(m) {
  return el('div', { className: 'hero-match' }, [
    el('p', { className: 'eyebrow', textContent: 'Your Wrapped 2026 audio twin' }),
    el('div', { className: 'big-score', textContent: `${m.score}%` }),
    el('p', { className: 'twin-name', textContent: m.profile.displayName }),
    el('span', { className: 'twin-label', textContent: m.label }),
    m.profile.contact ? el('p', { className: 'contact', textContent: m.profile.contact }) : '',
    sharedChips(m.shared),
  ]);
}

function matchCard(m) {
  const node = $('#match-template').content.firstElementChild.cloneNode(true);
  $('.match-name', node).textContent = m.profile.displayName;
  $('.match-contact', node).textContent = m.profile.contact || '';
  $('.score-num', node).textContent = `${m.score}%`;
  $('.score-label', node).textContent = m.label;
  const bars = $('.bars', node);
  for (const [key, value] of Object.entries(m.breakdown)) {
    if (value === null) continue;
    const fill = el('i');
    fill.style.width = `${value}%`;
    bars.append(el('span', { textContent: BREAKDOWN_LABELS[key] }), el('div', { className: 'bar' }, fill), el('span', { textContent: `${value}%` }));
  }
  $('.shared', node).replaceWith(sharedChips(m.shared));
  return node;
}

async function loadResults() {
  const box = $('#results');
  box.replaceChildren(el('p', { className: 'lead', textContent: 'Finding your twin…' }));
  show('results');
  try {
    const data = await api(`/api/profiles/${store.get().id}/matches`, { auth: true });
    setPoolPill(data.pool);
    box.replaceChildren();

    if (!data.matches.length) {
      box.append(el('div', { className: 'empty' }, [
        el('h2', { textContent: data.poolSize <= 1 ? "You're the first one here" : 'No overlap yet' }),
        el('p', {
          className: 'lead small',
          textContent: data.poolSize <= 1
            ? 'Share the link with friends. Your twin shows up as soon as they join.'
            : `None of the ${data.poolSize - 1} other people share your artists, songs or genres yet. Your taste is one of a kind. Check back later.`,
        }),
      ]));
    } else {
      const [top, ...rest] = data.matches;
      box.append(heroCard(top));
      box.append(el('h3', { className: 'section-title', textContent: 'Why you match' }));
      box.append(matchCard(top));
      if (rest.length) {
        box.append(el('h3', { className: 'section-title', textContent: 'Runners-up' }));
        rest.forEach((m) => box.append(matchCard(m)));
      }
    }

    const shareUrl = data.pool ? `${location.origin}/?g=${data.pool.code}` : location.origin;
    $('#share-link').value = shareUrl;
    $('#share-box').hidden = false;
    $('#share-box p').textContent = data.pool ? `Invite friends to "${data.pool.name}" (code ${data.pool.code}):` : 'Invite friends to find their twin:';
  } catch (err) {
    if (err.status === 403 || err.status === 404) {
      store.clear();
      return init();
    }
    box.replaceChildren(el('p', { className: 'error', textContent: err.message }));
  }
}

function setPoolPill(pool) {
  const pill = $('#pool-pill');
  pill.hidden = !pool;
  if (pool) pill.textContent = `Group: ${pool.name}`;
}

async function startForm() {
  state.profile = null;
  state.source = 'manual';
  const session = store.get();
  if (session) {
    // Returning user (e.g. opened a group invite): edit the existing profile.
    try {
      const { profile } = await api(`/api/profiles/${session.id}`, { auth: true });
      state.profile = profile;
      state.source = profile.source;
      fillForm({ ...profile, groupCode: state.invitedGroup?.code ?? profile.groupCode });
      $('#form-title').textContent = 'Edit your Wrapped';
      $('#cancel-edit').hidden = false;
      return show('form');
    } catch {
      store.clear();
    }
  }
  fillForm({ groupCode: state.invitedGroup?.code });
  $('#form-title').textContent = 'Your Wrapped 2026';
  $('#cancel-edit').hidden = true;
  show('form');
}

// ---------- event wiring ----------
function wire() {
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) startForm();
    const add = e.target.closest('[data-add]');
    if (add) {
      if (add.dataset.add === 'artists') addArtistRow(); else addTrackRow();
      const list = $(`#${add.dataset.add}-list`);
      list.lastElementChild?.querySelector('input')?.focus();
      add.hidden = list.children.length >= MAX_ROWS;
    }
  });

  $('#profile-form').addEventListener('change', (e) => {
    if (e.target.name === 'poolType') $('#group-fields').hidden = e.target.value !== 'group';
  });

  $('#create-group').addEventListener('click', async () => {
    const form = $('#profile-form');
    const btn = $('#create-group');
    btn.disabled = true;
    try {
      const group = await api('/api/groups', { method: 'POST', body: { name: form.newGroupName.value } });
      form.groupCode.value = group.code;
      showFormError('');
      $('#import-notice').hidden = false;
      $('#import-notice').textContent = `Created group "${group.name}" with code ${group.code}. Save your Wrapped to join it.`;
    } catch (err) {
      showFormError(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  $('#profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = readForm();
    if (!body.displayName) return showFormError('Please enter a display name.');
    if (body.artists.length + body.tracks.length < 3) return showFormError('Add at least 3 top artists or songs.');
    if (body.groupCode === '') return showFormError('Enter a group code or create a new group.');
    showFormError('');

    const btn = $('#submit-btn');
    btn.disabled = true;
    try {
      const session = store.get();
      if (state.profile && session) {
        await api(`/api/profiles/${session.id}`, { method: 'PUT', body, auth: true });
      } else {
        const { profile, editToken } = await api('/api/profiles', { method: 'POST', body });
        store.set({ id: profile.id, token: editToken });
      }
      history.replaceState(null, '', '/');
      await loadResults();
    } catch (err) {
      showFormError(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  $('#cancel-edit').addEventListener('click', () => loadResults());
  $('#refresh').addEventListener('click', () => loadResults());

  $('#edit-profile').addEventListener('click', async () => {
    try {
      const { profile } = await api(`/api/profiles/${store.get().id}`, { auth: true });
      state.profile = profile;
      state.source = profile.source;
      fillForm(profile);
      $('#form-title').textContent = 'Edit your Wrapped';
      $('#cancel-edit').hidden = false;
      show('form');
    } catch (err) {
      alert(err.message);
    }
  });

  $('#delete-profile').addEventListener('click', async () => {
    if (!confirm('Delete your profile? Your matches will no longer see you.')) return;
    try {
      await api(`/api/profiles/${store.get().id}`, { method: 'DELETE', auth: true });
    } catch (err) {
      if (err.status !== 404 && err.status !== 403) return alert(err.message);
    }
    store.clear();
    setPoolPill(null);
    init();
  });

  $('#copy-link').addEventListener('click', async () => {
    const input = $('#share-link');
    try {
      await navigator.clipboard.writeText(input.value);
    } catch {
      input.select();
      document.execCommand('copy');
    }
    $('#copy-link').textContent = 'Copied!';
    setTimeout(() => { $('#copy-link').textContent = 'Copy'; }, 1500);
  });
}

// ---------- boot ----------
async function init() {
  const params = new URLSearchParams(location.search);

  try {
    state.config = await api('/api/config');
  } catch { /* keep defaults */ }

  const groupCode = params.get('g');
  if (groupCode) {
    try {
      state.invitedGroup = await api(`/api/groups/${encodeURIComponent(groupCode)}`);
    } catch {
      state.invitedGroup = null;
    }
  }

  // Returning from Spotify OAuth
  const importId = params.get('import');
  const spotifyError = params.get('spotify_error');
  if (importId) {
    history.replaceState(null, '', '/');
    try {
      const data = await api(`/api/import/${encodeURIComponent(importId)}`);
      const session = store.get();
      state.source = 'spotify';
      if (session) {
        // Already have a profile: merge the import into it for editing.
        const { profile } = await api(`/api/profiles/${session.id}`, { auth: true }).catch(() => ({}));
        state.profile = profile ?? null;
        fillForm({ ...(profile ?? {}), ...data, genres: data.genres.length ? data.genres : profile?.genres });
      } else {
        fillForm(data);
      }
      $('#import-notice').hidden = false;
      $('#import-notice').textContent = 'Imported your top artists and songs from Spotify (roughly the past year). Compare with your Wrapped card, then add your name.';
      return show('form');
    } catch (err) {
      showLanding(err.message);
      return;
    }
  }

  if (store.get() && !groupCode) return loadResults();
  showLanding(spotifyError ? spotifyErrorText(spotifyError) : '');
}

function spotifyErrorText(code) {
  if (code === 'access_denied') return 'Spotify import cancelled.';
  if (code === 'import_failed') return "Spotify import failed. While this app is in Spotify's Development Mode only allowlisted accounts can connect. Enter your Wrapped by hand instead.";
  return 'Spotify import failed. Please try again or enter your Wrapped by hand.';
}

function showLanding(message) {
  if (message) history.replaceState(null, '', state.invitedGroup ? `/?g=${state.invitedGroup.code}` : '/');
  const banner = $('#group-banner');
  const g = state.invitedGroup;
  const notes = [];
  if (message) notes.push(message);
  if (g) notes.push(`You've been invited to "${g.name}" (${g.memberCount} ${g.memberCount === 1 ? 'member' : 'members'} so far). You'll only be matched with people in this group.`);
  if (store.get() && g) notes.push('You already have a profile on this device. Continuing moves it into this group.');
  banner.hidden = !notes.length;
  banner.replaceChildren(...notes.map((n) => el('p', { textContent: n })));
  setPoolPill(g);

  $('#spotify-login').hidden = !state.config.spotifyEnabled;
  $('#spotify-note').hidden = !state.config.spotifyEnabled;
  const n = state.config.totalProfiles;
  const stat = $('#stat-line');
  stat.replaceChildren();
  if (n > 0) stat.append(el('strong', { textContent: n.toLocaleString() }), ` ${n === 1 ? 'person has' : 'people have'} entered their Wrapped so far.`);
  show('landing');
}

wire();
fillForm();
init();
