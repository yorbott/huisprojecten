# Huisprojecten

Een app voor alle klussen in en om het huis. Je ziet in één oogopslag wat je **nu** kunt oppakken. Afhankelijkheden ("dit moet eerst") vormen vanzelf **trajecten**, en elk afgerond project levert punten op voor je **huis-level**.

De app is een PWA: hij draait in Safari, staat als een gewone app op je beginscherm en werkt ook offline.

## Op je iPhone zetten

1. Open **https://yorbott.github.io/huisprojecten/** in Safari.
2. Tik op de deelknop (vierkant met pijl omhoog) en kies **Zet op beginscherm**.
3. Open de app voortaan via het icoon *Huis*.

Je gegevens staan op je telefoon. Wil je de app samen gebruiken, zie hieronder.

## Samen gebruiken

De projecten kunnen worden gedeeld via de privé-repository `huisprojecten-data`.

1. Maak op GitHub een *fine-grained token* met alleen toegang tot `huisprojecten-data` en de rechten **Contents: Read and write**.
2. Open in de app ⚙︎ › **Samen gebruiken** › **Zelf instellen** en vul je naam, `yorbott/huisprojecten-data` en het token in.
3. Laat de ander de QR-code scannen die dan verschijnt. Staat de app bij haar op het beginscherm, kopieer dan de koppelcode en plak die in de app bij **Samen gebruiken** › **Ik heb een code**.

De app werkt daarna vanzelf bij: na elke wijziging, bij het openen en elke 45 seconden. Wijzigingen worden per veld samengevoegd, dus als de een een stap afvinkt terwijl de ander een offerte toevoegt, blijven ze allebei bewaard. De gegevens staan in `data.json`, foto's in `photos/`.

## Wat zit erin (versie 0.1)

- **Zo werkt de app**: een korte uitleg in beeld bij een leeg huis, die eindigt met het kiezen van je eerste klussen (later terug te vinden bij Instellingen)
- **Nu**: je doel met de volgende stap, huis-level, wat er bezig is (de volgende stap vink je daar meteen af) en wat je nu kunt doen (beste keuze eerst), te filteren op tijd: een middag, een weekend of langer
- **Plan**: trajecten met stap X van Y, losse klussen, doel met de route ernaartoe (met één advies voor de volgende stap) en de kosten daarvan, plus de impact/moeite-matrix
- **Project**: eigen icoon (vanzelf gekozen op naam en ruimte), ontwerp met varianten (foto's, voordelen, nadelen, kosten), kosten (schatting, offertes, werkelijk), afhankelijkheden (moet eerst / liever eerst), stappen (hernoemen, verslepen, verwijderen) en notities
- **Zoeken** vanaf Nu, Plan en Ruimtes: in namen, notities, stappen, offertes en varianten
- **Afronden**: punten, wat er vrijkomt en de werkelijke kosten
- **Herstel** na het verwijderen van een project, stap of idee, en na het vervangen of wissen van alles
- Donkere modus, terugvegen vanaf de linkerrand, offline werken

## Hoe het rekent

- **Op slot**: een project wacht op een *moet eerst*-project dat nog niet klaar is. *Liever eerst* geeft alleen een hint.
- **Traject**: projecten die via afhankelijkheden met elkaar verbonden zijn. De stap is de langste keten ervoor.
- **Punten**: moeite (S 10 · M 30 · L 60 · XL 100) × impact (1–5 → ×0,8 … ×1,2).
- **Huis-level**: level *n* vraagt 40 × (n−1)^1,6 punten in totaal.

## Ontwikkelen

```bash
npm install
npm run dev       # bouwt en serveert op http://localhost:5173
npm run build     # bouwt naar ./dist
npm test          # test de opslag, het samenvoegen en de rekenlogica
```

Elke push naar `main` wordt automatisch gebouwd, getest en op GitHub Pages gezet (zie `.github/workflows/deploy.yml`). Klopt er iets niet, dan blijft de vorige versie staan.

## Planning

1. ✅ Basis: projecten, afhankelijkheden, Nu, Plan, Project, Nieuw project
2. Ruimtes met foto's, Ideeën-inbox, voor/na-foto's
3. ✅ Samen gebruiken via de privé-repo `huisprojecten-data`, koppelen met een QR-code
4. Afwerking: zoeken, introductie, automatische fases (later)

## Iconen

Projecticonen komen uit [Lucide](https://lucide.dev) (ISC-licentie), via het pakket `react-icons`. Bij elke build maakt `scripts/gen-icons.mjs` daar twee bestanden van:

- `src/icons.ts`: een overzichtelijke set met Nederlandse namen en zoekwoorden (zie `scripts/icon-catalog.json`);
- `public/icons-all.json`: alle 1500+ iconen, die de app pas laadt als je ze nodig hebt.

Beide bestanden worden niet in git bewaard.

De QR-code wordt gemaakt met de QR-generator van Kazuhiko Arase (MIT-licentie) uit het pakket `qrcode-terminal`.
