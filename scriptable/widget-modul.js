// Sportwetter – Widget-Modul für Scriptable.
// Wird vom kleinen Lader-Skript („Sportwetter.js“) aus dem Netz geholt und zwischengespeichert.
// Enthält: Datenaufbereitung (aufbereiten) + Zeichnen (zeichne).

const FARBE = { gruen: '#34c26b', gelb: '#f2b705', rot: '#ef4b3c', grau: '#7d8b95' };
const SYMBOL = { sonnig: '☀️', wechselhaft: '⛅', bewoelkt: '☁️', schauer: '🌦️', regen: '🌧️', schnee: '🌨️', gewitter: '⛈️' };
const KURZ = { mtb: 'MTB', wandern: 'Wan', skitour: 'Ski' };
const LW_FARBE = ['#7d8b95', '#ccff66', '#ffff00', '#ff9900', '#ff3b30', '#ff3b30'];
const LOCK = { gruen: '✓', gelb: '~', rot: '✗', grau: '–' };

function t(x) { return (x === null || x === undefined) ? '–' : Math.round(x) + '°'; }
function komma(x, n) { return (x === null || x === undefined) ? '–' : Number(x).toFixed(n || 0).replace('.', ','); }

// Reine Datenaufbereitung (ohne Scriptable) – damit testbar
function aufbereiten(d) {
  const m = d.messung || {};
  const jetztT = m.tal && m.tal.t !== null ? m.tal.t : (d.jetzt ? d.jetzt.t : null);
  const warn = (d.warnungen || [])[0];
  return {
    ort: d.ort,
    jetztT,
    jetztQuelle: m.tal && m.tal.t !== null ? 'gemessen' : 'Prognose',
    berg: m.berg ? { name: m.berg.name, hoehe: m.berg.hoehe, t: m.berg.t, wind: m.berg.wind } : null,
    nowcast: d.nowcast ? d.nowcast.text : '',
    nass: d.nowcast ? d.nowcast.nass : false,
    warnung: warn ? '⚠️ ' + warn.typ + '-Warnung ' + warn.stufe : null,
    tage: d.tage.slice(0, 4).map(x => ({
      label: x.label === 'Heute' ? 'Heute' : (x.label === 'Morgen' ? 'Morgen' : x.label),
      symbol: SYMBOL[x.symbol] || '',
      tmin: x.tmin, tmax: x.tmax, regen: x.regen, unsicher: x.sicherheit === 'gering',
      ampel: ['mtb', 'wandern', 'skitour'].map(s => ({
        sport: s, farbe: x.ampel[s].farbe,
        grund: x.ampel[s].gruende[0].text, kippt: !!(x.ampel[s].spanne && x.ampel[s].spanne.schlecht !== x.ampel[s].farbe)
      }))
    })),
    lawine: d.lawine ? { stufe: d.lawine.stufeZiel, name: d.lawine.stufeName, titel: d.lawine.titel, region: d.lawine.region,
      tag: d.lawine.gueltigFuer, probleme: d.lawine.probleme.map(p => p.name) } : null,
    stand: d.stand
  };
}

// ------------------------------------------------------------------ Zeichnen
function hintergrund(w) {
  const g = new LinearGradient();
  g.colors = [new Color('#0f2a3d'), new Color('#1d4a66')];
  g.locations = [0, 1];
  w.backgroundGradient = g;
}
function txt(stack, s, groesse, farbe, fett) {
  const e = stack.addText(String(s));
  e.font = fett ? Font.boldSystemFont(groesse) : Font.systemFont(groesse);
  e.textColor = new Color(farbe || '#ffffff');
  e.lineLimit = 1;
  e.minimumScaleFactor = 0.6;
  return e;
}
function punkt(stack, farbe, groesse) {
  const e = stack.addText('●');
  e.font = Font.systemFont(groesse || 12);
  e.textColor = new Color(FARBE[farbe] || FARBE.grau);
  return e;
}
function uhr(ms) { const d = new Date(ms); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }

function lawinenZeile(w, a, lang) {
  if (!a.lawine) return;
  const z = w.addStack(); z.centerAlignContent(); z.spacing = 5;
  const box = z.addStack(); // farbiges Kästchen mit der Gefahrenstufe
  box.backgroundColor = new Color(LW_FARBE[a.lawine.stufe] || LW_FARBE[0]);
  box.cornerRadius = 3; box.setPadding(0, 4, 0, 4);
  txt(box, a.lawine.stufe, 10, a.lawine.stufe >= 4 ? '#ffffff' : '#1b1b1b', true);
  const tag = a.lawine.tag.split('-');
  txt(z, 'Lawine ' + a.lawine.name + (lang && a.lawine.probleme.length ? ' · ' + a.lawine.probleme.join(', ') : '') +
    ' (' + (+tag[2]) + '.' + (+tag[1]) + '.)', 10, '#d9e4ea');
}

function kopf(w, a, klein) {
  const k = w.addStack(); k.centerAlignContent();
  txt(k, a.ort, klein ? 13 : 15, '#ffffff', true);
  k.addSpacer();
  txt(k, t(a.jetztT), klein ? 13 : 15, '#ffffff', true);
  const z = w.addStack();
  txt(z, a.warnung || a.nowcast, 11, a.warnung ? '#ffd166' : (a.nass ? '#9fd3ff' : '#b8cad6'));
}

function tagSpalte(parent, tag, mitGrund) {
  const s = parent.addStack(); s.layoutVertically(); s.centerAlignContent();
  txt(s, tag.label, 11, '#b8cad6', true);
  const sy = s.addStack(); txt(sy, tag.symbol, 16);
  txt(s, t(tag.tmax) + ' ' + t(tag.tmin), 11, '#ffffff');
  s.addSpacer(3);
  tag.ampel.forEach(x => {
    const z = s.addStack(); z.centerAlignContent(); z.spacing = 3;
    punkt(z, x.farbe, 11);
    txt(z, KURZ[x.sport] + (x.kippt ? '?' : ''), 10, '#d9e4ea');
    if (mitGrund) txt(z, x.grund, 10, '#9fb3c0');
  });
  return s;
}

function zeichne(d, familie, appUrl) {
  const a = aufbereiten(d);
  const w = new ListWidget();
  hintergrund(w);
  w.url = appUrl;
  w.refreshAfterDate = new Date(Date.now() + 20 * 60000);

  if (familie === 'accessoryRectangular') {
    const h = a.tage[0];
    txt(w, a.ort + ' ' + t(a.jetztT), 13, '#ffffff', true);
    txt(w, h.ampel.map(x => KURZ[x.sport] + ' ' + LOCK[x.farbe]).join('  ') + (a.lawine ? '  ⚠︎' + a.lawine.stufe : ''), 12, '#ffffff');
    txt(w, a.nowcast, 11, '#ffffff');
    return w;
  }
  if (familie === 'accessoryInline') {
    const h = a.tage[0];
    txt(w, t(a.jetztT) + ' ' + h.ampel.map(x => KURZ[x.sport] + LOCK[x.farbe]).join(' '), 12);
    return w;
  }

  w.setPadding(12, 12, 10, 12);
  if (familie === 'small') {
    kopf(w, a, true);
    w.addSpacer(6);
    const h = a.tage[0];
    const r = w.addStack(); r.centerAlignContent();
    txt(r, h.symbol, 22); r.addSpacer(6);
    txt(r, t(h.tmax) + ' / ' + t(h.tmin), 13, '#ffffff', true);
    w.addSpacer(4);
    h.ampel.forEach(x => {
      const z = w.addStack(); z.centerAlignContent(); z.spacing = 4;
      punkt(z, x.farbe, 12); txt(z, KURZ[x.sport] + (x.kippt ? '?' : ''), 12, '#ffffff', true);
      txt(z, x.grund, 10, '#9fb3c0');
    });
    w.addSpacer();
    if (a.lawine) lawinenZeile(w, a, false); else txt(w, 'Stand ' + uhr(a.stand), 9, '#7f98a8');
    return w;
  }

  kopf(w, a, false);
  w.addSpacer(8);
  const reihe = w.addStack();
  a.tage.forEach((tag, i) => {
    if (i) reihe.addSpacer();
    tagSpalte(reihe, tag, false);
  });

  if (familie === 'large') {
    w.addSpacer(10);
    txt(w, 'Heute im Detail', 12, '#b8cad6', true);
    a.tage[0].ampel.forEach(x => {
      const z = w.addStack(); z.centerAlignContent(); z.spacing = 5;
      punkt(z, x.farbe, 12);
      txt(z, { mtb: 'MTB', wandern: 'Wandern', skitour: 'Skitour' }[x.sport] + ': ' + x.grund + (x.kippt ? ' (kann kippen)' : ''), 12, '#ffffff');
    });
    if (a.berg) {
      w.addSpacer(6);
      txt(w, '⛰️ ' + a.berg.name + ' (' + a.berg.hoehe + ' m): ' + komma(a.berg.t, 1) + '°' +
        (a.berg.wind !== null ? ', Wind ' + Math.round(a.berg.wind) + ' km/h' : ''), 11, '#d9e4ea');
    }
    if (a.lawine) {
      w.addSpacer(6);
      lawinenZeile(w, a, true);
      if (a.lawine.titel) { const e = txt(w, a.lawine.titel, 10, '#9fb3c0'); e.lineLimit = 2; }
    }
  }
  w.addSpacer();
  if (familie === 'medium' && a.lawine) lawinenZeile(w, a, false);
  else txt(w, 'Stand ' + uhr(a.stand) + ' · GeoSphere/ECMWF', 9, '#7f98a8');
  return w;
}

function fehlerWidget(text, appUrl) {
  const w = new ListWidget();
  hintergrund(w);
  w.url = appUrl;
  txt(w, 'Sportwetter', 14, '#ffffff', true);
  w.addSpacer(4);
  const e = w.addText(text); e.font = Font.systemFont(11); e.textColor = new Color('#ffd166');
  w.refreshAfterDate = new Date(Date.now() + 10 * 60000);
  return w;
}

module.exports = { aufbereiten, zeichne, fehlerWidget, MODUL: 'Sportwetter' };
