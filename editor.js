import { formatDayLabel, legacyStayNights, mapHref, nextDayDate, safeText as text, stayLabels, stayNights } from './itinerary.js';

const dialog = document.querySelector('#editor-dialog');
const heading = dialog.querySelector('h2');
const body = dialog.querySelector('.editor-body');
let dirty = false;
let busy = false;
let returnFocus;

function closeEditor() {
  if (busy || (dirty && !window.confirm('Discard your unsaved changes?'))) return;
  dialog.close();
}

export function clearEditor() {
  returnFocus = undefined;
  dirty = false;
  if (dialog.open) dialog.close();
  heading.textContent = '';
  body.replaceChildren();
}

dialog.querySelector('.editor-close').addEventListener('click', closeEditor);
dialog.addEventListener('cancel', event => {
  event.preventDefault();
  closeEditor();
});
dialog.addEventListener('close', () => {
  if (!dialog.open) {
    body.replaceChildren();
    returnFocus?.()?.focus();
  }
});

function open(title, markup, focus) {
  dirty = false;
  busy = false;
  returnFocus = focus;
  heading.textContent = title;
  body.innerHTML = markup;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

function input(label, name, value, attributes = '') {
  return `<label>${label}<input name="${name}" value="${text(value)}" ${attributes}></label>`;
}

function notes(value) {
  return `<label>Notes<textarea name="note" rows="2" maxlength="1200">${text(value)}</textarea></label>`;
}

function maps(value, hotel = false) {
  const help = hotel ? '<p class="editor-hint" id="hotel-map-help">Leave blank to search by hotel name. A direct Google Maps link takes priority.</p>' : '';
  return input('Map search', 'query', value.query, hotel ? 'maxlength="300" aria-describedby="hotel-map-help"' : 'maxlength="300"') +
    help +
    input('Google Maps link', 'mapUrl', value.mapUrl, 'type="url" maxlength="2000" placeholder="https://…"');
}

function pending(value) {
  return `<label class="editor-checkbox"><input type="checkbox" name="uncertain" ${value ? 'checked' : ''}>To confirm</label>`;
}

function option(value, label, selected) {
  return `<option value="${text(value)}" ${value === selected ? 'selected' : ''}>${text(label)}</option>`;
}

function footer(label, deleteLabel) {
  return `<div class="editor-footer">
    <p class="editor-message" role="status"></p>
    <div class="editor-footer-actions">
      <button class="editor-primary" type="submit">${label}</button>
      ${deleteLabel ? `<button class="text-button editor-delete" type="submit" value="delete" formnovalidate>${deleteLabel}</button>` : ''}
    </div>
  </div>`;
}

function readFields(container) {
  const values = {};
  for (const field of container.querySelectorAll('[name]')) {
    if (field.type === 'checkbox') {
      values[field.name] = field.checked;
      continue;
    }
    const value = field.value.trim();
    if (field.required && !value) {
      const row = field.closest('details');
      if (row) row.open = true;
      field.setCustomValidity('Enter a value for this field.');
      field.reportValidity();
      throw new Error('Complete the required fields.');
    }
    if (field.name === 'mapUrl' && value && !mapHref(value)) {
      const row = field.closest('details');
      if (row) row.open = true;
      field.setCustomValidity('Enter a secure link beginning with https://.');
      field.reportValidity();
      throw new Error('Check the Google Maps link.');
    }
    values[field.name] = value;
  }
  return values;
}

function bindForm(form, submit) {
  form.addEventListener('invalid', event => {
    const row = event.target.closest('details');
    if (row) row.open = true;
  }, true);
  form.addEventListener('input', event => {
    event.target.setCustomValidity?.('');
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const button = event.submitter || form.querySelector('[type=submit]');
    const message = form.querySelector('.editor-message');
    const label = button.textContent;
    message.textContent = '';
    busy = true;
    button.disabled = true;
    button.textContent = 'Working…';
    const enabled = [];
    try {
      const result = submit(button);
      if (button.formNoValidate || !form.querySelector(':invalid')) {
        for (const control of form.elements) {
          if (control.disabled) continue;
          enabled.push(control);
          control.disabled = true;
        }
      }
      await result;
    } catch (error) {
      message.textContent = error.message || 'Something went wrong. Try again.';
    } finally {
      busy = false;
      for (const control of enabled) control.disabled = false;
      button.disabled = false;
      button.textContent = label;
    }
  });
}

export function showEditorNotice(message, focus) {
  open('Edit itinerary', `<p>${text(message)}</p><div class="editor-footer"><span></span><button type="button" class="editor-primary">Done</button></div>`, focus);
  body.querySelector('button').addEventListener('click', closeEditor);
}

const namedTimes = new Map([
  ['all day', -1],
  ['midnight', 0],
  ['morning', 6 * 60],
  ['noon', 12 * 60],
  ['afternoon', 12 * 60],
  ['evening', 18 * 60],
]);

function timeInMinutes(label) {
  const time = label.trim().toLowerCase();
  if (namedTimes.has(time)) return namedTimes.get(time);
  const match = time.match(/^(\d{1,2})(?::([0-5]\d))?\s*(?:([ap])\.?m\.?)?$/);
  if (!match) return 24 * 60;
  const [, hour, minutes = '0', period] = match;
  const hours = Number(hour);
  if (period && (hours < 1 || hours > 12)) return 24 * 60;
  if (hours > 23) return 24 * 60;
  const localHour = period ? hours % 12 + (period === 'p' ? 12 : 0) : hours;
  return localHour * 60 + Number(minutes);
}

function activityFields(item, day, days) {
  const title = item.title || 'New activity';
  return `<li class="editor-activity" data-id="${text(item.id)}">
    <details>
      <summary><span>${text(item.time || 'Time TBD')}</span><span>${text(title)}</span></summary>
      <div class="editor-fields">
        ${input('Activity', 'title', item.title, 'required maxlength="160"')}
        <div class="editor-columns">
          ${input('Time', 'time', item.time, 'maxlength="40" placeholder="Time TBD" list="itinerary-times"')}
          <label>Day<select name="dayId" aria-label="Day">${days.map(entry => option(entry.id, formatDayLabel(entry.date, { day: 'numeric', month: 'short', year: 'numeric' }), day.id)).join('')}</select></label>
        </div>
        ${notes(item.note)}
        ${maps(item)}
        ${pending(item.uncertain)}
        <button type="button" class="text-button remove-activity" data-action="remove">Remove activity</button>
      </div>
    </details>
    <div class="editor-order-actions">
      <button type="button" class="editor-order-button" data-action="up" aria-label="Move ${text(title)} up">↑</button>
      <button type="button" class="editor-order-button" data-action="down" aria-label="Move ${text(title)} down">↓</button>
    </div>
  </li>`;
}

function dayFields(day, stays) {
  return `<div class="editor-columns">
      ${input('Day title', 'label', day.label, 'required maxlength="120"')}
      ${input('Area', 'area', day.area, 'maxlength="120"')}
    </div>
    ${notes(day.note)}
    <label>Hotel<select name="stay" aria-label="Hotel">${option('', 'No hotel', day.stay || '')}
      ${Object.entries(stays).map(([id, stay]) => option(id, stay.name, day.stay)).join('')}
    </select></label>`;
}

export function openNewDayEditor(snapshot, save, focus) {
  const lastDay = snapshot.days.at(-1);
  const date = lastDay ? nextDayDate(lastDay.date) : '';
  open('Add day', `<form><div class="editor-fields">
    ${input('Date', 'date', date, 'type="date" required min="0001-01-01" max="9999-12-31"')}
    ${dayFields({}, snapshot.stays)}
    </div>${footer('Save day')}</form>`, focus);
  const form = body.querySelector('form');
  form.addEventListener('input', () => { dirty = true; });
  bindForm(form, async () => {
    const day = readFields(form);
    if (snapshot.days.some(entry => entry.date === day.date)) {
      form.elements.date.setCustomValidity('There is already an itinerary day for this date.');
      form.elements.date.reportValidity();
      throw new Error(form.elements.date.validationMessage);
    }
    await save({ kind: 'add-day', id: day.date, day });
    dialog.close();
  });
}

export function openDayEditor(snapshot, day, save, focus) {
  const title = formatDayLabel(day.date, { day: 'numeric', month: 'short' });
  open('Edit ' + title, `<form>
    <div class="editor-fields day-fields">${dayFields(day, snapshot.stays)}</div>
    <div class="editor-timeline-heading">
      <h3>Activities</h3>
      <div class="editor-timeline-actions">
        <button type="button" class="edit-trigger sort-activities">Sort by time</button>
        <button type="button" class="edit-trigger add-activity">Add activity</button>
      </div>
    </div>
    <datalist id="itinerary-times"><option>Morning</option><option>Afternoon</option><option>Evening</option><option>All day</option><option>Time TBD</option></datalist>
    <p class="editor-order-status" role="status"></p>
    <ol class="editor-activities" role="list">${day.items.map(item => activityFields(item, day, snapshot.days)).join('')}</ol>
    ${footer('Save changes', 'Delete day')}</form>`, focus);
  const form = body.querySelector('form');
  const activities = form.querySelector('.editor-activities');
  const add = form.querySelector('.add-activity');
  const sort = form.querySelector('.sort-activities');
  const orderStatus = form.querySelector('.editor-order-status');

  function updateOrderingControls() {
    sort.disabled = activities.children.length < 2;
    for (const row of activities.children) {
      row.querySelector('[data-action=up]').disabled = !row.previousElementSibling;
      row.querySelector('[data-action=down]').disabled = !row.nextElementSibling;
    }
  }

  updateOrderingControls();
  form.addEventListener('input', event => {
    dirty = true;
    const row = event.target.closest('.editor-activity');
    if (!row) return;
    const title = row.querySelector('[name=title]').value.trim() || 'New activity';
    row.querySelector('summary').firstElementChild.textContent = row.querySelector('[name=time]').value.trim() || 'Time TBD';
    row.querySelector('summary').lastElementChild.textContent = title;
    row.querySelector('[data-action=up]').setAttribute('aria-label', 'Move ' + title + ' up');
    row.querySelector('[data-action=down]').setAttribute('aria-label', 'Move ' + title + ' down');
  });
  sort.addEventListener('click', () => {
    if (busy) return;
    const rows = [...activities.children];
    const sorted = rows.map(row => ({ row, time: timeInMinutes(row.querySelector('[name=time]').value) }))
      .sort((first, second) => first.time - second.time).map(entry => entry.row);
    if (sorted.some((row, index) => row !== rows[index])) {
      activities.append(...sorted);
      dirty = true;
      updateOrderingControls();
      orderStatus.textContent = 'Activities sorted by time.';
    } else {
      orderStatus.textContent = 'Activities are already in time order.';
    }
  });
  add.addEventListener('click', () => {
    if (busy) return;
    activities.insertAdjacentHTML('beforeend', activityFields({ id: crypto.randomUUID() }, day, snapshot.days));
    const row = activities.lastElementChild;
    row.querySelector('details').open = true;
    row.querySelector('[name=title]').focus();
    dirty = true;
    updateOrderingControls();
  });
  activities.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (!button || busy) return;
    const row = button.closest('.editor-activity');
    const previous = row.previousElementSibling;
    const next = row.nextElementSibling;
    switch (button.dataset.action) {
      case 'up': previous.before(row); break;
      case 'down': next.after(row); break;
      case 'remove': row.remove(); break;
    }
    dirty = true;
    updateOrderingControls();
    if (row.isConnected) {
      const title = row.querySelector('summary').lastElementChild.textContent;
      const position = [...activities.children].indexOf(row) + 1;
      orderStatus.textContent = title + ' moved to position ' + position + ' of ' + activities.children.length + '.';
      (button.disabled ? row.querySelector('summary') : button).focus();
    } else {
      ((next || previous)?.querySelector('summary') || add).focus();
    }
  });
  bindForm(form, async button => {
    if (button.value === 'delete') {
      const count = day.items.length;
      const activityNotice = count ? ' This also removes ' + count + (count === 1 ? ' activity.' : ' activities.') : '';
      if (!window.confirm('Delete ' + title + '?' + activityNotice)) return;
      await save({ kind: 'delete-day', id: day.id });
      dialog.close();
      return;
    }
    const fields = readFields(form.querySelector('.day-fields'));
    const items = Array.from(activities.children, row => {
      const item = readFields(row);
      return { ...item, id: row.dataset.id, time: item.time || 'Time TBD' };
    });
    await save({ kind: 'day', id: day.id, day: fields, items });
    dialog.close();
  });
}

export function openStayEditor(stay, id, save, focus, assignedDays = 0) {
  const adding = !id;
  const stayId = id || crypto.randomUUID();
  const dateAttrs = 'type="date" min="0001-01-01" max="9999-12-31"';
  open(adding ? 'Add hotel' : 'Edit hotel', `<form><div class="editor-fields">
    ${input('Hotel name', 'name', stay.name, 'required maxlength="160"')}
    <div class="editor-columns">
      ${input('Check-in', 'checkIn', stay.checkIn, dateAttrs)}
      ${input('Check-out', 'checkOut', stay.checkOut, dateAttrs + ' aria-describedby="hotel-date-error"')}
    </div>
    <p id="hotel-date-error" class="editor-message" hidden>Check-out must be after check-in.</p>
    ${!stay.checkIn && !stay.checkOut && stay.dates ? `<p class="editor-hint">Previously saved dates: ${text(stay.dates)}</p>` : ''}
    <div class="editor-hotel-details">
      ${input('Area', 'area', stay.area, 'maxlength="100"')}
      <label>Nights<output for="hotel-check-in hotel-check-out" aria-label="Nights">—</output></label>
    </div>
    ${notes(stay.note)}
    ${maps(stay, true)}
    ${pending(stay.uncertain)}
    </div>${footer('Save hotel', adding ? '' : 'Delete hotel')}</form>`, focus);
  const form = body.querySelector('form');
  const { checkIn, checkOut, name, query } = form.elements;
  checkIn.id = 'hotel-check-in';
  checkOut.id = 'hotel-check-out';
  const nightCount = form.querySelector('output');
  const dateError = form.querySelector('#hotel-date-error');

  function updateNights() {
    const count = stayNights(checkIn.value, checkOut.value);
    const invalid = count !== null && count <= 0;
    dateError.hidden = !invalid;
    checkOut.setCustomValidity(invalid ? dateError.textContent : '');
    nightCount.value = count > 0 ? String(count) : '—';
  }

  bindForm(form, async button => {
    if (button.value === 'delete') {
      const assignmentNotice = assignedDays ? ' This also clears its assignment from ' + assignedDays + (assignedDays === 1 ? ' day.' : ' days.') : '';
      if (!window.confirm('Delete ' + stay.name + '?' + assignmentNotice)) return;
      await save({ kind: 'delete-stay', id: stayId });
      dialog.close();
      return;
    }
    const fields = readFields(form);
    const retainLegacyDates = !fields.checkIn && !fields.checkOut && !stay.checkIn && !stay.checkOut;
    const labels = stayLabels({
      ...fields,
      dates: retainLegacyDates ? stay.dates : '',
      nights: retainLegacyDates ? legacyStayNights(stay) : '',
    });
    await save({
      kind: adding ? 'add-stay' : 'stay',
      id: stayId,
      stay: {
        ...fields,
        dates: retainLegacyDates ? stay.dates || '' : labels.dates,
        nights: [...labels.summary].slice(0, 100).join(''),
      },
    });
    dialog.close();
  });
  function updateSearchPlaceholder() {
    query.placeholder = name.value.trim() || 'Hotel name';
  }

  form.addEventListener('input', () => { dirty = true; updateNights(); });
  name.addEventListener('input', updateSearchPlaceholder);
  updateNights();
  updateSearchPlaceholder();
}
