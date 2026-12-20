// Sportwetter – iPhone-Widget für die App „Scriptable“.
// Dieses kurze Skript EINMAL in Scriptable einfügen. Den Rest (Rechenkern, Widget-Aussehen)
// holt es selbst von der Sportwetter-Webseite und speichert ihn am iPhone zwischen.
// Widget-Parameter (optional): Zielhöhe in Metern, z. B. 2500 (Standard 2000).

const BASIS = 'https://gebrandner-prog.github.io/Sportwetter/';
const fm = FileManager.local();
const ordner = fm.joinPath(fm.documentsDirectory(), 'sportwetter');
if (!fm.fileExists(ordner)) fm.createDirectory(ordner);
const pfad = name => fm.joinPath(ordner, name);

// Datei aus dem Netz holen (höchstens alle 6 Stunden), sonst gespeicherte Kopie nehmen
async function modul(netzPfad, name) {
  const ziel = pfad(name);
  const alter = fm.fileExists(ziel) ? Date.now() - fm.modificationDate(ziel).getTime() : Infinity;
  if (alter > 6 * 3600000) {
    try {
      const r = new Request(BASIS + netzPfad + '?t=' + Date.now());
      r.timeoutInterval = 15;
      const text = await r.loadString();
      if (r.response && r.response.statusCode === 200 && text.indexOf('Sportwetter') >= 0) fm.writeString(ziel, text);
    } catch (e) { /* offline: alte Kopie verwenden */ }
  }
  if (!fm.fileExists(ziel)) throw new Error('Beim ersten Start wird Internet gebraucht.');
  return importModule(ziel);
}

function holeJson(url) {
  const r = new Request(url);
  r.timeoutInterval = 20;
  return r.loadJSON();
}

// Standort: aktuell (auf ca. 1 km genau), sonst zuletzt bekannt
async function standort() {
  const datei = pfad('standort.json');
  try {
    Location.setAccuracyToKilometer();
    const p = await Location.current();
    fm.writeString(datei, JSON.stringify({ lat: p.latitude, lon: p.longitude }));
    return { lat: p.latitude, lon: p.longitude };
  } catch (e) {
    if (fm.fileExists(datei)) return JSON.parse(fm.readString(datei));
    return { lat: 47.800, lon: 13.045 }; // Salzburg-Stadt als Notlösung
  }
}

// Stationsliste einmal pro Tag
async function stationen(Kern) {
  const datei = pfad('stationen.json');
  if (fm.fileExists(datei) && Date.now() - fm.modificationDate(datei).getTime() < 86400000) {
    return JSON.parse(fm.readString(datei));
  }
  try {
    const liste = await Kern.holeStationsListe(holeJson);
    if (liste.length) fm.writeString(datei, JSON.stringify(liste));
    return liste;
  } catch (e) {
    return fm.fileExists(datei) ? JSON.parse(fm.readString(datei)) : [];
  }
}

// Lawinen-Regionsgrenzen einmal pro Woche
async function lawinenRegionen(Kern) {
  const datei = pfad('lawinenregionen.json');
  if (fm.fileExists(datei) && Date.now() - fm.modificationDate(datei).getTime() < 7 * 86400000) {
    return JSON.parse(fm.readString(datei));
  }
  try {
    const r = await Kern.holeLawinenRegionen(holeJson, BASIS + 'daten/lawinenregionen.json');
    if (r) fm.writeString(datei, JSON.stringify(r));
    return r;
  } catch (e) {
    return fm.fileExists(datei) ? JSON.parse(fm.readString(datei)) : null;
  }
}

const familie = config.widgetFamily || 'medium';
let widget;
try {
  const Kern = await modul('js/kern.js', 'kern.js');
  const W = await modul('scriptable/widget-modul.js', 'widget-modul.js');
  const pos = await standort();
  const ziel = parseInt(args.widgetParameter, 10) || 2000;
  const daten = await Kern.berechne(holeJson, pos.lat, pos.lon, { zielhoehe: ziel, stationen: await stationen(Kern), lawinenRegionen: await lawinenRegionen(Kern) });
  const appUrl = BASIS + '?lat=' + pos.lat.toFixed(4) + '&lon=' + pos.lon.toFixed(4);
  widget = W.zeichne(daten, familie, appUrl);
} catch (e) {
  const w = new ListWidget();
  w.backgroundColor = new Color('#0f2a3d');
  const t = w.addText('Sportwetter: ' + e.message);
  t.textColor = Color.white(); t.font = Font.systemFont(11);
  w.url = BASIS;
  widget = w;
}

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium(); // Vorschau beim Antippen in Scriptable
}
Script.complete();
