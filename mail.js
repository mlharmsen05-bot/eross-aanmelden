// E-mail versturen. Zonder SMTP-instellingen worden mails niet verstuurd maar
// als .html-bestand opgeslagen in data/outbox (handig om te testen).
import nodemailer from 'nodemailer';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './db.js';
import { esc, fmtDate, answerText, SITE } from './views.js';

const {
  SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE,
  MAIL_FROM, MAIL_REPLY_TO,
} = process.env;

export const mailConfigured = !!SMTP_HOST;
const from = MAIL_FROM || (SMTP_USER ? `${SITE.name} <${SMTP_USER}>` : `${SITE.name} <noreply@localhost>`);
const outbox = path.join(dataDir, 'outbox');

const transport = mailConfigured
  ? nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT) || 587,
      secure: SMTP_SECURE ? SMTP_SECURE === 'true' : Number(SMTP_PORT) === 465,
      auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
    })
  : null;

export async function sendMail({ to, subject, html, text }) {
  if (!transport) {
    fs.mkdirSync(outbox, { recursive: true });
    const file = path.join(outbox, `${Date.now()}-${to.replace(/[^a-z0-9@.]/gi, '_')}.html`);
    fs.writeFileSync(file, `<!-- Aan: ${esc(to)} | Onderwerp: ${esc(subject)} -->\n${html}`);
    console.log(`[mail] SMTP niet ingesteld; mail aan ${to} opgeslagen in ${file}`);
    return;
  }
  await transport.sendMail({ from, to, replyTo: MAIL_REPLY_TO || undefined, subject, html, text });
}

// Versturen zonder te wachten: een mailfout mag een aanmelding nooit blokkeren.
export function sendInBackground(msg) {
  sendMail(msg).catch(err => console.error(`[mail] versturen aan ${msg.to} mislukt:`, err.message));
}

/* ---------------- sjablonen ---------------- */

// E-mailclients ondersteunen weinig CSS: tabellen en inline stijlen.
function shell(title, inner) {
  const F = "'Inter Tight','Helvetica Neue',Arial,sans-serif";
  return `<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8"><meta name="color-scheme" content="light only"><title>${esc(title)}</title></head>
<body style="margin:0;background:#141312;font-family:${F};color:#141312;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#141312;padding:28px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">
<tr><td style="padding:0 4px 18px;font-family:${F};font-size:13px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#f2f0e9;">
  ${esc(SITE.name)} <span style="color:#d6f25c;">${esc(SITE.est)}</span></td></tr>
<tr><td style="height:6px;background:#d6f25c;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="background:#f2f0e9;padding:32px 30px 26px;font-family:${F};font-size:16px;line-height:1.55;color:#141312;">${inner}</td></tr>
<tr><td style="padding:18px 4px 0;font-family:${F};font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#8a867d;">${esc(SITE.tagline)}</td></tr>
</table>
</td></tr></table></body></html>`;
}

const H1 = 'font-size:26px;line-height:1.1;margin:0 0 16px;text-transform:uppercase;letter-spacing:-0.3px;font-weight:800;color:#141312;';

function details(ev) {
  const rows = [];
  if (ev.starts_at) rows.push(`<strong>Wanneer:</strong> ${esc(fmtDate(ev.starts_at))}`);
  if (ev.location) rows.push(`<strong>Waar:</strong> ${esc(ev.location)}`);
  return rows.length ? `<p style="background:#141312;color:#f2f0e9;border-left:4px solid #d6f25c;padding:14px 18px;margin:18px 0;">${rows.join('<br>')}</p>` : '';
}

function detailsText(ev) {
  return [ev.starts_at && `Wanneer: ${fmtDate(ev.starts_at)}`, ev.location && `Waar: ${ev.location}`]
    .filter(Boolean).join('\n');
}

function summary(ev, reg) {
  const items = [
    ['Naam', `${reg.first_name} ${reg.last_name}`],
    ['E-mail', reg.email],
    ['Telefoon', reg.phone],
    ...ev.fields.map(f => [f.label, answerText(f, reg.answers[f.id])]),
  ].filter(([, v]) => v);
  return {
    html: `<p style="margin:20px 0 6px;font-weight:600;">Je gegevens</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;width:100%;">
      ${items.map(([k, v]) => `<tr><td width="1%" style="padding:3px 20px 3px 0;color:#6f6b64;vertical-align:top;white-space:nowrap;">${esc(k)}</td><td style="padding:3px 0;">${esc(v)}</td></tr>`).join('')}
      </table>`,
    text: 'Je gegevens:\n' + items.map(([k, v]) => `- ${k}: ${v}`).join('\n'),
  };
}

function extraText(ev) {
  if (!ev.email_text) return { html: '', text: '' };
  const html = ev.email_text.split(/\n{2,}/).filter(p => p.trim())
    .map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  return { html, text: ev.email_text };
}

const cap = t => t.charAt(0).toUpperCase() + t.slice(1);

function cancelBlock(cancelUrl, label) {
  return {
    html: `<p style="margin-top:24px;font-size:14px;color:#6f6b64;">Kun je toch niet? ${cap(label)}:<br>
      <a href="${esc(cancelUrl)}" style="display:inline-block;margin-top:10px;padding:9px 16px;border:1px solid #141312;color:#141312;text-decoration:none;font-weight:700;font-size:12px;letter-spacing:1px;text-transform:uppercase;">Afmelden</a></p>`,
    text: `Kun je toch niet? ${cap(label)}: ${cancelUrl}`,
  };
}

export function confirmationMail(ev, reg, cancelUrl) {
  const s = summary(ev, reg), x = extraText(ev), c = cancelBlock(cancelUrl, 'meld je dan af via deze link, zodat iemand anders je plek kan krijgen');
  const subject = `Bevestiging aanmelding: ${ev.title}`;
  return {
    to: reg.email, subject,
    html: shell(subject, `<h1 style="${H1}">Je bent aangemeld!</h1>
      <p>Hoi ${esc(reg.first_name)},</p>
      <p>Bedankt voor je aanmelding voor <strong>${esc(ev.title)}</strong>.</p>
      ${details(ev)}${x.html}${s.html}${c.html}`),
    text: `Hoi ${reg.first_name},\n\nBedankt voor je aanmelding voor ${ev.title}.\n\n${detailsText(ev)}\n\n${x.text ? x.text + '\n\n' : ''}${s.text}\n\n${c.text}\n`,
  };
}

export function waitlistMail(ev, reg, position, cancelUrl) {
  const s = summary(ev, reg), c = cancelBlock(cancelUrl, 'haal je dan van de wachtlijst via deze link');
  const subject = `Je staat op de wachtlijst: ${ev.title}`;
  return {
    to: reg.email, subject,
    html: shell(subject, `<h1 style="${H1}">Je staat op de wachtlijst</h1>
      <p>Hoi ${esc(reg.first_name)},</p>
      <p><strong>${esc(ev.title)}</strong> is op dit moment vol. Je staat op de wachtlijst op <strong>plek ${position}</strong>.</p>
      <p>Zodra er een plek vrijkomt, krijg je automatisch een plek en sturen we je een e-mail.</p>
      ${details(ev)}${s.html}${c.html}`),
    text: `Hoi ${reg.first_name},\n\n${ev.title} is op dit moment vol. Je staat op de wachtlijst op plek ${position}.\nZodra er een plek vrijkomt, krijg je automatisch een plek en sturen we je een e-mail.\n\n${detailsText(ev)}\n\n${s.text}\n\n${c.text}\n`,
  };
}

export function promotedMail(ev, reg, cancelUrl) {
  const x = extraText(ev), c = cancelBlock(cancelUrl, 'meld je dan af via deze link, zodat de volgende op de wachtlijst je plek krijgt');
  const subject = `Er is een plek vrijgekomen: ${ev.title}`;
  return {
    to: reg.email, subject,
    html: shell(subject, `<h1 style="${H1}">Goed nieuws: je bent erbij!</h1>
      <p>Hoi ${esc(reg.first_name)},</p>
      <p>Er is een plek vrijgekomen voor <strong>${esc(ev.title)}</strong>. Je stond op de wachtlijst en bent nu aangemeld.</p>
      ${details(ev)}${x.html}${c.html}`),
    text: `Hoi ${reg.first_name},\n\nEr is een plek vrijgekomen voor ${ev.title}. Je stond op de wachtlijst en bent nu aangemeld.\n\n${detailsText(ev)}\n\n${x.text ? x.text + '\n\n' : ''}${c.text}\n`,
  };
}

export function cancelledMail(ev, reg, wasWaitlist) {
  const what = wasWaitlist ? 'van de wachtlijst gehaald' : 'afgemeld';
  const subject = `Afmelding bevestigd: ${ev.title}`;
  return {
    to: reg.email, subject,
    html: shell(subject, `<h1 style="${H1}">Je bent ${what}</h1>
      <p>Hoi ${esc(reg.first_name)},</p>
      <p>Je bent ${what} voor <strong>${esc(ev.title)}</strong>. Jammer dat je er niet bij kunt zijn!</p>
      <p style="font-size:14px;color:#6f6b64;">Was dit een vergissing? Dan kun je je opnieuw aanmelden via de website, zolang er plek is.</p>`),
    text: `Hoi ${reg.first_name},\n\nJe bent ${what} voor ${ev.title}. Jammer dat je er niet bij kunt zijn!\n\nWas dit een vergissing? Dan kun je je opnieuw aanmelden via de website, zolang er plek is.\n`,
  };
}

export function testMail(to) {
  const subject = 'Testmail van je aanmeldsite';
  return {
    to, subject,
    html: shell(subject, '<h1 style="${H1}">Het werkt!</h1><p>De e-mailinstellingen van je aanmeldsite zijn goed ingesteld.</p>'),
    text: 'Het werkt! De e-mailinstellingen van je aanmeldsite zijn goed ingesteld.',
  };
}
