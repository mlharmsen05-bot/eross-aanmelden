// Eross Running Club — gedeelde code en de publieke pagina's.
// Alle tekst van buiten (titels, namen, antwoorden) gaat via esc() voordat hij in HTML komt.
(function () {
  'use strict';

  const CONFIG = window.EROSS_CONFIG || {};

  /* ---------------- hulpfuncties ---------------- */

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  async function api(action, payload) {
    const url = CONFIG.API_URL;
    if (!url) {
      // Voor de beheerder: vul de web-app-URL in docs/config.js in. Bezoekers zien een nette melding.
      console.warn('Eross: API_URL in docs/config.js is nog leeg.');
      const e = new Error('Aanmelden is nog niet geopend. Binnenkort vind je hier de eerste runs.');
      e.code = 'config';
      throw e;
    }
    let res;
    try {
      // text/plain: zo is er geen CORS-voorcontrole nodig richting Google Apps Script.
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ action: action }, payload || {})),
        redirect: 'follow',
      });
    } catch (err) {
      throw new Error('Geen verbinding met de server. Controleer je internet en probeer het opnieuw.');
    }
    let data;
    try { data = await res.json(); } catch (err) {
      throw new Error('De server gaf een onverwacht antwoord. Probeer het later opnieuw.');
    }
    if (!data.ok) {
      const e = new Error(data.error || 'Er ging iets mis.');
      e.errors = data.errors || null;
      e.code = data.code || null;
      throw e;
    }
    return data;
  }

  const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus',
    'september', 'oktober', 'november', 'december'];
  const MON_SHORT = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const DAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];

  function dateParts(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(s || '');
    if (!m) return null;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return {
      day: +m[3], mon: MON_SHORT[+m[2] - 1], month: MONTHS[+m[2] - 1], year: m[1],
      weekday: DAYS[d.getUTCDay()], time: m[4] ? m[4] + ':' + m[5] : '',
    };
  }

  // "2027-03-14T19:30" -> "zondag 14 maart 2027, 19:30"
  function fmtDate(s) {
    const d = dateParts(s);
    if (!d) return '';
    return `${d.weekday} ${d.day} ${d.month} ${d.year}${d.time ? ', ' + d.time : ''}`;
  }

  // "2027-03-14 19:30" -> "14-03-2027 19:30"
  function fmtStamp(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2})/.exec(s || '');
    return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}` : (s || '');
  }

  function paragraphs(text) {
    return String(text || '').split(/\n{2,}/).filter(p => p.trim())
      .map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  }

  function answerText(field, v) {
    if (v === undefined || v === null || v === '' || v === false) return '';
    if (Array.isArray(v)) return v.join(', ');
    if (field.type === 'checkbox') return v ? 'Ja' : '';
    return String(v);
  }

  function param(name) {
    return new URLSearchParams(location.search).get(name) || '';
  }

  function loading(text) {
    return `<div class="loading" role="status"><span class="bar"></span>${esc(text || 'Laden…')}</div>`;
  }

  function errorBox(err) {
    return `<div class="flash error">${esc(err.message || err)}</div>`;
  }

  function eventMeta(ev) {
    const parts = [];
    if (ev.starts_at) parts.push(`<span>${esc(fmtDate(ev.starts_at))}</span>`);
    if (ev.location) parts.push(`<span>${esc(ev.location)}</span>`);
    return parts.length ? `<p class="meta">${parts.join('')}</p>` : '';
  }

  window.Eross = { api, esc, fmtDate, fmtStamp, dateParts, paragraphs, answerText, param, loading, errorBox, eventMeta, MONTHS };

  /* ---------------- homepage ---------------- */

  function soonHtml() {
    return `<div class="soon">
      <span class="soon-label">Binnenkort</span>
      <p class="soon-title">De eerste runs staan <span class="serif lime">bijna</span> klaar.</p>
      <p class="soon-text">We plannen de eerste evenementen van Eross Running Club. Volg ons op Instagram en hou deze pagina in de gaten: zodra de inschrijving opent, staan ze hier.</p>
      <a class="btn primary soon-btn" href="https://www.instagram.com/eross.rc/" target="_blank" rel="noopener">Volg @eross.rc op Instagram</a>
    </div>`;
  }

  async function pageHome(root) {
    const list = root.querySelector('#events');
    const count = root.querySelector('#eventCount');
    list.innerHTML = loading('Evenementen laden…');
    try {
      const { events } = await api('listEvents');
      count.textContent = `${events.length} open voor aanmelding`;
      list.innerHTML = events.length ? events.map(ev => {
        const d = dateParts(ev.starts_at);
        const sub = [d && `${d.weekday} ${d.day} ${d.month}${d.time ? ' · ' + d.time : ''}`, ev.location]
          .filter(Boolean).map(esc).join(' · ');
        let tag = '';
        if (ev.status === 'waitlist') tag = '<span class="badge wait">Wachtlijst</span>';
        else if (ev.status === 'full') tag = '<span class="badge off">Vol</span>';
        else if (ev.status === 'closed') tag = '<span class="badge off">Gesloten</span>';
        return `
          <a class="eventrow" href="evenement.html?e=${encodeURIComponent(ev.slug)}">
            <div class="datebox">${d ? `<span class="d">${d.day}</span><span class="m">${d.mon} ${d.year.slice(2)}</span>` : '<span class="m">Datum<br>volgt</span>'}</div>
            <div><h3>${esc(ev.title)}</h3>${sub ? `<p>${sub}</p>` : ''}${tag}</div>
            <span class="go">Aanmelden →</span>
          </a>`;
      }).join('') : soonHtml();
      if (!events.length) count.textContent = '';
    } catch (err) {
      count.textContent = '';
      list.innerHTML = err.code === 'config' ? soonHtml() : errorBox(err);
    }
  }

  /* ---------------- evenementpagina ---------------- */

  function inputFor(field) {
    const name = `f_${field.id}`;
    const req = field.required ? ' required' : '';
    const star = field.required ? ' <span class="req" aria-hidden="true">*</span>' : ' <span class="opt">(optioneel)</span>';
    const label = `${esc(field.label)}${star}`;
    const help = field.help ? `<span class="help">${esc(field.help)}</span>` : '';
    const opts = field.options || [];
    switch (field.type) {
      case 'textarea':
        return `<label class="field" data-field="${name}">${label}${help}<textarea name="${name}" rows="4"${req}></textarea></label>`;
      case 'number':
      case 'date':
      case 'text':
        return `<label class="field" data-field="${name}">${label}${help}<input type="${field.type}" name="${name}"${req}></label>`;
      case 'select':
        return `<label class="field" data-field="${name}">${label}${help}<select name="${name}"${req}>
          <option value="">— Maak een keuze —</option>
          ${opts.map(o => `<option>${esc(o)}</option>`).join('')}</select></label>`;
      case 'radio':
        return `<fieldset class="field" data-field="${name}"><legend>${label}</legend>${help}
          ${opts.map(o => `<label class="choice"><input type="radio" name="${name}" value="${esc(o)}"${req}> ${esc(o)}</label>`).join('')}</fieldset>`;
      case 'checkboxes':
        return `<fieldset class="field" data-field="${name}" data-multi><legend>${label}</legend>${help}
          ${opts.map(o => `<label class="choice"><input type="checkbox" name="${name}" value="${esc(o)}"> ${esc(o)}</label>`).join('')}</fieldset>`;
      case 'checkbox':
        return `<div class="field" data-field="${name}" data-single><label class="choice"><input type="checkbox" name="${name}" value="ja"${req}> ${label}</label>${help}</div>`;
      default:
        return '';
    }
  }

  function eventForm(ev) {
    const waitlist = ev.status === 'waitlist';
    const fixed = [
      ['first_name', 'Voornaam', 'text', true, 'given-name', ' half'],
      ['last_name', 'Achternaam', 'text', true, 'family-name', ' half'],
      ['email', 'E-mailadres', 'email', true, 'email', ''],
      ['phone', 'Telefoonnummer', 'tel', false, 'tel', ''],
    ].map(([key, lbl, type, required, auto, cls]) => `
      <label class="field${cls}" data-field="${key}">${lbl}${required ? ' <span class="req" aria-hidden="true">*</span>' : ' <span class="opt">(optioneel)</span>'}
        <input type="${type}" name="${key}" autocomplete="${auto}"${required ? ' required' : ''}>
      </label>`).join('');
    return `
      ${waitlist ? `<div class="notice">Dit evenement is vol. Je kunt je wel aanmelden voor de <strong>wachtlijst</strong>${ev.waitCount ? ` (er ${ev.waitCount === 1 ? 'staat' : 'staan'} nu ${ev.waitCount} ${ev.waitCount === 1 ? 'persoon' : 'mensen'} op)` : ''}. Komt er een plek vrij, dan krijg je die automatisch en ontvang je een e-mail.</div>` : ''}
      <form class="card form formcard" id="regForm" novalidate>
        <h2>${waitlist ? 'Op de <span class="serif">wachtlijst</span>' : 'Schrijf je <span class="serif">in</span>'}</h2>
        <div class="formerror"></div>
        <div class="row">${fixed}</div>
        ${ev.fields.map(inputFor).join('')}
        <div class="hp" aria-hidden="true"><label>Laat dit leeg <input name="website" tabindex="-1" autocomplete="off"></label></div>
        <p class="muted small">Velden met <span class="req">*</span> zijn verplicht.</p>
        <button class="btn primary" type="submit">${waitlist ? 'Aanmelden voor de wachtlijst' : 'Aanmelden'}</button>
      </form>`;
  }

  function readForm(form, ev) {
    const data = {};
    ['first_name', 'last_name', 'email', 'phone', 'website'].forEach(k => { data[k] = form.elements[k].value; });
    ev.fields.forEach(f => {
      const name = `f_${f.id}`;
      const els = [...form.querySelectorAll(`[name="${name}"]`)];
      if (f.type === 'checkboxes') data[name] = els.filter(e => e.checked).map(e => e.value);
      else if (f.type === 'checkbox') data[name] = !!(els[0] && els[0].checked);
      else if (f.type === 'radio') data[name] = (els.find(e => e.checked) || {}).value || '';
      else data[name] = els[0] ? els[0].value : '';
    });
    return data;
  }

  function showErrors(form, errors, message) {
    form.querySelectorAll('.err').forEach(e => e.remove());
    form.querySelectorAll('[aria-invalid]').forEach(e => e.removeAttribute('aria-invalid'));
    form.querySelector('.formerror').innerHTML = message ? errorBox(message) : '';
    let first = null;
    Object.keys(errors || {}).forEach(key => {
      const box = form.querySelector(`[data-field="${key}"]`);
      if (!box) return;
      const span = document.createElement('span');
      span.className = 'err';
      span.textContent = errors[key];
      box.appendChild(span);
      box.querySelectorAll('input, select, textarea').forEach(i => i.setAttribute('aria-invalid', 'true'));
      first = first || box;
    });
    (first || form).scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function thanksHtml(ev, r) {
    const onWait = r.status === 'wachtlijst';
    return `<div class="card center">
      <span class="script-big" aria-hidden="true">${onWait ? 'even geduld' : 'tot dan!'}</span>
      ${onWait
        ? `<h1>Je staat op de wachtlijst, <b>${esc(r.first_name)}</b></h1>
           <p><strong>${esc(ev.title)}</strong> is vol. Je staat op <strong>plek ${esc(r.position)}</strong> van de wachtlijst.
           Zodra er een plek vrijkomt, krijg je die automatisch en ontvang je een e-mail.</p>`
        : `<h1>Bedankt${r.first_name ? ', <b>' + esc(r.first_name) + '</b>' : ''}!</h1>
           <p>Je bent aangemeld voor <strong>${esc(ev.title)}</strong>.</p>`}
      ${eventMeta(ev)}
      ${r.email ? `<p class="muted">We hebben een bevestiging gestuurd naar <strong>${esc(r.email)}</strong>. Daarin staat ook een link om je af te melden. Niets ontvangen? Kijk in je spammap.</p>` : ''}
      <p><a href="./">← Terug naar alle evenementen</a></p>
    </div>`;
  }

  async function pageEvent(root) {
    const slug = param('e');
    root.innerHTML = loading('Evenement laden…');
    let ev;
    try {
      ev = (await api('getEvent', { slug })).event;
    } catch (err) {
      root.innerHTML = `<a class="back" href="./">← Alle evenementen</a>${errorBox(err)}`;
      return;
    }
    document.title = `${ev.title} · Eross Running Club`;
    const d = dateParts(ev.starts_at);
    const facts = [
      d && ['Datum', `${d.weekday} ${d.day} ${d.month} ${d.year}`],
      d && d.time && ['Tijd', d.time],
      ev.location && ['Locatie', ev.location],
      ev.deadline && ['Aanmelden tot', fmtDate(ev.deadline)],
    ].filter(Boolean);
    let pill = '';
    if (ev.status === 'open' && ev.spotsLeft != null) pill = `<span class="pill">Nog ${ev.spotsLeft} ${ev.spotsLeft === 1 ? 'plek' : 'plekken'}</span>`;
    else if (ev.status === 'waitlist') pill = '<span class="pill red">Vol · wachtlijst open</span>';
    else if (ev.status === 'full') pill = '<span class="pill red">Vol</span>';
    else if (ev.status === 'closed') pill = '<span class="pill red">Aanmelding gesloten</span>';

    let right;
    if (ev.status === 'full') right = '<div class="notice">Dit evenement is vol. Aanmelden is niet meer mogelijk.</div>';
    else if (ev.status === 'closed') right = '<div class="notice">De aanmelding voor dit evenement is gesloten.</div>';
    else right = eventForm(ev);

    root.innerHTML = `
      <a class="back" href="./">← Alle evenementen</a>
      <div class="eventlayout">
        <article class="event">
          ${pill}
          <h1 class="eventtitle">${esc(ev.title)}</h1>
          ${facts.length ? `<div class="facts">${facts.map(([k, v]) => `<div><span class="label">${k}</span><strong>${esc(v)}</strong></div>`).join('')}</div>` : ''}
          <div class="desc">${paragraphs(ev.description)}</div>
          <div class="strip" aria-hidden="true"></div>
        </article>
        <div>${right}</div>
      </div>`;

    const form = root.querySelector('#regForm');
    if (!form) return;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = form.querySelector('button[type=submit]');
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Bezig met aanmelden…';
      try {
        const r = await api('register', { slug, data: readForm(form, ev) });
        root.innerHTML = thanksHtml(ev, r);
        window.scrollTo({ top: 0 });
      } catch (err) {
        if (err.code === 'full' || err.code === 'closed' || err.code === 'notfound') {
          showErrors(form, null, err.message);
        } else {
          showErrors(form, err.errors, err.message);
        }
        btn.disabled = false;
        btn.textContent = label;
      }
    });
  }

  /* ---------------- afmelden ---------------- */

  async function pageCancel(root) {
    const token = param('t');
    root.innerHTML = loading();
    let data;
    try {
      data = await api('getRegistration', { token });
    } catch (err) {
      root.innerHTML = `<div class="card center">${errorBox(err)}<p><a href="./">← Naar de evenementen</a></p></div>`;
      return;
    }
    render(data.registration, data.event, false);

    function render(reg, ev, done) {
      let body;
      if (reg.status === 'afgemeld') {
        body = `<span class="script-big" aria-hidden="true">tot ziens</span>
          <h1>${done ? 'Je bent afgemeld' : 'Je bent al afgemeld'}</h1>
          <p>Je staat niet meer ingeschreven voor <strong>${esc(ev.title)}</strong>.${done ? ' Je ontvangt hiervan een bevestiging per e-mail.' : ''}</p>
          ${ev.published ? `<p class="muted small">Toch weer van gedachten veranderd? <a href="evenement.html?e=${encodeURIComponent(ev.slug)}">Meld je opnieuw aan</a>.</p>` : ''}`;
      } else {
        const onWait = reg.status === 'wachtlijst';
        body = `<h1>${onWait ? 'Van de <b>wachtlijst</b> af?' : 'Toch <b>afmelden</b>?'}</h1>
          <p>Hoi ${esc(reg.first_name)}, je ${onWait ? `staat op plek ${esc(reg.position)} van de wachtlijst` : 'bent aangemeld'} voor <strong>${esc(ev.title)}</strong>.</p>
          ${eventMeta(ev)}
          <div class="formerror"></div>
          <button class="btn danger-solid" id="cancelBtn" type="button">${onWait ? 'Ja, haal mij van de wachtlijst' : 'Ja, meld mij af'}</button>
          <p class="muted small">Wil je toch komen? Dan hoef je niets te doen.</p>`;
      }
      root.innerHTML = `<div class="card center">${body}</div>`;
      const btn = root.querySelector('#cancelBtn');
      if (!btn) return;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Bezig…';
        try {
          await api('cancel', { token });
          render(Object.assign({}, reg, { status: 'afgemeld' }), ev, true);
        } catch (err) {
          root.querySelector('.formerror').innerHTML = errorBox(err);
          btn.disabled = false;
          btn.textContent = 'Opnieuw proberen';
        }
      });
    }
  }

  /* ---------------- start ---------------- */

  document.addEventListener('DOMContentLoaded', () => {
    const root = document.getElementById('app');
    const page = document.body.dataset.page;
    if (page === 'home') pageHome(root);
    if (page === 'event') pageEvent(root);
    if (page === 'cancel') pageCancel(root);
  });
})();
