# Evenement-aanmelding

Een kleine webapplicatie waarmee mensen zich kunnen aanmelden voor evenementen,
met een beheeromgeving om evenementen aan te maken en online te zetten.

## Wat kan het?

**Publieke kant** (`/`)
- Overzicht van alle evenementen die online staan
- Aanmeldformulier per evenement (`/e/<webadres>`) met altijd:
  voornaam\*, achternaam\*, e-mailadres\* en telefoonnummer (optioneel)
- Plus de extra velden die je per evenement instelt
- Controle op invoer, dubbele aanmelding (zelfde e-mail) en spam (honeypot)
- **Bevestigingsmail** met de gegevens van het evenement, de ingevulde antwoorden en een afmeldlink
- **Zelf afmelden** via de link in de mail (met een bevestigingsknop, zodat niemand per ongeluk wordt afgemeld)
- **Wachtlijst**: is het vol, dan kun je je op de wachtlijst zetten. Komt er een plek vrij, dan schuift
  de eerste op de wachtlijst automatisch door en krijgt een e-mail
- Melding als de aanmeldtermijn voorbij is

**Beheer** (`/admin`, met wachtwoord)
- Evenementen aanmaken, bewerken, verwijderen
- Met één klik online zetten / offline halen
- Per evenement extra velden toevoegen, verplicht of optioneel:
  korte tekst, lange tekst, getal, datum, keuzelijst, één keuze, meerdere keuzes, akkoord-vinkje
- Optioneel: maximaal aantal deelnemers, wachtlijst aan/uit en sluitingsdatum voor aanmelden
- Per evenement een eigen extra tekst in de bevestigingsmail
- Deelnemers, wachtlijst en afmeldingen apart bekijken; iemand afmelden, een plek geven of verwijderen
- Verhoog je het maximum, dan schuiven mensen van de wachtlijst automatisch door
- Alles downloaden als CSV (opent direct in Excel)
- Testmail versturen om de e-mailinstellingen te controleren

## Lokaal starten

Nodig: [Node.js](https://nodejs.org) versie 22.13 of nieuwer.

```bash
npm install
```

```bash
ADMIN_PASSWORD=kies-een-sterk-wachtwoord npm start
```

Open daarna http://localhost:3000 (publiek) en http://localhost:3000/admin (beheer).

## Instellingen (omgevingsvariabelen)

| Variabele        | Verplicht | Uitleg |
|------------------|-----------|--------|
| `ADMIN_PASSWORD` | ja        | Wachtwoord voor de beheeromgeving |
| `SESSION_SECRET` | aanbevolen | Lange willekeurige tekst; zonder deze moet je na elke herstart opnieuw inloggen |
| `PORT`           | nee       | Poort (standaard 3000) |
| `DATA_DIR`       | nee       | Map voor de database (standaard `./data`) |
| `NODE_ENV`       | nee       | Zet op `production` zodra de site via https draait (beveiligde cookie) |
| `BASE_URL`       | aanbevolen | Het publieke adres, bijv. `https://aanmelden.mijnvereniging.nl` (voor de links in e-mails) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | voor e-mail | Gegevens van je mailserver, zie hieronder |
| `MAIL_FROM`      | voor e-mail | Afzender, bijv. `Mijn Vereniging <info@mijnvereniging.nl>` |
| `MAIL_REPLY_TO`  | nee       | Adres waar antwoorden op de mail heen gaan |
| `SITE_NAME`      | nee       | Naam in kop, mails en titel (standaard `Eross Running Club`) |
| `SITE_TAGLINE`   | nee       | Regel boven de grote kop (standaard `The street · The club · The connection`) |
| `SITE_EST`       | nee       | Lime accent achter de naam (standaard `EST26`) |

## Vormgeving

Huisstijl van Eross Running Club: bijna-zwart (`#141312`), gebroken wit (`#f2f0e9`),
lime (`#d6f25c`), baanrood (`#e2553e`) en baanroze (`#c98a82`), lettertype Inter Tight
(meegeleverd in `public/fonts`, dus geen verbinding met Google nodig). De baanlijnen in
`public/track-*.svg` zijn zelfgetekende illustraties. Kleuren aanpassen doe je bovenaan
`public/style.css`.

## E-mail instellen

Zonder `SMTP_HOST` worden mails **niet verstuurd** maar als bestand opgeslagen in `data/outbox`
(handig om te testen). In de beheeromgeving staat dan een gele melding.

Voorbeelden:

- **Brevo** (gratis tot 300 mails per dag): maak een account, ga naar *SMTP & API* en gebruik
  `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, je Brevo-login als `SMTP_USER` en de SMTP-sleutel als `SMTP_PASS`.
  Verifieer je afzenderadres of domein in Brevo.
- **Gmail**: zet tweestapsverificatie aan, maak een *app-wachtwoord* aan en gebruik
  `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, je Gmail-adres als `SMTP_USER` en het app-wachtwoord als `SMTP_PASS`.
  Geschikt voor kleine aantallen (max. ca. 500 per dag).
- **Eigen domein / hostingpakket**: de SMTP-gegevens staan meestal in het controlepaneel van je hoster.

Gebruik daarna de knop *Testmail versturen* onderaan de beheerpagina.

Alle gegevens staan in één SQLite-bestand: `data/aanmeldingen.db`. Maak daar regelmatig een back-up van.

## Online zetten met Render

De repository bevat een `render.yaml`, waarmee Render alles in één keer instelt.

1. Maak een account op [render.com](https://render.com) en koppel je GitHub-account.
2. Kies **New → Blueprint** en selecteer de repository `eross-aanmelden`.
3. Vul in het formulier in:
   - `ADMIN_PASSWORD`: een sterk wachtwoord voor `/admin`
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`: de gegevens van je maildienst (zie "E-mail instellen")
4. Klik **Apply**. Na een paar minuten staat de site op `https://eross-aanmelden.onrender.com` (of een vergelijkbaar adres).
5. Ga naar `/admin`, log in en verstuur onderaan een testmail.

Kosten: het *Starter*-plan (ca. $7 per maand) plus 1 GB opslag (ca. $0,25 per maand).
Elke wijziging op de `main`-branch wordt automatisch online gezet.
Eigen domein (bijv. `aanmelden.erossrunning.nl`)? Voeg het toe onder **Settings → Custom Domains**
en zet daarna `BASE_URL` op dat adres.

## Online zetten (andere hosting)

Elke host die Node.js of Docker draait werkt, bijvoorbeeld Render, Railway, Fly.io
of een eigen VPS. Belangrijk: zorg voor **blijvende opslag** (een "volume" / "persistent disk")
voor de map uit `DATA_DIR`, anders ben je aanmeldingen kwijt bij een herstart.

Met Docker:

```bash
docker build -t evenement-aanmelding .
```

```bash
docker run -d -p 3000:3000 -v aanmeldingen:/data -e ADMIN_PASSWORD=... -e SESSION_SECRET=... evenement-aanmelding
```

## Privacy (AVG)

Je verzamelt persoonsgegevens. Vermeld in de omschrijving van het evenement (of in een
akkoord-vinkje) waarvoor je de gegevens gebruikt, en verwijder aanmeldingen
(of het hele evenement) als je ze niet meer nodig hebt.
