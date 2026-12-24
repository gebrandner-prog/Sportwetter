# Sportwetter – Anleitung

Persönliche Wetter-App für **MTB, Wandern und Skitour**: heute plus 3 Tage, immer für den aktuellen Standort.
Es gibt zwei Teile:

1. **Web-App** (Detailansicht) – läuft im Safari bzw. als App-Symbol am Home-Bildschirm.
2. **Widget** über die Gratis-App **Scriptable** – zeigt die Ampeln direkt am Home- oder Sperrbildschirm.

Adresse der Web-App (nach dem Veröffentlichen): **https://gebrandner-prog.github.io/Sportwetter/**

---

## Web-App aufs iPhone

1. Adresse oben in **Safari** öffnen.
2. Bei der Frage nach dem Standort **„Erlauben“** tippen.
3. Teilen-Knopf (Quadrat mit Pfeil) → **„Zum Home-Bildschirm“** → „Hinzufügen“.

## Widget einrichten (einmalig, ca. 5 Minuten)

1. Im App Store **„Scriptable“** (von Simon B. Støvring, gratis) installieren und einmal öffnen.
2. In Scriptable rechts oben **„+“** tippen → neues Skript.
3. Den Inhalt der Datei `scriptable/Sportwetter.js` hineinkopieren.
   Tipp: Die Datei liegt auch online unter
   https://gebrandner-prog.github.io/Sportwetter/scriptable/Sportwetter.js – in Safari öffnen,
   alles markieren, kopieren, in Scriptable einfügen.
4. Oben auf den Skriptnamen tippen und ihn **„Sportwetter“** nennen. „Fertig“.
5. Das Skript einmal antippen → es fragt nach dem **Standort**: „Beim Verwenden der App oder Widgets erlauben“.
   Danach erscheint eine Vorschau des Widgets.
6. Home-Bildschirm lange drücken → **„Bearbeiten“ → „Widget hinzufügen“** → Scriptable → Größe wählen
   (mittel empfohlen) → hinzufügen.
7. Das neue Widget lange drücken → **„Widget bearbeiten“** → bei *Script* „Sportwetter“ wählen.
   - *When Interacting*: „Open URL“ wählen nicht nötig – Antippen öffnet automatisch die Web-App.
   - *Parameter* (optional): Zielhöhe in Metern, z. B. `2500`. Ohne Angabe gilt 2000 m.

**Sperrbildschirm:** Sperrbildschirm lange drücken → Anpassen → Widgets → Scriptable (rechteckig) →
ebenfalls „Sportwetter“ wählen. Dort steht ✓ = grün, ~ = gelb, ✗ = rot.

iOS aktualisiert Widgets selbst, meist alle 15–30 Minuten.

---

## Was die Anzeigen bedeuten

| Anzeige | Bedeutung |
|---|---|
| Ampel grün / gelb / rot | Bewertung für die jeweilige Sportart im typischen Zeitfenster (MTB 9–17, Wandern 8–17, Skitour 7–14 Uhr) |
| „kann kippen“ / `?` im Widget | Im ungünstigen Fall des Ensembles wäre die Ampel schlechter |
| Prognose sicher / mittel / unsicher | wie weit günstiger und ungünstiger Fall auseinanderliegen |
| Jetzt gemessen | echte 10-Minuten-Messwerte der nächsten Station im Tal und am Berg |
| Prognose für jetzt … zu warm/kalt | Vergleich Prognose ↔ Messung – zeigt, wie gut das Modell heute liegt |
| Regen ab / bis ca. … | Nowcast von GeoSphere, 15-Minuten-Schritte, 3 Stunden voraus |
| Quelle A / E | A = GeoSphere AROME 1 km (heute bis übermorgen), E = ECMWF (3. Tag, gröber) |

Die Grenzwerte stehen in der Web-App unter **„Einstellungen & Regeln → So entstehen die Ampeln“**.
Ändern: in `js/kern.js` oben im Block `REGELN` – oder einfach Claude sagen, was angepasst werden soll.

### Lawinenlagebericht

Im Winter zeigt die App den **Lawinenlagebericht für die Region deines Standorts** (Salzburg, alle anderen
Bundesländer, Bayern und Südtirol). Er kommt im europäischen EAWS-Format über avalanche.report:

- Gefahrenstufe auf der Zielhöhe (große farbige Zahl), Stufen je Höhenbereich, Lawinenprobleme mit
  Expositionen (Windrose: dunkle Sektoren = betroffene Hänge), Tendenz und auf Tippen der ganze Text.
- Die **Skitour-Ampel** rechnet die Gefahrenstufe ein: gelb ab Stufe 3, rot ab Stufe 4.
  Für den Folgetag zählt nur die Tendenz – vorsichtig gerechnet.
- Neuer Bericht meist ab 17 Uhr für den nächsten Tag, Aktualisierung um 7:30 Uhr.
- Im Widget: farbiges Kästchen mit der Stufe, am Sperrbildschirm „⚠︎3“.

**Wichtig:** Die App ersetzt **nicht** das Lesen des ganzen Berichts und die eigene Beurteilung im Gelände.
Der Link zum vollständigen Bericht mit Karte ist in der Lawinen-Karte.

---

## Technisches (für später)

- Ordner: `index.html`, `css/app.css`, `js/kern.js` (Datenabruf + Ampeln, gemeinsam für App und Widget),
  `js/app.js` (Anzeige), `sw.js` (Offline-Hülle), `scriptable/Sportwetter.js` (Lader fürs Widget),
  `scriptable/widget-modul.js` (Widget-Aussehen), `daten/lawinenregionen.json` (Grenzen der Lawinenregionen,
  erzeugt mit `werkzeuge/lawinenregionen_bauen.py` – nur neu bauen, wenn die Warndienste Regionen ändern).
- Das Widget lädt `kern.js` und `widget-modul.js` höchstens alle 6 Stunden neu von der Webseite.
  Änderungen kommen also automatisch aufs iPhone, ohne das Skript neu einzufügen.
- Bei Änderungen an der Web-App: `?v=…` in `index.html` und `VERSION` in `sw.js` gemeinsam hochzählen.
- Lokale Vorschau: Eintrag „sportwetter“ in `.claude/launch.json`, Port 8811.
- Datenquellen: GeoSphere Austria Data Hub (CC BY 4.0), Open-Meteo (ECMWF, CC BY 4.0),
  Lawinenwarndienste über avalanche.report (EAWS-Bulletins), Regionsgrenzen von regions.avalanches.org.
  Grenze bei GeoSphere: 240 Abfragen pro Stunde je Gerät – ein Seitenaufruf braucht 5.

## Die Web-App lesen (Version 6)
- **Hausberg-Foto:** Der Himmel hat die Farbe des Wetters, weiß ist der Berg oberhalb der Schneefallgrenze. Tal, Schneefallgrenze und Zielhöhe sind maßstäblich eingezeichnet. Fällt kein Niederschlag, steht dort die Nullgradgrenze.
- **Tafel:** grüner Haken = passt, gelbes Dreieck = mit Abstrichen, rotes Achteck = eher nicht. Ein kleiner Punkt daneben heißt „kann kippen“.
- **Tag antippen:** Berg, Begründungen und Stundenverlauf wechseln auf diesen Tag.
- **Orange oder rote Leiste oben:** Unwetterwarnung, antippen zeigt den ganzen Text.
- **„Vorläufig“:** Die genaue 1-km-Vorhersage braucht manchmal über 10 Sekunden. Bis dahin siehst du die schnellen Quellen.
