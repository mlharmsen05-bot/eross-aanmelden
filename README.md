# Eross Running Club · aanmeldsite

Aanmeldpagina's voor de evenementen van Eross Running Club, met een beheeromgeving.
Helemaal **gratis**: de website staat op GitHub Pages, de gegevens in een Google Sheet
en de bevestigingsmails gaan via het Gmail-account van de club.

```
Bezoeker ──► Website (GitHub Pages, map docs/)
                 │
                 ▼
             Google Apps Script (apps-script/Code.gs)
                 ├── Google Sheet: tabbladen "Evenementen" en "Aanmeldingen"
                 └── Gmail: bevestigingsmails
```

## Wat kan het?

**Voor bezoekers**
- Overzicht van alle evenementen die online staan
- Aanmeldformulier met altijd voornaam\*, achternaam\*, e-mail\* en telefoon (optioneel),
  plus de extra velden die je per evenement instelt
- Bevestigingsmail met de gegevens, de antwoorden en een afmeldlink
- Zelf afmelden via de link in de mail
- Wachtlijst: is het vol, dan kun je je op de wachtlijst zetten. Komt er een plek vrij,
  dan schuift de eerste automatisch door en krijgt een mail

**Beheer** (`beheer.html`, met wachtwoord)
- Evenementen aanmaken, bewerken, verwijderen en online/offline zetten
- Extra velden per evenement, verplicht of optioneel: korte tekst, lange tekst, getal, datum,
  keuzelijst, één keuze, meerdere keuzes, akkoord-vinkje
- Maximaal aantal deelnemers, wachtlijst aan/uit, sluitingsdatum, eigen tekst in de mail
- Deelnemers, wachtlijst en afmeldingen bekijken; iemand afmelden, een plek geven of verwijderen
- Download als CSV voor Excel, en alles staat ook gewoon in de Google Sheet

## Installatie (eenmalig, ongeveer 15 minuten)

### 1. Google Sheet en script (in het club-Google-account)

1. Log in op het **Gmail-account van de club** en maak een nieuwe Google Sheet,
   bijvoorbeeld "Eross aanmeldingen".
2. Kies in de Sheet **Extensies → Apps Script**.
3. Verwijder de voorbeeldcode, plak de volledige inhoud van
   [`apps-script/Code.gs`](apps-script/Code.gs) en klik op **Opslaan** (diskette-icoon).
4. Ga terug naar de Sheet en **herlaad de pagina**. Er verschijnt een menu **Eross**.
5. Kies **Eross → Installeren / beheerwachtwoord instellen**.
   - Google vraagt om toestemming. Kies het club-account.
   - Zie je "Google heeft deze app niet geverifieerd"? Klik op **Geavanceerd** →
     **Ga naar … (onveilig)**. Dat is normaal: het is je eigen script.
   - Klik op **Toestaan** (Sheets bewerken en mail versturen namens het account).
   - Kies daarna het **beheerwachtwoord** voor de website.

### 2. Het script als web-app publiceren

1. Klik in Apps Script rechtsboven op **Implementeren → Nieuwe implementatie**.
2. Klik op het tandwiel bij "Type selecteren" en kies **Web-app**.
3. Vul in:
   - Beschrijving: `Eross aanmelden`
   - Uitvoeren als: **Ik** (het club-account)
   - Wie heeft toegang: **Iedereen**
4. Klik op **Implementeren** en kopieer de **URL van de web-app** (eindigt op `/exec`).

### 3. Website koppelen

Zet die URL in [`docs/config.js`](docs/config.js) bij `API_URL` (op GitHub: open het bestand,
klik op het potloodje, plak de URL tussen de aanhalingstekens en kies **Commit changes**).

### 4. GitHub Pages aanzetten

1. GitHub Pages is gratis voor **openbare** repositories. Zet de repository openbaar:
   **Settings → General → Danger Zone → Change visibility → Public**.
   Er staan geen wachtwoorden of persoonsgegevens in de code: die staan in Google.
2. Ga naar **Settings → Pages**, kies bij *Source* **Deploy from a branch**,
   branch **main**, map **/docs**, en klik op **Save**.
3. Na een paar minuten staat de site tijdelijk op
   `https://mlharmsen05-bot.github.io/eross-aanmelden/`. Zodra het domein (stap 4b) werkt,
   stuurt GitHub dat adres automatisch door naar **https://eross.nl**.

### 4b. Eigen domein eross.nl koppelen

Het bestand `docs/CNAME` vertelt GitHub al dat de site op `eross.nl` hoort.
Bij de partij waar je eross.nl hebt geregistreerd (bijv. TransIP, Mijndomein, Strato),
stel je in het **DNS-beheer** deze records in:

| Type | Naam | Waarde |
|---|---|---|
| A | `@` (eross.nl zelf) | `185.199.108.153` |
| A | `@` | `185.199.109.153` |
| A | `@` | `185.199.110.153` |
| A | `@` | `185.199.111.153` |
| AAAA | `@` | `2606:50c0:8000::153` |
| AAAA | `@` | `2606:50c0:8001::153` |
| AAAA | `@` | `2606:50c0:8002::153` |
| AAAA | `@` | `2606:50c0:8003::153` |
| CNAME | `www` | `mlharmsen05-bot.github.io` |

- Verwijder **bestaande A-, AAAA- en www-records** die naar een andere website wijzen
  (bijvoorbeeld een parkeerpagina van de registrar).
- Laat **MX- en TXT-records voor e-mail staan**, anders werkt mail op @eross.nl niet meer.
- Ga daarna in GitHub naar **Settings → Pages**: bij *Custom domain* staat `eross.nl`.
  Wacht tot de DNS-controle groen is (minuten tot een paar uur) en zet dan
  **Enforce HTTPS** aan.
- Aanbevolen: verifieer het domein in je GitHub-account
  (**profielfoto → Settings → Pages → Add a domain**). GitHub geeft dan een TXT-record om toe
  te voegen. Zo kan niemand anders eross.nl aan een eigen GitHub-site koppelen.

Klaar: de site staat op **https://eross.nl** en het beheer op **https://eross.nl/beheer.html**.

### 5. Testen

Log in op de beheerpagina, verstuur onderaan een testmail, maak een evenement aan en meld
je zelf aan. Kijk ook even in de Google Sheet: daar verschijnt de aanmelding.

## Goed om te weten

- **Mailgrens:** een gratis Gmail-account mag via een script ongeveer **100 mails per dag**
  versturen. De beheerpagina laat zien hoeveel er vandaag nog over zijn. Is de grens bereikt,
  dan werkt aanmelden gewoon door, alleen de mail wordt dan niet verstuurd.
- **De Google Sheet:** je mag sorteren, filteren en kolommen breder maken. Verander liever
  geen kolomnamen in rij 1 en pas de kolommen `id`, `token` en `antwoorden_json` niet aan.
  Verwijder je een rij, dan is die aanmelding weg.
- **Code.gs aangepast?** Opslaan alleen is niet genoeg: kies **Implementeren →
  Implementaties beheren → potloodje → Versie: Nieuwe versie → Implementeren**.
  De URL blijft dan hetzelfde.
- **Ander webadres?** `SITE_URL` bovenaan `Code.gs` staat op `https://eross.nl/`; de
  afmeldlinks in de mails gebruiken dat adres. Wijzig je het domein, pas dan ook `docs/CNAME` aan.
- **Wachtwoord vergeten of wijzigen?** Kies in de Sheet opnieuw **Eross → Installeren**.
- **Privacy (AVG):** vermeld in de omschrijving van een evenement waarvoor je de gegevens
  gebruikt, en verwijder oude aanmeldingen als je ze niet meer nodig hebt.

## Vormgeving

Huisstijl Eross Running Club: bijna-zwart `#141312`, gebroken wit `#f2f0e9`, lime `#d6f25c`,
baanrood `#e2553e` en baanroze `#c98a82`.

Lettertypes (alle vier meegeleverd, dus geen verbinding met Google Fonts nodig; vrije OFL-licentie):

| Lettertype | Waar |
|---|---|
| **Inter Tight**, zwaar én dun | koppen, tekst, het grote woordmerk |
| **Instrument Serif**, cursief | accentwoorden zoals *running*, *beter*, *the street* |
| **Mr Dafoe**, handschrift in lime | de handtekening "Eross", "tot dan!" |
| **JetBrains Mono** | kleine labels, menu, knoppen, data |
 De baanlijnen in `docs/assets/track-*.svg` zijn zelf getekend.
Kleuren aanpassen: bovenaan `docs/assets/style.css`.

## Bestanden

| Pad | Wat |
|---|---|
| `docs/` | De website (GitHub Pages) |
| `docs/config.js` | Koppeling naar Google (`API_URL`) |
| `docs/assets/app.js` | Publieke pagina's: overzicht, aanmelden, afmelden |
| `docs/assets/beheer.js` | Beheerpagina |
| `apps-script/Code.gs` | Achterkant: opslag in de Sheet, wachtlijst, e-mails |
