/* Sportwetter – Rechenkern
 * Läuft unverändert im Browser (Web-App) UND in Scriptable (iPhone-Widget).
 * Kein Zugriff auf Seite/Bildschirm: holt nur Daten und rechnet.
 *
 * Datenquellen (alle frei, ohne Schlüssel):
 *  - GeoSphere Austria AROME 1 km (stündlich, ca. 60 h)       -> heute, morgen, übermorgen
 *  - GeoSphere Ensemble 1 km (p10/p50/p90)                      -> Sicherheit der Prognose
 *  - GeoSphere Nowcast 15 min (3 h)                             -> „Regen in … Minuten“
 *  - GeoSphere TAWES-Stationen (10-min-Messwerte)               -> echte Messwerte Tal + Berg
 *  - GeoSphere Warnungen                                        -> Unwetterwarnungen + Gemeindename
 *  - ECMWF über Open-Meteo                                      -> Tag 3, Berg-Temperatur/Wind, Vortag
 *  - Lawinenlagebericht (EAWS-Format, avalanche.report)         -> Gefahrenstufe in der Skitour-Ampel
 */
(function (global) {
  'use strict';

  // ------------------------------------------------------------------
  // Grenzwerte der Ampeln – hier anpassen.
  // ------------------------------------------------------------------
  var REGELN = {
    zielhoehe: 2000, // m – Höhe für „Berg“-Werte (Wandern/Skitour)
    mtb: {
      fenster: [9, 17],   // Uhrzeit von–bis, die bewertet wird
      regenGelb: 0.5,     // mm im Fenster
      regenRot: 4,
      boeGelb: 40,        // km/h Böen im Tal
      boeRot: 60,
      vortagNass: 10,     // mm Regen am Vortag/in der Nacht -> Trails nass
      kaltGelb: 2,        // °C Höchstwert im Tal
      schneeGelb: 0.5     // cm Neuschnee im Tal im Fenster
    },
    wandern: {
      fenster: [8, 17],
      regenGelb: 1,
      regenRot: 6,
      bergWindGelb: 45,   // km/h Wind auf Zielhöhe
      bergWindRot: 70
    },
    skitour: {
      fenster: [7, 14],
      bergWindGelb: 45,
      bergWindRot: 70,
      neuschneeGelb: 15,  // cm in 24 h auf Zielhöhe (geschätzt)
      neuschneeRot: 30,
      warmGelb: 4,        // °C auf Zielhöhe -> Nassschnee-Gefahr am Nachmittag
      regenBisZielRot: 2  // mm Niederschlag, wenn Schneefallgrenze über Zielhöhe liegt
    },
    gewitter: { moeglich: 300, wahrscheinlich: 800 } // CAPE in J/kg (+ Niederschlag)
  };

  var GS = 'https://dataset.api.hub.geosphere.at/v1/';
  var LAWINE_URL = 'https://lawinen.report/'; // Ersatz, falls Bundesland unbekannt
  var LAWINE_SBG = 'https://lawine.salzburg.at/';

  // ------------------------------------------------------------------
  // Hilfsfunktionen
  // ------------------------------------------------------------------
  function zahl(x) { return (x === null || x === undefined || isNaN(x)) ? null : Number(x); }
  function rund(x, n) { if (x === null || x === undefined) return null; var f = Math.pow(10, n || 0); return Math.round(x * f) / f || 0; }
  function de(x) { return String(x).replace('.', ','); }
  function tagSchluessel(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function abstandKm(la1, lo1, la2, lo2) {
    var r = Math.PI / 180, dla = (la2 - la1) * r, dlo = (lo2 - lo1) * r;
    var a = Math.sin(dla / 2) * Math.sin(dla / 2) + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dlo / 2) * Math.sin(dlo / 2);
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  function gsReihe(antwort) {
    // GeoSphere-GeoJSON -> { zeiten:[ms], werte:{name:[...]} }
    if (!antwort || !antwort.timestamps || !antwort.features || !antwort.features[0]) return null;
    var p = antwort.features[0].properties.parameters, werte = {};
    Object.keys(p).forEach(function (k) { werte[k] = p[k].data; });
    return {
      zeiten: antwort.timestamps.map(function (t) { return Date.parse(t); }),
      werte: werte,
      lauf: antwort.reference_time ? Date.parse(antwort.reference_time) : null
    };
  }
  var FARBEN = ['gruen', 'gelb', 'rot'];
  function schlechter(a, b) { return FARBEN.indexOf(a) >= FARBEN.indexOf(b) ? a : b; }
  var WOCHENTAG = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

  // Lineare Interpolation einer Größe auf Zielhöhe aus mehreren Höhenstufen
  function aufHoehe(stufen, ziel) {
    // stufen: [[hoehe, wert], ...] aufsteigend
    var s = stufen.filter(function (x) { return x[0] !== null && x[1] !== null; });
    if (!s.length) return null;
    s.sort(function (a, b) { return a[0] - b[0]; });
    if (ziel <= s[0][0]) return s[0][1];
    for (var i = 1; i < s.length; i++) {
      if (ziel <= s[i][0]) {
        var f = (ziel - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
        return s[i - 1][1] + f * (s[i][1] - s[i - 1][1]);
      }
    }
    return s[s.length - 1][1];
  }
  // Höhe, in der eine Größe (Temperatur) 0 erreicht – von oben nach unten gesucht
  function nullHoehe(stufen) {
    var s = stufen.filter(function (x) { return x[0] !== null && x[1] !== null; }).sort(function (a, b) { return b[0] - a[0]; });
    if (s.length < 2) return null;
    if (s[0][1] > 0) return s[0][0] + s[0][1] / 0.0065; // auch ganz oben noch Plus
    for (var i = 1; i < s.length; i++) {
      if (s[i][1] >= 0) {
        var f = (0 - s[i][1]) / (s[i - 1][1] - s[i][1]);
        return s[i][0] + f * (s[i - 1][0] - s[i][0]);
      }
    }
    return s[s.length - 1][0]; // überall unter 0
  }

  // ------------------------------------------------------------------
  // Abrufe
  // ------------------------------------------------------------------
  function holeAlles(holeJson, lat, lon, stationsListe, teil) {
    teil = teil || {}; // sammelt, was schon da ist (für die vorläufige Anzeige)
    var ll = 'lat_lon=' + lat.toFixed(4) + ',' + lon.toFixed(4) + '&output_format=geojson';
    var urls = {
      arome: GS + 'timeseries/forecast/nwp-v2-1h-1km?' + ll + '&parameters=2t,tp,sf,10fg,tcc,sund,cape,snowlmt,2r',
      ens: GS + 'timeseries/forecast/ensemble-v2-1h-1km?' + ll + '&parameters=tp_p10,tp_p90,10fg_p10,10fg_p90,2t_p10,2t_p90,cape_p90',
      now: GS + 'timeseries/forecast/nowcast-v1-15min-1km?' + ll + '&parameters=rr,t2m',
      warn: 'https://warnungen.zamg.at/wsapp/api/getWarningsForCoords?lon=' + lon.toFixed(4) + '&lat=' + lat.toFixed(4) + '&lang=de',
      ecmwf: 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(4) + '&longitude=' + lon.toFixed(4) +
        '&hourly=temperature_2m,precipitation,snowfall,wind_gusts_10m,cape,cloud_cover,sunshine_duration,' +
        'temperature_850hPa,temperature_700hPa,geopotential_height_850hPa,geopotential_height_700hPa,wind_speed_850hPa,wind_speed_700hPa' +
        '&daily=sunrise,sunset&models=ecmwf_ifs025&past_days=1&forecast_days=4&timezone=auto&timeformat=unixtime&wind_speed_unit=kmh'
    };
    function sicher(p) { return p.then(function (x) { return x; }, function (e) { return { _fehler: String(e && e.message || e) }; }); }
    var keys = Object.keys(urls);
    // Vorhersagen starten sofort; Stationsliste (darf ein Promise sein) und Messwerte laufen parallel dazu
    var vorhersage = Promise.all(keys.map(function (k) { return sicher(holeJson(urls[k])).then(function (x) { teil[k] = x; return x; }); }));
    var stationsTeil = Promise.resolve(stationsListe).then(function (liste) {
      var r = {};
      // Stationen: nächste Tal- und Bergstation, dann deren aktuelle Messwerte
      var st = waehleStationen(liste, lat, lon);
      r.stationen = teil.stationen = st;
      var ids = [st.tal].concat(st.bergKandidaten || []).filter(Boolean).map(function (s) { return s.id; });
      if (!ids.length) return r;
      // Letzte 50 Minuten statt nur „current“: Der neueste Zeitpunkt ist oft noch leer
      function utc(ms) { return new Date(ms).toISOString().slice(0, 16); }
      var u = GS + 'station/historical/tawes-v1-10min?station_ids=' + ids.join(',') + '&parameters=TL,RF,FF,FFX,RR,SCHNEE,SO&output_format=geojson' +
        '&start=' + utc(Date.now() - 50 * 60000) + '&end=' + utc(Date.now());
      return sicher(holeJson(u)).then(function (m) { r.messung = teil.messung = m; return r; });
    });
    return Promise.all([vorhersage, stationsTeil]).then(function (x) {
      var r = x[1]; keys.forEach(function (k, i) { r[k] = x[0][i]; }); return r;
    });
  }

  function holeStationsListe(holeJson) {
    return holeJson(GS + 'station/current/tawes-v1-10min/metadata').then(function (m) {
      return (m.stations || []).filter(function (s) { return s.is_active; }).map(function (s) {
        return { id: s.id, name: s.name, lat: s.lat, lon: s.lon, hoehe: s.altitude, land: s.state };
      });
    });
  }

  function waehleStationen(liste, lat, lon) {
    if (!liste || !liste.length) return {};
    var mit = liste.map(function (s) { return { s: s, d: abstandKm(lat, lon, s.lat, s.lon) }; });
    mit.sort(function (a, b) { return a.d - b.d; });
    // Außerhalb Österreichs gibt es keine TAWES-Station: lieber nichts zeigen als eine weit entfernte
    var tal = mit[0].d <= 40 ? mit[0] : null;
    // vier Kandidaten am Berg, deutlich höher als die Talstation – nicht jede Bergstation misst alles (z. B. Temperatur)
    var berge = mit.filter(function (x) { return x.s.hoehe >= Math.max(1500, tal ? tal.s.hoehe + 300 : 0) && x.d <= 60; }).slice(0, 4);
    function aus(x) { return x ? { id: x.s.id, name: schoenerName(x.s.name), hoehe: Math.round(x.s.hoehe), km: rund(x.d, 1), land: x.s.land } : null; }
    return { tal: aus(tal), bergKandidaten: berge.map(aus) };
  }
  function schoenerName(n) {
    return String(n || '').toLowerCase().replace(/(^|[\s\-\/(.])([a-zäöü])/g, function (m, a, b) { return a + b.toUpperCase(); })
      .replace('Oe', 'Ö').replace('Ue', 'Ü').replace('Ae', 'Ä').replace(' - Autom.', '').replace(' (Automat)', '');
  }

  // ------------------------------------------------------------------
  // Stündliche Reihe zusammenbauen (AROME vorne, ECMWF als Ergänzung)
  // ------------------------------------------------------------------
  function baueStunden(roh, ziel) {
    var h = {}; // ms -> Stunde
    var ec = roh.ecmwf && roh.ecmwf.hourly ? roh.ecmwf.hourly : null;
    var hoehePunkt = roh.ecmwf ? zahl(roh.ecmwf.elevation) : null;
    if (ec) {
      ec.time.forEach(function (t, i) {
        var ms = t * 1000;
        var stufenT = [[hoehePunkt, ec.temperature_2m[i]], [ec.geopotential_height_850hPa[i], ec.temperature_850hPa[i]], [ec.geopotential_height_700hPa[i], ec.temperature_700hPa[i]]];
        var stufenW = [[hoehePunkt, null], [ec.geopotential_height_850hPa[i], ec.wind_speed_850hPa[i]], [ec.geopotential_height_700hPa[i], ec.wind_speed_700hPa[i]]];
        var nh = nullHoehe(stufenT);
        h[ms] = {
          ms: ms, quelle: 'ECMWF',
          t: zahl(ec.temperature_2m[i]),
          regen: zahl(ec.precipitation[i]),
          schnee: zahl(ec.snowfall[i]), // cm
          boe: zahl(ec.wind_gusts_10m[i]),
          wolken: zahl(ec.cloud_cover[i]),
          sonne: ec.sunshine_duration[i] !== null ? ec.sunshine_duration[i] / 3600 : null, // Anteil der Stunde
          cape: zahl(ec.cape[i]),
          schneefallgrenze: nh !== null ? Math.max(0, nh - 300) : null,
          nullgrad: nh !== null ? Math.max(0, nh) : null,
          bergT: aufHoehe(stufenT, ziel),
          bergWind: aufHoehe(stufenW.filter(function (x) { return x[1] !== null; }), ziel)
        };
      });
    }
    var ar = gsReihe(roh.arome);
    if (ar) {
      var w = ar.werte;
      ar.zeiten.forEach(function (ms, i) {
        var alt = h[ms] || { ms: ms };
        // Fehlt ein AROME-Wert, bleibt der ECMWF-Wert stehen
        function setz(name, wert) { if (wert !== null) alt[name] = wert; else if (alt[name] === undefined) alt[name] = null; }
        function aus(k) { return w[k] ? zahl(w[k][i]) : null; }
        var boe = aus('10fg'), sund = aus('sund');
        alt.quelle = 'AROME';
        setz('t', aus('2t'));
        setz('regen', aus('tp'));
        setz('schnee', aus('sf')); // kg/m² Wasser ≈ cm Neuschnee
        setz('boe', boe !== null ? boe * 3.6 : null);
        setz('wolken', aus('tcc'));
        setz('sonne', sund !== null ? Math.min(1, sund / 3600) : null);
        setz('cape', aus('cape'));
        setz('schneefallgrenze', aus('snowlmt'));
        setz('feuchte', aus('2r'));
        ['nullgrad', 'bergT', 'bergWind'].forEach(function (k) { if (alt[k] === undefined) alt[k] = null; });
        h[ms] = alt;
      });
    }
    var en = gsReihe(roh.ens);
    if (en) {
      var e = en.werte;
      en.zeiten.forEach(function (ms, i) {
        if (!h[ms]) return;
        h[ms].ens = {
          regen10: zahl(e.tp_p10[i]), regen90: zahl(e.tp_p90[i]),
          boe10: e['10fg_p10'][i] !== null ? e['10fg_p10'][i] * 3.6 : null,
          boe90: e['10fg_p90'][i] !== null ? e['10fg_p90'][i] * 3.6 : null,
          t10: zahl(e['2t_p10'][i]), t90: zahl(e['2t_p90'][i]), cape90: zahl(e.cape_p90[i])
        };
      });
    }
    return Object.keys(h).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return h[k]; });
  }

  // ------------------------------------------------------------------
  // Ampeln
  // ------------------------------------------------------------------
  function summe(arr, f) { return arr.reduce(function (s, x) { var v = f(x); return s + (v || 0); }, 0); }
  function maxi(arr, f) { var m = null; arr.forEach(function (x) { var v = f(x); if (v !== null && v !== undefined && (m === null || v > m)) m = v; }); return m; }
  function mini(arr, f) { var m = null; arr.forEach(function (x) { var v = f(x); if (v !== null && v !== undefined && (m === null || v < m)) m = v; }); return m; }

  function gewitterStufe(std, variante) {
    var g = REGELN.gewitter, stufe = 'kein';
    std.forEach(function (s) {
      var cape = variante === 'p90' && s.ens && s.ens.cape90 !== null ? s.ens.cape90 : s.cape;
      var nass = (variante === 'p90' && s.ens ? s.ens.regen90 : s.regen) || 0;
      if (cape === null) return;
      if (cape >= g.wahrscheinlich && nass >= 0.3) stufe = 'wahrscheinlich';
      else if (cape >= g.moeglich && nass >= 0.1 && stufe === 'kein') stufe = 'moeglich';
    });
    return stufe;
  }

  // Werte eines Zeitfensters für eine Variante (normal / p90 = ungünstig / p10 = günstig)
  function kennwerte(std, variante) {
    function r(s) { if (variante && s.ens) { var v = variante === 'p90' ? s.ens.regen90 : s.ens.regen10; if (v !== null) return v; } return s.regen; }
    function b(s) { if (variante && s.ens) { var v = variante === 'p90' ? s.ens.boe90 : s.ens.boe10; if (v !== null) return v; } return s.boe; }
    var ziel = REGELN.zielhoehe;
    return {
      regen: summe(std, r),
      boe: maxi(std, b),
      tmax: maxi(std, function (s) { return s.t; }),
      tmin: mini(std, function (s) { return s.t; }),
      schneeTal: summe(std, function (s) { return s.schnee; }),
      bergWind: maxi(std, function (s) { return s.bergWind; }),
      bergTmax: maxi(std, function (s) { return s.bergT; }),
      sfgMin: mini(std.filter(function (s) { return r(s) > 0.1; }), function (s) { return s.schneefallgrenze; }),
      sfgMax: maxi(std.filter(function (s) { return r(s) > 0.1; }), function (s) { return s.schneefallgrenze; }),
      regenBisZiel: summe(std, function (s) { return (s.schneefallgrenze !== null && s.schneefallgrenze > ziel) ? r(s) : 0; }),
      gewitter: gewitterStufe(std, variante === 'p90' ? 'p90' : null)
    };
  }

  function bewerte(sport, std, kontext, variante) {
    var R = REGELN[sport], k = kennwerte(std, variante), farbe = 'gruen', gruende = [];
    function setz(f, text) { farbe = schlechter(farbe, f); gruende.push({ farbe: f, text: text }); }
    var regenTxt = de(rund(k.regen, 1)) + ' mm';
    var wort = k.schneeTal >= k.regen * 0.5 && k.schneeTal > 0 ? 'Schneefall' : 'Regen'; // im Tal
    if (sport === 'mtb') {
      if (k.regen >= R.regenRot) setz('rot', wort + ' ' + regenTxt);
      else if (k.regen >= R.regenGelb) setz('gelb', 'etwas ' + wort + ' (' + regenTxt + ')');
      if (k.boe !== null && k.boe >= R.boeRot) setz('rot', 'Sturmböen bis ' + Math.round(k.boe) + ' km/h');
      else if (k.boe !== null && k.boe >= R.boeGelb) setz('gelb', 'Böen bis ' + Math.round(k.boe) + ' km/h');
      if (k.gewitter === 'wahrscheinlich') setz('rot', 'Gewitter wahrscheinlich');
      else if (k.gewitter === 'moeglich') setz('gelb', 'Gewitter möglich');
      if (kontext.vortagRegen >= R.vortagNass) setz('gelb', 'Trails nass (' + Math.round(kontext.vortagRegen) + ' mm in den 24 h davor)');
      if (k.schneeTal >= R.schneeGelb && !(wort === 'Schneefall' && k.regen >= R.regenGelb)) setz('gelb', 'Schneefall im Tal');
      if (k.tmax !== null && k.tmax < R.kaltGelb) setz('gelb', 'kalt (max. ' + Math.round(k.tmax) + ' °C)');
    } else if (sport === 'wandern') {
      if (k.regen >= R.regenRot) setz('rot', wort + ' ' + regenTxt);
      else if (k.regen >= R.regenGelb) setz('gelb', 'zeitweise ' + wort + ' (' + regenTxt + ')');
      if (k.gewitter === 'wahrscheinlich') setz('rot', 'Gewitter wahrscheinlich');
      else if (k.gewitter === 'moeglich') setz('gelb', 'Gewitter möglich');
      if (k.bergWind !== null && k.bergWind >= R.bergWindRot) setz('rot', 'Sturm am Berg (' + Math.round(k.bergWind) + ' km/h auf ' + REGELN.zielhoehe + ' m)');
      else if (k.bergWind !== null && k.bergWind >= R.bergWindGelb) setz('gelb', 'starker Wind am Berg (' + Math.round(k.bergWind) + ' km/h)');
      if (k.sfgMin !== null && k.sfgMin < REGELN.zielhoehe && k.regen >= 0.5) setz('gelb', 'Schnee am Berg ab ca. ' + Math.round(k.sfgMin / 100) * 100 + ' m');
    } else if (sport === 'skitour') {
      if (k.bergWind !== null && k.bergWind >= R.bergWindRot) setz('rot', 'Sturm am Berg (' + Math.round(k.bergWind) + ' km/h)');
      else if (k.bergWind !== null && k.bergWind >= R.bergWindGelb) setz('gelb', 'starker Wind am Berg (' + Math.round(k.bergWind) + ' km/h) – Triebschnee');
      if (kontext.neuschnee24 >= R.neuschneeRot) setz('rot', 'viel Neuschnee (ca. ' + Math.round(kontext.neuschnee24) + ' cm)');
      else if (kontext.neuschnee24 >= R.neuschneeGelb) setz('gelb', 'Neuschnee ca. ' + Math.round(kontext.neuschnee24) + ' cm');
      if (k.regenBisZiel >= R.regenBisZielRot) setz('rot', 'Regen bis auf ' + REGELN.zielhoehe + ' m');
      if (k.bergTmax !== null && k.bergTmax >= R.warmGelb) setz('gelb', 'warm am Berg (' + Math.round(k.bergTmax) + ' °C) – Nassschnee');
      if (k.gewitter === 'wahrscheinlich') setz('rot', 'Gewitter wahrscheinlich');
      if (k.regen >= 1 && farbe === 'gruen') setz('gelb', 'Niederschlag (' + regenTxt + ')');
    }
    if (!gruende.length) gruende.push({ farbe: 'gruen', text: 'passt' });
    return { farbe: farbe, gruende: gruende, werte: k };
  }

  // ------------------------------------------------------------------
  // Tage zusammenfassen
  // ------------------------------------------------------------------
  function baueTage(stunden, jetzt) {
    var heute = tagSchluessel(jetzt), tage = [];
    var nachTag = {};
    // Der Wert um 0 Uhr beschreibt die Stunde 23–24 Uhr und gehört daher noch zum Vortag
    stunden.forEach(function (s) { var k = tagSchluessel(s.ms - 1); (nachTag[k] = nachTag[k] || []).push(s); });
    var schluessel = Object.keys(nachTag).sort().filter(function (k) { return k >= heute; }).slice(0, 4);
    schluessel.forEach(function (k, idx) {
      var alle = nachTag[k];
      var anfangTag = alle[0].ms;
      // Kontext: Regen in den 24 h vor Fensterbeginn, Neuschnee auf Zielhöhe in 24 h
      function vorher(stdBeginn, stunden24) {
        return stunden.filter(function (s) { return s.ms <= stdBeginn && s.ms > stdBeginn - stunden24 * 3600000; });
      }
      function zeitfenster(sport) {
        var f = REGELN[sport].fenster;
        return alle.filter(function (s) {
          var hh = new Date(s.ms).getHours();
          // Niederschlag „der letzten Stunde“ -> Stunde bis f[1] einschließlich
          return hh > f[0] && hh <= f[1] && (idx > 0 || s.ms > jetzt);
        });
      }
      var ampel = {}, sicherheit = null;
      ['mtb', 'wandern', 'skitour'].forEach(function (sport) {
        var std = zeitfenster(sport);
        if (!std.length) { ampel[sport] = { farbe: 'grau', gruende: [{ farbe: 'grau', text: 'für heute vorbei' }] }; return; }
        var beginn = std[0].ms - 3600000;
        var v = vorher(beginn, 24);
        var kontext = {
          vortagRegen: summe(v, function (s) { return s.regen; }),
          // 24 h bis zum Ende des Tourenfensters
          neuschnee24: summe(vorher(std[std.length - 1].ms, 24), function (s) {
            return (s.schneefallgrenze !== null && s.schneefallgrenze < REGELN.zielhoehe) ? (s.regen || 0) : 0;
          })
        };
        var normal = bewerte(sport, std, kontext, null);
        var mitEns = std.filter(function (s) { return s.ens; }).length >= std.length * 0.8;
        if (mitEns) {
          var schlecht = bewerte(sport, std, kontext, 'p90');
          var gut = bewerte(sport, std, kontext, 'p10');
          normal.spanne = { gut: gut.farbe, schlecht: schlecht.farbe };
          var d = FARBEN.indexOf(schlecht.farbe) - FARBEN.indexOf(gut.farbe);
          normal.sicherheit = d <= 0 ? 'hoch' : (d === 1 ? 'mittel' : 'gering');
        } else {
          normal.sicherheit = null;
        }
        ampel[sport] = normal;
      });
      var tagStd = alle;
      var quellen = {}; alle.forEach(function (s) { quellen[s.quelle] = (quellen[s.quelle] || 0) + 1; });
      var aromeAnteil = (quellen.AROME || 0) / alle.length;
      var sicherWerte = ['mtb', 'wandern', 'skitour'].map(function (s) { return ampel[s].sicherheit; }).filter(Boolean);
      if (sicherWerte.length) sicherheit = sicherWerte.indexOf('gering') >= 0 ? 'gering' : (sicherWerte.indexOf('mittel') >= 0 ? 'mittel' : 'hoch');
      var d0 = new Date(anfangTag);
      tage.push({
        schluessel: k,
        label: idx === 0 ? 'Heute' : idx === 1 ? 'Morgen' : WOCHENTAG[d0.getDay()],
        datum: d0.getDate() + '.' + (d0.getMonth() + 1) + '.',
        quelle: aromeAnteil > 0.6 ? 'GeoSphere AROME 1 km' : (aromeAnteil > 0 ? 'AROME + ECMWF' : 'ECMWF (gröber)'),
        tmin: rund(mini(tagStd, function (s) { return s.t; }), 0),
        tmax: rund(maxi(tagStd, function (s) { return s.t; }), 0),
        bergT: rund(maxi(alle.filter(function (s) { var hh = new Date(s.ms).getHours(); return hh >= 9 && hh <= 16; }), function (s) { return s.bergT; }), 0),
        bergWind: rund(maxi(alle.filter(function (s) { var hh = new Date(s.ms).getHours(); return hh >= 8 && hh <= 17; }), function (s) { return s.bergWind; }), 0),
        regen: rund(summe(tagStd, function (s) { return s.regen; }), 1),
        neuschneeTal: rund(summe(tagStd, function (s) { return s.schnee; }), 0),
        boeMax: rund(maxi(tagStd, function (s) { return s.boe; }), 0),
        sonne: rund(summe(tagStd, function (s) { return s.sonne; }), 1),
        schneefallgrenze: rund(mini(tagStd.filter(function (s) { return (s.regen || 0) > 0.1; }), function (s) { return s.schneefallgrenze; }), -2),
        nullgrad: rund(mini(alle.filter(function (s) { var hh = new Date(s.ms).getHours(); return hh >= 9 && hh <= 16; }), function (s) { return s.nullgrad; }), -2),
        gewitter: gewitterStufe(alle.filter(function (s) { var hh = new Date(s.ms).getHours(); return hh >= 10 && hh <= 21; })),
        sicherheit: sicherheit,
        ampel: ampel,
        symbol: symbol(tagStd),
        stunden: alle
      });
    });
    return tage;
  }

  function symbol(std) {
    var tag = std.filter(function (s) { var hh = new Date(s.ms).getHours(); return hh >= 8 && hh <= 18; });
    if (!tag.length) tag = std;
    var regen = summe(tag, function (s) { return s.regen; });
    var schnee = summe(tag, function (s) { return s.schnee; });
    var wolken = tag.length ? summe(tag, function (s) { return s.wolken; }) / tag.length : 50;
    var gew = gewitterStufe(tag);
    if (gew === 'wahrscheinlich') return 'gewitter';
    if (schnee >= 1) return 'schnee';
    if (regen >= 3) return 'regen';
    if (regen >= 0.5) return 'schauer';
    if (wolken >= 80) return 'bewoelkt';
    if (wolken >= 40) return 'wechselhaft';
    return 'sonnig';
  }

  // ------------------------------------------------------------------
  // Messwerte, Nowcast, Warnungen
  // ------------------------------------------------------------------
  function leseMessung(roh) {
    var aus = {}, gefunden = [];
    var m = roh.messung;
    if (!m || !m.features) return aus;
    var zeiten = (m.timestamps || []).map(function (t) { return Date.parse(t); });
    m.features.forEach(function (f) {
      var id = String(f.properties.station), p = f.properties.parameters;
      // jüngster Zeitpunkt, zu dem diese Station Temperatur oder Wind geliefert hat
      var j = zeiten.length - 1;
      function wertBei(name, i) { return p[name] && p[name].data ? zahl(p[name].data[i]) : null; }
      while (j >= 0 && wertBei('TL', j) === null && wertBei('FF', j) === null) j--;
      function letzt(name) { return j >= 0 ? wertBei(name, j) : null; }
      var wert = {
        zeit: j >= 0 ? zeiten[j] : null, t: letzt('TL'), feuchte: letzt('RF'),
        wind: letzt('FF') !== null ? letzt('FF') * 3.6 : null,
        boe: letzt('FFX') !== null ? letzt('FFX') * 3.6 : null,
        regen10: letzt('RR'), schneehoehe: letzt('SCHNEE'), sonne10: letzt('SO')
      };
      var st = roh.stationen;
      if (st.tal && String(st.tal.id) === id) aus.tal = Object.assign({}, st.tal, wert);
      (st.bergKandidaten || []).forEach(function (s, rang) {
        if (String(s.id) === id) gefunden[rang] = Object.assign({}, s, wert);
      });
    });
    // Bergstation: die nächste mit Temperatur, sonst die nächste überhaupt
    var kand = gefunden.filter(Boolean);
    aus.berg = kand.filter(function (s) { return s.t !== null && s.wind !== null; })[0] ||
      kand.filter(function (s) { return s.t !== null; })[0] || kand[0] || null;
    return aus;
  }

  function leseNowcast(roh, jetzt) {
    var n = gsReihe(roh.now);
    if (!n) return null;
    var schritte = n.zeiten.map(function (ms, i) { return { ms: ms, regen: zahl(n.werte.rr[i]) || 0, t: zahl(n.werte.t2m[i]) }; });
    var schwelle = 0.05; // mm in 15 min
    var nassJetzt = schritte.length && schritte[0].regen >= schwelle;
    var text;
    function uhr(ms) { var d = new Date(ms); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }
    function art(s) { return s.t !== null && s.t < 0.5 ? 'Schnee' : (s.t !== null && s.t < 2 ? 'Schneeregen' : 'Regen'); }
    if (nassJetzt) {
      var ende = null;
      for (var i = 0; i < schritte.length; i++) if (schritte[i].regen < schwelle) { ende = schritte[i]; break; }
      text = art(schritte[0]) + (ende ? ' bis ca. ' + uhr(ende.ms) : ' hält die nächsten 3 h an');
    } else {
      var beginn = null;
      for (var j = 0; j < schritte.length; j++) if (schritte[j].regen >= schwelle) { beginn = schritte[j]; break; }
      text = beginn ? art(beginn) + ' ab ca. ' + uhr(beginn.ms) : 'Trocken in den nächsten 3 h';
    }
    var summe3h = schritte.reduce(function (s, x) { return s + x.regen; }, 0);
    return { text: text, nass: !!nassJetzt, schritte: schritte, summe: rund(summe3h, 1) };
  }

  var WARNTYP = { 1: 'Sturm', 2: 'Regen', 3: 'Schnee', 4: 'Glatteis', 5: 'Gewitter', 6: 'Hitze', 7: 'Kälte' };
  var WARNSTUFE = { 1: 'gelb', 2: 'orange', 3: 'rot' };
  function warnZeit(sek, text) {
    if (sek && !isNaN(sek)) return Number(sek) * 1000;
    var m = /^(\d+)\.(\d+)\.(\d{4}) (\d+):(\d+)/.exec(text || '');
    return m ? new Date(+m[3], m[2] - 1, +m[1], +m[4], +m[5]).getTime() : null;
  }
  function leseWarnungen(roh, jetzt) {
    var w = roh.warn;
    var ort = w && w.properties && w.properties.location && w.properties.location.properties ? w.properties.location.properties.name : null;
    var liste = (w && w.properties && w.properties.warnings) || [];
    var warnungen = liste.map(function (x) {
      var p = x.properties || x;
      return {
        typ: WARNTYP[p.warntypid] || 'Wetter',
        stufe: WARNSTUFE[p.warnstufeid] || 'gelb',
        von: warnZeit(p.start, p.begin),
        bis: warnZeit(p.end, p.end),
        text: p.meteotext || p.text || '',
        auswirkungen: String(p.auswirkungen || '').split(/\r?\n/).map(function (z) { return z.replace(/^\s*\*\s*/, '').trim(); }).filter(Boolean)
      };
    }).filter(function (x) { return x.bis === null || x.bis > jetzt; });
    return { ort: ort, liste: warnungen };
  }

  // ------------------------------------------------------------------
  // Lawinenlagebericht (EAWS-Format, über avalanche.report)
  // ------------------------------------------------------------------
  var LW_URL = 'https://static.avalanche.report/eaws_bulletins/';
  var REGIONEN_URL = 'https://gebrandner-prog.github.io/Sportwetter/daten/lawinenregionen.json';
  var STUFE = { low: 1, moderate: 2, considerable: 3, high: 4, very_high: 5 };
  var STUFE_NAME = ['keine Angabe', 'gering', 'mäßig', 'erheblich', 'groß', 'sehr groß'];
  var PROBLEM = {
    new_snow: 'Neuschnee', wind_slab: 'Triebschnee', persistent_weak_layers: 'Altschnee',
    wet_snow: 'Nassschnee', gliding_snow: 'Gleitschnee', cornices: 'Wechten',
    no_distinct_avalanche_problem: 'kein ausgeprägtes Problem', favourable_situation: 'günstige Situation'
  };
  var WALDGRENZE = 1800; // m – „Waldgrenze“ im Bericht, grob für die Ostalpen
  var LAWINE_SEITE = {
    'AT-02': 'https://lawinenwarndienst.ktn.gv.at/', 'AT-04': 'https://www.land-oberoesterreich.gv.at/lawinenwarndienst.htm',
    'AT-05': 'https://lawine.salzburg.at/', 'AT-06': 'https://www.lawine-steiermark.at/', 'AT-07': 'https://lawinen.report/',
    'AT-08': 'https://warndienste.cnv.at/dibos/lawine/index.html', 'DE-BY': 'https://www.lawinenwarndienst-bayern.de/',
    'IT-32-BZ': 'https://lawinen.report/'
  };

  function imRing(x, y, ring) {
    var drin = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) drin = !drin;
    }
    return drin;
  }
  function findeRegion(regionen, lat, lon) {
    if (!regionen) return null;
    var ids = Object.keys(regionen);
    for (var i = 0; i < ids.length; i++) {
      var r = regionen[ids[i]], b = r.b;
      if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue;
      for (var k = 0; k < r.p.length; k++) if (imRing(lon, lat, r.p[k])) return ids[i];
    }
    return null;
  }
  function grenzeM(w) { return w === 'treeline' ? WALDGRENZE : (w ? Number(w) : null); }
  function giltFuerHoehe(el, h) {
    if (!el) return true;
    var u = grenzeM(el.lowerBound), o = grenzeM(el.upperBound);
    if (u !== null && h < u) return false;
    if (o !== null && h > o) return false;
    return true;
  }
  function hoehenText(el) {
    if (!el) return 'alle Höhen';
    if (el.lowerBound && el.upperBound) return (el.lowerBound === 'treeline' ? 'Waldgrenze' : el.lowerBound + ' m') + ' bis ' + (el.upperBound === 'treeline' ? 'Waldgrenze' : el.upperBound + ' m');
    if (el.lowerBound) return 'ab ' + (el.lowerBound === 'treeline' ? 'Waldgrenze' : el.lowerBound + ' m');
    if (el.upperBound) return 'bis ' + (el.upperBound === 'treeline' ? 'Waldgrenze' : el.upperBound + ' m');
    return 'alle Höhen';
  }
  function datumStr(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  // Lädt den gültigen Bericht für die Region des Standorts (null außerhalb der Saison / Regionen)
  function holeLawine(holeJson, lat, lon, regionen, ziel) {
    var rid = findeRegion(regionen, lat, lon);
    if (!rid) return Promise.resolve(null);
    var gebiet = rid.split('-').slice(0, rid.indexOf('IT-') === 0 ? 3 : 2).join('-');
    var jetzt = new Date(), heute = datumStr(jetzt);
    var morgen = datumStr(new Date(jetzt.getTime() + 86400000));
    var tage = jetzt.getHours() >= 17 ? [morgen, heute] : [heute];
    function versuch(i) {
      if (i >= tage.length) return Promise.resolve(null);
      var url = LW_URL + tage[i] + '/' + tage[i] + '-' + gebiet + '.de.json';
      return holeJson(url).then(function (d) {
        var b = (d && d.bulletins || []).filter(function (x) {
          return (x.regions || []).some(function (r) { return r.regionID === rid; });
        })[0];
        return b ? auswerten(b, tage[i]) : versuch(i + 1);
      }, function () { return versuch(i + 1); });
    }
    function auswerten(b, tag) {
      var regionName = (b.regions.filter(function (r) { return r.regionID === rid; })[0] || {}).name || rid;
      var stufen = (b.dangerRatings || []).map(function (x) {
        return { stufe: STUFE[x.mainValue] || 0, hoehe: hoehenText(x.elevation), el: x.elevation, zeit: x.validTimePeriod };
      });
      var max = stufen.reduce(function (m, x) { return Math.max(m, x.stufe); }, 0);
      var anZiel = stufen.filter(function (x) { return giltFuerHoehe(x.el, ziel); }).reduce(function (m, x) { return Math.max(m, x.stufe); }, 0);
      var tend = (b.tendency || [])[0] || null;
      return {
        regionId: rid, region: regionName, gueltigFuer: tag,
        von: b.validTime ? Date.parse(b.validTime.startTime) : null,
        bis: b.validTime ? Date.parse(b.validTime.endTime) : null,
        veroeffentlicht: b.publicationTime ? Date.parse(b.publicationTime) : null,
        stufeMax: max, stufeZiel: anZiel || max, stufeName: STUFE_NAME[anZiel || max],
        stufen: stufen.map(function (x) { return { stufe: x.stufe, name: STUFE_NAME[x.stufe], hoehe: x.hoehe, zeit: x.zeit }; }),
        probleme: (b.avalancheProblems || []).map(function (p) {
          return { name: PROBLEM[p.problemType] || p.problemType, hoehe: hoehenText(p.elevation), expositionen: p.aspects || [], zeit: p.validTimePeriod };
        }),
        titel: b.highlights || '',
        text: b.avalancheActivity && b.avalancheActivity.comment || '',
        schneedecke: b.snowpackStructure && b.snowpackStructure.comment || '',
        tendenz: tend ? { art: tend.tendencyType, text: tend.highlights || '' } : null,
        quelle: b.source && b.source.provider ? b.source.provider.name : 'Lawinenwarndienst',
        link: LAWINE_SEITE[gebiet] || 'https://lawinen.report/'
      };
    }
    return versuch(0).catch(function () { return null; });
  }

  function holeLawinenRegionen(holeJson, url) {
    return holeJson(url || REGIONEN_URL).then(function (d) { return d && d.regionen ? d.regionen : null; });
  }

  // Bericht in die Skitour-Ampel einrechnen
  function lawineInAmpel(tage, lw) {
    if (!lw || !lw.stufeZiel) return; // ohne Stufenangabe nichts einrechnen
    var t = tage.filter(function (x) { return x.schluessel === lw.gueltigFuer; })[0];
    if (t && t.ampel.skitour && t.ampel.skitour.farbe !== 'grau') {
      var a = t.ampel.skitour, s = lw.stufeZiel;
      var text = 'Lawinengefahr ' + s + ' – ' + lw.stufeName;
      if (a.gruende.length === 1 && a.gruende[0].text === 'passt') a.gruende = [];
      if (s >= 4) { a.farbe = 'rot'; a.gruende.unshift({ farbe: 'rot', text: text }); }
      else if (s === 3) { a.farbe = schlechter(a.farbe, 'gelb'); a.gruende.unshift({ farbe: 'gelb', text: text }); }
      else a.gruende.push({ farbe: 'gruen', text: text });
      a.lawine = s;
      if (a.spanne) a.spanne.schlecht = schlechter(a.spanne.schlecht, a.farbe);
    }
    // Folgetag: nur die Tendenz des Berichts
    var naechster = tage.filter(function (x) { return x.schluessel > lw.gueltigFuer; })[0];
    if (naechster && lw.tendenz && naechster.ampel.skitour && naechster.ampel.skitour.farbe !== 'grau') {
      var tt = { increasing: 'steigt', steady: 'bleibt gleich', decreasing: 'sinkt' }[lw.tendenz.art];
      if (tt) {
        var g = naechster.ampel.skitour;
        if (g.gruende.length === 1 && g.gruende[0].text === 'passt') g.gruende = [];
        // vorsichtig: Tendenz ist nur eine grobe Aussage
        var st = lw.stufeZiel, art = lw.tendenz.art;
        var f = st >= 4 ? (art === 'decreasing' ? 'gelb' : 'rot')
          : st === 3 ? 'gelb'
          : (st === 2 && art === 'increasing') ? 'gelb' : 'gruen';
        g.farbe = schlechter(g.farbe, f);
        if (g.spanne) g.spanne.schlecht = schlechter(g.spanne.schlecht, g.farbe);
        g.gruende.push({ farbe: f, text: 'Lawinengefahr ' + tt + ' (zuletzt Stufe ' + lw.stufeZiel + ')' });
      }
    }
  }

  // ------------------------------------------------------------------
  // „kann kippen“: nur, wenn der ungünstige Fall wirklich schlechter ist als die Ampel
  function markiereKippt(tage) {
    tage.forEach(function (t) {
      Object.keys(t.ampel).forEach(function (s) {
        var a = t.ampel[s];
        // Der entscheidende Grund steht vorne (Widgets zeigen nur den ersten)
        a.gruende = ['rot', 'gelb', 'gruen', 'grau'].reduce(function (l, f) { return l.concat(a.gruende.filter(function (g) { return g.farbe === f; })); }, []);
        a.kippt = !!(a.spanne && FARBEN.indexOf(a.spanne.schlecht) > FARBEN.indexOf(a.farbe));
      });
    });
  }

  // ------------------------------------------------------------------
  // Öffentliche Funktion
  // ------------------------------------------------------------------
  function berechne(holeJson, lat, lon, optionen) {
    optionen = optionen || {};
    if (optionen.zielhoehe) REGELN.zielhoehe = optionen.zielhoehe;
    var jetzt = Date.now();
    var liste = optionen.stationen ? Promise.resolve(optionen.stationen) : holeStationsListe(holeJson).catch(function () { return []; });
    var regionen = optionen.lawinenRegionen ? Promise.resolve(optionen.lawinenRegionen)
      : holeLawinenRegionen(holeJson, optionen.regionenUrl).catch(function () { return null; });
    // Die 1-km-Vorhersage braucht manchmal 10 s und mehr. Mit optionen.vorlaeufig(d) gibt es
    // nach kurzer Zeit schon ein Ergebnis aus den schnellen Quellen.
    var teil = {}, fertig = false, lawineTeil = null, wecker = null;
    if (optionen.vorlaeufig) {
      wecker = setTimeout(function () {
        if (fertig || !teil.ecmwf || teil.ecmwf._fehler) return;
        var d; try { d = auswerten(Object.assign({}, teil), lawineTeil, []); } catch (e) { return; }
        d.vorlaeufig = true; optionen.vorlaeufig(d);
      }, 2000);
    }
    return Promise.all([
      holeAlles(holeJson, lat, lon, liste, teil),
      regionen.then(function (reg) { return holeLawine(holeJson, lat, lon, reg, REGELN.zielhoehe); }).then(function (l) { lawineTeil = l; return l; }),
      liste
    ]).then(function (x) { fertig = true; if (wecker) clearTimeout(wecker); return auswerten(x[0], x[1], x[2]); });

    function auswerten(roh, lawine, stationsListe) {
        var stunden = baueStunden(roh, REGELN.zielhoehe);
        var tage = baueTage(stunden, jetzt);
        if (!tage.length) throw new Error('Keine Vorhersagedaten erhalten. Bitte Internetverbindung prüfen.');
        lawineInAmpel(tage, lawine);
        markiereKippt(tage);
        var sonne = roh.ecmwf && roh.ecmwf.daily || {};
        (sonne.sunrise || []).forEach(function (x, i) {
          tage.forEach(function (t) { if (t.schluessel === tagSchluessel(x * 1000)) { t.aufgang = x * 1000; t.untergang = sonne.sunset[i] * 1000; } });
        });
        var messung = leseMessung(roh);
        var warn = leseWarnungen(roh, jetzt);
        var jetztStd = stunden.filter(function (s) { return Math.abs(s.ms - jetzt) <= 1800000; })[0] || null;
        var ar = gsReihe(roh.arome);
        var fehler = {};
        ['arome', 'ens', 'now', 'warn', 'ecmwf', 'messung'].forEach(function (k) { if (roh[k] && roh[k]._fehler) fehler[k] = roh[k]._fehler; });
        var land = roh.stationen && roh.stationen.tal ? roh.stationen.tal.land : null;
        return {
          stand: jetzt,
          lat: lat, lon: lon,
          ort: warn.ort || (roh.stationen && roh.stationen.tal ? 'nahe ' + roh.stationen.tal.name : 'Standort'),
          hoehe: roh.ecmwf && roh.ecmwf.elevation ? Math.round(roh.ecmwf.elevation) : null,
          zielhoehe: REGELN.zielhoehe,
          aromeLauf: ar ? ar.lauf : null,
          jetzt: jetztStd,
          messung: messung,
          nowcast: leseNowcast(roh, jetzt),
          warnungen: warn.liste,
          tage: tage,
          stationsListe: stationsListe,
          lawine: lawine,
          lawinenUrl: lawine ? lawine.link : (land === 'Salzburg' ? LAWINE_SBG : LAWINE_URL),
          fehler: fehler
        };
    }
  }

  var Kern = { berechne: berechne, REGELN: REGELN, holeStationsListe: holeStationsListe, holeLawinenRegionen: holeLawinenRegionen, _intern: { aufHoehe: aufHoehe, nullHoehe: nullHoehe, bewerte: bewerte, baueStunden: baueStunden, baueTage: baueTage } };
  if (typeof module !== 'undefined' && module.exports) module.exports = Kern;
  global.SportwetterKern = Kern;
})(typeof globalThis !== 'undefined' ? globalThis : this);
