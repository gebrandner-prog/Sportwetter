/* Sportwetter – Web-App (Oberfläche). Gerechnet wird in kern.js. */
(function () {
  'use strict';
  var Kern = window.SportwetterKern;
  var $ = function (id) { return document.getElementById(id); };
  var SPEICHER = 'sportwetter-v1', DATEN = 'sportwetter-daten-v6';
  var einst = ladeEinst();
  var daten = null;      // zuletzt gezeigte Daten
  var wahl = 0;          // gewählter Tag (0 = heute)
  var laufNr = 0;        // schützt vor überholten Antworten

  var SPORTARTEN = ['mtb', 'wandern', 'skitour'];
  var SPORT = { mtb: 'MTB', wandern: 'Wandern', skitour: 'Skitour' };
  var WETTER = { sonnig: 'Sonnig', wechselhaft: 'Wechselhaft', bewoelkt: 'Bewölkt', schauer: 'Schauer', regen: 'Regen', schnee: 'Schneefall', gewitter: 'Gewitter' };
  var URTEIL = { gruen: 'passt', gelb: 'mit Abstrichen', rot: 'eher nicht', grau: 'für heute vorbei' };
  var SICHER = { hoch: 'Prognose sicher', mittel: 'Prognose mittel sicher', gering: 'Prognose unsicher' };
  var QUELLE = { arome: 'Vorhersage GeoSphere', ens: 'Prognosesicherheit', now: 'Regen der nächsten 3 Stunden', warn: 'Unwetterwarnungen', ecmwf: 'Berg- und Mehrtagesprognose', messung: 'Messstationen' };
  var TAGNAME = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
  var MONAT = ['Jänner', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

  // ---------- Kleine Helfer ----------
  function lies(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function merke(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* Speicher voll oder gesperrt */ } }
  function ladeEinst() { return Object.assign({ zielhoehe: 2000 }, lies(SPEICHER) || {}); }
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function da(x) { return x !== null && x !== undefined && !isNaN(x); }
  function zahl(x, n) { if (!da(x)) return '–'; var f = Math.pow(10, n || 0); x = Math.round(x * f) / f || 0; return x.toLocaleString('de-AT', { maximumFractionDigits: n || 0, useGrouping: false }).replace('-', '−'); }
  function uhr(ms) { var d = new Date(ms); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }
  function tagUhr(ms) { return (schluessel(new Date(ms)) === schluessel(new Date()) ? 'heute' : TAGNAME[new Date(ms).getDay()].slice(0, 2)) + ' ' + uhr(ms); }
  function std(s) { return new Date(s.ms).getHours() || 24; } // 0 Uhr = Ende des Tages
  function schluessel(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  // ---------- Daten holen ----------
  function holeJson(url) {
    // Zeitlimit 25 s, damit eine hängende Quelle nicht die ganze Seite blockiert
    var ctrl = window.AbortController ? new AbortController() : null;
    var wecker = ctrl ? setTimeout(function () { ctrl.abort(); }, 25000) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal } : {}).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) { clearTimeout(wecker); return j; }, function (e) { clearTimeout(wecker); throw e; });
  }
  function mitSpeicher(name, feld, tage, hole, leer) {
    var c = lies(name);
    if (c && c[feld] && Date.now() - c.zeit < tage * 86400000) return Promise.resolve(c[feld]);
    return hole().then(function (v) {
      var neu = { zeit: Date.now() }; neu[feld] = v; if (v) merke(name, neu);
      return v;
    }).catch(function () { return c && c[feld] || leer; }); // alte Liste ist besser als keine
  }
  function stationen() { return mitSpeicher('sportwetter-stationen', 'liste', 1, function () { return Kern.holeStationsListe(holeJson); }, []); }
  function lawinenRegionen() { return mitSpeicher('sportwetter-lwregionen', 'regionen', 7, function () { return Kern.holeLawinenRegionen(holeJson, 'daten/lawinenregionen.json'); }, null); }

  // Standort: Adresszeile (vom Widget) > GPS > zuletzt bekannt > Salzburg-Stadt
  function ausAdresse() {
    var q = new URLSearchParams(location.search), la = parseFloat(q.get('lat')), lo = parseFloat(q.get('lon'));
    return isFinite(la) && isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 ? { lat: la, lon: lo, quelle: 'Widget' } : null;
  }
  function standort() {
    var fest = ausAdresse();
    if (fest) return Promise.resolve(fest);
    var ersatz = einst.position ? Object.assign({}, einst.position, { quelle: 'zuletzt bekannt' }) : { lat: 47.800, lon: 13.045, quelle: 'Salzburg, weil kein Standort freigegeben ist' };
    return new Promise(function (ok) {
      if (!navigator.geolocation) return ok(ersatz);
      navigator.geolocation.getCurrentPosition(function (p) {
        einst.position = { lat: p.coords.latitude, lon: p.coords.longitude };
        merke(SPEICHER, einst); ok(Object.assign({ quelle: 'GPS' }, einst.position));
      }, function () { ok(ersatz); }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
    });
  }

  function lade() {
    var nr = ++laufNr;
    $('neu').classList.add('dreht');
    standort().then(function (pos) {
      return Kern.berechne(holeJson, pos.lat, pos.lon, { zielhoehe: einst.zielhoehe, stationen: stationen(), lawinenRegionen: lawinenRegionen(),
          // Nur wenn noch gar nichts auf dem Schirm steht: schnelle Quellen vorab zeigen
          vorlaeufig: function (v) { if (nr === laufNr && !daten) { v.posQuelle = pos.quelle; zeige(v, 'Vorläufig: Die genaue 1-km-Vorhersage wird noch geladen.'); } } })
        .then(function (d) { d.posQuelle = pos.quelle; delete d.stationsListe; return d; });
    }).then(function (d) {
      if (nr !== laufNr) return;
      merke(DATEN, d); zeige(d, '');
    }).catch(function (e) {
      if (nr !== laufNr) return;
      if (daten) zeige(daten, 'Aktualisieren hat nicht geklappt. Du siehst den Stand von ' + uhr(daten.stand) + ' Uhr.');
      else {
        $('laden').innerHTML = '<p><b>Die Wetterdaten sind gerade nicht erreichbar.</b></p><p>Prüfe die Internetverbindung und versuche es noch einmal.</p><p class="leise">' + esc(e.message || e) + '</p><button class="knopf" id="nochmal">Noch einmal versuchen</button>';
        $('nochmal').addEventListener('click', lade);
      }
    }).then(function () { if (nr === laufNr) $('neu').classList.remove('dreht'); });
  }

  // ---------- Zeichnungen ----------
  function wetterBild(art) {
    var wolke = '<path class="w-wolke" d="M9 21a5 5 0 0 1-.6-9.96A7 7 0 0 1 21.8 10 5.6 5.6 0 0 1 23 21z"/>';
    var hoch = '<g transform="translate(0 -4)">' + wolke + '</g>';
    var sonne = function (x, y, r) {
      var h = '<circle class="w-sonne" cx="' + x + '" cy="' + y + '" r="' + r + '"/>';
      for (var i = 0; i < 8; i++) { var a = i * Math.PI / 4, c = Math.cos(a), s = Math.sin(a); h += '<path class="w-strahl" d="M' + (x + c * (r + 2.4)).toFixed(1) + ' ' + (y + s * (r + 2.4)).toFixed(1) + 'L' + (x + c * (r + 5)).toFixed(1) + ' ' + (y + s * (r + 5)).toFixed(1) + '"/>'; }
      return h;
    };
    var tropfen = '<path class="w-regen" d="M11 21l-2 6M17 21l-2 6M23 21l-2 6"/>';
    var bild = {
      sonnig: sonne(16, 16, 6), mond: '<path class="w-sonne" d="M20 21.5A9 9 0 0 1 14 5a10 10 0 1 0 10.500 14.600 9 9 0 0 1-4.500 1.900z"/>',
      wechselhaft: sonne(21, 10, 4.500) + '<g transform="translate(-2 4)">' + wolke + '</g>', bewoelkt: '<g transform="translate(0 1)">' + wolke + '</g>',
      schauer: sonne(23, 8, 4) + '<g transform="translate(-2 -1)">' + wolke + '</g><path class="w-regen" d="M10 23l-1.500 4.500M17 23l-1.500 4.500"/>',
      regen: hoch + tropfen, schnee: hoch + '<path class="w-flocke" d="M10 22v.01M16 22v.01M22 22v.01M13 27v.01M19 27v.01"/>',
      gewitter: hoch + '<path class="w-sonne" d="M17 17l-5 7h3.500l-1.500 6 6-8h-3.500l2-5z"/>'
    }[art] || '';
    return '<svg class="wetter" viewBox="0 0 32 32" aria-hidden="true">' + bild + '</svg>';
  }

  // Zeichen je Urteil: Farbe UND Form unterscheiden sich
  function zeichen(farbe, kippt) {
    var f = {
      gruen: '<circle cx="14" cy="14" r="12"/><path d="M8.500 14.500l3.800 3.800 7.200-8"/>',
      gelb: '<path class="fl" d="M14 1.800a2.200 2.200 0 0 1 1.900 1.100l10.600 18.600a2.200 2.200 0 0 1-1.900 3.300H3.400a2.200 2.200 0 0 1-1.900-3.300L12.100 2.900A2.200 2.200 0 0 1 14 1.800z"/><path d="M14 10v6.500M14 20.500v.01"/>',
      rot: '<path class="fl" d="M9 2h10l7 7v10l-7 7H9l-7-7V9z"/><path d="M9.800 9.800l8.400 8.400M18.200 9.800l-8.400 8.400"/>',
      grau: '<path d="M9 14h10"/>'
    }[farbe];
    return '<svg class="zeichen ' + farbe + '" viewBox="0 0 28 28" aria-hidden="true">' + f + (kippt ? '<circle class="kipp" cx="24" cy="4" r="4"/>' : '') + '</svg>';
  }

  // Schilder am Hausberg: Höhen sind maßstäblich vom Tal bis über den Grat eingetragen.
  // Das Foto liegt in index.html, hier kommen Schneehöhe und Beschriftung dazu (Breite 390 = ganze Bildbreite).
  function bergBild(d, t) {
    var B = 390, H = 278, oben = 14, fuss = 172;
    var tal = da(d.hoehe) ? d.hoehe : 600, ziel = d.zielhoehe;
    var hi = Math.max(ziel, tal + 700) + 260;
    var y = function (m) { return Math.max(oben, Math.min(fuss, fuss - (m - tal) / (hi - tal) * (fuss - oben))); };
    var grenze = da(t.schneefallgrenze) ? t.schneefallgrenze : null, bisTal = grenze !== null && grenze <= tal;
    // Schneekante in Hundertsteln der Bildbreite; ohne Schneefall liegt sie über dem Bild
    $('schnee').style.setProperty('--kante', ((grenze === null ? -60 : bisTal ? H + 60 : y(grenze)) / B * 100).toFixed(2));
    var marken = [{ m: ziel, k: 'ziel', a: zahl(ziel) + ' m', b: zahl(t.bergT) + '°, Wind ' + zahl(t.bergWind) + ' km/h' }];
    if (grenze !== null && !bisTal) marken.push({ m: grenze, k: 'schnee', a: 'Schnee ab ' + zahl(grenze) + ' m', b: '' });
    else if (grenze === null && da(t.nullgrad)) marken.push({ m: t.nullgrad, k: 'null', a: '0° auf ' + zahl(t.nullgrad) + ' m', b: '' });
    marken.push({ m: tal, k: 'tal', a: 'Tal ' + zahl(tal) + ' m', b: zahl(t.tmin) + '° bis ' + zahl(t.tmax) + '°' + (bisTal ? ', Schnee' : '') });
    marken.forEach(function (q) { q.y = y(q.m); q.h = q.b ? 38 : 23; });
    marken.sort(function (a, b) { return b.y - a.y || b.h - a.h; });
    // Schilder von unten nach oben auseinanderrücken
    var frei = 212;
    marken.forEach(function (q) { q.o = Math.max(0, Math.min(q.y - q.h / 2, frei - q.h)); frei = q.o - 4; });
    // und danach von oben nach unten, falls es am oberen Rand eng wird
    frei = 0;
    marken.slice().reverse().forEach(function (q) { q.o = Math.max(q.o, frei); frei = q.o + q.h + 4; });
    return '<svg class="schilder" viewBox="0 0 ' + B + ' ' + H + '" role="img" aria-label="Bergprofil: ' + esc(marken.slice().reverse().map(function (q) { return q.a + (q.b ? ', ' + q.b : ''); }).join('; ')) + '">' +
      marken.map(function (q) {
        return '<path class="b-linie ' + q.k + '" d="M' + (q.k === 'tal' ? 226 : 96) + ' ' + q.y.toFixed(1) + 'H242L256 ' + (q.o + q.h / 2).toFixed(1) + '"/><rect class="b-schild" x="256" y="' + q.o.toFixed(1) + '" width="128" height="' + q.h + '" rx="5"/>' +
          '<text class="b-hoehe" x="264" y="' + (q.o + 16.5).toFixed(1) + '">' + esc(q.a) + '</text>' + (q.b ? '<text class="b-wert" x="264" y="' + (q.o + 31).toFixed(1) + '">' + esc(q.b) + '</text>' : '');
      }).join('') + '</svg>';
  }

  var SEKTOR = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  var SEKTOR_DE = { N: 'Nord', NE: 'Nordost', E: 'Ost', SE: 'Südost', S: 'Süd', SW: 'Südwest', W: 'West', NW: 'Nordwest' };
  function rose(aktiv) {
    var h = '<svg class="rose" viewBox="-22 -26 44 48" role="img" aria-label="Hangrichtungen: ' + esc(aktiv.map(function (a) { return SEKTOR_DE[a] || a; }).join(', ') || 'keine Angabe') + '"><text y="-20" text-anchor="middle">N</text>';
    SEKTOR.forEach(function (s, i) {
      var a1 = (i * 45 - 112.5) * Math.PI / 180, a2 = (i * 45 - 67.5) * Math.PI / 180, r = 18;
      h += '<path d="M0 0L' + (r * Math.cos(a1)).toFixed(1) + ' ' + (r * Math.sin(a1)).toFixed(1) + 'A18 18 0 0 1 ' + (r * Math.cos(a2)).toFixed(1) + ' ' + (r * Math.sin(a2)).toFixed(1) + 'Z" class="' + (aktiv.indexOf(s) >= 0 ? 'an' : 'aus') + '"/>';
    });
    return h + '</svg>';
  }

  // ---------- Seite aufbauen ----------
  function zeige(d, meldung) {
    daten = d;
    if (wahl >= d.tage.length) wahl = 0;
    document.body.classList.add('bereit');
    $('ort').textContent = d.ort;
    $('unterzeile').textContent = 'Stand ' + uhr(d.stand) + ' Uhr' + (d.posQuelle && d.posQuelle !== 'GPS' && d.posQuelle !== 'Widget' ? ', Standort ' + d.posQuelle : '');
    var fehlt = Object.keys(d.fehler || {}).map(function (k) { return QUELLE[k] || k; });
    var hinweis = meldung || (fehlt.length ? 'Zurzeit nicht verfügbar: ' + fehlt.join(', ') + '.' : '');
    $('hinweis').textContent = hinweis; $('hinweis').hidden = !hinweis;
    $('warnungen').innerHTML = d.warnungen.map(warnung).join('');
    $('inhalt').hidden = false; $('laden').hidden = true;
    $('neben').innerHTML = (d.lawine ? lawine(d.lawine, d.zielhoehe) : '') + stationenTeil(d) + einstellungen(d);
    $('zielhoehe').addEventListener('change', function () { einst.zielhoehe = +this.value; merke(SPEICHER, einst); lade(); });
    zeigeTag();
  }

  function zeigeTag() {
    var d = daten, t = d.tage[wahl];
    document.body.setAttribute('data-wetter', t.symbol);
    var m = d.messung && d.messung.tal, gemessen = wahl === 0 && m && da(m.t);
    var gross = gemessen ? zahl(m.t, 1) + '°' : wahl === 0 && d.jetzt && da(d.jetzt.t) ? zahl(d.jetzt.t) + '°' : zahl(t.tmax) + '°';
    var satz = wahl === 0 && d.nowcast ? d.nowcast.text : WETTER[t.symbol];
    $('jetzt').innerHTML = '<div class="gross">' + gross + '</div><div class="satz"><b>' + esc(satz).replace(/(\d) h\b/, '$1&nbsp;h') + '</b><span>' +
      (gemessen ? 'gemessen um ' + uhr(m.zeit) + ', ' + esc(m.name) : wahl === 0 ? 'Prognose für jetzt' : 'Höchstwert ' + (wahl === 1 ? 'morgen' : 'am ' + TAGNAME[new Date(t.stunden[0].ms).getDay()])) + '</span></div>';
    $('schilder').innerHTML = bergBild(d, t); // der Schnee gleitet dabei an seine neue Höhe
    tafel(d); $('tag').innerHTML = tagTeil(t, d);
  }

  function tafel(d) {
    var h = '<div class="sportnamen" aria-hidden="true">' + SPORTARTEN.map(function (s) { return '<span>' + SPORT[s] + '</span>'; }).join('') + '</div>';
    h += d.tage.map(function (t, i) {
      var text = t.label + ' ' + t.datum + ', ' + WETTER[t.symbol] + ', ' + zahl(t.tmin) + ' bis ' + zahl(t.tmax) + ' Grad. ' +
        SPORTARTEN.map(function (s) { return SPORT[s] + ' ' + URTEIL[t.ampel[s].farbe] + (t.ampel[s].kippt ? ', kann kippen' : ''); }).join(', ');
      return '<button class="tagspalte" data-tag="' + i + '" aria-pressed="' + (i === wahl) + '" aria-label="' + esc(text) + '"><span class="tagname">' + esc(t.label) + '</span>' + wetterBild(t.symbol) +
        '<span class="spanne"><b>' + zahl(t.tmax) + '°</b> ' + zahl(t.tmin) + '°</span>' + SPORTARTEN.map(function (s) { return '<span class="feld">' + zeichen(t.ampel[s].farbe, t.ampel[s].kippt) + '</span>'; }).join('') + '</button>';
    }).join('');
    $('tafel').innerHTML = h;
  }
  $('tafel').addEventListener('click', function (e) {
    var b = e.target.closest('[data-tag]'); if (!b) return;
    wahl = +b.getAttribute('data-tag'); zeigeTag();
    $('tafel').querySelector('[data-tag="' + wahl + '"]').focus({ preventScroll: true });
  });

  // Längste trockene Zeit zwischen 8 und 18 Uhr
  function trocken(t) {
    var st = t.stunden.filter(function (s) { return std(s) > 8 && std(s) <= 18 && s.ms > Date.now(); });
    if (!st.length) return '';
    var best = [], akt = [];
    st.forEach(function (s) { if ((s.regen || 0) < 0.1) { akt.push(s); if (akt.length > best.length) best = akt.slice(); } else akt = []; });
    if (best.length === st.length) return 'Bis 18 Uhr bleibt es trocken.';
    if (!best.length) return 'Bis 18 Uhr ist keine trockene Stunde in Sicht.';
    return 'Längste trockene Zeit: ' + (std(best[0]) - 1) + ' bis ' + std(best[best.length - 1]) + ' Uhr.';
  }

  function tagTeil(t, d) {
    var dt = new Date(t.stunden[0].ms), name = TAGNAME[dt.getDay()] + ', ' + dt.getDate() + '. ' + MONAT[dt.getMonth()];
    var h = '<h2>' + (wahl < 2 ? t.label + ', ' : '') + name + '</h2><p class="lage">' + trocken(t) + (t.sicherheit ? ' <span class="sicher ' + t.sicherheit + '">' + SICHER[t.sicherheit] + '.</span>' : '') + '</p>';
    h += '<ul class="urteile">' + SPORTARTEN.map(function (s) {
      var a = t.ampel[s];
      return '<li>' + zeichen(a.farbe) + '<div><h3>' + SPORT[s] + ' <span>' + URTEIL[a.farbe] + '</span></h3>' +
        (a.gruende.length === 1 && (a.farbe === 'grau' || a.gruende[0].text === 'passt') ? '' : '<p>' + a.gruende.map(function (g) { return esc(g.text.charAt(0).toUpperCase() + g.text.slice(1)).replace(/-(\d)/g, '−$1'); }).join('<br>') + '</p>') +
        (a.kippt ? '<p class="kippt">Kann auf ' + (a.spanne.schlecht === 'rot' ? 'Rot' : 'Gelb') + ' kippen, wenn es ungünstig läuft.</p>' : '') + '</div></li>';
    }).join('') + '</ul>';
    if (wahl === 0 && d.nowcast && d.nowcast.summe > 0) h += nowcast(d.nowcast);
    h += '<h3 class="zwischen">Verlauf</h3>' + verlauf(t);
    function wert(n, v) { return '<div><dt>' + n + '</dt><dd>' + v + '</dd></div>'; }
    h += '<dl class="werte">' + wert('Niederschlag', zahl(t.regen, 1) + ' mm') + (t.neuschneeTal >= 1 ? wert('Neuschnee Tal', zahl(t.neuschneeTal) + ' cm') : '') +
      wert('Böen Tal', zahl(t.boeMax) + ' km/h') + wert('Wind ' + d.zielhoehe + ' m', zahl(t.bergWind) + ' km/h') + wert('Sonne', zahl(t.sonne, 1) + ' h') +
      (t.gewitter !== 'kein' ? wert('Gewitter', t.gewitter === 'moeglich' ? 'möglich' : 'wahrscheinlich') : '') +
      (t.aufgang ? wert('Tageslicht', uhr(t.aufgang) + ' bis ' + uhr(t.untergang)) : '') + '</dl>';
    return h + '<details class="tabelle"><summary>Alle Stundenwerte</summary><div class="rollen" tabindex="0" role="region" aria-label="Stundenwerte">' + tabelle(t) + '</div><p class="leise">Vorhersage: ' + esc(t.quelle) + '</p></details>';
  }

  function nowcast(n) {
    var st = n.schritte, max = Math.max(0.5, Math.max.apply(null, st.map(function (x) { return x.regen; })));
    return '<h3 class="zwischen">Nächste 3 Stunden</h3><div class="balken" role="img" aria-label="' + esc(n.text) + ', zusammen ' + zahl(n.summe, 1) + ' Millimeter">' +
      st.map(function (x) { return '<i style="height:' + Math.round(100 * x.regen / max) + '%"></i>'; }).join('') + '</div><div class="achse"><span>' + uhr(st[0].ms) + '</span><span>' + zahl(n.summe, 1) + ' mm insgesamt</span><span>' + uhr(st[st.length - 1].ms) + '</span></div>';
  }

  // Temperatur (Tal und Berg) als Linien, Niederschlag als Balken
  function verlauf(t) {
    var st = t.stunden.filter(function (s) { return std(s) >= 6 && std(s) <= 22; });
    if (st.length < 2) return '<p class="leise">Für diesen Tag sind keine Stunden mehr übrig.</p>';
    var B = 358, li = 12, re = 12, yo = 26, yu = 104, r0 = 158, rh = 40;
    var x = function (i) { return li + i * (B - li - re) / (st.length - 1); };
    var ts = []; st.forEach(function (s) { if (da(s.t)) ts.push(s.t); if (da(s.bergT)) ts.push(s.bergT); });
    if (!ts.length) return '';
    var lo = Math.min.apply(null, ts), hi = Math.max.apply(null, ts), sp = Math.max(6, hi - lo);
    var y = function (v) { return yu - (v - lo) / sp * (yu - yo); };
    var rmax = Math.max(2, Math.max.apply(null, st.map(function (s) { return s.regen || 0; }))), bb = (B - li - re) / st.length * 0.62;
    function linie(f, kl) { var an = false; return '<path class="' + kl + '" d="' + st.map(function (s, i) { if (!da(s[f])) { an = false; return ''; } var p = (an ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(s[f]).toFixed(1); an = true; return p; }).join('') + '"/>'; }
    var h = '<svg class="verlauf" viewBox="0 0 ' + B + ' 182" role="img" aria-label="Verlauf von Temperatur und Niederschlag">';
    if (lo < 0 && hi > 0) h += '<path class="v-null" d="M' + li + ' ' + y(0).toFixed(1) + 'H' + (B - re) + '"/>';
    var jetzt = st.findIndex(function (s) { return s.ms > Date.now(); });
    if (wahl === 0 && jetzt > 0) h += '<rect class="v-vorbei" x="0" y="8" width="' + ((x(jetzt - 1) + x(jetzt)) / 2).toFixed(1) + '" height="152"/>';
    st.forEach(function (s, i) {
      var r = s.regen || 0, hb = r / rmax * rh;
      if (r >= 0.05) h += '<rect class="v-regen' + ((s.schnee || 0) >= r * 0.5 ? ' flocken' : '') + '" x="' + (x(i) - bb / 2).toFixed(1) + '" y="' + (r0 - hb).toFixed(1) + '" width="' + bb.toFixed(1) + '" height="' + hb.toFixed(1) + '" rx="1.5"/>';
      if (std(s) % 3 === 0) h += '<text class="v-uhr" x="' + x(i).toFixed(1) + '" y="176">' + std(s) + '</text>';
    });
    h += '<path class="v-basis" d="M' + li + ' ' + r0 + 'H' + (B - re) + '"/>' + linie('bergT', 'v-berg') + linie('t', 'v-tal');
    // Höchst- und Tiefstwert im Tal beschriften, für den Berg den Mittagswert
    function punkt(i, f, kl, unter) { return '<text class="v-zahl ' + kl + '" x="' + Math.max(18, Math.min(B - 18, x(i))).toFixed(1) + '" y="' + (y(st[i][f]) + (unter ? 16 : -8)).toFixed(1) + '">' + zahl(st[i][f]) + '°</text>'; }
    var im = 0, ib = Math.floor(st.length / 2);
    st.forEach(function (s, i) { if (da(s.t) && (!da(st[im].t) || s.t > st[im].t)) im = i; });
    if (da(st[im].t)) h += punkt(im, 't', '', da(st[im].bergT) && st[im].bergT > st[im].t);
    if (da(st[ib].bergT)) h += punkt(ib, 'bergT', 'berg-z', da(st[ib].t) && st[ib].bergT <= st[ib].t && y(st[ib].bergT) - y(st[ib].t) < 30);
    var summe = st.some(function (s) { return s.regen >= 0.05; });
    return h + '</svg><p class="legende"><span class="l-tal">Tal</span><span class="l-berg">' + daten.zielhoehe + ' m</span>' + (summe ? '<span class="l-regen">Niederschlag, höchstens ' + zahl(Math.max.apply(null, st.map(function (s) { return s.regen || 0; })), 1) + ' mm/h</span>' : '<span>kein Niederschlag</span>') + '</p>';
  }

  function tabelle(t) {
    var st = t.stunden.filter(function (s) { return std(s) >= 6 && std(s) <= 22 && s.ms > Date.now() - 3600000; });
    if (!st.length) return '<p class="leise">Für heute sind keine Stunden mehr übrig.</p>';
    function sym(s) {
      if ((s.schnee || 0) >= 0.3) return 'schnee';
      if ((s.regen || 0) >= 1) return 'regen';
      var dunkel = t.aufgang && (s.ms < t.aufgang || s.ms > t.untergang);
      if ((s.regen || 0) >= 0.1) return dunkel ? 'regen' : 'schauer';
      if (da(s.wolken) && s.wolken >= 80) return 'bewoelkt';
      if (dunkel) return 'mond';
      return da(s.wolken) && s.wolken >= 40 ? 'wechselhaft' : 'sonnig';
    }
    function zeile(n, f) { return '<tr><th scope="row">' + n + '</th>' + st.map(function (s) { return '<td>' + f(s) + '</td>'; }).join('') + '</tr>'; }
    return '<table><thead><tr><th scope="col">Uhr</th>' + st.map(function (s) { return '<th scope="col">' + std(s) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      zeile('Wetter', function (s) { return wetterBild(sym(s)); }) + zeile('Tal °C', function (s) { return zahl(s.t); }) +
      zeile('Menge mm', function (s) { return s.regen >= 0.05 ? zahl(s.regen, 1) : ''; }) + zeile('Böen km/h', function (s) { return zahl(s.boe); }) +
      zeile('Berg °C', function (s) { return zahl(s.bergT); }) + zeile('Bergwind', function (s) { return zahl(s.bergWind); }) +
      zeile('Schnee ab m', function (s) { return da(s.schneefallgrenze) ? zahl(Math.round(s.schneefallgrenze / 100) * 100) : '–'; }) + '</tbody></table>';
  }

  function warnung(w) {
    var zeit = w.von && w.von > Date.now() ? 'ab ' + tagUhr(w.von) : w.bis ? 'bis ' + tagUhr(w.bis) : '';
    return '<details class="warnung ' + esc(w.stufe) + '"><summary><b>' + esc(w.typ) + 'warnung ' + esc(w.stufe) + '</b> <span>' + zeit + '</span></summary><p>' + esc(w.text) + '</p>' +
      ((w.auswirkungen || []).length ? '<ul>' + w.auswirkungen.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul>' : '') + '</details>';
  }

  function lawine(l, ziel) {
    var tag = l.gueltigFuer.split('-');
    var h = '<section class="lawine"><h2>Lawinenlage am ' + (+tag[2]) + '. ' + MONAT[tag[1] - 1] + '</h2><div class="lw-kopf"><div class="lw-stufe s' + l.stufeZiel + '"><b>' + (l.stufeZiel || '?') + '</b></div><div><b>' + esc(l.stufeName) + ' auf ' + ziel + ' m</b><span>' + esc(l.region) + '</span></div></div>';
    if (l.stufen.length > 1) h += '<ul class="lw-stufen">' + l.stufen.map(function (s) {
      return '<li><i class="s' + s.stufe + '">' + s.stufe + '</i>' + esc(s.hoehe) + (s.zeit === 'earlier' ? ', vormittags' : s.zeit === 'later' ? ', im Tagesverlauf' : '') + '</li>';
    }).join('') + '</ul>';
    if (l.titel) h += '<p class="lw-titel">' + esc(l.titel) + '</p>';
    if (l.probleme.length) h += '<ul class="lw-probleme">' + l.probleme.map(function (p) {
      return '<li>' + rose(p.expositionen) + '<div><b>' + esc(p.name) + '</b><span>' + esc(p.hoehe) + (p.zeit === 'later' ? ', im Tagesverlauf' : p.zeit === 'earlier' ? ', vormittags' : '') + '</span></div></li>';
    }).join('') + '</ul>';
    if (l.tendenz && l.tendenz.text) h += '<p><b>Tendenz:</b> ' + esc(l.tendenz.text) + '</p>';
    if (l.text || l.schneedecke) h += '<details><summary>Ganzen Lagebericht lesen</summary>' + (l.text ? '<p>' + esc(l.text) + '</p>' : '') + (l.schneedecke ? '<p><b>Schneedecke:</b> ' + esc(l.schneedecke) + '</p>' : '') + '</details>';
    return h + '<p class="leise">' + esc(l.quelle) + (l.veroeffentlicht ? ', veröffentlicht ' + tagUhr(l.veroeffentlicht) : '') + '. <a href="' + esc(l.link) + '" target="_blank" rel="noopener">Zum Bericht mit Karte</a></p></section>';
  }

  function stationenTeil(d) {
    var m = d.messung || {}, liste = [m.tal, m.berg].filter(Boolean);
    var h = '<section class="messen"><h2>An den Messstationen</h2>';
    if (!liste.length) return h + '<p class="leise">In deiner Nähe gibt es keine Station von GeoSphere Austria.</p></section>';
    h += '<div class="stationen">' + liste.map(function (s) {
      return '<div><h3>' + esc(s.name) + '</h3><p class="leise">' + s.hoehe + ' m, ' + (s.km < 1 ? 'unter 1' : zahl(s.km)) + ' km entfernt</p><div class="mess-t">' + (da(s.t) ? zahl(s.t, 1) + '°' : 'keine Messung') + '</div><p>' +
        [da(s.wind) ? 'Wind ' + zahl(s.wind) + (da(s.boe) ? ', Böen ' + zahl(s.boe) : '') + ' km/h' : '', s.regen10 ? zahl(s.regen10, 1) + ' mm in 10 min' : '', s.schneehoehe ? 'Schneehöhe ' + zahl(s.schneehoehe) + ' cm' : '', s.zeit ? 'um ' + uhr(s.zeit) : ''].filter(Boolean).join('<br>') + '</p></div>';
    }).join('') + '</div>';
    // Vergleich nur, wenn Station und Prognosepunkt ähnlich hoch liegen
    if (d.jetzt && m.tal && da(m.tal.t) && da(d.jetzt.t) && da(d.hoehe) && Math.abs(m.tal.hoehe - d.hoehe) <= 200) {
      var diff = Math.round((d.jetzt.t - m.tal.t) * 10) / 10;
      h += '<p class="leise">' + (Math.abs(diff) < 1 ? 'Die Prognose trifft die Messung im Tal gerade gut.' : 'Die Prognose liegt im Tal gerade ' + zahl(Math.abs(diff), 1) + '° zu ' + (diff > 0 ? 'warm' : 'kalt') + '.') + '</p>';
    }
    return h + '</section>';
  }

  function einstellungen(d) {
    var R = Kern.REGELN;
    var opts = [1500, 2000, 2500, 3000].map(function (v) { return '<option value="' + v + '"' + (v === einst.zielhoehe ? ' selected' : '') + '>' + v + ' m</option>'; }).join('');
    function regel(n, t) { return '<dt>' + n + '</dt><dd>' + t + '</dd>'; }
    return '<section class="einst"><h2>Einstellungen</h2><label class="zeile"><span>Zielhöhe am Berg</span><select id="zielhoehe">' + opts + '</select></label>' +
      (d.lawine ? '' : '<p>Für deinen Standort gibt es gerade keinen Lawinenbericht. <a href="' + esc(d.lawinenUrl) + '" target="_blank" rel="noopener">Lawinenwarndienst öffnen</a></p>') +
      '<details><summary>So entstehen die Ampeln</summary><dl class="regeln">' +
      regel('MTB, ' + R.mtb.fenster.join(' bis ') + ' Uhr', 'Gelb ab ' + zahl(R.mtb.regenGelb, 1) + ' mm Regen, rot ab ' + R.mtb.regenRot + ' mm. Böen gelb ab ' + R.mtb.boeGelb + ', rot ab ' + R.mtb.boeRot + ' km/h. Trails gelten als nass, wenn in den 24 Stunden davor mindestens ' + R.mtb.vortagNass + ' mm fallen. Gelb unter ' + R.mtb.kaltGelb + ' °C oder bei Schneefall.') +
      regel('Wandern, ' + R.wandern.fenster.join(' bis ') + ' Uhr', 'Gelb ab ' + R.wandern.regenGelb + ' mm Regen, rot ab ' + R.wandern.regenRot + ' mm. Wind auf Zielhöhe gelb ab ' + R.wandern.bergWindGelb + ', rot ab ' + R.wandern.bergWindRot + ' km/h. Gelb, wenn es unter der Zielhöhe schneit.') +
      regel('Skitour, ' + R.skitour.fenster.join(' bis ') + ' Uhr', 'Wind auf Zielhöhe gelb ab ' + R.skitour.bergWindGelb + ', rot ab ' + R.skitour.bergWindRot + ' km/h. Neuschnee in 24 Stunden (geschätzt) gelb ab ' + R.skitour.neuschneeGelb + ', rot ab ' + R.skitour.neuschneeRot + ' cm. Rot bei Regen bis auf Zielhöhe, gelb ab ' + R.skitour.warmGelb + ' °C am Berg.') +
      regel('Lawinen', 'Es zählt die Gefahrenstufe auf deiner Zielhöhe: Skitour gelb ab Stufe 3, rot ab Stufe 4. Für den Folgetag zählt nur die Tendenz, vorsichtig gerechnet. Die Ampel ersetzt weder den ganzen Bericht noch deine eigene Beurteilung im Gelände.') +
      regel('Gewitter', 'Aus Gewitterenergie und Niederschlag: möglich ab ' + R.gewitter.moeglich + ', wahrscheinlich ab ' + R.gewitter.wahrscheinlich + ' J/kg.') +
      regel('Kann kippen', 'In der ungünstigen Variante der Vorhersage wäre die Ampel schlechter. Auf der Tafel zeigt das ein kleiner Punkt neben dem Zeichen.') +
      regel('Datenquellen', 'Die ersten zwei bis drei Tage kommen von GeoSphere (1-km-Raster), danach und für die Berghöhen vom europäischen Modell ECMWF.') + '</dl></details></section>';
  }

  // ---------- Start ----------
  $('neu').addEventListener('click', lade);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && daten && Date.now() - daten.stand > 600000) lade();
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () { /* App läuft auch ohne */ });
  // Letzten Stand von heute sofort zeigen, während neue Daten geladen werden
  (function () {
    var c = lies(DATEN), p = ausAdresse() || einst.position;
    if (c && c.tage && c.tage[0] && c.tage[0].schluessel === schluessel(new Date()) && p && Math.abs(c.lat - p.lat) < 0.1 && Math.abs(c.lon - p.lon) < 0.15 && c.zielhoehe === einst.zielhoehe) {
      try { zeige(c, ''); } catch (e) { daten = null; localStorage.removeItem(DATEN); }
    }
  })();
  lade();
})();
