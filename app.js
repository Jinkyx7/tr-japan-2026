import { createRepository, formatDate, formatDayLabel, isCurrentItinerary, mapHref, mapsUrl, safeText as escapeHtml, stayDetails, stayLabels } from './itinerary.js';
import { clearEditor, openDayEditor, openNewDayEditor, openStayEditor, showEditorNotice } from './editor.js';

const dayNav = document.querySelector('#day-nav');
const content = document.querySelector('#day-content');
const staysList = document.querySelector('#stays-list');
const syncStatus = document.querySelector('#itinerary-status');
const account = document.querySelector('#itinerary-account');
const accountStatus = document.querySelector('#account-status');
const signIn = document.querySelector('#sign-in');
const signOutButton = document.querySelector('#sign-out');
const dateRangeLabels = document.querySelectorAll('[data-trip-dates]');
const itineraryDates = document.querySelector('#itinerary-dates');
const heroIndex = document.querySelector('.hero-index');
const addButtons = document.querySelectorAll('[data-edit^="add-"]');
const authReturn = new URLSearchParams(location.search);
let revealAuthResult = authReturn.has('code') || authReturn.has('error') || new URLSearchParams(location.hash.slice(1)).has('error');
let snapshot = null;
let selectedDay = location.hash.slice(1);
let scrollToLinkedDay = Boolean(selectedDay);
let repository;
let session = null;
let canEdit = false;
let loadRequest = 0;
let accessRequest = 0;
let authReady = false;
let signingOut = false;
let authMessage = '';
// SVG paths keep arrows as line icons on iOS, independent of emoji fonts.
function arrowIcon(direction = 'up-right', extraClass = '') {
  return `<svg class="icon arrow-${direction} ${extraClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 18 18 6M6 6h12v12" /></svg>`;
}
const arrow = arrowIcon();
const flightIcon = '<svg class="icon flight-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m22 12-8-3-3-7H8l2 8-5-1-2-3H1l2 6-2 6h2l2-3 5-1-2 8h3l3-7 8-3Z" /></svg>';
function mapLink(entry) {
  const query = entry.query?.trim() || entry.name;
  const url = mapHref(entry.mapUrl) || (query && mapsUrl(query));
  if (!url) return '';
  const label = entry.uncertain ? 'Search Maps' : 'Google Maps';
  const name = query || entry.title;
  return `<a class="map-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" aria-label="${label}: ${escapeHtml(name)} (opens in a new tab)">${label} ${arrow}</a>`;
}

function editButton(kind, id, label) {
  return `<button type="button" class="edit-trigger" data-edit="${kind}" data-id="${escapeHtml(id)}">${label}</button>`;
}

function spansYears(days) {
  return days[0].date.slice(0, 4) !== days.at(-1).date.slice(0, 4);
}

function fullDayLabel(date, year) {
  return formatDayLabel(date, { year: year ? 'numeric' : undefined });
}

function showDay(id, focus = false) {
  const { days, stays } = snapshot;
  const index = days.findIndex(day => day.id === id);
  if (index < 0) return;
  selectedDay = id;
  const { date, note, flight, items, ...day } = days[index];
  const stay = Object.hasOwn(stays, day.stay) ? stayDetails(stays[day.stay]) : null;
  const dateLabel = escapeHtml(fullDayLabel(date, spansYears(days)));
  for (const button of dayNav.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.day === id));
  }
  content.innerHTML = `<article class="day-panel" aria-labelledby="day-title">
    <div class="day-header">
      <div>
        <h3 id="day-title" tabindex="-1"><time datetime="${escapeHtml(date)}">${dateLabel}</time></h3>
        <p class="day-summary-title">${escapeHtml(day.label)}</p>
      </div>
      <div class="day-header-actions">
        ${day.area ? `<span class="day-area" aria-label="${escapeHtml(day.area.replace('→', 'to'))}">${escapeHtml(day.area).replace('→', arrowIcon('right'))}</span>` : ''}
        ${canEdit ? editButton('day', id, 'Edit day') : ''}
      </div>
    </div>
    ${note ? `<p class="day-note">${escapeHtml(note)}</p>` : ''}
    ${flight ? `<div class="flight"><div class="flight-label"><span class="eyebrow">THE FLIGHT</span><span>${escapeHtml(flight.airline)} <b>${escapeHtml(flight.number)}</b></span></div><div class="flight-route"><div><span>${escapeHtml(flight.from)}</span><strong>${escapeHtml(flight.fromCode)} <span>${escapeHtml(flight.departure)}</span></strong></div><span class="flight-line" aria-hidden="true">${flightIcon}</span><div><span>${escapeHtml(flight.to)}</span><strong>${escapeHtml(flight.toCode)} <span>${escapeHtml(flight.arrival)}</span></strong></div></div><p>${dateLabel} · Departure and arrival in local time</p></div>` : ''}
    ${items.length ? `<ol class="timeline">${items.map(item => `<li><div class="event-time">${escapeHtml(item.time)}</div><div class="event-body"><h4>${escapeHtml(item.title)}</h4>${item.note ? `<p>${escapeHtml(item.note)}</p>` : ''}${item.uncertain ? '<p class="event-pending">To confirm</p>' : ''}</div>${mapLink(item)}</li>`).join('')}</ol>` : '<p class="itinerary-empty">No activities planned.</p>'}
    ${stay ? `<div class="daily-stay"><div><span class="eyebrow">HOTEL</span><p>${escapeHtml(stay.name)}</p>${stay.uncertain ? '<small>Property to confirm</small>' : ''}</div>${mapLink(stay)}</div>` : ''}
    <div class="day-pagination"><button type="button" class="text-button" data-select="${escapeHtml(days[index - 1]?.id)}" ${index === 0 ? 'disabled' : ''}>${arrowIcon('left')} Previous day</button><button type="button" class="text-button choose-day" data-choose-day>Choose a day</button><button type="button" class="text-button" data-select="${escapeHtml(days[index + 1]?.id)}" ${index === days.length - 1 ? 'disabled' : ''}>Next day ${arrowIcon('right')}</button></div>
  </article>`;
  if (focus) document.querySelector('#day-title').focus({ preventScroll: true });
}

function renderDates(days) {
  const empty = !days.length;
  for (const label of dateRangeLabels) label.hidden = empty;
  heroIndex.hidden = empty;
  itineraryDates.hidden = empty;
  dayNav.hidden = empty;
  if (empty) return;
  const first = days[0].date;
  const last = days.at(-1).date;
  const sameMonth = first.slice(0, 7) === last.slice(0, 7);
  const multipleYears = spansYears(days);
  const left = sameMonth ? first.slice(-2) : formatDate(first, { day: '2-digit', month: 'short', year: multipleYears ? 'numeric' : undefined });
  const right = formatDate(last, { day: '2-digit', month: 'long', year: 'numeric' });
  const firstMonth = formatDate(first, { month: 'long', year: multipleYears ? 'numeric' : undefined });
  const lastMonth = formatDate(last, { month: 'long', year: 'numeric' });
  for (const label of dateRangeLabels) label.textContent = (left + ' — ' + right).toUpperCase();
  itineraryDates.textContent = (sameMonth ? lastMonth : firstMonth + ' – ' + lastMonth) + ' · Local times';
  heroIndex.textContent = '01 / ' + String(days.length).padStart(2, '0');
  dayNav.classList.toggle('multiple-months', !sameMonth);
}

function renderAccount() {
  const shared = repository?.mode === 'shared';
  account.hidden = !shared || !authReady;
  accountStatus.textContent = authMessage;
  accountStatus.hidden = !authMessage;
  signIn.hidden = !shared || !authReady || Boolean(session);
  signOutButton.hidden = !shared || !session;
}

function render() {
  renderAccount();
  for (const button of addButtons) button.hidden = !snapshot || !canEdit;
  if (!snapshot) return;
  const { days, stays } = snapshot;
  const multipleYears = days.length > 0 && spansYears(days);
  renderDates(days);
  dayNav.innerHTML = days.map((day, index) => {
    const date = escapeHtml(fullDayLabel(day.date, multipleYears));
    const month = formatDate(day.date, { month: 'short' }).toUpperCase();
    const monthLabel = multipleYears ? `${month} ’${day.date.slice(2, 4)}` : month;
    return `<button type="button" class="day-button" data-day="${escapeHtml(day.id)}" aria-label="${date}: ${escapeHtml(day.label)}, day ${index + 1}" aria-controls="day-content" aria-pressed="false"><span class="day-button-number">${escapeHtml(day.number)}<span>${escapeHtml(monthLabel)}</span></span><span class="day-button-copy"><span class="weekday-full">${escapeHtml(day.weekday)}</span><span class="weekday-short" aria-hidden="true">${escapeHtml(day.weekday.slice(0, 3))}</span><strong>${escapeHtml(day.label)}</strong></span></button>`;
  }).join('');
  staysList.innerHTML = Object.entries(stays).sort(([, a], [, b]) => Number(a.number) - Number(b.number)).map(([id, record]) => {
    const stay = stayDetails(record);
    const { dates, summary } = stayLabels(stay);
    return `<article class="stay-card"><div class="stay-card-top"><span class="eyebrow">${escapeHtml(dates)}</span><span class="stay-number">${escapeHtml(stay.number)}</span></div><div><p class="stay-area">${escapeHtml(summary)}</p><h3>${escapeHtml(stay.name)}</h3><p class="stay-note">${escapeHtml(stay.note)}</p></div><div class="stay-actions">${mapLink(stay)}${canEdit ? editButton('stay', id, 'Edit hotel') : ''}</div></article>`;
  }).join('') || '<p class="itinerary-empty">No hotels added.</p>';
  if (!days.length) {
    selectedDay = '';
    content.innerHTML = '<p class="itinerary-empty">No days planned.</p>';
    return;
  }
  const linkedDay = days.find(day => day.id === location.hash.slice(1));
  const currentDay = days.find(day => day.id === selectedDay);
  showDay((linkedDay || currentDay || days[0]).id);
  if (linkedDay && scrollToLinkedDay) {
    scrollToLinkedDay = false;
    document.querySelector('#itinerary').scrollIntoView({ behavior: 'instant', block: 'start' });
    document.querySelector('#day-title').scrollIntoView({ behavior: 'instant', block: 'nearest' });
  }
}

function updateStatus(saved = false) {
  const updated = snapshot?.updatedAt && new Date(snapshot.updatedAt).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
  let message = '';
  if (repository?.mode === 'preview') message = 'Local preview · Changes are saved in this browser.';
  if (repository?.mode === 'preview' && !navigator.onLine) message = 'Offline · Showing the plan saved in this browser.';
  if (repository?.mode === 'shared' && updated) message = 'Last updated ' + updated;
  syncStatus.textContent = [saved && 'Changes saved.', message].filter(Boolean).join(' ');
  syncStatus.hidden = !syncStatus.textContent;
}

function setEditAccess(allowed, message = '') {
  authMessage = message;
  if (canEdit !== allowed) {
    canEdit = allowed;
    if (!allowed) clearEditor();
    render();
  } else {
    renderAccount();
  }
  if (revealAuthResult && (allowed || message)) {
    revealAuthResult = false;
    if (message) accountStatus.focus();
  }
}

function acceptSnapshot(value) {
  if (!isCurrentItinerary(value)) throw new Error('The shared itinerary is unavailable.');
  if (snapshot && (value.revision < snapshot.revision ||
      (value.revision === snapshot.revision && value.updatedAt === snapshot.updatedAt))) return;
  snapshot = value;
  render();
}

function showLoadError(message) {
  if (snapshot) return;
  const notice = content.querySelector('p');
  notice.textContent = message;
}

async function refreshItinerary() {
  if (repository?.mode !== 'shared') return;
  const request = ++loadRequest;
  try {
    if (!navigator.onLine) throw new Error('Offline');
    const value = await repository.load();
    if (request !== loadRequest) return;
    acceptSnapshot(value);
    updateStatus();
  } catch {
    if (request !== loadRequest) return;
    showLoadError(navigator.onLine ? 'Could not load the itinerary. Refresh the page to try again.' : 'Connect to the internet to load the itinerary.');
  }
}

async function refreshEditAccess() {
  if (repository?.mode !== 'shared' || signingOut) return;
  const request = ++accessRequest;
  if (!session) {
    setEditAccess(false);
    return;
  }
  if (!navigator.onLine) {
    setEditAccess(false, 'Connect to the internet to edit.');
    return;
  }
  try {
    const allowed = await repository.getEditor(session);
    if (request !== accessRequest) return;
    setEditAccess(allowed, allowed ? '' : 'This Google account can view the itinerary. Editing is limited to approved accounts.');
  } catch {
    if (request === accessRequest) setEditAccess(false, 'Could not check editing access. Refresh the page to try again.');
  }
}

function setSession(nextSession) {
  const changed = session?.user.id !== nextSession?.user.id;
  session = nextSession;
  authReady = true;
  if (changed) setEditAccess(false);
  return refreshEditAccess();
}

async function startEditing(kind, id) {
  if (!snapshot || !canEdit) return;
  let focusSelector;
  const focus = () => focusSelector ? document.querySelector(focusSelector) :
    [...document.querySelectorAll('[data-edit]')].find(button => button.dataset.edit === kind && button.dataset.id === id);
  if (!navigator.onLine) {
    showEditorNotice('Connect to the internet to save changes.', focus);
    return;
  }
  const { revision } = snapshot;
  const editorId = session?.user.id;
  async function save(change) {
    if (!canEdit || session?.user.id !== editorId) throw new Error('Sign in with an approved Google account to edit.');
    if (!navigator.onLine) throw new Error('Connect to the internet to save changes.');
    try {
      const dayIndex = snapshot.days.findIndex(day => day.id === change.id);
      const saved = await repository.save(revision, change);
      acceptSnapshot(saved);
      if (!canEdit || session?.user.id !== editorId) return;
      if (change.kind === 'add-day') {
        focusSelector = '#day-title';
        selectDay(change.id);
      } else if (change.kind === 'delete-day') {
        const adjacent = snapshot.days[Math.min(dayIndex, snapshot.days.length - 1)];
        focusSelector = adjacent ? '#day-title' : '[data-edit="add-day"]';
        if (adjacent) selectDay(adjacent.id);
        else history.replaceState(null, '', '#itinerary');
      } else if (change.kind === 'delete-stay') {
        focusSelector = '[data-edit="add-stay"]';
      }
      updateStatus(true);
    } catch (error) {
      if (error.code === '40001') acceptSnapshot(await repository.load());
      if (error.code === '42501') await refreshEditAccess();
      throw error;
    }
  }
  switch (kind) {
    case 'add-day': openNewDayEditor(snapshot, save, focus); break;
    case 'day': openDayEditor(snapshot, snapshot.days.find(day => day.id === id), save, focus); break;
    case 'add-stay': openStayEditor({}, '', save, focus); break;
    case 'stay': openStayEditor(
      stayDetails(snapshot.stays[id]), id, save, focus, snapshot.days.filter(day => day.stay === id).length,
    ); break;
  }
}

function selectDay(id) {
  scrollToLinkedDay = false;
  history.replaceState(null, '', `#${id}`);
  showDay(id, true);
  document.querySelector('#day-title').scrollIntoView({ block: 'nearest' });
}

dayNav.addEventListener('click', event => {
  const button = event.target.closest('button[data-day]');
  if (button) selectDay(button.dataset.day);
});
content.addEventListener('click', event => {
  if (event.target.closest('[data-choose-day]')) {
    dayNav.focus({ preventScroll: true });
    dayNav.scrollIntoView({ block: 'start' });
    return;
  }
  const button = event.target.closest('button[data-select]');
  if (button?.dataset.select) selectDay(button.dataset.select);
});

document.addEventListener('click', event => {
  const button = event.target.closest('[data-edit]');
  if (button) void startEditing(button.dataset.edit, button.dataset.id);
});
signIn.addEventListener('click', async () => {
  signIn.disabled = true;
  try {
    await repository.signInWithGoogle();
  } catch {
    authMessage = 'Could not start Google sign-in. Try again.';
    renderAccount();
    signIn.disabled = false;
  }
});
window.addEventListener('pageshow', event => {
  if (event.persisted) {
    signIn.disabled = false;
    void refreshItinerary();
    void refreshEditAccess();
  }
});
window.addEventListener('pagehide', event => {
  if (event.persisted && repository?.mode === 'shared') {
    accessRequest += 1;
    setEditAccess(false);
  }
});

async function signOut() {
  signingOut = true;
  accessRequest += 1;
  signOutButton.disabled = true;
  setEditAccess(false, 'Signing out…');
  try {
    await repository.signOut();
    signingOut = false;
    await setSession(null);
    signIn.focus();
  } catch {
    setEditAccess(false, 'Could not sign out. Try again.');
  } finally {
    signingOut = false;
    signOutButton.disabled = false;
  }
}
signOutButton.addEventListener('click', signOut);

function syncHash() {
  const id = location.hash.slice(1);
  if (snapshot?.days.some(day => day.id === id)) showDay(id);
}
window.addEventListener('hashchange', syncHash);
async function start() {
  repository = await createRepository();
  if (repository.mode === 'preview') {
    canEdit = true;
    snapshot = repository.load();
    render();
    updateStatus();
    repository.onPreviewChange(value => {
      snapshot = value;
      render();
    });
  }
  if (repository.mode === 'shared') {
    void refreshItinerary();
    repository.onSessionChange(nextSession => { void setSession(nextSession); });
    await repository.getSession().then(
      setSession,
      error => {
        authReady = true;
        setEditAccess(false, error.message || 'Could not complete Google sign-in. Try again.');
      },
    );
  }
  if (repository.mode === 'static') {
    showLoadError('The itinerary has not been configured for this build.');
  }
}

window.addEventListener('online', () => { void refreshItinerary(); void refreshEditAccess(); updateStatus(); });
window.addEventListener('offline', () => { void refreshItinerary(); void refreshEditAccess(); updateStatus(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    void refreshItinerary();
    if (session) void refreshEditAccess();
  }
});
void start().catch(error => {
  showLoadError('Could not start the itinerary. Refresh the page to try again.');
  console.error('Itinerary setup failed:', error.message);
});
