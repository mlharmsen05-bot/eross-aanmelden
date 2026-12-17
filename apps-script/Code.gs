/**
 * Eross Running Club — aanmeldsysteem
 * ------------------------------------------------------------------
 * Achterkant voor de website op GitHub Pages. Draait gratis in Google Apps Script,
 * bewaart alles in deze Google Sheet en verstuurt mails via het Gmail-account.
 *
 * Installatie: zie README.md in de GitHub-repository (kopje "Installatie").
 * Na een wijziging in deze code: Implementeren → Implementaties beheren →
 * potloodje → Versie: "Nieuwe versie" → Implementeren.
 */

const CONFIG = {
  SITE_NAME: 'Eross Running Club',
  SITE_TAGLINE: 'The street · The club · The connection',
  SITE_EST: 'EST26',
  // Adres van de website (GitHub Pages), met / aan het eind. Wordt gebruikt voor de afmeldlinks.
  SITE_URL: 'https://mlharmsen05-bot.github.io/eross-aanmelden/',
  TIMEZONE: 'Europe/Amsterdam',
  // Leeg = antwoorden op mails gaan naar dit Gmail-account zelf.
  REPLY_TO: '',
};

const SHEET_EVENTS = 'Evenementen';
const SHEET_REGS = 'Aanmeldingen';
const EVENT_COLS = ['id', 'slug', 'titel', 'omschrijving', 'locatie', 'start', 'deadline', 'max',
  'wachtlijst', 'online', 'mailtekst', 'velden', 'aangemaakt'];
const REG_COLS = ['id', 'evenement_id', 'evenement', 'status', 'voornaam', 'achternaam', 'email',
  'telefoon', 'antwoorden', 'aangemeld_op', 'afgemeld_op', 'doorgeschoven_op', 'token', 'antwoorden_json'];

const FIELD_TYPES = ['text', 'textarea', 'number', 'date', 'select', 'radio', 'checkboxes', 'checkbox'];
const OPTION_TYPES = ['select', 'radio', 'checkboxes'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[0-9\s\-().]{8,20}$/;
const SESSION_SECONDS = 6 * 3600;

/* ================================================================
   Menu in de Google Sheet
   ================================================================ */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Eross')
    .addItem('Installeren / beheerwachtwoord instellen', 'installeren')
    .addItem('Testmail naar mezelf', 'testmailNaarMezelf')
    .addToUi();
}

function installeren() {
  const ui = SpreadsheetApp.getUi();
  table_(SHEET_EVENTS, EVENT_COLS);
  table_(SHEET_REGS, REG_COLS);
  const r = ui.prompt('Beheerwachtwoord',
    'Kies een wachtwoord voor de beheerpagina van de website (minimaal 8 tekens):', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const pw = r.getResponseText().trim();
  if (pw.length < 8) { ui.alert('Dat wachtwoord is te kort. Kies het menu opnieuw en gebruik minimaal 8 tekens.'); return; }
  setPassword_(pw);
  ui.alert('Klaar!',
    'De tabbladen zijn aangemaakt en het beheerwachtwoord is ingesteld.\n\n' +
    'Volgende stap: ga naar Apps Script en kies Implementeren → Nieuwe implementatie → Web-app ' +
    '(Uitvoeren als: Ik, Toegang: Iedereen).', ui.ButtonSet.OK);
}

function testmailNaarMezelf() {
  const me = Session.getActiveUser().getEmail();
  MailApp.sendEmail(Object.assign({ to: me }, testMail_()));
  SpreadsheetApp.getUi().alert('Testmail verstuurd naar ' + me + '. Mails over vandaag: ' + MailApp.getRemainingDailyQuota());
}

/* ================================================================
   Web-app: de website praat hiermee via POST met JSON
   ================================================================ */

function doGet() {
  return json_({ ok: true, name: CONFIG.SITE_NAME, message: 'De koppeling werkt.' });
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'Ongeldig verzoek.' });
  }
  const action = String(req.action || '');
  let fn = Object.prototype.hasOwnProperty.call(PUBLIC_API, action) ? PUBLIC_API[action] : null;
  if (!fn && Object.prototype.hasOwnProperty.call(ADMIN_API, action)) fn = withAdmin_(ADMIN_API[action]);
  if (!fn) return json_({ ok: false, error: 'Onbekende actie.' });

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    const result = fn(req) || {};
    return json_(Object.assign({ ok: true }, result));
  } catch (err) {
    if (err && err.isUserError) return json_({ ok: false, error: err.message, errors: err.errors, code: err.code });
    console.error(err && err.stack || err);
    return json_({ ok: false, error: 'Er ging iets mis. Probeer het later opnieuw.' });
  } finally {
    try { lock.releaseLock(); } catch (ignore) { /* geen lock gekregen */ }
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function UserError_(message, errors, code) {
  const e = new Error(message);
  e.isUserError = true;
  e.errors = errors || null;
  e.code = code || null;
  return e;
}

/* ---------------- publieke acties ---------------- */

const PUBLIC_API = {
  listEvents() {
    const db = load_();
    const events = db.events.filter(ev => ev.published)
      .sort((a, b) => (a.starts_at || '9999').localeCompare(b.starts_at || '9999'))
      .map(ev => Object.assign(publicEvent_(ev), eventStatus_(ev, db.regs)));
    return { events: events };
  },

  getEvent(req) {
    const db = load_();
    const ev = db.events.find(x => x.slug === str_(req.slug, 100) && x.published);
    if (!ev) throw UserError_('Dit evenement bestaat niet (meer) of staat niet open voor aanmelding.', null, 'notfound');
    return { event: Object.assign(publicEvent_(ev), eventStatus_(ev, db.regs)) };
  },

  register(req) {
    const db = load_();
    const ev = db.events.find(x => x.slug === str_(req.slug, 100) && x.published);
    if (!ev) throw UserError_('Dit evenement bestaat niet (meer) of staat niet open voor aanmelding.', null, 'notfound');
    const st = eventStatus_(ev, db.regs);
    if (st.status === 'full') throw UserError_('Dit evenement is vol. Aanmelden is niet meer mogelijk.', null, 'full');
    if (st.status === 'closed') throw UserError_('De aanmelding voor dit evenement is gesloten.', null, 'closed');

    const data = req.data || {};
    // Honeypot: onzichtbaar veld dat alleen spambots invullen.
    if (str_(data.website)) return { status: 'aangemeld', first_name: '', email: '', token: '' };

    const values = {
      first_name: str_(data.first_name, 100),
      last_name: str_(data.last_name, 100),
      email: str_(data.email, 200).toLowerCase(),
      phone: str_(data.phone, 30),
    };
    const errors = {};
    if (!values.first_name) errors.first_name = 'Vul je voornaam in.';
    if (!values.last_name) errors.last_name = 'Vul je achternaam in.';
    if (!values.email) errors.email = 'Vul je e-mailadres in.';
    else if (!EMAIL_RE.test(values.email)) errors.email = 'Dit e-mailadres lijkt niet te kloppen.';
    if (values.phone && !PHONE_RE.test(values.phone)) errors.phone = 'Dit telefoonnummer lijkt niet te kloppen.';

    const answers = {};
    ev.fields.forEach(f => {
      const key = 'f_' + f.id;
      const raw = data[key];
      let v;
      if (f.type === 'checkboxes') {
        v = (Array.isArray(raw) ? raw : raw ? [raw] : []).map(x => str_(x)).filter(x => f.options.indexOf(x) >= 0);
        if (f.required && !v.length) errors[key] = 'Kies minstens één optie.';
      } else if (f.type === 'checkbox') {
        v = raw === true || raw === 'ja';
        if (f.required && !v) errors[key] = 'Dit vakje moet aangevinkt zijn.';
      } else {
        v = str_(raw, f.type === 'textarea' ? 5000 : 500);
        if (f.required && !v) errors[key] = 'Dit veld is verplicht.';
        else if (v && (f.type === 'select' || f.type === 'radio') && f.options.indexOf(v) < 0) errors[key] = 'Kies een geldige optie.';
        else if (v && f.type === 'number' && !/^-?\d+([.,]\d+)?$/.test(v)) errors[key] = 'Vul een getal in.';
        else if (v && f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errors[key] = 'Vul een geldige datum in.';
      }
      answers[f.id] = v;
    });

    if (!errors.email && db.regs.some(r => r.event_id === ev.id && r.status !== 'afgemeld' && r.email.toLowerCase() === values.email)) {
      errors.email = 'Met dit e-mailadres is al iemand aangemeld voor dit evenement.';
    }
    if (Object.keys(errors).length) {
      throw UserError_('Niet alle velden zijn goed ingevuld. Controleer de gemarkeerde velden.', errors, 'invalid');
    }

    const status = st.status === 'waitlist' ? 'wachtlijst' : 'aangemeld';
    const reg = {
      id: newId_(), event_id: ev.id, status: status,
      first_name: values.first_name, last_name: values.last_name, email: values.email, phone: values.phone,
      answers: answers, token: newToken_(), created_at: now_(), cancelled_at: '', promoted_at: '',
    };
    reg._raw = regRow_(reg, ev);
    db.regsTable.insert(reg._raw);
    db.regs.push(reg);

    if (status === 'wachtlijst') {
      const position = waitlistPosition_(db.regs, reg);
      sendMail_(waitlistMail_(ev, reg, position));
      return { status: status, position: position, first_name: reg.first_name, email: reg.email, token: reg.token };
    }
    sendMail_(confirmationMail_(ev, reg));
    return { status: status, first_name: reg.first_name, email: reg.email, token: reg.token };
  },

  getRegistration(req) {
    const db = load_();
    const reg = db.regs.find(r => r.token && r.token === str_(req.token, 100));
    const ev = reg && db.events.find(x => x.id === reg.event_id);
    if (!reg || !ev) throw UserError_('Deze link klopt niet (meer).', null, 'notfound');
    return {
      registration: {
        first_name: reg.first_name, email: reg.email, status: reg.status,
        position: reg.status === 'wachtlijst' ? waitlistPosition_(db.regs, reg) : null,
      },
      event: { title: ev.title, slug: ev.slug, starts_at: ev.starts_at, location: ev.location, published: ev.published },
    };
  },

  cancel(req) {
    const db = load_();
    const reg = db.regs.find(r => r.token && r.token === str_(req.token, 100));
    const ev = reg && db.events.find(x => x.id === reg.event_id);
    if (!reg || !ev) throw UserError_('Deze link klopt niet (meer).', null, 'notfound');
    if (reg.status !== 'afgemeld') {
      const was = reg.status;
      reg.status = 'afgemeld';
      reg.cancelled_at = now_();
      db.regsTable.update(regRow_(reg, ev, reg._raw));
      sendMail_(cancelledMail_(ev, reg, was === 'wachtlijst'));
      if (was === 'aangemeld') fillFromWaitlist_(db, ev);
    }
    return { status: 'afgemeld' };
  },
};

/* ---------------- beheer-acties (wachtwoord nodig) ---------------- */

const ADMIN_API = {
  adminStatus() {
    return { mailQuota: MailApp.getRemainingDailyQuota() };
  },

  adminEvents() {
    const db = load_();
    const events = db.events.slice()
      .sort((a, b) => (b.starts_at || '').localeCompare(a.starts_at || ''))
      .map(ev => Object.assign({}, adminEvent_(ev), {
        reg_count: db.regs.filter(r => r.event_id === ev.id && r.status === 'aangemeld').length,
        wait_count: db.regs.filter(r => r.event_id === ev.id && r.status === 'wachtlijst').length,
      }));
    return { events: events, mailQuota: MailApp.getRemainingDailyQuota() };
  },

  adminEvent(req) {
    const ev = findEvent_(load_(), req.id);
    return { event: adminEvent_(ev) };
  },

  saveEvent(req) {
    const db = load_();
    const input = req.event || {};
    const existing = input.id ? findEvent_(db, input.id) : null;
    const errors = {};
    const ev = {
      id: existing ? existing.id : newId_(),
      title: str_(input.title, 200),
      slug: slugify_(str_(input.slug, 80)),
      description: str_(input.description, 10000),
      location: str_(input.location, 200),
      starts_at: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str_(input.starts_at)) ? str_(input.starts_at) : '',
      deadline: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str_(input.deadline)) ? str_(input.deadline) : '',
      max_participants: null,
      waitlist_enabled: !!input.waitlist_enabled,
      published: !!input.published,
      email_text: str_(input.email_text, 5000),
      fields: [],
      created_at: existing ? existing.created_at : now_(),
    };
    if (!ev.title) errors.title = 'Een titel is verplicht.';
    if (!str_(input.slug)) ev.slug = slugify_(ev.title);
    const max = str_(input.max_participants);
    if (max) {
      if (!/^\d+$/.test(max) || Number(max) < 1) errors.max_participants = 'Vul een positief getal in of laat leeg.';
      else ev.max_participants = Number(max);
    }
    const seen = {};
    (Array.isArray(input.fields) ? input.fields : []).slice(0, 50).forEach(f => {
      const type = FIELD_TYPES.indexOf(f && f.type) >= 0 ? f.type : 'text';
      let id = String((f && f.id) || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
      if (!id || seen[id]) id = newId_();
      seen[id] = true;
      const label = String((f && f.label) || '').trim().slice(0, 200);
      if (!label) { errors.fields = 'Elk extra veld heeft een vraag/label nodig.'; return; }
      let options = [];
      if (OPTION_TYPES.indexOf(type) >= 0) {
        (Array.isArray(f.options) ? f.options : []).forEach(o => {
          o = String(o).trim().slice(0, 200);
          if (o && options.indexOf(o) < 0) options.push(o);
        });
        if (!options.length) errors.fields = 'Geef keuzemogelijkheden op voor "' + label + '".';
      }
      ev.fields.push({ id: id, label: label, type: type, required: !!f.required, help: String(f.help || '').trim().slice(0, 300), options: options });
    });
    // Uniek webadres: zelf gekozen en al in gebruik = foutmelding, automatisch = nummer erachter.
    const taken = slug => db.events.some(x => x.slug === slug && x.id !== ev.id);
    if (taken(ev.slug)) {
      if (str_(input.slug)) errors.slug = 'Dit webadres is al in gebruik.';
      else { const base = ev.slug; let n = 2; while (taken(base + '-' + n)) n++; ev.slug = base + '-' + n; }
    }
    if (Object.keys(errors).length) throw UserError_('Controleer de invoer.', errors, 'invalid');

    if (existing) {
      db.eventsTable.update(eventRow_(ev, existing._raw));
      // Titel in de aanmeldingen bijwerken (leesbaarheid in de Sheet)
      db.regs.filter(r => r.event_id === ev.id && r._raw.evenement !== ev.title).forEach(r => {
        db.regsTable.update(regRow_(r, ev, r._raw));
      });
      fillFromWaitlist_(db, ev);
    } else {
      db.eventsTable.insert(eventRow_(ev));
    }
    return { id: ev.id };
  },

  setPublished(req) {
    const db = load_();
    const ev = findEvent_(db, req.id);
    ev.published = !!req.published;
    db.eventsTable.update(eventRow_(ev, ev._raw));
    return {};
  },

  deleteEvent(req) {
    const db = load_();
    const ev = findEvent_(db, req.id);
    db.regs.filter(r => r.event_id === ev.id)
      .sort((a, b) => b._raw._row - a._raw._row)
      .forEach(r => db.regsTable.remove(r._raw));
    db.eventsTable.remove(ev._raw);
    return {};
  },

  registrations(req) {
    const db = load_();
    const ev = findEvent_(db, req.id);
    const regs = db.regs.filter(r => r.event_id === ev.id).map(r => ({
      id: r.id, status: r.status, first_name: r.first_name, last_name: r.last_name, email: r.email,
      phone: r.phone, answers: r.answers, created_at: r.created_at, cancelled_at: r.cancelled_at,
      promoted_at: r.promoted_at,
    }));
    return { event: adminEvent_(ev), registrations: regs };
  },

  regCancel(req) {
    const db = load_();
    const reg = findReg_(db, req.id);
    const ev = findEvent_(db, reg.event_id);
    if (reg.status !== 'afgemeld') {
      const was = reg.status;
      reg.status = 'afgemeld';
      reg.cancelled_at = now_();
      db.regsTable.update(regRow_(reg, ev, reg._raw));
      if (was === 'aangemeld') fillFromWaitlist_(db, ev);
    }
    return {};
  },

  regPromote(req) {
    const db = load_();
    const reg = findReg_(db, req.id);
    const ev = findEvent_(db, reg.event_id);
    if (reg.status === 'wachtlijst') promote_(db, ev, reg);
    return {};
  },

  regDelete(req) {
    const db = load_();
    const reg = findReg_(db, req.id);
    const ev = findEvent_(db, reg.event_id);
    const was = reg.status;
    db.regsTable.remove(reg._raw);
    db.regs.splice(db.regs.indexOf(reg), 1);
    if (was === 'aangemeld') fillFromWaitlist_(db, ev);
    return {};
  },

  testMail(req) {
    const to = str_(req.to, 200);
    if (!EMAIL_RE.test(to)) throw UserError_('Vul een geldig e-mailadres in.');
    MailApp.sendEmail(Object.assign({ to: to }, testMail_()));
    return { mailQuota: MailApp.getRemainingDailyQuota() };
  },
};

// Inloggen staat los van ADMIN_API: daarvoor is nog geen sessie nodig.
PUBLIC_API.login = function (req) {
  const props = PropertiesService.getScriptProperties();
  const hash = props.getProperty('ADMIN_HASH');
  const salt = props.getProperty('ADMIN_SALT');
  if (!hash) throw UserError_('Er is nog geen beheerwachtwoord ingesteld. Kies in de Google Sheet: Eross → Installeren.');
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('login_fails') || 0);
  if (fails >= 20) throw UserError_('Te veel mislukte pogingen. Probeer het over 10 minuten opnieuw.');
  if (sha256_(salt + str_(req.password, 200)) !== hash) {
    cache.put('login_fails', String(fails + 1), 600);
    Utilities.sleep(1200);
    throw UserError_('Onjuist wachtwoord.');
  }
  const session = newToken_();
  cache.put('s_' + session, '1', SESSION_SECONDS);
  return { session: session };
};

PUBLIC_API.logout = function (req) {
  if (req.session) CacheService.getScriptCache().remove('s_' + str_(req.session, 100));
  return {};
};

function withAdmin_(fn) {
  return function (req) {
    const session = str_(req.session, 100);
    if (!session || CacheService.getScriptCache().get('s_' + session) !== '1') {
      throw UserError_('Je bent niet (meer) ingelogd.', null, 'auth');
    }
    return fn(req);
  };
}

function setPassword_(pw) {
  const salt = newToken_();
  PropertiesService.getScriptProperties().setProperties({ ADMIN_SALT: salt, ADMIN_HASH: sha256_(salt + pw) });
}

/* ================================================================
   Wachtlijst
   ================================================================ */

function eventStatus_(ev, regs) {
  const mine = regs.filter(r => r.event_id === ev.id);
  const confirmed = mine.filter(r => r.status === 'aangemeld').length;
  const waiting = mine.filter(r => r.status === 'wachtlijst').length;
  if (ev.deadline && nowLocal_() > ev.deadline) return { status: 'closed', spotsLeft: null, waitCount: waiting };
  if (ev.max_participants) {
    const left = ev.max_participants - confirmed;
    // Staat er al iemand op de wachtlijst, dan gaat die voor op nieuwe aanmelders.
    if (left <= 0 || waiting > 0) {
      return { status: ev.waitlist_enabled ? 'waitlist' : 'full', spotsLeft: 0, waitCount: waiting };
    }
    return { status: 'open', spotsLeft: left, waitCount: waiting };
  }
  return { status: 'open', spotsLeft: null, waitCount: waiting };
}

function waitlistPosition_(regs, reg) {
  const list = regs.filter(r => r.event_id === reg.event_id && r.status === 'wachtlijst');
  return list.indexOf(reg) + 1;
}

// Vrije plekken opvullen vanaf de wachtlijst (wie het langst wacht eerst).
function fillFromWaitlist_(db, ev) {
  for (;;) {
    const confirmed = db.regs.filter(r => r.event_id === ev.id && r.status === 'aangemeld').length;
    if (ev.max_participants && confirmed >= ev.max_participants) return;
    const next = db.regs.find(r => r.event_id === ev.id && r.status === 'wachtlijst');
    if (!next) return;
    promote_(db, ev, next);
  }
}

function promote_(db, ev, reg) {
  reg.status = 'aangemeld';
  reg.promoted_at = now_();
  db.regsTable.update(regRow_(reg, ev, reg._raw));
  sendMail_(promotedMail_(ev, reg));
}

/* ================================================================
   Opslag in de Google Sheet
   ================================================================ */

function load_() {
  const eventsTable = table_(SHEET_EVENTS, EVENT_COLS);
  const regsTable = table_(SHEET_REGS, REG_COLS);
  return {
    eventsTable: eventsTable,
    regsTable: regsTable,
    events: eventsTable.rows.map(eventFromRow_),
    regs: regsTable.rows.map(regFromRow_),
  };
}

function findEvent_(db, id) {
  const ev = db.events.find(x => x.id === String(id));
  if (!ev) throw UserError_('Evenement niet gevonden. Misschien is het verwijderd.', null, 'notfound');
  return ev;
}

function findReg_(db, id) {
  const reg = db.regs.find(x => x.id === String(id));
  if (!reg) throw UserError_('Aanmelding niet gevonden. Misschien is die verwijderd.', null, 'notfound');
  return reg;
}

function eventFromRow_(r) {
  return {
    _raw: r, id: r.id, slug: r.slug, title: r.titel, description: r.omschrijving, location: r.locatie,
    starts_at: normDate_(r.start), deadline: normDate_(r.deadline),
    max_participants: Number(r.max) > 0 ? Number(r.max) : null,
    waitlist_enabled: r.wachtlijst !== 'nee', published: r.online === 'ja',
    email_text: r.mailtekst, fields: parseJson_(r.velden, []), created_at: r.aangemaakt,
  };
}

function eventRow_(ev, raw) {
  return Object.assign(raw || {}, {
    id: ev.id, slug: ev.slug, titel: ev.title, omschrijving: ev.description, locatie: ev.location,
    start: ev.starts_at, deadline: ev.deadline, max: ev.max_participants ? String(ev.max_participants) : '',
    wachtlijst: ev.waitlist_enabled ? 'ja' : 'nee', online: ev.published ? 'ja' : 'nee',
    mailtekst: ev.email_text, velden: JSON.stringify(ev.fields), aangemaakt: ev.created_at,
  });
}

function regFromRow_(r) {
  return {
    _raw: r, id: r.id, event_id: r.evenement_id, status: r.status || 'aangemeld',
    first_name: r.voornaam, last_name: r.achternaam, email: r.email, phone: r.telefoon,
    answers: parseJson_(r.antwoorden_json, {}), token: r.token,
    created_at: r.aangemeld_op, cancelled_at: r.afgemeld_op, promoted_at: r.doorgeschoven_op,
  };
}

function regRow_(reg, ev, raw) {
  const readable = ev.fields.map(f => {
    const v = answerText_(f, reg.answers[f.id]);
    return v ? f.label + ': ' + v : '';
  }).filter(Boolean).join(' | ');
  return Object.assign(raw || {}, {
    id: reg.id, evenement_id: reg.event_id, evenement: ev.title, status: reg.status,
    voornaam: reg.first_name, achternaam: reg.last_name, email: reg.email, telefoon: reg.phone,
    antwoorden: readable, aangemeld_op: reg.created_at, afgemeld_op: reg.cancelled_at || '',
    doorgeschoven_op: reg.promoted_at || '', token: reg.token, antwoorden_json: JSON.stringify(reg.answers),
  });
}

// Een tabblad als tabel: rij 1 bevat de kolomnamen. Kolommen mogen in de Sheet verschoven worden.
function table_(name, cols) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, cols.length).setNumberFormat('@').setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  const values = sh.getDataRange().getValues();
  const header = (values[0] || []).map(h => String(h).trim());
  cols.forEach(c => {
    if (header.indexOf(c) < 0) {
      header.push(c);
      sh.getRange(1, header.length).setNumberFormat('@').setValue(c).setFontWeight('bold');
    }
  });
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const o = { _row: i + 1 };
    header.forEach((h, j) => { o[h] = fromCell_(values[i][j]); });
    if (o.id) rows.push(o);
  }
  function write(obj) {
    const range = sh.getRange(obj._row, 1, 1, header.length);
    // Tekstopmaak voorkomt dat Sheets 0612345678 of datums omzet naar getallen.
    range.setNumberFormat('@');
    range.setValues([header.map(h => toCell_(obj[h]))]);
  }
  return {
    rows: rows,
    insert(obj) { obj._row = Math.max(sh.getLastRow(), 1) + 1; write(obj); rows.push(obj); },
    update(obj) { write(obj); },
    remove(obj) {
      sh.deleteRow(obj._row);
      rows.forEach(r => { if (r._row > obj._row) r._row--; });
      rows.splice(rows.indexOf(obj), 1);
    },
  };
}

function fromCell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm");
  if (typeof v === 'boolean') return v ? 'ja' : 'nee';
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
}

// Tekst die met = + - @ begint, zou Sheets als formule kunnen zien: veilig maken.
function toCell_(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

/* ================================================================
   Hulpfuncties
   ================================================================ */

function publicEvent_(ev) {
  return {
    slug: ev.slug, title: ev.title, description: ev.description, location: ev.location,
    starts_at: ev.starts_at, deadline: ev.deadline, max_participants: ev.max_participants,
    waitlist_enabled: ev.waitlist_enabled, fields: ev.fields,
  };
}

function adminEvent_(ev) {
  const o = publicEvent_(ev);
  o.id = ev.id;
  o.published = ev.published;
  o.email_text = ev.email_text;
  return o;
}

function str_(v, max) {
  if (Array.isArray(v)) v = v[0];
  return String(v === null || v === undefined ? '' : v).trim().slice(0, max || 500);
}

function parseJson_(s, fallback) {
  try { return s ? JSON.parse(s) : fallback; } catch (e) { return fallback; }
}

function normDate_(s) {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(s || '');
  return m ? m[1] + 'T' + m[2] : '';
}

function slugify_(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'evenement';
}

function newId_() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 10);
}

function newToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function now_() {
  return Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm');
}

function nowLocal_() {
  return Utilities.formatDate(new Date(), CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm");
}

function sha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
}

function answerText_(field, v) {
  if (v === undefined || v === null || v === '' || v === false) return '';
  if (Array.isArray(v)) return v.join(', ');
  if (field.type === 'checkbox') return v ? 'Ja' : '';
  return String(v);
}

const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus',
  'september', 'oktober', 'november', 'december'];
const DAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];

function fmtDate_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(s || '');
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  let out = DAYS[d.getUTCDay()] + ' ' + (+m[3]) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1];
  if (m[4]) out += ', ' + m[4] + ':' + m[5];
  return out;
}

function esc_(v) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* ================================================================
   E-mails
   ================================================================ */

function sendMail_(msg) {
  try {
    if (MailApp.getRemainingDailyQuota() < 1) {
      console.warn('Mailquotum voor vandaag is op; mail aan ' + msg.to + ' niet verstuurd.');
      return;
    }
    const opts = { to: msg.to, subject: msg.subject, htmlBody: msg.htmlBody, body: msg.body, name: CONFIG.SITE_NAME };
    if (CONFIG.REPLY_TO) opts.replyTo = CONFIG.REPLY_TO;
    MailApp.sendEmail(opts);
  } catch (err) {
    // Een mailfout mag een aanmelding nooit tegenhouden.
    console.error('Mail aan ' + msg.to + ' mislukt: ' + err);
  }
}

function cancelUrl_(reg) {
  return CONFIG.SITE_URL + 'afmelden.html?t=' + encodeURIComponent(reg.token);
}

function shell_(title, inner) {
  const F = "'Inter Tight','Helvetica Neue',Arial,sans-serif";
  return '<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8"><meta name="color-scheme" content="light only"><title>' + esc_(title) + '</title></head>' +
    '<body style="margin:0;background:#141312;font-family:' + F + ';color:#141312;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#141312;padding:28px 12px;"><tr><td align="center">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">' +
    '<tr><td style="padding:0 4px 18px;font-family:' + F + ';font-size:13px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#f2f0e9;">' +
    esc_(CONFIG.SITE_NAME) + ' <span style="color:#d6f25c;">' + esc_(CONFIG.SITE_EST) + '</span></td></tr>' +
    '<tr><td style="height:6px;background:#d6f25c;font-size:0;line-height:0;">&nbsp;</td></tr>' +
    '<tr><td style="background:#f2f0e9;padding:32px 30px 26px;font-family:' + F + ';font-size:16px;line-height:1.55;color:#141312;">' + inner + '</td></tr>' +
    '<tr><td style="padding:18px 4px 0;font-family:' + F + ';font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#8a867d;">' + esc_(CONFIG.SITE_TAGLINE) + '</td></tr>' +
    '</table></td></tr></table></body></html>';
}

const H1_ = 'font-size:26px;line-height:1.1;margin:0 0 16px;text-transform:uppercase;letter-spacing:-0.3px;font-weight:800;color:#141312;';

function details_(ev) {
  const rows = [];
  if (ev.starts_at) rows.push('<strong>Wanneer:</strong> ' + esc_(fmtDate_(ev.starts_at)));
  if (ev.location) rows.push('<strong>Waar:</strong> ' + esc_(ev.location));
  return rows.length ? '<p style="background:#141312;color:#f2f0e9;border-left:4px solid #d6f25c;padding:14px 18px;margin:18px 0;">' + rows.join('<br>') + '</p>' : '';
}

function detailsText_(ev) {
  return [ev.starts_at && 'Wanneer: ' + fmtDate_(ev.starts_at), ev.location && 'Waar: ' + ev.location].filter(Boolean).join('\n');
}

function summary_(ev, reg) {
  const items = [['Naam', reg.first_name + ' ' + reg.last_name], ['E-mail', reg.email], ['Telefoon', reg.phone]]
    .concat(ev.fields.map(f => [f.label, answerText_(f, reg.answers[f.id])]))
    .filter(x => x[1]);
  return {
    html: '<p style="margin:20px 0 6px;font-weight:700;">Je gegevens</p><table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;width:100%;">' +
      items.map(x => '<tr><td width="1%" style="padding:3px 20px 3px 0;color:#6f6b64;vertical-align:top;white-space:nowrap;">' + esc_(x[0]) + '</td><td style="padding:3px 0;">' + esc_(x[1]) + '</td></tr>').join('') + '</table>',
    text: 'Je gegevens:\n' + items.map(x => '- ' + x[0] + ': ' + x[1]).join('\n'),
  };
}

function extra_(ev) {
  if (!ev.email_text) return { html: '', text: '' };
  return {
    html: ev.email_text.split(/\n{2,}/).filter(p => p.trim()).map(p => '<p>' + esc_(p).replace(/\n/g, '<br>') + '</p>').join(''),
    text: ev.email_text,
  };
}

function cancelBlock_(reg, label) {
  const url = cancelUrl_(reg);
  return {
    html: '<p style="margin-top:24px;font-size:14px;color:#6f6b64;">Kun je toch niet? ' + label + ':<br>' +
      '<a href="' + esc_(url) + '" style="display:inline-block;margin-top:10px;padding:9px 16px;border:1px solid #141312;color:#141312;text-decoration:none;font-weight:700;font-size:12px;letter-spacing:1px;text-transform:uppercase;">Afmelden</a></p>',
    text: 'Kun je toch niet? ' + label + ': ' + url,
  };
}

function confirmationMail_(ev, reg) {
  const s = summary_(ev, reg), x = extra_(ev), c = cancelBlock_(reg, 'Meld je dan af via deze link, zodat iemand anders je plek kan krijgen');
  const subject = 'Bevestiging aanmelding: ' + ev.title;
  return {
    to: reg.email, subject: subject,
    htmlBody: shell_(subject, '<h1 style="' + H1_ + '">Je bent aangemeld!</h1><p>Hoi ' + esc_(reg.first_name) + ',</p>' +
      '<p>Bedankt voor je aanmelding voor <strong>' + esc_(ev.title) + '</strong>.</p>' + details_(ev) + x.html + s.html + c.html),
    body: 'Hoi ' + reg.first_name + ',\n\nBedankt voor je aanmelding voor ' + ev.title + '.\n\n' + detailsText_(ev) + '\n\n' +
      (x.text ? x.text + '\n\n' : '') + s.text + '\n\n' + c.text + '\n',
  };
}

function waitlistMail_(ev, reg, position) {
  const s = summary_(ev, reg), c = cancelBlock_(reg, 'Haal je dan van de wachtlijst via deze link');
  const subject = 'Je staat op de wachtlijst: ' + ev.title;
  return {
    to: reg.email, subject: subject,
    htmlBody: shell_(subject, '<h1 style="' + H1_ + '">Je staat op de wachtlijst</h1><p>Hoi ' + esc_(reg.first_name) + ',</p>' +
      '<p><strong>' + esc_(ev.title) + '</strong> is op dit moment vol. Je staat op de wachtlijst op <strong>plek ' + position + '</strong>.</p>' +
      '<p>Zodra er een plek vrijkomt, krijg je automatisch een plek en sturen we je een e-mail.</p>' + details_(ev) + s.html + c.html),
    body: 'Hoi ' + reg.first_name + ',\n\n' + ev.title + ' is op dit moment vol. Je staat op de wachtlijst op plek ' + position + '.\n' +
      'Zodra er een plek vrijkomt, krijg je automatisch een plek en sturen we je een e-mail.\n\n' + detailsText_(ev) + '\n\n' + s.text + '\n\n' + c.text + '\n',
  };
}

function promotedMail_(ev, reg) {
  const x = extra_(ev), c = cancelBlock_(reg, 'Meld je dan af via deze link, zodat de volgende op de wachtlijst je plek krijgt');
  const subject = 'Er is een plek vrijgekomen: ' + ev.title;
  return {
    to: reg.email, subject: subject,
    htmlBody: shell_(subject, '<h1 style="' + H1_ + '">Goed nieuws: je bent erbij!</h1><p>Hoi ' + esc_(reg.first_name) + ',</p>' +
      '<p>Er is een plek vrijgekomen voor <strong>' + esc_(ev.title) + '</strong>. Je stond op de wachtlijst en bent nu aangemeld.</p>' + details_(ev) + x.html + c.html),
    body: 'Hoi ' + reg.first_name + ',\n\nEr is een plek vrijgekomen voor ' + ev.title + '. Je stond op de wachtlijst en bent nu aangemeld.\n\n' +
      detailsText_(ev) + '\n\n' + (x.text ? x.text + '\n\n' : '') + c.text + '\n',
  };
}

function cancelledMail_(ev, reg, wasWaitlist) {
  const what = wasWaitlist ? 'van de wachtlijst gehaald' : 'afgemeld';
  const subject = 'Afmelding bevestigd: ' + ev.title;
  return {
    to: reg.email, subject: subject,
    htmlBody: shell_(subject, '<h1 style="' + H1_ + '">Je bent ' + what + '</h1><p>Hoi ' + esc_(reg.first_name) + ',</p>' +
      '<p>Je bent ' + what + ' voor <strong>' + esc_(ev.title) + '</strong>. Jammer dat je er niet bij kunt zijn!</p>' +
      '<p style="font-size:14px;color:#6f6b64;">Was dit een vergissing? Dan kun je je opnieuw aanmelden via de website, zolang er plek is.</p>'),
    body: 'Hoi ' + reg.first_name + ',\n\nJe bent ' + what + ' voor ' + ev.title + '. Jammer dat je er niet bij kunt zijn!\n\n' +
      'Was dit een vergissing? Dan kun je je opnieuw aanmelden via de website, zolang er plek is.\n',
  };
}

function testMail_() {
  const subject = 'Testmail van je aanmeldsite';
  return {
    subject: subject, name: CONFIG.SITE_NAME,
    htmlBody: shell_(subject, '<h1 style="' + H1_ + '">Het werkt!</h1><p>De aanmeldsite kan mails versturen via dit Gmail-account.</p>'),
    body: 'Het werkt! De aanmeldsite kan mails versturen via dit Gmail-account.',
  };
}
