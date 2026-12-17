import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Events, Registrations } from './db.js';
import * as V from './views.js';
import * as Mail from './mail.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TZ = process.env.TZ_DISPLAY || 'Europe/Amsterdam';
const SECURE_COOKIE = process.env.NODE_ENV === 'production';
const BASE_URL = (process.env.BASE_URL || '').replace(/\/+$/, '');

if (!ADMIN_PASSWORD) {
  console.error('Stel ADMIN_PASSWORD in (bijv. ADMIN_PASSWORD=geheim npm start).');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: false, limit: '200kb' }));
app.use('/static', express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'same-origin');
  res.set('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'");
  next();
});

/* ---------------- hulpfuncties ---------------- */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[0-9\s\-().]{8,20}$/;

function str(v, max = 500) {
  if (Array.isArray(v)) v = v[0];
  return String(v ?? '').trim().slice(0, max);
}

// Huidige tijd in de weergave-tijdzone als "YYYY-MM-DDTHH:MM" (zelfde formaat als datetime-local).
function nowLocal() {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(new Date()).replace(' ', 'T');
}

function slugify(s) {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'evenement';
}

function uniqueSlug(base, exceptId = 0) {
  let slug = base, i = 2;
  while (Events.slugExists(slug, exceptId)) slug = `${base}-${i++}`;
  return slug;
}

// open | waitlist (vol, wachtlijst mogelijk) | full | closed
function eventStatus(ev) {
  if (ev.deadline && nowLocal() > ev.deadline) return { status: 'closed', spotsLeft: null };
  if (ev.max_participants) {
    const left = ev.max_participants - Registrations.count(ev.id);
    const waitCount = Registrations.waitlistCount(ev.id);
    // Staat er al iemand op de wachtlijst, dan gaat die voor op nieuwe aanmelders.
    if (left <= 0 || waitCount > 0) {
      return { status: ev.waitlist_enabled ? 'waitlist' : 'full', spotsLeft: 0, waitCount };
    }
    return { status: 'open', spotsLeft: left };
  }
  return { status: 'open', spotsLeft: null };
}

function baseUrl(req) {
  return BASE_URL || `${req.protocol}://${req.get('host')}`;
}
function cancelUrl(req, reg) {
  return `${baseUrl(req)}/afmelden/${reg.token}`;
}

// Vrije plekken opvullen vanaf de wachtlijst (oudste eerst) en die mensen mailen.
function fillFromWaitlist(req, ev) {
  for (;;) {
    if (ev.max_participants && Registrations.count(ev.id) >= ev.max_participants) return;
    const next = Registrations.nextOnWaitlist(ev.id);
    if (!next) return;
    Registrations.promote(next.id);
    Mail.sendInBackground(Mail.promotedMail(ev, next, cancelUrl(req, next)));
  }
}

/* ---------------- sessie (ondertekende cookie) ---------------- */

const COOKIE = 'adm';
const SESSION_HOURS = 12;

function sign(value) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('base64url');
}
function getCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}
function isAdmin(req) {
  const c = getCookie(req, COOKIE);
  if (!c) return false;
  const [exp, sig] = c.split('.');
  if (!exp || !sig) return false;
  const good = sign(exp);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return false;
  return Number(exp) > Date.now();
}
function setSession(res) {
  const exp = String(Date.now() + SESSION_HOURS * 3600e3);
  res.cookie(COOKIE, `${exp}.${sign(exp)}`, {
    httpOnly: true, sameSite: 'strict', secure: SECURE_COOKIE, maxAge: SESSION_HOURS * 3600e3, path: '/',
  });
}
function requireAdmin(req, res, next) {
  if (isAdmin(req)) return next();
  if (req.method === 'GET') return res.redirect('/admin/login');
  res.status(401).send('Niet ingelogd');
}
// Extra bescherming tegen CSRF naast SameSite=strict: POST moet van dezelfde site komen.
function sameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (origin && new URL(origin).host !== req.get('host')) return res.status(403).send('Ongeldige herkomst');
  next();
}

// Eenvoudige rem op inlogpogingen per IP.
const attempts = new Map();
function loginAllowed(ip) {
  const a = attempts.get(ip);
  if (!a || a.until < Date.now()) return true;
  return a.count < 10;
}
function loginFailed(ip) {
  const a = attempts.get(ip);
  if (!a || a.until < Date.now()) attempts.set(ip, { count: 1, until: Date.now() + 15 * 60e3 });
  else a.count++;
}

/* ---------------- publiek ---------------- */

// Voor de hostingdienst: controleert of de app en de database werken.
app.get('/healthz', (req, res) => {
  Events.published();
  res.type('text').send('ok');
});

app.get('/', (req, res) => {
  res.send(V.publicIndex(Events.published()));
});

app.get('/e/:slug', (req, res) => {
  const ev = Events.bySlug(req.params.slug);
  if (!ev || !ev.published) return res.status(404).send(V.notFound());
  res.send(V.publicEvent(ev, eventStatus(ev)));
});

app.post('/e/:slug', sameOrigin, (req, res) => {
  const ev = Events.bySlug(req.params.slug);
  if (!ev || !ev.published) return res.status(404).send(V.notFound());

  const st = eventStatus(ev);
  if (st.status !== 'open' && st.status !== 'waitlist') return res.status(409).send(V.publicEvent(ev, st));

  // Honeypot tegen spambots: dit veld is onzichtbaar voor mensen.
  if (str(req.body.website)) return res.redirect(303, '/');

  const values = {
    first_name: str(req.body.first_name, 100),
    last_name: str(req.body.last_name, 100),
    email: str(req.body.email, 200).toLowerCase(),
    phone: str(req.body.phone, 30),
  };
  const errors = {};
  if (!values.first_name) errors.first_name = 'Vul je voornaam in.';
  if (!values.last_name) errors.last_name = 'Vul je achternaam in.';
  if (!values.email) errors.email = 'Vul je e-mailadres in.';
  else if (!EMAIL_RE.test(values.email)) errors.email = 'Dit e-mailadres lijkt niet te kloppen.';
  if (values.phone && !PHONE_RE.test(values.phone)) errors.phone = 'Dit telefoonnummer lijkt niet te kloppen.';

  const answers = {};
  for (const f of ev.fields) {
    const key = `f_${f.id}`;
    const raw = req.body[key];
    let v;
    if (f.type === 'checkboxes') {
      v = (Array.isArray(raw) ? raw : raw ? [raw] : []).map(x => str(x)).filter(x => f.options.includes(x));
      values[key] = v;
      if (f.required && !v.length) errors[key] = 'Kies minstens één optie.';
    } else if (f.type === 'checkbox') {
      v = !!raw;
      values[key] = v;
      if (f.required && !v) errors[key] = 'Dit vakje moet aangevinkt zijn.';
    } else {
      v = str(raw, f.type === 'textarea' ? 5000 : 500);
      values[key] = v;
      if (f.required && !v) errors[key] = 'Dit veld is verplicht.';
      else if (v && (f.type === 'select' || f.type === 'radio') && !f.options.includes(v)) errors[key] = 'Kies een geldige optie.';
      else if (v && f.type === 'number' && !/^-?\d+([.,]\d+)?$/.test(v)) errors[key] = 'Vul een getal in.';
      else if (v && f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errors[key] = 'Vul een geldige datum in.';
    }
    answers[f.id] = v;
  }

  if (!errors.email && Registrations.emailExists(ev.id, values.email)) {
    errors.email = 'Met dit e-mailadres is al iemand aangemeld voor dit evenement.';
  }

  if (Object.keys(errors).length) {
    errors._form = 'Niet alle velden zijn goed ingevuld. Controleer de gemarkeerde velden.';
    return res.status(422).send(V.publicEvent(ev, { ...st, values, errors }));
  }

  const reg = Registrations.create(ev.id, { ...values, answers }, st.status === 'waitlist' ? 'waitlist' : 'confirmed');
  if (reg.status === 'waitlist') {
    Mail.sendInBackground(Mail.waitlistMail(ev, reg, Registrations.waitlistPosition(reg), cancelUrl(req, reg)));
  } else {
    Mail.sendInBackground(Mail.confirmationMail(ev, reg, cancelUrl(req, reg)));
  }
  res.redirect(303, `/e/${ev.slug}/bedankt?t=${reg.token}`);
});

app.get('/e/:slug/bedankt', (req, res) => {
  const ev = Events.bySlug(req.params.slug);
  const reg = Registrations.byToken(str(req.query.t, 100));
  if (!ev || !reg || reg.event_id !== ev.id) return res.status(404).send(V.notFound());
  if (reg.status === 'cancelled') return res.redirect(`/afmelden/${reg.token}`);
  res.send(V.publicThanks(ev, reg, reg.status === 'waitlist' ? Registrations.waitlistPosition(reg) : null));
});

/* ---------------- afmelden ---------------- */

function loadByToken(req, res, next) {
  const reg = Registrations.byToken(str(req.params.token, 100));
  const ev = reg && Events.byId(reg.event_id);
  if (!reg || !ev) return res.status(404).send(V.notFound());
  req.reg = reg; req.ev = ev;
  next();
}

// GET toont alleen een knop: mailprogramma's die links vooraf openen, melden zo niemand per ongeluk af.
app.get('/afmelden/:token', loadByToken, (req, res) => {
  res.set('X-Robots-Tag', 'noindex');
  res.send(V.cancelPage(req.ev, req.reg));
});

app.post('/afmelden/:token', sameOrigin, loadByToken, (req, res) => {
  const { reg, ev } = req;
  if (reg.status !== 'cancelled') {
    Registrations.cancel(reg.id);
    Mail.sendInBackground(Mail.cancelledMail(ev, reg, reg.status === 'waitlist'));
    if (reg.status === 'confirmed') fillFromWaitlist(req, ev);
  }
  res.send(V.cancelPage(ev, { ...reg, status: 'cancelled' }, { done: true }));
});

/* ---------------- beheer ---------------- */

app.get('/admin/login', (req, res) => {
  if (isAdmin(req)) return res.redirect('/admin');
  res.send(V.adminLogin());
});

app.post('/admin/login', sameOrigin, (req, res) => {
  const ip = req.ip;
  if (!loginAllowed(ip)) return res.status(429).send(V.adminLogin('Te veel pogingen. Probeer het over 15 minuten opnieuw.'));
  const given = crypto.createHash('sha256').update(str(req.body.password, 200)).digest();
  const real = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
  if (!crypto.timingSafeEqual(given, real)) {
    loginFailed(ip);
    return res.status(401).send(V.adminLogin('Onjuist wachtwoord.'));
  }
  attempts.delete(ip);
  setSession(res);
  res.redirect(303, '/admin');
});

app.post('/admin/logout', (req, res) => {
  res.clearCookie(COOKIE, { path: '/' });
  res.redirect(303, '/admin/login');
});

app.use('/admin', requireAdmin, sameOrigin);

const flashOf = req => ({ created: 'Evenement aangemaakt.', saved: 'Wijzigingen opgeslagen.',
  online: 'Het evenement staat nu online.', offline: 'Het evenement is offline gehaald.',
  deleted: 'Evenement verwijderd.', regdeleted: 'Aanmelding verwijderd.',
  regcancelled: 'Aanmelding afgemeld.', promoted: 'Plek gegeven; de deelnemer krijgt een e-mail.',
  testmail: 'Testmail verstuurd. Kijk in je inbox (en spammap).',
  testmailfail: 'Testmail versturen is mislukt. Controleer de SMTP-instellingen (zie de serverlog).' }[req.query.m] || '');

app.get('/admin', (req, res) => res.send(V.adminIndex(Events.all(), flashOf(req), Mail.mailConfigured)));

app.post('/admin/testmail', async (req, res) => {
  const to = str(req.body.to, 200);
  if (!EMAIL_RE.test(to)) return res.redirect(303, '/admin?m=testmailfail');
  try {
    await Mail.sendMail(Mail.testMail(to));
    res.redirect(303, '/admin?m=testmail');
  } catch (err) {
    console.error('[mail] testmail mislukt:', err.message);
    res.redirect(303, '/admin?m=testmailfail');
  }
});

function parseEventForm(body, existing = null) {
  const errors = {};
  const ev = {
    title: str(body.title, 200),
    slug: slugify(str(body.slug, 80)),
    description: str(body.description, 10000),
    location: str(body.location, 200),
    starts_at: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str(body.starts_at)) ? str(body.starts_at) : '',
    deadline: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str(body.deadline)) ? str(body.deadline) : '',
    max_participants: null,
    published: body.published === '1',
    waitlist_enabled: body.waitlist_enabled === '1',
    email_text: str(body.email_text, 5000),
    fields: [],
  };
  if (!ev.title) errors.title = 'Een titel is verplicht.';
  if (!str(body.slug)) ev.slug = slugify(ev.title);

  const max = str(body.max_participants);
  if (max) {
    if (!/^\d+$/.test(max) || Number(max) < 1) errors.max_participants = 'Vul een positief getal in of laat leeg.';
    else ev.max_participants = Number(max);
  }

  let raw = [];
  try { raw = JSON.parse(str(body.fields_json, 100000) || '[]'); } catch { errors.fields = 'De extra velden konden niet worden gelezen.'; }
  if (!Array.isArray(raw)) raw = [];
  const seen = new Set();
  for (const f of raw.slice(0, 50)) {
    const type = V.FIELD_TYPES[f?.type] ? f.type : 'text';
    let id = String(f?.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
    if (!id || seen.has(id)) id = crypto.randomBytes(4).toString('hex');
    seen.add(id);
    const label = String(f?.label || '').trim().slice(0, 200);
    if (!label) { errors.fields = 'Elk extra veld heeft een vraag/label nodig.'; continue; }
    const options = V.OPTION_TYPES.includes(type)
      ? [...new Set((Array.isArray(f.options) ? f.options : []).map(o => String(o).trim().slice(0, 200)).filter(Boolean))]
      : [];
    if (V.OPTION_TYPES.includes(type) && !options.length) errors.fields = `Geef keuzemogelijkheden op voor "${label}".`;
    ev.fields.push({ id, label, type, required: !!f.required, help: String(f?.help || '').trim().slice(0, 300), options });
  }
  if (existing) ev.id = existing.id;
  return { ev, errors };
}

app.get('/admin/events/new', (req, res) => {
  res.send(V.adminEventForm({ title: '', slug: '', description: '', location: '', starts_at: '', deadline: '', max_participants: null, fields: [], published: false, waitlist_enabled: true, email_text: '' }));
});

app.post('/admin/events', (req, res) => {
  const { ev, errors } = parseEventForm(req.body);
  if (Object.keys(errors).length) {
    errors._form = 'Controleer de invoer.';
    return res.status(422).send(V.adminEventForm(ev, { errors }));
  }
  ev.slug = uniqueSlug(ev.slug);
  const id = Events.create(ev);
  res.redirect(303, `/admin/events/${id}?m=created`);
});

function loadEvent(req, res, next) {
  const ev = Events.byId(Number(req.params.id));
  if (!ev) return res.status(404).send(V.notFound());
  req.ev = ev;
  next();
}

app.get('/admin/events/:id', loadEvent, (req, res) => {
  res.send(V.adminEventForm(req.ev, { flash: flashOf(req) }));
});

app.post('/admin/events/:id', loadEvent, (req, res) => {
  const { ev, errors } = parseEventForm(req.body, req.ev);
  if (ev.slug !== req.ev.slug && Events.slugExists(ev.slug, req.ev.id)) errors.slug = 'Dit webadres is al in gebruik.';
  if (Object.keys(errors).length) {
    errors._form = 'Controleer de invoer.';
    return res.status(422).send(V.adminEventForm(ev, { errors }));
  }
  Events.update(req.ev.id, ev);
  // Maximum verhoogd of weggehaald? Dan schuiven mensen van de wachtlijst door.
  fillFromWaitlist(req, Events.byId(req.ev.id));
  res.redirect(303, `/admin/events/${req.ev.id}?m=saved`);
});

app.post('/admin/events/:id/publish', loadEvent, (req, res) => {
  const on = req.body.published === '1';
  Events.setPublished(req.ev.id, on);
  res.redirect(303, `/admin?m=${on ? 'online' : 'offline'}`);
});

app.post('/admin/events/:id/delete', loadEvent, (req, res) => {
  Events.remove(req.ev.id);
  res.redirect(303, '/admin?m=deleted');
});

app.get('/admin/events/:id/registrations', loadEvent, (req, res) => {
  res.send(V.adminRegistrations(req.ev, Registrations.forEvent(req.ev.id), flashOf(req)));
});

function loadReg(req, res, next) {
  const reg = Registrations.byId(Number(req.params.rid), req.ev.id);
  if (!reg) return res.status(404).send(V.notFound());
  req.reg = reg;
  next();
}
const regsUrl = (ev, m) => `/admin/events/${ev.id}/registrations?m=${m}`;

app.post('/admin/events/:id/registrations/:rid/cancel', loadEvent, loadReg, (req, res) => {
  if (req.reg.status !== 'cancelled') {
    Registrations.cancel(req.reg.id);
    if (req.reg.status === 'confirmed') fillFromWaitlist(req, req.ev);
  }
  res.redirect(303, regsUrl(req.ev, 'regcancelled'));
});

app.post('/admin/events/:id/registrations/:rid/promote', loadEvent, loadReg, (req, res) => {
  if (req.reg.status === 'waitlist') {
    Registrations.promote(req.reg.id);
    Mail.sendInBackground(Mail.promotedMail(req.ev, req.reg, cancelUrl(req, req.reg)));
  }
  res.redirect(303, regsUrl(req.ev, 'promoted'));
});

app.post('/admin/events/:id/registrations/:rid/delete', loadEvent, loadReg, (req, res) => {
  Registrations.remove(req.reg.id, req.ev.id);
  if (req.reg.status === 'confirmed') fillFromWaitlist(req, req.ev);
  res.redirect(303, regsUrl(req.ev, 'regdeleted'));
});

app.get('/admin/events/:id/registrations.csv', loadEvent, (req, res) => {
  const ev = req.ev;
  // Puntkomma + BOM: opent direct goed in Nederlandse Excel.
  const cell = v => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // voorkom formule-injectie in Excel
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const STATUS = { confirmed: 'Aangemeld', waitlist: 'Wachtlijst', cancelled: 'Afgemeld' };
  const header = ['Status', 'Voornaam', 'Achternaam', 'E-mail', 'Telefoon', ...ev.fields.map(f => f.label), 'Aangemeld op', 'Afgemeld op'];
  const lines = [header.map(cell).join(';')];
  const order = { confirmed: 0, waitlist: 1, cancelled: 2 };
  const regs = Registrations.forEvent(ev.id).sort((a, b) => order[a.status] - order[b.status]);
  for (const r of regs) {
    lines.push([STATUS[r.status], r.first_name, r.last_name, r.email, r.phone,
      ...ev.fields.map(f => V.answerText(f, r.answers[f.id])), V.fmtStamp(r.created_at), r.cancelled_at ? V.fmtStamp(r.cancelled_at) : ''].map(cell).join(';'));
  }
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="aanmeldingen-${ev.slug}.csv"`);
  res.send('\uFEFF' + lines.join('\r\n'));
});

app.use((req, res) => res.status(404).send(V.notFound()));

app.listen(PORT, () => {
  console.log(`Aanmeldsite draait op http://localhost:${PORT}  (beheer: /admin)`);
});
