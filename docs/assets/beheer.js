// Eross Running Club — beheerpagina (evenementen, velden, aanmeldingen).
(function () {
  'use strict';
  const { api, esc, fmtDate, fmtStamp, answerText, loading, errorBox } = window.Eross;

  const FIELD_TYPES = {
    text: 'Korte tekst',
    textarea: 'Lange tekst',
    number: 'Getal',
    date: 'Datum',
    select: 'Keuzelijst (dropdown)',
    radio: 'Eén keuze (rondjes)',
    checkboxes: 'Meerdere keuzes (vinkjes)',
    checkbox: 'Eén vinkje (bijv. akkoord)',
  };
  const OPTION_TYPES = ['select', 'radio', 'checkboxes'];
  const KEY = 'eross_session';
  let root, flashMsg = '', view = 0;
  // Is de pagina nog dezelfde als toen het laden begon? (anders niet meer tekenen)
  const stale = v => v !== view;

  /* ---------------- sessie en API ---------------- */

  const session = {
    get: () => sessionStorage.getItem(KEY),
    set: v => sessionStorage.setItem(KEY, v),
    clear: () => sessionStorage.removeItem(KEY),
  };

  async function adminApi(action, payload) {
    try {
      return await api(action, Object.assign({ session: session.get() }, payload || {}));
    } catch (err) {
      if (err.code === 'auth') {
        session.clear();
        flash(err.message);
        render();
      }
      throw err;
    }
  }

  function flash(msg) { flashMsg = msg; }
  function takeFlash() {
    const m = flashMsg;
    flashMsg = '';
    return m ? `<div class="flash">${esc(m)}</div>` : '';
  }

  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  function confirmThen(text, fn) {
    if (window.confirm(text)) fn();
  }

  // Knop tijdelijk uitzetten tijdens een actie
  async function busy(btn, fn) {
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Bezig…';
    try { await fn(); } finally {
      if (btn.isConnected) { btn.disabled = false; btn.textContent = label; }
    }
  }

  /* ---------------- router ---------------- */

  function render() {
    view++;
    document.getElementById('logoutBtn').hidden = !session.get();
    if (!session.get()) return viewLogin();
    const h = location.hash.replace(/^#\/?/, '');
    let m;
    if (h === 'nieuw') return viewEdit(null);
    if ((m = /^evenement\/([\w-]+)$/.exec(h))) return viewEdit(m[1]);
    if ((m = /^aanmeldingen\/([\w-]+)$/.exec(h))) return viewRegs(m[1]);
    return viewList();
  }

  /* ---------------- inloggen ---------------- */

  function viewLogin() {
    root.innerHTML = `
      <form class="card form narrow" id="loginForm">
        <h1>Beheer inloggen</h1>
        ${takeFlash()}
        <div class="formerror"></div>
        <label class="field">Wachtwoord<input type="password" name="password" autocomplete="current-password" required autofocus></label>
        <button class="btn primary" type="submit">Inloggen</button>
      </form>`;
    const form = root.querySelector('#loginForm');
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = form.querySelector('button');
      await busy(btn, async () => {
        try {
          const r = await api('login', { password: form.elements.password.value });
          session.set(r.session);
          render();
        } catch (err) {
          form.querySelector('.formerror').innerHTML = errorBox(err);
        }
      });
    });
  }

  /* ---------------- overzicht ---------------- */

  async function viewList() {
    const f = takeFlash();
    root.innerHTML = `${f}<div class="headrow"><h1>Evenementen</h1><a class="btn primary" href="#/nieuw">+ Nieuw evenement</a></div>${loading('Evenementen laden…')}`;
    const v = view;
    let data;
    try { data = await adminApi('adminEvents'); } catch (err) {
      if (!stale(v) && err.code !== 'auth') root.querySelector('.loading').outerHTML = errorBox(err);
      return;
    }
    if (stale(v)) return;
    const rows = data.events.map(ev => `
      <tr>
        <td><a href="#/evenement/${esc(ev.id)}"><strong>${esc(ev.title)}</strong></a><br>
          <span class="muted small">${esc(fmtDate(ev.starts_at)) || 'Geen datum'}</span></td>
        <td>${ev.published ? '<span class="badge on">Online</span>' : '<span class="badge off">Concept</span>'}</td>
        <td><a href="#/aanmeldingen/${esc(ev.id)}">${ev.reg_count}${ev.max_participants ? ' / ' + ev.max_participants : ''} aanmeldingen</a>
          ${ev.wait_count ? `<br><span class="muted small">+ ${ev.wait_count} op wachtlijst</span>` : ''}</td>
        <td><div class="actions">
          <a class="btn small" href="#/evenement/${esc(ev.id)}">Bewerken</a>
          <button class="btn small ${ev.published ? '' : 'primary'}" data-publish="${esc(ev.id)}" data-to="${ev.published ? '0' : '1'}">${ev.published ? 'Offline halen' : 'Online zetten'}</button>
          ${ev.published ? `<a class="btn small" href="evenement.html?e=${encodeURIComponent(ev.slug)}" target="_blank">Bekijk ↗</a>` : ''}
        </div></td>
      </tr>`).join('');
    root.innerHTML = `${f}
      <div class="headrow"><h1>Evenementen</h1><a class="btn primary" href="#/nieuw">+ Nieuw evenement</a></div>
      ${data.events.length
        ? `<div class="tablewrap"><table class="table"><thead><tr><th>Evenement</th><th>Status</th><th>Aanmeldingen</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
        : '<div class="card"><p>Nog geen evenementen. Maak je eerste evenement aan.</p></div>'}
      <form class="card form testmail" id="testForm">
        <h2>Testmail versturen</h2>
        <p class="muted small">Controleer of de mails aankomen. Gmail laat vandaag nog <strong>${esc(data.mailQuota)}</strong> mails toe (ongeveer 100 per dag).</p>
        <div class="formerror"></div>
        <div class="row"><label class="field">E-mailadres<input type="email" name="to" required></label><button class="btn" type="submit">Verstuur testmail</button></div>
      </form>`;

    root.querySelectorAll('[data-publish]').forEach(btn => btn.addEventListener('click', () => busy(btn, async () => {
      try {
        await adminApi('setPublished', { id: btn.dataset.publish, published: btn.dataset.to === '1' });
        flash(btn.dataset.to === '1' ? 'Het evenement staat nu online.' : 'Het evenement is offline gehaald.');
        render();
      } catch (err) { if (err.code !== 'auth') alert(err.message); }
    })));

    const tf = root.querySelector('#testForm');
    tf.addEventListener('submit', e => {
      e.preventDefault();
      busy(tf.querySelector('button'), async () => {
        try {
          await adminApi('testMail', { to: tf.elements.to.value });
          flash('Testmail verstuurd. Kijk in je inbox (en spammap).');
          render();
        } catch (err) { if (err.code !== 'auth') tf.querySelector('.formerror').innerHTML = errorBox(err); }
      });
    });
  }

  /* ---------------- evenement aanmaken / bewerken ---------------- */

  const EMPTY = { id: '', title: '', slug: '', description: '', location: '', starts_at: '', deadline: '',
    max_participants: null, waitlist_enabled: true, published: false, email_text: '', fields: [] };

  async function viewEdit(id) {
    let ev = EMPTY;
    if (id) {
      const v = view;
      root.innerHTML = loading('Evenement laden…');
      try { ev = (await adminApi('adminEvent', { id })).event; } catch (err) {
        if (!stale(v) && err.code !== 'auth') root.innerHTML = `<a class="back" href="#/">← Alle evenementen</a>${errorBox(err)}`;
        return;
      }
      if (stale(v)) return;
    }
    const isNew = !ev.id;
    const typeOptions = Object.entries(FIELD_TYPES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    root.innerHTML = `
      <a class="back" href="#/">← Alle evenementen</a>
      ${takeFlash()}
      <h1>${isNew ? 'Nieuw evenement' : 'Evenement bewerken'}</h1>
      <div class="formerror"></div>
      <form id="eventForm" class="form" novalidate>
        <section class="card">
          <h2>Gegevens</h2>
          <label class="field" data-field="title">Titel <span class="req">*</span><input name="title" value="${esc(ev.title)}" required></label>
          <label class="field" data-field="slug">Webadres
            <span class="help">De link wordt <code>evenement.html?e=<span id="slugPreview"></span></code>. Laat leeg om automatisch uit de titel te maken.</span>
            <input name="slug" value="${esc(ev.slug)}"></label>
          <label class="field">Omschrijving<textarea name="description" rows="6">${esc(ev.description)}</textarea>
            <span class="help">Lege regel = nieuwe alinea.</span></label>
          <div class="row">
            <label class="field half">Datum en tijd<input type="datetime-local" name="starts_at" value="${esc(ev.starts_at)}"></label>
            <label class="field half">Locatie<input name="location" value="${esc(ev.location)}"></label>
          </div>
          <div class="row">
            <label class="field half">Aanmelden kan tot (optioneel)<input type="datetime-local" name="deadline" value="${esc(ev.deadline)}"></label>
            <label class="field half" data-field="max_participants">Maximaal aantal deelnemers (optioneel)<input type="number" min="1" name="max_participants" value="${esc(ev.max_participants || '')}"></label>
          </div>
          <label class="choice"><input type="checkbox" name="waitlist_enabled"${ev.waitlist_enabled ? ' checked' : ''}> <span><strong>Wachtlijst</strong> — als het maximum bereikt is, kunnen mensen zich op de wachtlijst zetten. Komt er een plek vrij, dan schuift de eerste automatisch door en krijgt een e-mail.</span></label>
          <label class="choice"><input type="checkbox" name="published"${ev.published ? ' checked' : ''}> <span><strong>Online</strong> — het evenement is zichtbaar en mensen kunnen zich aanmelden.</span></label>
        </section>

        <section class="card">
          <h2>Bevestigingsmail</h2>
          <p class="muted">Deelnemers krijgen automatisch een e-mail met de gegevens van het evenement, hun antwoorden en een link om zich af te melden. Hier kun je er een eigen tekst aan toevoegen.</p>
          <label class="field">Extra tekst in de bevestigingsmail (optioneel)
            <textarea name="email_text" rows="4" placeholder="Bijv. Verzamelen bij de ingang. Neem water mee.">${esc(ev.email_text)}</textarea></label>
        </section>

        <section class="card">
          <h2>Aanmeldformulier</h2>
          <p class="muted">Deze velden staan altijd op het formulier: <strong>Voornaam*</strong>, <strong>Achternaam*</strong>, <strong>E-mailadres*</strong> en <strong>Telefoonnummer</strong> (optioneel). Hieronder voeg je extra velden toe voor dit evenement.</p>
          <div id="fieldList"></div>
          <div data-field="fields"></div>
          <button type="button" class="btn" id="addField">+ Veld toevoegen</button>
        </section>

        <div class="actionsbar">
          <button class="btn primary" type="submit">${isNew ? 'Evenement aanmaken' : 'Opslaan'}</button>
          ${!isNew && ev.published ? `<a class="btn" href="evenement.html?e=${encodeURIComponent(ev.slug)}" target="_blank">Bekijk aanmeldpagina ↗</a>` : ''}
          ${!isNew ? `<a class="btn" href="#/aanmeldingen/${esc(ev.id)}">Aanmeldingen</a>` : ''}
        </div>
      </form>
      ${!isNew ? '<div class="dangerzone"><button class="btn danger" id="deleteBtn">Evenement verwijderen</button></div>' : ''}`;

    const form = root.querySelector('#eventForm');
    const list = root.querySelector('#fieldList');

    function addRow(f) {
      const row = document.createElement('div');
      row.className = 'fieldrow';
      row.dataset.id = f.id || Math.random().toString(16).slice(2, 10);
      row.innerHTML = `
        <div class="fieldrow-main">
          <label class="field">Vraag / label<input data-k="label" placeholder="Bijv. In welke tempogroep loop je?"></label>
          <label class="field">Soort<select data-k="type">${typeOptions}</select></label>
          <label class="choice reqtoggle"><input type="checkbox" data-k="required"> Verplicht</label>
        </div>
        <label class="field">Toelichting (optioneel)<input data-k="help" placeholder="Kleine uitleg onder de vraag"></label>
        <label class="field opts">Keuzemogelijkheden <span class="help">één per regel</span><textarea data-k="options" rows="3"></textarea></label>
        <div class="fieldrow-tools">
          <button type="button" class="btn small" data-act="up" title="Omhoog">↑</button>
          <button type="button" class="btn small" data-act="down" title="Omlaag">↓</button>
          <button type="button" class="btn small danger" data-act="remove">Verwijderen</button>
        </div>`;
      const q = k => row.querySelector(`[data-k=${k}]`);
      q('label').value = f.label || '';
      q('type').value = f.type || 'text';
      q('required').checked = !!f.required;
      q('help').value = f.help || '';
      q('options').value = (f.options || []).join('\n');
      const sync = () => { row.querySelector('.opts').hidden = !OPTION_TYPES.includes(q('type').value); };
      q('type').addEventListener('change', sync);
      sync();
      row.addEventListener('click', e => {
        const act = e.target.dataset.act;
        if (act === 'remove') confirmThen('Dit veld verwijderen? Antwoorden die al gegeven zijn worden dan niet meer getoond.', () => { row.remove(); updateEmpty(); });
        if (act === 'up' && row.previousElementSibling) list.insertBefore(row, row.previousElementSibling);
        if (act === 'down' && row.nextElementSibling) list.insertBefore(row.nextElementSibling, row);
      });
      list.appendChild(row);
      updateEmpty();
      return row;
    }
    function updateEmpty() { list.classList.toggle('empty', !list.children.length); }

    (ev.fields || []).forEach(addRow);
    updateEmpty();
    root.querySelector('#addField').addEventListener('click', () => addRow({}).querySelector('[data-k=label]').focus());

    const slugify = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    const preview = root.querySelector('#slugPreview');
    const updatePreview = () => { preview.textContent = slugify(form.elements.slug.value) || slugify(form.elements.title.value) || 'mijn-evenement'; };
    form.elements.slug.addEventListener('input', updatePreview);
    form.elements.title.addEventListener('input', updatePreview);
    updatePreview();

    form.addEventListener('submit', e => {
      e.preventDefault();
      const el = form.elements;
      const payload = {
        id: ev.id,
        title: el.title.value, slug: el.slug.value, description: el.description.value,
        location: el.location.value, starts_at: el.starts_at.value, deadline: el.deadline.value,
        max_participants: el.max_participants.value, waitlist_enabled: el.waitlist_enabled.checked,
        published: el.published.checked, email_text: el.email_text.value,
        fields: [...list.children].map(row => {
          const q = k => row.querySelector(`[data-k=${k}]`);
          return {
            id: row.dataset.id, label: q('label').value.trim(), type: q('type').value,
            required: q('required').checked, help: q('help').value.trim(),
            options: q('options').value.split('\n').map(s => s.trim()).filter(Boolean),
          };
        }),
      };
      busy(form.querySelector('button[type=submit]'), async () => {
        form.querySelectorAll('.err').forEach(x => x.remove());
        root.querySelector('.formerror').innerHTML = '';
        try {
          const r = await adminApi('saveEvent', { event: payload });
          flash(isNew ? 'Evenement aangemaakt.' : 'Wijzigingen opgeslagen.');
          go(`#/evenement/${r.id}`);
        } catch (err) {
          if (err.code === 'auth') return;
          root.querySelector('.formerror').innerHTML = errorBox(err);
          Object.entries(err.errors || {}).forEach(([k, msg]) => {
            const box = form.querySelector(`[data-field="${k}"]`);
            if (!box) return;
            const span = document.createElement('span');
            span.className = 'err';
            span.textContent = msg;
            box.appendChild(span);
          });
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    });

    const del = root.querySelector('#deleteBtn');
    if (del) del.addEventListener('click', () => confirmThen('Weet je zeker dat je dit evenement én alle aanmeldingen wilt verwijderen?', () => busy(del, async () => {
      try {
        await adminApi('deleteEvent', { id: ev.id });
        flash('Evenement verwijderd.');
        go('#/');
      } catch (err) { if (err.code !== 'auth') alert(err.message); }
    })));
  }

  /* ---------------- aanmeldingen ---------------- */

  async function viewRegs(id) {
    const f = takeFlash();
    root.innerHTML = `<a class="back" href="#/">← Alle evenementen</a>${f}${loading('Aanmeldingen laden…')}`;
    const v = view;
    let data;
    try { data = await adminApi('registrations', { id }); } catch (err) {
      if (!stale(v) && err.code !== 'auth') root.querySelector('.loading').outerHTML = errorBox(err);
      return;
    }
    if (stale(v)) return;
    const ev = data.event;
    const regs = data.registrations;
    const confirmed = regs.filter(r => r.status === 'aangemeld');
    const waiting = regs.filter(r => r.status === 'wachtlijst');
    const cancelled = regs.filter(r => r.status === 'afgemeld');

    const table = (list, kind) => {
      const head = ['#', 'Naam', 'E-mail', 'Telefoon', ...ev.fields.map(x => x.label), kind === 'afgemeld' ? 'Afgemeld op' : 'Aangemeld op', '']
        .map(h => `<th>${esc(h)}</th>`).join('');
      const rows = list.map((r, i) => {
        const name = `${esc(r.first_name)} ${esc(r.last_name)}`;
        return `
        <tr>
          <td>${i + 1}</td>
          <td>${name}${r.promoted_at && kind === 'aangemeld' ? '<br><span class="badge wait">via wachtlijst</span>' : ''}</td>
          <td><a href="mailto:${esc(r.email)}">${esc(r.email)}</a></td>
          <td>${esc(r.phone)}</td>
          ${ev.fields.map(x => `<td>${esc(answerText(x, r.answers[x.id]))}</td>`).join('')}
          <td class="nowrap">${esc(fmtStamp(kind === 'afgemeld' ? r.cancelled_at : r.created_at))}</td>
          <td><div class="actions">
            ${kind === 'wachtlijst' ? `<button class="btn small primary" data-reg="regPromote" data-id="${esc(r.id)}" data-confirm="${name} een plek geven? Deze persoon krijgt een e-mail. Dit kan boven het maximum uitkomen.">Plek geven</button>` : ''}
            ${kind !== 'afgemeld' ? `<button class="btn small" data-reg="regCancel" data-id="${esc(r.id)}" data-confirm="${name} afmelden?${kind === 'aangemeld' && ev.waitlist_enabled ? ' De eerste op de wachtlijst krijgt dan automatisch de plek.' : ''}">Afmelden</button>` : ''}
            <button class="btn small danger" data-reg="regDelete" data-id="${esc(r.id)}" data-confirm="Gegevens van ${name} definitief verwijderen?" title="Verwijderen">×</button>
          </div></td>
        </tr>`;
      }).join('');
      return `<div class="tablewrap"><table class="table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
    };

    const FLASH = { regPromote: 'Plek gegeven; de deelnemer krijgt een e-mail.', regCancel: 'Aanmelding afgemeld.', regDelete: 'Aanmelding verwijderd.' };

    root.innerHTML = `
      <a class="back" href="#/">← Alle evenementen</a>
      ${f}
      <div class="headrow">
        <h1>${esc(ev.title)}</h1>
        <div>
          <a class="btn" href="#/evenement/${esc(ev.id)}">Bewerken</a>
          <button class="btn primary" id="csvBtn">Download (Excel/CSV)</button>
        </div>
      </div>
      <div class="stats">
        <div><strong>${confirmed.length}${ev.max_participants ? ` / ${ev.max_participants}` : ''}</strong><span>aangemeld</span></div>
        <div><strong>${waiting.length}</strong><span>op wachtlijst</span></div>
        <div><strong>${cancelled.length}</strong><span>afgemeld</span></div>
      </div>
      <h2>Deelnemers</h2>
      ${confirmed.length ? table(confirmed, 'aangemeld') : '<div class="card"><p class="muted">Nog geen aanmeldingen.</p></div>'}
      ${waiting.length || ev.waitlist_enabled ? `<h2>Wachtlijst</h2>
        ${waiting.length ? `<p class="muted small">In volgorde van aanmelding. Komt er een plek vrij, dan krijgt nummer 1 die automatisch.</p>${table(waiting, 'wachtlijst')}` : '<div class="card"><p class="muted">Niemand op de wachtlijst.</p></div>'}` : ''}
      ${cancelled.length ? `<details class="cancelled"><summary><h2>Afgemeld (${cancelled.length})</h2></summary>${table(cancelled, 'afgemeld')}</details>` : ''}
      <p class="muted small sheetnote">Alle aanmeldingen staan ook in de Google Sheet, tabblad "Aanmeldingen".</p>`;

    root.querySelectorAll('[data-reg]').forEach(btn => btn.addEventListener('click', () =>
      confirmThen(btn.dataset.confirm, () => busy(btn, async () => {
        try {
          await adminApi(btn.dataset.reg, { id: btn.dataset.id });
          flash(FLASH[btn.dataset.reg]);
          render();
        } catch (err) { if (err.code !== 'auth') alert(err.message); }
      }))));

    root.querySelector('#csvBtn').addEventListener('click', () => downloadCsv(ev, regs));
  }

  function downloadCsv(ev, regs) {
    // Puntkomma + BOM: opent direct goed in Nederlandse Excel.
    const cell = v => {
      let s = String(v == null ? '' : v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // voorkom formules in Excel
      return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const STATUS = { aangemeld: 'Aangemeld', wachtlijst: 'Wachtlijst', afgemeld: 'Afgemeld' };
    const order = { aangemeld: 0, wachtlijst: 1, afgemeld: 2 };
    const header = ['Status', 'Voornaam', 'Achternaam', 'E-mail', 'Telefoon', ...ev.fields.map(f => f.label), 'Aangemeld op', 'Afgemeld op'];
    const lines = [header.map(cell).join(';')];
    regs.slice().sort((a, b) => order[a.status] - order[b.status]).forEach(r => {
      lines.push([STATUS[r.status], r.first_name, r.last_name, r.email, r.phone,
        ...ev.fields.map(f => answerText(f, r.answers[f.id])), fmtStamp(r.created_at), fmtStamp(r.cancelled_at)].map(cell).join(';'));
    });
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `aanmeldingen-${ev.slug}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ---------------- start ---------------- */

  document.addEventListener('DOMContentLoaded', () => {
    root = document.getElementById('app');
    document.getElementById('logoutBtn').addEventListener('click', async () => {
      const s = session.get();
      session.clear();
      flash('Je bent uitgelogd.');
      render();
      try { await api('logout', { session: s }); } catch (e) { /* niet erg */ }
    });
    window.addEventListener('hashchange', render);
    render();
  });
})();
