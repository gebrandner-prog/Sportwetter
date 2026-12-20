/* Sportwetter – Web-App (Detailansicht) */
(function () {
  'use strict';
  var Kern = window.SportwetterKern;
  var $ = function (id) { return document.getElementById(id); };
  var SPEICHER = 'sportwetter-v1';
  var einst = ladeEinst();
  var letzteDaten = null;

  var SPORT = { mtb: 'MTB', wandern: 'Wandern', skitour: 'Skitour' };
  var SYMBOL = { sonnig: '☀️', wechselhaft: '⛅', bewoelkt: '☁️', schauer: '🌦️', regen: '🌧️', schnee: '🌨️', gewitter: '⛈️' };
  var SICHER = { hoch: 'Prognose sicher', mittel: 'Prognose mittel sicher', gering: 'Prognose unsicher' };

  function ladeEinst() {
    try { return Object.assign({ zielhoehe: 2000 }, JSON.parse(localStorage.getItem(SPEICHER) || '{}')); }
    catch (e) { return { zielhoehe: 2000 }; }
  }
  function speichereEinst() { localStorage.setItem(SPEICHER, JSON.stringify(einst)); }
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function zahl(x, n) { if (x === null || x === undefined || isNaN(x)) return '–'; var f = Math.pow(10, n || 0); x = Math.round(x * f) / f; if (x === 0) x = 0; return Number(x).toLocaleString('de-AT', { maximumFractionDigits: n || 0, minimumFractionDigits: 0 }); }
  function uhr(ms) { var d = new Date(ms); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }

  function holeJson(url) {
    // Zeitlimit 25 s, damit eine hängende Quelle nicht die ganze Seite blockiert
    var ctrl = window.AbortController ? new AbortController() : null;
    var uhrwerk = ctrl ? setTimeout(function () { ctrl.abort(); }, 25000) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal } : {}).then(function (r) {
      clearTimeout(uhrwerk);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }, function (e) { clearTimeout(uhrwerk); throw e; });
  }

  // Stationsliste einmal pro Tag laden
  function stationen() {
    try {
      var c = JSON.parse(localStorage.getItem('sportwetter-stationen') || 'null');
      if (c && Date.now() - c.zeit < 86400000 && c.liste.length) return Promise.resolve(c.liste);
    } catch (e) { /* neu laden */ }
    return Kern.holeStationsListe(holeJson).then(function (liste) {
      localStorage.setItem('sportwetter-stationen', JSON.stringify({ zeit: Date.now(), liste: liste }));
      return liste;
    }).catch(function () { return []; });
  }

  // Lawinen-Regionsgrenzen einmal pro Woche laden
  function lawinenRegionen() {
    try {
      var c = JSON.parse(localStorage.getItem('sportwetter-lwregionen') || 'null');
      if (c && Date.now() - c.zeit < 7 * 86400000 && c.regionen) return Promise.resolve(c.regionen);
    } catch (e) { /* neu laden */ }
    return Kern.holeLawinenRegionen(holeJson, 'daten/lawinenregionen.json').then(function (r) {
      try { localStorage.setItem('sportwetter-lwregionen', JSON.stringify({ zeit: Date.now(), regionen: r })); } catch (e) { /* Speicher voll */ }
      return r;
    }).catch(function () { return null; });
  }

  // Standort: URL-Parameter (vom Widget) > GPS > zuletzt bekannt > Salzburg-Stadt
  function standort() {
    var q = new URLSearchParams(location.search);
    if (q.get('lat') && q.get('lon')) return Promise.resolve({ lat: +q.get('lat'), lon: +q.get('lon'), quelle: 'Widget' });
    var zuletzt = einst.position;
    return new Promise(function (ok) {
      if (!navigator.geolocation) return ok(zuletzt || ersatz());
      navigator.geolocation.getCurrentPosition(function (p) {
        var pos = { lat: p.coords.latitude, lon: p.coords.longitude, quelle: 'GPS' };
        einst.position = pos; speichereEinst(); ok(pos);
      }, function () { ok(zuletzt ? Object.assign({}, zuletzt, { quelle: 'zuletzt bekannt' }) : ersatz()); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 10 * 60000 });
    });
    function ersatz() { return { lat: 47.800, lon: 13.045, quelle: 'Standard (Standort nicht freigegeben)' }; }
  }

  function lade() {
    $('neu').classList.add('dreht');
    standort().then(function (pos) {
      return Promise.all([stationen(), lawinenRegionen()]).then(function (v) {
        return Kern.berechne(holeJson, pos.lat, pos.lon, { zielhoehe: einst.zielhoehe, stationen: v[0], lawinenRegionen: v[1] });
      }).then(function (d) { d.posQuelle = pos.quelle; return d; });
    }).then(function (d) {
      letzteDaten = d; zeige(d);
    }).catch(function (e) {
      $('inhalt').innerHTML = '<div class="karte"><p><b>Daten konnten nicht geladen werden.</b></p><p class="leise">' + esc(e.message || e) + '</p><button class="knopf" onclick="location.reload()">Nochmal versuchen</button></div>';
    }).then(function () { $('neu').classList.remove('dreht'); });
  }

  // ------------------------------------------------------------------
  function zeige(d) {
    $('ort').textContent = d.ort;
    $('unterzeile').textContent = (d.hoehe ? d.hoehe + ' m · ' : '') + 'Stand ' + uhr(d.stand) +
      (d.posQuelle && d.posQuelle !== 'GPS' ? ' · Standort: ' + d.posQuelle : '');
    var h = '';
    var fehlt = Object.keys(d.fehler || {});
    if (fehlt.length) h += '<div class="hinweis">Nicht alle Quellen haben geantwortet (' + esc(fehlt.join(', ')) + '). Angezeigt wird, was vorhanden ist.</div>';
    d.warnungen.forEach(function (w) {
      h += '<div class="warnung ' + esc(w.stufe) + '"><b>⚠️ ' + esc(w.typ) + '-Warnung (' + esc(w.stufe) + ')' +
        (w.von ? ' ' + tagUhr(w.von) + (w.bis ? ' – ' + tagUhr(w.bis) : '') : '') + '</b>' + esc(w.text) + '</div>';
    });
    h += jetztKarte(d);
    if (d.lawine) h += lawinenKarte(d.lawine, d.zielhoehe);
    d.tage.forEach(function (t, i) { h += tagKarte(t, i, d); });
    h += regelKarte(d);
    $('inhalt').innerHTML = h;
    document.querySelectorAll('[data-klapp]').forEach(function (el) {
      el.addEventListener('click', function () { el.closest('.klappbar').classList.toggle('offen'); });
    });
    var sel = $('zielhoehe');
    if (sel) sel.addEventListener('change', function () { einst.zielhoehe = +sel.value; speichereEinst(); lade(); });
  }
  function tagUhr(ms) { var d = new Date(ms); return d.getDate() + '.' + (d.getMonth() + 1) + '. ' + uhr(ms); }

  var SEKTOR = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  var SEKTOR_DE = { N: 'N', NE: 'NO', E: 'O', SE: 'SO', S: 'S', SW: 'SW', W: 'W', NW: 'NW' };
  function rose(aktiv) {
    // kleine Windrose: markierte Expositionen dunkel
    var h = '<svg class="rose" viewBox="-22 -22 44 44" aria-label="Expositionen ' + esc(aktiv.map(function (a) { return SEKTOR_DE[a] || a; }).join(', ')) + '">';
    SEKTOR.forEach(function (s, i) {
      var a1 = (i * 45 - 22.5 - 90) * Math.PI / 180, a2 = (i * 45 + 22.5 - 90) * Math.PI / 180, r = 18;
      h += '<path d="M0 0 L' + (r * Math.cos(a1)).toFixed(1) + ' ' + (r * Math.sin(a1)).toFixed(1) + ' A' + r + ' ' + r + ' 0 0 1 ' +
        (r * Math.cos(a2)).toFixed(1) + ' ' + (r * Math.sin(a2)).toFixed(1) + ' Z" class="' + (aktiv.indexOf(s) >= 0 ? 'an' : 'aus') + '"/>';
    });
    return h + '<text x="0" y="-12.5" text-anchor="middle">N</text></svg>';
  }
  function lawinenKarte(l, ziel) {
    var tag = l.gueltigFuer.split('-');
    var h = '<section class="karte lawine klappbar"><h2>Lawinenlage ' + (+tag[2]) + '.' + (+tag[1]) + '.</h2>' +
      '<div class="lw-kopf"><div class="lw-stufe s' + l.stufeZiel + '">' + l.stufeZiel + '</div><div>' +
      '<b>' + esc(l.stufeName) + '</b> auf ' + ziel + ' m' + (l.stufeMax > l.stufeZiel ? ' <span class="leise">(max. ' + l.stufeMax + ')</span>' : '') +
      '<div class="klein leise">' + esc(l.region) + '</div>' +
      (l.stufen.length > 1 ? '<div class="klein">' + l.stufen.map(function (s) { return esc(s.hoehe) + ': ' + s.stufe + ' ' + esc(s.name); }).join(' · ') + '</div>' : '') +
      '</div></div>';
    if (l.titel) h += '<p class="lw-titel">' + esc(l.titel) + '</p>';
    if (l.probleme.length) {
      h += '<div class="lw-probleme">' + l.probleme.map(function (p) {
        return '<div class="lw-problem">' + rose(p.expositionen) + '<div><b>' + esc(p.name) + '</b><div class="klein leise">' + esc(p.hoehe) +
          (p.zeit && p.zeit !== 'all_day' ? (p.zeit === 'later' ? ' · im Tagesverlauf' : ' · vormittags') : '') + '</div></div></div>';
      }).join('') + '</div>';
    }
    if (l.tendenz && l.tendenz.text) h += '<p class="klein"><b>Tendenz:</b> ' + esc(l.tendenz.text) + '</p>';
    h += '<div class="lw-text">' + (l.text ? '<p>' + esc(l.text) + '</p>' : '') + (l.schneedecke ? '<p><b>Schneedecke:</b> ' + esc(l.schneedecke) + '</p>' : '') + '</div>';
    h += '<div class="aufklapp" data-klapp>Ganzer Text <span class="pfeil">▾</span></div>';
    h += '<p class="klein leise">Quelle: ' + esc(l.quelle) + (l.veroeffentlicht ? ', veröffentlicht ' + tagUhr(l.veroeffentlicht) : '') +
      ' · <a href="' + esc(l.link) + '" target="_blank" rel="noopener">Bericht mit Karte öffnen</a></p>';
    return h + '</section>';
  }

  function jetztKarte(d) {
    var m = d.messung || {}, h = '<section class="karte"><h2>Jetzt gemessen</h2><div class="jetzt-raster">';
    [['tal', 'Tal'], ['berg', 'Berg']].forEach(function (r) {
      var s = m[r[0]];
      if (!s) { h += '<div class="mess"><div class="wo">' + r[1] + ': keine Station</div></div>'; return; }
      h += '<div class="mess"><div class="wo">' + esc(s.name) + '<br>' + s.hoehe + ' m · ' + zahl(s.km, 0) + ' km entfernt</div>' +
        '<div class="temp">' + zahl(s.t, 1) + '°</div><div class="klein">' +
        (s.wind !== null ? 'Wind ' + zahl(s.wind) + (s.boe !== null ? ', Böen ' + zahl(s.boe) : '') + ' km/h<br>' : '') +
        (s.regen10 ? 'Niederschlag ' + zahl(s.regen10, 1) + ' mm/10 min<br>' : '') +
        (s.schneehoehe ? 'Schneehöhe ' + zahl(s.schneehoehe) + ' cm<br>' : '') +
        (s.zeit ? 'Messung ' + uhr(s.zeit) : '') + '</div></div>';
    });
    h += '</div>';
    if (d.nowcast) {
      var n = d.nowcast, max = Math.max(0.3, Math.max.apply(null, n.schritte.map(function (x) { return x.regen; })));
      h += '<div class="nowcast"><div class="satz">' + (n.nass ? '🌧️ ' : '🌤️ ') + esc(n.text) + '</div>';
      if (n.summe > 0) {
        h += '<div class="balken">' + n.schritte.map(function (x) { return '<div style="height:' + Math.round(100 * x.regen / max) + '%" title="' + uhr(x.ms) + ': ' + zahl(x.regen, 1) + ' mm"></div>'; }).join('') + '</div>' +
          '<div class="balken-achse"><span>' + uhr(n.schritte[0].ms) + '</span><span>Niederschlag je 15 min (' + zahl(n.summe, 1) + ' mm in 3 h)</span><span>' + uhr(n.schritte[n.schritte.length - 1].ms) + '</span></div>';
      }
      h += '</div>';
    }
    if (d.jetzt && m.tal && m.tal.t !== null && d.jetzt.t !== null) {
      var diff = d.jetzt.t - m.tal.t;
      h += '<div class="vergleich">Prognose für jetzt: ' + zahl(d.jetzt.t, 1) + '° · gemessen ' + zahl(m.tal.t, 1) + '° → ' +
        (Math.abs(diff) < 1 ? 'Prognose trifft gut.' : 'Prognose liegt ' + zahl(Math.abs(diff), 1) + '° zu ' + (diff > 0 ? 'warm' : 'kalt') + '.') + '</div>';
    }
    return h + '</section>';
  }

  function tagKarte(t, i, d) {
    var h = '<section class="karte tag klappbar' + (i === 0 ? ' offen' : '') + '">';
    h += '<div class="tag-kopf" data-klapp><div class="tag-symbol">' + (SYMBOL[t.symbol] || '') + '</div>' +
      '<div class="tag-titel"><h3>' + esc(t.label) + ' <span class="leise" style="font-weight:500;font-size:14px">' + esc(t.datum) + '</span></h3>' +
      '<div class="klein">' + esc(t.quelle) + (t.sicherheit ? ' · <span class="badge ' + t.sicherheit + '">' + SICHER[t.sicherheit] + '</span>' : '') + '</div></div>' +
      '<div class="tag-temp"><span class="min">' + zahl(t.tmin) + '°</span> / ' + zahl(t.tmax) + '°<span class="berg">' + d.zielhoehe + ' m: ' + zahl(t.bergT) + '°</span></div></div>';
    h += '<div class="ampeln">';
    ['mtb', 'wandern', 'skitour'].forEach(function (s) {
      var a = t.ampel[s];
      var kipp = a.spanne && a.spanne.schlecht !== a.farbe ? '<div class="kippt">⚠ kann kippen</div>' : '';
      h += '<div class="ampel ' + a.farbe + '"><div class="sport">' + SPORT[s] + '</div>' + kipp +
        a.gruende.map(function (g) { return '<div class="grund">' + esc(g.text) + '</div>'; }).join('') + '</div>';
    });
    h += '</div><div class="werte">' +
      '<span>Niederschlag <b>' + zahl(t.regen, 1) + ' mm</b></span>' +
      (t.neuschneeTal >= 1 ? '<span>Neuschnee Tal <b>' + zahl(t.neuschneeTal) + ' cm</b></span>' : '') +
      '<span>Böen <b>' + zahl(t.boeMax) + ' km/h</b></span>' +
      '<span>Wind ' + d.zielhoehe + ' m <b>' + zahl(t.bergWind) + ' km/h</b></span>' +
      '<span>Sonne <b>' + zahl(t.sonne, 1) + ' h</b></span>' +
      (t.schneefallgrenze !== null ? '<span>Schneefallgrenze <b>' + zahl(t.schneefallgrenze) + ' m</b></span>' : '') +
      (t.gewitter !== 'kein' ? '<span>Gewitter <b>' + (t.gewitter === 'moeglich' ? 'möglich' : 'wahrscheinlich') + '</b></span>' : '') +
      '</div>';
    h += '<div class="stunden">' + stundenTabelle(t, d) + '</div>';
    h += '<div class="aufklapp" data-klapp>Stunden ' + (i === 0 ? '▴' : '▾') + '</div>';
    return h + '</section>';
  }

  function stundenTabelle(t) {
    var std = t.stunden.filter(function (s) { var hh = new Date(s.ms).getHours(); return hh >= 6 && hh <= 21 && s.ms > Date.now() - 3600000; });
    if (!std.length) return '<p class="leise" style="padding:10px 16px">Keine Stunden mehr übrig.</p>';
    function zeile(titel, f) { return '<tr><th>' + titel + '</th>' + std.map(function (s) { return '<td>' + f(s) + '</td>'; }).join('') + '</tr>'; }
    function sym(s) {
      if ((s.schnee || 0) >= 0.3) return '🌨️';
      if ((s.regen || 0) >= 1) return '🌧️';
      if ((s.regen || 0) >= 0.1) return '🌦️';
      if (s.wolken !== null && s.wolken >= 80) return '☁️';
      if (s.wolken !== null && s.wolken >= 40) return '⛅';
      var hh = new Date(s.ms).getHours(); return (hh >= 7 && hh <= 17) ? '☀️' : '🌙';
    }
    return '<table>' +
      zeile('Uhr', function (s) { return new Date(s.ms).getHours(); }) +
      zeile('', sym) +
      zeile('°C', function (s) { return zahl(s.t); }) +
      zeile('mm', function (s) { return s.regen >= 0.05 ? zahl(s.regen, 1) : '·'; }) +
      zeile('Böen', function (s) { return zahl(s.boe); }) +
      zeile('Berg °C', function (s) { return zahl(s.bergT); }) +
      zeile('Berg Wind', function (s) { return zahl(s.bergWind); }) +
      zeile('Sfg. m', function (s) { return s.schneefallgrenze !== null ? zahl(Math.round(s.schneefallgrenze / 100) * 100) : '–'; }) +
      zeile('Quelle', function (s) { return s.quelle === 'AROME' ? 'A' : 'E'; }) +
      '</table>';
  }

  function regelKarte(d) {
    var R = Kern.REGELN;
    var opts = [1500, 2000, 2500, 3000].map(function (v) { return '<option value="' + v + '"' + (v === d.zielhoehe ? ' selected' : '') + '>' + v + ' m</option>'; }).join('');
    return '<section class="karte"><h2>Einstellungen &amp; Regeln</h2>' +
      '<div class="zeile"><span>Bergwerte für Zielhöhe</span><select id="zielhoehe">' + opts + '</select></div>' +
      (d.lawine ? '' : '<p><a href="' + esc(d.lawinenUrl) + '" target="_blank" rel="noopener">❄️ Lawinenlagebericht öffnen</a> <span class="leise">– derzeit kein Bericht für deinen Standort abrufbar.</span></p>') +
      '<details><summary>So entstehen die Ampeln</summary>' +
      '<ul>' +
      '<li><b>MTB</b> (' + R.mtb.fenster[0] + '–' + R.mtb.fenster[1] + ' Uhr): gelb ab ' + R.mtb.regenGelb + ' mm Regen, rot ab ' + R.mtb.regenRot + ' mm; Böen gelb ab ' + R.mtb.boeGelb + ', rot ab ' + R.mtb.boeRot + ' km/h; nasse Trails, wenn in den 24 h davor ≥ ' + R.mtb.vortagNass + ' mm; gelb unter ' + R.mtb.kaltGelb + ' °C oder bei Schneefall.</li>' +
      '<li><b>Wandern</b> (' + R.wandern.fenster[0] + '–' + R.wandern.fenster[1] + ' Uhr): gelb ab ' + R.wandern.regenGelb + ' mm, rot ab ' + R.wandern.regenRot + ' mm; Wind auf Zielhöhe gelb ab ' + R.wandern.bergWindGelb + ', rot ab ' + R.wandern.bergWindRot + ' km/h; gelb, wenn die Schneefallgrenze unter der Zielhöhe liegt.</li>' +
      '<li><b>Skitour</b> (' + R.skitour.fenster[0] + '–' + R.skitour.fenster[1] + ' Uhr): Wind auf Zielhöhe gelb ab ' + R.skitour.bergWindGelb + ', rot ab ' + R.skitour.bergWindRot + ' km/h; Neuschnee (24 h, geschätzt) gelb ab ' + R.skitour.neuschneeGelb + ', rot ab ' + R.skitour.neuschneeRot + ' cm; rot bei Regen bis auf Zielhöhe; gelb ab ' + R.skitour.warmGelb + ' °C am Berg.</li>' +
      '<li><b>Lawinen</b>: Die Gefahrenstufe aus dem Lawinenlagebericht gilt für die Zielhöhe („Waldgrenze“ ≈ 1800 m). Skitour gelb ab Stufe 3, rot ab Stufe 4. Für den Folgetag zählt nur die Tendenz des Berichts – vorsichtig gerechnet. Neuer Bericht meist ab 17 Uhr, Aktualisierung um 7:30 Uhr. Ersetzt nicht das Lesen des ganzen Berichts und die eigene Beurteilung im Gelände.</li>' +
      '<li><b>Gewitter</b>: aus der Gewitterenergie (CAPE) zusammen mit Niederschlag – möglich ab ' + R.gewitter.moeglich + ', wahrscheinlich ab ' + R.gewitter.wahrscheinlich + ' J/kg.</li>' +
      '<li><b>„kann kippen“</b>: Im ungünstigen Fall des Ensembles (90. Perzentil) wäre die Ampel schlechter. „Prognose unsicher“ heißt: günstiger und ungünstiger Fall liegen zwei Stufen auseinander.</li>' +
      '<li><b>Quellen</b>: Heute bis übermorgen GeoSphere AROME 1 km (A), danach ECMWF (E). Bergwerte (Temperatur/Wind auf Zielhöhe) kommen immer aus ECMWF-Höhenschichten.</li>' +
      '</ul></details></section>';
  }

  $('neu').addEventListener('click', lade);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && letzteDaten && Date.now() - letzteDaten.stand > 10 * 60000) lade();
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
  lade();
})();
