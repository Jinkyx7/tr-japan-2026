import { config } from './site-config.js';

const tripId = 'tokyo-winter-2026';

export const safeText = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

export function formatDate(date, options) {
  return new Date(date).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
}

export function formatDayLabel(date, { day = '2-digit', month = 'long', year } = {}) {
  return formatDate(date, { weekday: 'long' }) + ', ' + formatDate(date, { day, month, year });
}

export function nextDayDate(date) {
  const day = new Date(date);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.getUTCFullYear() > 9999 ? '' : day.toISOString().slice(0, 10);
}

export function stayDetails(stay) {
  const areaFromSummary = stay.nights?.match(/ · (.+)$/)?.[1];
  return { ...stay, area: stay.area ?? areaFromSummary ?? '' };
}

export function stayNights(checkIn, checkOut) {
  if (!checkIn || !checkOut) return null;
  return (Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000;
}

export function legacyStayNights(stay) {
  const original = stay.nights || '';
  return original === stay.area ? '' : original.split(' · ')[0];
}

export function stayLabels(stay) {
  const { checkIn, checkOut, area } = stay;
  const nights = stayNights(checkIn, checkOut);
  const label = (date, year) => formatDate(date, { day: '2-digit', month: 'short', year: year ? 'numeric' : undefined });
  let dates = stay.dates || '';
  let duration = legacyStayNights(stay);
  if (checkIn && checkOut) {
    const sameMonth = checkIn.slice(0, 7) === checkOut.slice(0, 7);
    const differentYears = checkIn.slice(0, 4) !== checkOut.slice(0, 4);
    dates = (sameMonth ? checkIn.slice(-2) : label(checkIn, differentYears)) + '–' + label(checkOut, differentYears);
    duration = nights === 1 ? '1 night' : nights + ' nights';
  } else if (checkIn || checkOut) {
    dates = checkIn ? 'From ' + label(checkIn) : 'Until ' + label(checkOut);
    duration = '';
  }
  return { dates: dates.toUpperCase(), summary: [duration, area].filter(Boolean).join(' · ') };
}

export function mapHref(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {
    return '';
  }
  return '';
}

export function mapsUrl(query) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function isCurrentItinerary(value) {
  return Number.isInteger(value?.revision) && Array.isArray(value.days) && value.stays;
}

function conflict() {
  return Object.assign(new Error('The plan was updated elsewhere. Close the editor and reopen it to try again.'), {
    code: '40001',
  });
}

export async function createRepository() {
  if (config.supabaseUrl && config.supabaseKey) {
    try {
      localStorage.removeItem('itinerary:snapshot:' + config.supabaseUrl + ':' + tripId);
    } catch {
      // The itinerary can still load when browser storage is disabled.
    }
    const { createClient } = await import('./vendor/supabase.js');
    const client = createClient(config.supabaseUrl, config.supabaseKey, {
      auth: { flowType: 'pkce', detectSessionInUrl: false },
    });
    async function query(name, args) {
      const { data, error } = await client.rpc(name, { p_trip_id: tripId, ...args });
      if (error?.code === '40001') throw conflict();
      if (error) throw error;
      return data;
    }
    return {
      mode: 'shared',
      load: () => query('get_itinerary'),
      save: (revision, change) => query('save_itinerary', { p_revision: revision, p_change: change }),
      async getEditor(session) {
        return Boolean(session && await query('can_edit_itinerary'));
      },
      async getSession() {
        const url = new URL(location.href);
        const fragment = new URLSearchParams(url.hash.slice(1));
        const code = url.searchParams.get('code');
        const authError = url.searchParams.has('error') || fragment.has('error');
        if (code || authError) {
          for (const name of ['code', 'error', 'error_code', 'error_description']) url.searchParams.delete(name);
          if (fragment.has('error')) url.hash = '';
          history.replaceState(history.state, '', url);
          if (authError) throw new Error('Google sign-in did not complete. Choose an approved Google account and try again.');
          const { data, error } = await client.auth.exchangeCodeForSession(code);
          if (error) throw new Error('Google sign-in did not complete. Start again from this browser.');
          return data.session;
        }
        const { data: { session }, error } = await client.auth.getSession();
        if (error) throw error;
        return session;
      },
      onSessionChange(callback) {
        client.auth.onAuthStateChange((event, session) => {
          if (event !== 'INITIAL_SESSION') setTimeout(() => callback(session));
        });
      },
      async signInWithGoogle() {
        const { error } = await client.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: location.origin + '/', queryParams: { prompt: 'select_account' } },
        });
        if (error) throw error;
      },
      async signOut() {
        const { error } = await client.auth.signOut({ scope: 'local' });
        if (error) throw error;
      },
    };
  }

  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (!config.localPreview || !local) return { mode: 'static' };

  const { initialItinerary, demoStays, migratePreviewSnapshot } = await import('./data.js');
  const longPreview = new URLSearchParams(location.search).get('demo') === '35-days';
  const previewKey = 'itinerary:local-preview:' + tripId + (longPreview ? ':35-days' : '');
  const seed = withDemoStays({ ...initialItinerary, days: [...initialItinerary.days] });

  function nextStayNumber(stays) {
    return Math.max(0, ...Object.values(stays).map(stay => Number(stay.number))) + 1;
  }

  function withDemoStays(snapshot) {
    if (!longPreview || snapshot.demoStaysAdded) return snapshot;
    const needed = Math.max(0, 5 - Object.keys(snapshot.stays).length);
    const firstNumber = nextStayNumber(snapshot.stays);
    const samples = Object.entries(demoStays).filter(([id]) => !Object.hasOwn(snapshot.stays, id)).slice(0, needed);
    const additions = Object.fromEntries(samples.map(([id, stay], index) => [
      id, { ...stay, number: String(firstNumber + index).padStart(2, '0') },
    ]));
    return { ...snapshot, stays: { ...snapshot.stays, ...additions }, demoStaysAdded: true };
  }

  function previewDay(id, day) {
    return { ...day, id, number: day.date.slice(-2), weekday: formatDate(day.date, { weekday: 'long' }), items: [] };
  }

  if (longPreview) {
    while (seed.days.length < 35) {
      const date = nextDayDate(seed.days.at(-1).date);
      seed.days.push(previewDay(date, { date, label: 'Test day ' + (seed.days.length + 1) }));
    }
  }

  function load() {
    try {
      const value = JSON.parse(localStorage.getItem(previewKey));
      if (isCurrentItinerary(value)) return withDemoStays(migratePreviewSnapshot(value));
    } catch {
      // The bundled preview also works without browser storage.
    }
    return seed;
  }
  function save(revision, change) {
    const snapshot = structuredClone(load());
    if (snapshot.revision !== revision) throw conflict();
    if (change.kind === 'add-day') {
      const { date } = change.day;
      if (snapshot.days.some(day => day.date === date)) {
        throw new Error('There is already an itinerary day for this date.');
      }
      snapshot.days.push(previewDay(change.id, change.day));
      snapshot.days.sort((first, second) => first.date.localeCompare(second.date));
    } else if (change.kind === 'add-stay') {
      const number = nextStayNumber(snapshot.stays);
      snapshot.stays[change.id] = { ...change.stay, number: String(number).padStart(2, '0') };
    } else if (change.kind === 'delete-day') {
      snapshot.days = snapshot.days.filter(day => day.id !== change.id);
    } else if (change.kind === 'delete-stay') {
      delete snapshot.stays[change.id];
      for (const day of snapshot.days) {
        if (day.stay === change.id) day.stay = null;
      }
    } else if (change.kind === 'day') {
      const day = snapshot.days.find(entry => entry.id === change.id);
      Object.assign(day, change.day, { items: [] });
      for (const { dayId, ...item } of change.items) {
        snapshot.days.find(entry => entry.id === dayId).items.push(item);
      }
    } else {
      Object.assign(snapshot.stays[change.id], change.stay);
    }
    snapshot.revision += 1;
    snapshot.updatedAt = new Date().toISOString();
    localStorage.setItem(previewKey, JSON.stringify(snapshot));
    return snapshot;
  }

  return {
    mode: 'preview',
    load,
    save(revision, change) {
      if (navigator.locks) {
        return navigator.locks.request(previewKey, () => save(revision, change));
      }
      return save(revision, change);
    },
    onPreviewChange(callback) {
      window.addEventListener('storage', event => {
        if (event.key === previewKey) callback(load());
      });
    },
  };
}
