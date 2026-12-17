// HTML-opbouw. Alle gebruikersinvoer gaat via esc().

export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export const FIELD_TYPES = {
  text: 'Korte tekst',
  textarea: 'Lange tekst',
  number: 'Getal',
  date: 'Datum',
  select: 'Keuzelijst (dropdown)',
  radio: 'Eén keuze (rondjes)',
  checkboxes: 'Meerdere keuzes (vinkjes)',
  checkbox: 'Eén vinkje (bijv. akkoord)',
};
export const OPTION_TYPES = ['select', 'radio', 'checkboxes'];

const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus',
  'september', 'oktober', 'november', 'december'];
const DAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];

// "2027-03-14T19:30" -> "zondag 14 maart 2027, 19:30"
export function fmtDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(s || '');
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  let out = `${DAYS[d.getUTCDay()]} ${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}`;
  if (m[4]) out += `, ${m[4]}:${m[5]}`;
  return out;
}

const stampFmt = new Intl.DateTimeFormat('nl-NL', {
  timeZone: process.env.TZ_DISPLAY || 'Europe/Amsterdam', dateStyle: 'short', timeStyle: 'short',
});
// SQLite-tijdstempel (UTC) -> lokale tijd
export function fmtStamp(s) {
  const d = new Date(String(s).replace(' ', 'T') + 'Z');
  return isNaN(d) ? String(s) : stampFmt.format(d);
}

export const SITE = {
  name: process.env.SITE_NAME || 'Eross Running Club',
  tagline: process.env.SITE_TAGLINE || 'The street · The club · The connection',
  est: process.env.SITE_EST || 'EST26',
};

const MON_SHORT = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
function dateParts(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(s || '');
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return { day: +m[3], mon: MON_SHORT[+m[2] - 1], year: m[1], weekday: DAYS[d.getUTCDay()], time: m[4] ? `${m[4]}:${m[5]}` : '' };
}

export function layout({ title, body, admin = false, flash = '' }) {
  const pageTitle = title === SITE.name ? title : `${title} · ${SITE.name}`;
  return `<!DOCTYPE html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#141312">
<title>${esc(pageTitle)}</title>
<link rel="preload" href="/static/fonts/inter-tight-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/style.css">
</head>
<body class="${admin ? 'admin' : 'public'}">
<header class="topbar"><div class="wrap">
  <a class="brand" href="${admin ? '/admin' : '/'}">${esc(SITE.name)}${admin ? ' <span class="lime">· Beheer</span>' : ''}</a>
  ${admin
    ? '<nav><a href="/" target="_blank">Publieke site ↗</a><form method="post" action="/admin/logout"><button class="linkbtn">Uitloggen</button></form></nav>'
    : `<nav><a href="/">Evenementen</a></nav>`}
</div></header>
<main class="wrap">
${flash ? `<div class="flash">${esc(flash)}</div>` : ''}
${body}
</main>
${admin ? '<script src="/static/admin.js"></script>' : `<footer class="footer"><div class="wrap"><span>${esc(SITE.tagline)}</span><span>${esc(SITE.name)} · ${esc(SITE.est)}</span></div></footer>`}
</body>
</html>`;
}

function eventMeta(ev) {
  const parts = [];
  if (ev.starts_at) parts.push(`<span>${esc(fmtDate(ev.starts_at))}</span>`);
  if (ev.location) parts.push(`<span>${esc(ev.location)}</span>`);
  return parts.length ? `<p class="meta">${parts.join('')}</p>` : '';
}

function paragraphs(text) {
  return String(text || '').split(/\n{2,}/).filter(p => p.trim())
    .map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
}

/* ---------------- Publiek ---------------- */

export function publicIndex(events) {
  // Naam in drie regels, het laatste woord met EST in lime (zoals op de slide).
  const words = SITE.name.split(/\s+/);
  const display = words.map(esc).join('<br>') + ` <span class="lime">${esc(SITE.est)}</span>`;
  const list = events.length
    ? events.map(ev => {
        const d = dateParts(ev.starts_at);
        const sub = [d && `${d.weekday} ${d.day} ${MONTHS[MON_SHORT.indexOf(d.mon)]}${d.time ? ' · ' + d.time : ''}`, ev.location]
          .filter(Boolean).map(esc).join(' · ');
        return `
      <a class="eventrow" href="/e/${esc(ev.slug)}">
        <div class="datebox">${d ? `<span class="d">${d.day}</span><span class="m">${d.mon} ${d.year.slice(2)}</span>` : '<span class="m">Datum<br>volgt</span>'}</div>
        <div><h3>${esc(ev.title)}</h3>${sub ? `<p>${sub}</p>` : ''}</div>
        <span class="go">Aanmelden →</span>
      </a>`;
      }).join('')
    : '<p class="empty-state">Er staan op dit moment geen evenementen open voor aanmelding. Kom snel terug!</p>';
  return layout({
    title: SITE.name,
    body: `
    <section class="hero">
      <div>
        <p class="eyebrow">${esc(SITE.tagline)}</p>
        <h1 class="display">${display}</h1>
      </div>
      <div class="mosaic" aria-hidden="true"><div class="tile t-pink"></div><div class="tile t-black"></div><div class="tile t-red"></div></div>
    </section>
    <section>
      <div class="sectionhead"><h2>Evenementen</h2><span>${events.length} open voor aanmelding</span></div>
      ${list}
    </section>`,
  });
}

function inputFor(field, value, error) {
  const name = `f_${field.id}`;
  const req = field.required ? ' required' : '';
  const star = field.required ? ' <span class="req" aria-hidden="true">*</span>' : ' <span class="opt">(optioneel)</span>';
  const errHtml = error ? `<span class="err">${esc(error)}</span>` : '';
  const label = `${esc(field.label)}${star}`;
  const help = field.help ? `<span class="help">${esc(field.help)}</span>` : '';
  const opts = field.options || [];

  switch (field.type) {
    case 'textarea':
      return `<label class="field">${label}${help}<textarea name="${name}" rows="4"${req}>${esc(value)}</textarea>${errHtml}</label>`;
    case 'number':
    case 'date':
    case 'text':
      return `<label class="field">${label}${help}<input type="${field.type}" name="${name}" value="${esc(value)}"${req}>${errHtml}</label>`;
    case 'select':
      return `<label class="field">${label}${help}<select name="${name}"${req}>
        <option value="">— Maak een keuze —</option>
        ${opts.map(o => `<option${o === value ? ' selected' : ''}>${esc(o)}</option>`).join('')}
      </select>${errHtml}</label>`;
    case 'radio':
      return `<fieldset class="field"><legend>${label}</legend>${help}
        ${opts.map(o => `<label class="choice"><input type="radio" name="${name}" value="${esc(o)}"${o === value ? ' checked' : ''}${req}> ${esc(o)}</label>`).join('')}
        ${errHtml}</fieldset>`;
    case 'checkboxes': {
      const vals = Array.isArray(value) ? value : (value ? [value] : []);
      return `<fieldset class="field"><legend>${label}</legend>${help}
        ${opts.map(o => `<label class="choice"><input type="checkbox" name="${name}" value="${esc(o)}"${vals.includes(o) ? ' checked' : ''}> ${esc(o)}</label>`).join('')}
        ${errHtml}</fieldset>`;
    }
    case 'checkbox':
      return `<div class="field"><label class="choice"><input type="checkbox" name="${name}" value="ja"${value ? ' checked' : ''}${req}> ${label}</label>${help}${errHtml}</div>`;
    default:
      return '';
  }
}

export function publicEvent(ev, { values = {}, errors = {}, status = 'open', spotsLeft = null, waitCount = 0 } = {}) {
  const fixed = [
    { key: 'first_name', label: 'Voornaam', type: 'text', required: true, auto: 'given-name' },
    { key: 'last_name', label: 'Achternaam', type: 'text', required: true, auto: 'family-name' },
    { key: 'email', label: 'E-mailadres', type: 'email', required: true, auto: 'email' },
    { key: 'phone', label: 'Telefoonnummer', type: 'tel', required: false, auto: 'tel' },
  ].map(f => `
    <label class="field${f.key === 'first_name' || f.key === 'last_name' ? ' half' : ''}">
      ${f.label}${f.required ? ' <span class="req" aria-hidden="true">*</span>' : ' <span class="opt">(optioneel)</span>'}
      <input type="${f.type}" name="${f.key}" value="${esc(values[f.key])}" autocomplete="${f.auto}"${f.required ? ' required' : ''}${errors[f.key] ? ' aria-invalid="true"' : ''}>
      ${errors[f.key] ? `<span class="err">${esc(errors[f.key])}</span>` : ''}
    </label>`).join('');

  const extra = ev.fields.map(f => inputFor(f, values[`f_${f.id}`], errors[`f_${f.id}`])).join('');

  let formOrNotice;
  const waitlist = status === 'waitlist';
  if (status === 'full') {
    formOrNotice = '<div class="notice">Dit evenement is vol. Aanmelden is niet meer mogelijk.</div>';
  } else if (status === 'closed') {
    formOrNotice = '<div class="notice">De aanmelding voor dit evenement is gesloten.</div>';
  } else {
    formOrNotice = `
    ${waitlist ? `<div class="notice">Dit evenement is vol. Je kunt je wel aanmelden voor de <strong>wachtlijst</strong>${waitCount ? ` (er ${waitCount === 1 ? 'staat' : 'staan'} nu ${waitCount} ${waitCount === 1 ? 'persoon' : 'mensen'} op)` : ''}. Komt er een plek vrij, dan krijg je die automatisch en ontvang je een e-mail.</div>` : ''}
    <form method="post" class="card form formcard" novalidate>
      <h2>${waitlist ? 'Op de wachtlijst' : 'Schrijf je in'}</h2>
      ${errors._form ? `<div class="flash error">${esc(errors._form)}</div>` : ''}
      <div class="row">${fixed}</div>
      ${extra}
      <div class="hp" aria-hidden="true"><label>Laat dit leeg <input name="website" tabindex="-1" autocomplete="off"></label></div>
      <p class="muted small">Velden met <span class="req">*</span> zijn verplicht.</p>
      <button class="btn primary" type="submit">${waitlist ? 'Aanmelden voor de wachtlijst' : 'Aanmelden'}</button>
    </form>`;
  }

  const d = dateParts(ev.starts_at);
  const facts = [
    d && ['Datum', `${d.weekday} ${d.day} ${MONTHS[MON_SHORT.indexOf(d.mon)]} ${d.year}`],
    d?.time && ['Tijd', d.time],
    ev.location && ['Locatie', ev.location],
    ev.deadline && ['Aanmelden tot', fmtDate(ev.deadline)],
  ].filter(Boolean);
  let pill = '';
  if (status === 'open' && spotsLeft !== null) pill = `<span class="pill">Nog ${spotsLeft} ${spotsLeft === 1 ? 'plek' : 'plekken'}</span>`;
  else if (status === 'waitlist') pill = '<span class="pill red">Vol · wachtlijst open</span>';
  else if (status === 'full') pill = '<span class="pill red">Vol</span>';
  else if (status === 'closed') pill = '<span class="pill red">Aanmelding gesloten</span>';

  return layout({
    title: ev.title,
    body: `
    <a class="back" href="/">← Alle evenementen</a>
    <div class="eventlayout">
      <article class="event">
        ${pill}
        <h1 style="margin-top:16px">${esc(ev.title)}</h1>
        ${facts.length ? `<div class="facts">${facts.map(([k, v]) => `<div><span class="label">${k}</span><strong>${esc(v)}</strong></div>`).join('')}</div>` : ''}
        <div class="desc">${paragraphs(ev.description)}</div>
        <div class="strip" aria-hidden="true"></div>
      </article>
      <div>${formOrNotice}</div>
    </div>`,
  });
}

export function publicThanks(ev, reg, position) {
  const onWait = reg.status === 'waitlist';
  return layout({
    title: onWait ? 'Je staat op de wachtlijst' : 'Bedankt voor je aanmelding',
    body: `<div class="card center">
      <div class="bigicon ${onWait ? 'wait' : 'ok'}" aria-hidden="true">${onWait ? '⏳' : '✓'}</div>
      ${onWait
        ? `<h1>Je staat op de wachtlijst, ${esc(reg.first_name)}</h1>
           <p><strong>${esc(ev.title)}</strong> is vol. Je staat op <strong>plek ${position}</strong> van de wachtlijst.
           Zodra er een plek vrijkomt, krijg je die automatisch en ontvang je een e-mail.</p>`
        : `<h1>Bedankt, ${esc(reg.first_name)}!</h1>
           <p>Je bent aangemeld voor <strong>${esc(ev.title)}</strong>.</p>`}
      ${eventMeta(ev)}
      <p class="muted">We hebben een bevestiging gestuurd naar <strong>${esc(reg.email)}</strong>. Daarin staat ook een link om je af te melden.</p>
      <p><a href="/">← Terug naar alle evenementen</a></p>
    </div>`,
  });
}

export function cancelPage(ev, reg, { done = false } = {}) {
  let body;
  if (reg.status === 'cancelled') {
    body = `<div class="bigicon" aria-hidden="true">👋</div>
      <h1>${done ? 'Je bent afgemeld' : 'Je bent al afgemeld'}</h1>
      <p>Je staat niet meer ingeschreven voor <strong>${esc(ev.title)}</strong>.${done ? ' Je ontvangt hiervan een bevestiging per e-mail.' : ''}</p>
      ${ev.published ? `<p class="muted small">Toch weer van gedachten veranderd? <a href="/e/${esc(ev.slug)}">Meld je opnieuw aan</a>.</p>` : ''}`;
  } else {
    const onWait = reg.status === 'waitlist';
    body = `<h1>${onWait ? 'Van de wachtlijst af?' : 'Afmelden?'}</h1>
      <p>Hoi ${esc(reg.first_name)}, je ${onWait ? 'staat op de wachtlijst' : 'bent aangemeld'} voor <strong>${esc(ev.title)}</strong>.</p>
      ${eventMeta(ev)}
      <form method="post">
        <button class="btn danger-solid" type="submit">${onWait ? 'Ja, haal mij van de wachtlijst' : 'Ja, meld mij af'}</button>
      </form>
      <p class="muted small">Wil je toch komen? Dan hoef je niets te doen.</p>`;
  }
  return layout({ title: `Afmelden: ${ev.title}`, body: `<div class="card center">${body}</div>` });
}

export function notFound() {
  return layout({ title: 'Niet gevonden', body: '<h1>Niet gevonden</h1><p>Deze pagina bestaat niet (meer). <a href="/">Naar de evenementen</a></p>' });
}

/* ---------------- Beheer ---------------- */

export function adminLogin(error = '') {
  return layout({
    title: 'Inloggen',
    body: `<form method="post" action="/admin/login" class="card form narrow">
      <h1>Beheer inloggen</h1>
      ${error ? `<div class="flash error">${esc(error)}</div>` : ''}
      <label class="field">Wachtwoord<input type="password" name="password" autofocus required></label>
      <button class="btn primary">Inloggen</button>
    </form>`,
  });
}

export function adminIndex(events, flash, mailConfigured) {
  const rows = events.map(ev => `
    <tr>
      <td><a href="/admin/events/${ev.id}"><strong>${esc(ev.title)}</strong></a><br>
        <span class="muted small">${esc(fmtDate(ev.starts_at)) || 'Geen datum'}</span></td>
      <td>${ev.published ? '<span class="badge on">Online</span>' : '<span class="badge off">Concept</span>'}</td>
      <td><a href="/admin/events/${ev.id}/registrations">${ev.reg_count}${ev.max_participants ? ' / ' + ev.max_participants : ''} aanmeldingen</a>
        ${ev.wait_count ? `<br><span class="muted small">+ ${ev.wait_count} op wachtlijst</span>` : ''}</td>
      <td><div class="actions">
        <a class="btn small" href="/admin/events/${ev.id}">Bewerken</a>
        <form method="post" action="/admin/events/${ev.id}/publish">
          <input type="hidden" name="published" value="${ev.published ? '0' : '1'}">
          <button class="btn small ${ev.published ? '' : 'primary'}">${ev.published ? 'Offline halen' : 'Online zetten'}</button>
        </form>
        ${ev.published ? `<a class="btn small" href="/e/${esc(ev.slug)}" target="_blank">Bekijk ↗</a>` : ''}
      </div></td>
    </tr>`).join('');

  return layout({
    admin: true, flash,
    title: 'Beheer',
    body: `${mailConfigured ? '' : `<div class="flash warn"><strong>E-mail is nog niet ingesteld.</strong> Bevestigingsmails worden nu niet verstuurd maar opgeslagen in de map <code>data/outbox</code>. Zie de README (kopje "E-mail instellen").</div>`}
    <div class="headrow"><h1>Evenementen</h1><a class="btn primary" href="/admin/events/new">+ Nieuw evenement</a></div>
    ${events.length ? `<table class="table"><thead><tr><th>Evenement</th><th>Status</th><th>Aanmeldingen</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
      : '<div class="card"><p>Nog geen evenementen. Maak je eerste evenement aan.</p></div>'}
    <form method="post" action="/admin/testmail" class="card form testmail">
      <h2>Testmail versturen</h2>
      <p class="muted small">Controleer of de e-mailinstellingen werken.</p>
      <div class="row"><label class="field">E-mailadres<input type="email" name="to" required></label><button class="btn">Verstuur testmail</button></div>
    </form>`,
  });
}

export function adminEventForm(ev, { errors = {}, flash = '' } = {}) {
  const isNew = !ev.id;
  const typeOptions = Object.entries(FIELD_TYPES)
    .map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  const err = k => errors[k] ? `<span class="err">${esc(errors[k])}</span>` : '';
  // JSON in een <script>-blok: < escapen zodat </script> niet kan uitbreken.
  const fieldsJson = JSON.stringify(ev.fields || []).replace(/</g, '\\u003c');

  return layout({
    admin: true, flash,
    title: isNew ? 'Nieuw evenement' : `Bewerken: ${ev.title}`,
    body: `
    <a class="back" href="/admin">← Alle evenementen</a>
    <h1>${isNew ? 'Nieuw evenement' : 'Evenement bewerken'}</h1>
    ${errors._form ? `<div class="flash error">${esc(errors._form)}</div>` : ''}
    <form method="post" action="${isNew ? '/admin/events' : `/admin/events/${ev.id}`}" id="eventForm" class="form">
      <section class="card">
        <h2>Gegevens</h2>
        <label class="field">Titel <span class="req">*</span><input name="title" value="${esc(ev.title)}" required>${err('title')}</label>
        <label class="field">Webadres (slug)
          <span class="help">De link wordt <code>/e/<span id="slugPreview">${esc(ev.slug || 'mijn-evenement')}</span></code>. Laat leeg om automatisch uit de titel te maken.</span>
          <input name="slug" value="${esc(ev.slug)}" pattern="[a-z0-9\\-]*">${err('slug')}</label>
        <label class="field">Omschrijving<textarea name="description" rows="6">${esc(ev.description)}</textarea>
          <span class="help">Lege regel = nieuwe alinea.</span></label>
        <div class="row">
          <label class="field half">Datum en tijd<input type="datetime-local" name="starts_at" value="${esc(ev.starts_at)}"></label>
          <label class="field half">Locatie<input name="location" value="${esc(ev.location)}"></label>
        </div>
        <div class="row">
          <label class="field half">Aanmelden kan tot (optioneel)<input type="datetime-local" name="deadline" value="${esc(ev.deadline)}"></label>
          <label class="field half">Maximaal aantal deelnemers (optioneel)<input type="number" min="1" name="max_participants" value="${esc(ev.max_participants ?? '')}">${err('max_participants')}</label>
        </div>
        <label class="choice"><input type="checkbox" name="waitlist_enabled" value="1"${ev.waitlist_enabled ? ' checked' : ''}> <strong>Wachtlijst</strong> — als het maximum bereikt is, kunnen mensen zich op de wachtlijst zetten. Komt er een plek vrij, dan schuift de eerste automatisch door en krijgt een e-mail.</label>
        <label class="choice"><input type="checkbox" name="published" value="1"${ev.published ? ' checked' : ''}> <strong>Online</strong> — het evenement is zichtbaar en mensen kunnen zich aanmelden</label>
      </section>

      <section class="card">
        <h2>Bevestigingsmail</h2>
        <p class="muted">Deelnemers krijgen automatisch een e-mail met de gegevens van het evenement, hun antwoorden en een link om zich af te melden. Hier kun je er een eigen tekst aan toevoegen.</p>
        <label class="field">Extra tekst in de bevestigingsmail (optioneel)
          <textarea name="email_text" rows="4" placeholder="Bijv. Neem je ID mee. De deur gaat open om 19:00.">${esc(ev.email_text)}</textarea></label>
      </section>

      <section class="card">
        <h2>Aanmeldformulier</h2>
        <p class="muted">Deze velden staan altijd op het formulier: <strong>Voornaam*</strong>, <strong>Achternaam*</strong>, <strong>E-mailadres*</strong> en <strong>Telefoonnummer</strong> (optioneel). Hieronder voeg je extra velden toe voor dit evenement.</p>
        <div id="fieldList"></div>
        ${err('fields')}
        <button type="button" class="btn" id="addField">+ Veld toevoegen</button>
        <template id="fieldTpl">
          <div class="fieldrow">
            <div class="fieldrow-main">
              <label class="field">Vraag / label<input data-k="label" placeholder="Bijv. Dieetwensen"></label>
              <label class="field">Soort<select data-k="type">${typeOptions}</select></label>
              <label class="choice reqtoggle"><input type="checkbox" data-k="required"> Verplicht</label>
            </div>
            <label class="field">Toelichting (optioneel)<input data-k="help" placeholder="Kleine uitleg onder de vraag"></label>
            <label class="field opts">Keuzemogelijkheden <span class="help">één per regel</span><textarea data-k="options" rows="3"></textarea></label>
            <div class="fieldrow-tools">
              <button type="button" class="btn small" data-act="up" title="Omhoog">↑</button>
              <button type="button" class="btn small" data-act="down" title="Omlaag">↓</button>
              <button type="button" class="btn small danger" data-act="remove">Verwijderen</button>
            </div>
          </div>
        </template>
        <input type="hidden" name="fields_json" id="fieldsJson">
        <script id="initialFields" type="application/json">${fieldsJson}</script>
      </section>

      <div class="actionsbar">
        <button class="btn primary" type="submit">${isNew ? 'Evenement aanmaken' : 'Opslaan'}</button>
        ${!isNew && ev.published ? `<a class="btn" href="/e/${esc(ev.slug)}" target="_blank">Bekijk aanmeldpagina ↗</a>` : ''}
      </div>
    </form>
    ${!isNew ? `
    <form method="post" action="/admin/events/${ev.id}/delete" class="dangerzone" data-confirm="Weet je zeker dat je dit evenement én alle aanmeldingen wilt verwijderen?">
      <button class="btn danger">Evenement verwijderen</button>
    </form>` : ''}`,
  });
}

export function answerText(field, v) {
  if (v === undefined || v === null || v === '') return '';
  if (Array.isArray(v)) return v.join(', ');
  if (field.type === 'checkbox') return v ? 'Ja' : '';
  return String(v);
}

export function adminRegistrations(ev, regs, flash) {
  const confirmed = regs.filter(r => r.status === 'confirmed');
  const waiting = regs.filter(r => r.status === 'waitlist');
  const cancelled = regs.filter(r => r.status === 'cancelled');

  const table = (list, kind) => {
    const dateHead = kind === 'cancelled' ? 'Afgemeld op' : 'Aangemeld op';
    const head = ['#', 'Naam', 'E-mail', 'Telefoon', ...ev.fields.map(f => f.label), dateHead, '']
      .map(h => `<th>${esc(h)}</th>`).join('');
    const name = r => `${esc(r.first_name)} ${esc(r.last_name)}`;
    const act = (r, path, label, cls, confirmText) =>
      `<form method="post" action="/admin/events/${ev.id}/registrations/${r.id}/${path}" data-confirm="${confirmText}"><button class="btn small ${cls}">${label}</button></form>`;
    const rows = list.map((r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${name(r)}${r.promoted_at && kind === 'confirmed' ? '<br><span class="badge wait">via wachtlijst</span>' : ''}</td>
        <td><a href="mailto:${esc(r.email)}">${esc(r.email)}</a></td>
        <td>${esc(r.phone)}</td>
        ${ev.fields.map(f => `<td>${esc(answerText(f, r.answers[f.id]))}</td>`).join('')}
        <td class="nowrap">${esc(fmtStamp(kind === 'cancelled' ? r.cancelled_at : r.created_at))}</td>
        <td><div class="actions">
          ${kind === 'waitlist' ? act(r, 'promote', 'Plek geven', 'primary', `${name(r)} een plek geven? Deze persoon krijgt een e-mail. Dit kan boven het maximum uitkomen.`) : ''}
          ${kind !== 'cancelled' ? act(r, 'cancel', 'Afmelden', '', `${name(r)} afmelden?${kind === 'confirmed' && ev.waitlist_enabled ? ' De eerste op de wachtlijst krijgt dan automatisch de plek.' : ''}`) : ''}
          ${act(r, 'delete', '×', 'danger', `Gegevens van ${name(r)} definitief verwijderen?`)}
        </div></td>
      </tr>`).join('');
    return `<div class="tablewrap"><table class="table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
  };

  return layout({
    admin: true, flash,
    title: `Aanmeldingen: ${ev.title}`,
    body: `
    <a class="back" href="/admin">← Alle evenementen</a>
    <div class="headrow">
      <h1>${esc(ev.title)}</h1>
      <div>
        <a class="btn" href="/admin/events/${ev.id}">Bewerken</a>
        <a class="btn primary" href="/admin/events/${ev.id}/registrations.csv">Download (Excel/CSV)</a>
      </div>
    </div>
    <div class="stats">
      <div><strong>${confirmed.length}${ev.max_participants ? ` / ${ev.max_participants}` : ''}</strong><span>aangemeld</span></div>
      <div><strong>${waiting.length}</strong><span>op wachtlijst</span></div>
      <div><strong>${cancelled.length}</strong><span>afgemeld</span></div>
    </div>

    <h2>Deelnemers</h2>
    ${confirmed.length ? table(confirmed, 'confirmed') : '<div class="card"><p class="muted">Nog geen aanmeldingen.</p></div>'}

    ${waiting.length || ev.waitlist_enabled ? `<h2>Wachtlijst</h2>
    ${waiting.length ? `<p class="muted small">In volgorde van aanmelding. Komt er een plek vrij, dan krijgt nummer 1 die automatisch.</p>${table(waiting, 'waitlist')}` : '<div class="card"><p class="muted">Niemand op de wachtlijst.</p></div>'}` : ''}

    ${cancelled.length ? `<details class="cancelled"><summary><h2>Afgemeld (${cancelled.length})</h2></summary>${table(cancelled, 'cancelled')}</details>` : ''}`,
  });
}
