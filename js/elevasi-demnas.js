/* Bale Ruang NTB — elevasi (mdpl) titik dari DEMNAS Badan Informasi Geospasial.
 * Sumber: ArcGIS ImageServer publik BIG, https://geoservices.big.go.id/raster/rest/services/DEMNAS/DEM_Indonesia/ImageServer
 * Nilai diambil lewat /getSamples saat titik dianalisis, lalu ditampilkan di bawah koordinat pada panel hasil
 * dan di laporan PDF titik. Tidak ada data yang diunduh/di-host sendiri.
 * Catatan: pada resolusi asli (±8 m) layanan BIG saat ini mengembalikan nilai kosong (1.13e+38), sehingga
 * nilai diminta dari tingkat overview pertama (±16 m). Bila tetap kosong, dicoba tingkat yang lebih kasar. */
(function () {
  'use strict';
  var SERVICE = 'https://geoservices.big.go.id/raster/rest/services/DEMNAS/DEM_Indonesia/ImageServer';
  // Ukuran piksel yang diminta (derajat). 0.0002 → overview ±16 m; 0.002 → cadangan ±220 m.
  var PIXEL_STEPS = [0.0002, 0.002];
  var TIMEOUT = 12000;
  var EXTENT = { xmin: 94.75, ymin: -11.25, xmax: 141, ymax: 6.25 };
  var cache = Object.create(null), pending = Object.create(null), jsonpSeq = 0, useJsonp = false;
  var ui = {}, current = null;

  function key(lat, lng) { return lat.toFixed(6) + ',' + lng.toFixed(6); }
  function inExtent(lat, lng) { return lng >= EXTENT.xmin && lng <= EXTENT.xmax && lat >= EXTENT.ymin && lat <= EXTENT.ymax; }
  function sampleUrl(lat, lng, pixel) {
    return SERVICE + '/getSamples?geometry=' + encodeURIComponent(JSON.stringify({ x: lng, y: lat, spatialReference: { wkid: 4326 } }))
      + '&geometryType=esriGeometryPoint&pixelSize=' + encodeURIComponent(JSON.stringify({ x: pixel, y: pixel, spatialReference: { wkid: 4326 } }))
      + '&interpolation=RSP_BilinearInterpolation&returnFirstValueOnly=true&outFields=&f=json';
  }

  // Ambil JSON: fetch biasa (CORS) dulu; bila diblokir browser, pakai JSONP (parameter callback ArcGIS).
  function viaFetch(url) {
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, TIMEOUT);
    return fetch(url, { mode: 'cors', credentials: 'omit', signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .finally(function () { clearTimeout(timer); });
  }
  function viaJsonp(url) {
    return new Promise(function (resolve, reject) {
      var name = '__baleRuangDemnas' + (++jsonpSeq), script = document.createElement('script'), timer;
      function done(err, data) {
        clearTimeout(timer); script.remove();
        window[name] = function () {}; // abaikan balasan terlambat
        setTimeout(function () { try { delete window[name]; } catch (e) { window[name] = undefined; } }, 30000);
        if (err) reject(err); else resolve(data);
      }
      window[name] = function (data) { done(null, data); };
      script.onerror = function () { done(new Error('Server DEMNAS BIG tidak dapat dihubungi')); };
      timer = setTimeout(function () { done(new Error('Waktu tunggu server DEMNAS BIG habis')); }, TIMEOUT);
      script.src = url + '&callback=' + name;
      document.head.appendChild(script);
    });
  }
  function getJson(url) {
    if (useJsonp) return viaJsonp(url);
    return viaFetch(url).catch(function (err) {
      if (err && err.name === 'TypeError') useJsonp = true; // umumnya penolakan CORS
      return viaJsonp(url);
    });
  }

  // Hasil: {value: number|null (null = di luar daratan/tanpa data), resolution: meter}
  function parseSample(data) {
    if (!data || data.error) throw new Error((data && data.error && data.error.message) || 'Respons DEMNAS tidak valid');
    var s = data.samples && data.samples[0];
    if (!s || s.value == null || /nodata/i.test(String(s.value))) return { value: null };
    var v = Number(s.value);
    if (!isFinite(v) || Math.abs(v) > 1e6) return { broken: true }; // nilai kosong 1.13e+38 dari layanan
    return { value: v, resolution: s.resolution ? Number(s.resolution) * 111320 : null };
  }
  function lookup(lat, lng) {
    var k = key(lat, lng);
    if (cache[k]) return Promise.resolve(cache[k]);
    if (pending[k]) return pending[k];
    if (!inExtent(lat, lng)) return Promise.resolve({ value: null, outside: true });
    var step = 0;
    function attempt() {
      return getJson(sampleUrl(lat, lng, PIXEL_STEPS[step])).then(parseSample).then(function (r) {
        if (r.broken && ++step < PIXEL_STEPS.length) return attempt();
        if (r.broken) return { value: null };
        return r;
      });
    }
    pending[k] = attempt().then(function (r) { cache[k] = r; delete pending[k]; return r; },
      function (err) { delete pending[k]; throw err; });
    return pending[k];
  }

  function fmt(v) {
    return v.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
  function resText(r) { return r.resolution ? ' • resolusi ±' + Math.round(r.resolution) + ' m' : ''; }
  function render(lat, lng) {
    var k = key(lat, lng);
    current = k;
    ui.box.hidden = false;
    ui.box.className = 'coord-elev loading';
    ui.box.innerHTML = '<i class="fas fa-ruler-vertical" aria-hidden="true"></i><span>Elevasi: memuat DEMNAS BIG…</span>';
    lookup(lat, lng).then(function (r) {
      if (current !== k) return;
      if (r.value == null) {
        ui.box.className = 'coord-elev muted';
        ui.box.innerHTML = '<i class="fas fa-ruler-vertical" aria-hidden="true"></i><span>Elevasi: ' + (r.outside ? 'di luar cakupan DEMNAS' : 'tidak ada data DEMNAS (kemungkinan perairan)') + '</span>';
        return;
      }
      ui.box.className = 'coord-elev';
      ui.box.innerHTML = '<i class="fas fa-ruler-vertical" aria-hidden="true"></i><span>Elevasi <b>±' + fmt(r.value) + ' mdpl</b>'
        + '<small>DEMNAS BIG' + resText(r) + '</small></span>';
    }).catch(function () {
      if (current !== k) return;
      ui.box.className = 'coord-elev error';
      ui.box.innerHTML = '<i class="fas fa-ruler-vertical" aria-hidden="true"></i><span>Elevasi: server DEMNAS BIG tidak merespons. '
        + '<button type="button" class="coord-elev-retry">Coba lagi</button></span>';
      ui.box.querySelector('button').addEventListener('click', function () { render(lat, lng); });
    });
  }
  function hide() { current = null; if (ui.box) ui.box.hidden = true; }

  function onCoordinateText() {
    var m = /^Lintang\s+(-?\d+(?:\.\d+)?)\s+•\s+Bujur\s+(-?\d+(?:\.\d+)?)$/.exec((ui.text.textContent || '').trim());
    if (!m) { hide(); return; }
    var lat = Number(m[1]), lng = Number(m[2]);
    if (current === key(lat, lng) && !ui.box.hidden && !/error/.test(ui.box.className)) return;
    render(lat, lng);
  }
  function mount() {
    ui.text = document.getElementById('coordinateText');
    if (!ui.text) return;
    ui.box = document.createElement('p');
    ui.box.id = 'coordinateElevation'; ui.box.className = 'coord-elev'; ui.box.hidden = true;
    ui.box.setAttribute('aria-live', 'polite');
    ui.text.insertAdjacentElement('afterend', ui.box);
    new MutationObserver(onCoordinateText).observe(ui.text, { childList: true, characterData: true, subtree: true });
    onCoordinateText();
  }

  // Untuk laporan PDF titik: teks elevasi bila nilainya sudah termuat.
  window.BaleRuangElevasi = {
    lookup: lookup,
    reportText: function (lat, lng) {
      var r = cache[key(Number(lat), Number(lng))];
      return r && r.value != null ? 'Elevasi ±' + fmt(r.value) + ' mdpl (DEMNAS BIG' + resText(r) + ')' : '';
    }
  };

  var css = document.createElement('style');
  css.textContent = '.coord-elev{display:flex;align-items:flex-start;gap:6px;margin:5px 0 0;color:#173752;font-size:11.5px;line-height:1.35}'
    + '.coord-elev[hidden]{display:none}'
    + '.coord-elev i{margin-top:2px;color:#7a5a2f;font-size:11px;width:10px;text-align:center}'
    + '.coord-elev b{font-weight:800}'
    + '.coord-elev small{display:block;color:#5b6f84;font-size:9.5px}'
    + '.coord-elev.loading,.coord-elev.muted{color:#5b6f84}'
    + '.coord-elev.error{color:#a33a2a}'
    + '.coord-elev-retry{margin-left:4px;padding:0;border:0;background:none;color:#0870bd;font:inherit;font-weight:700;text-decoration:underline;cursor:pointer}';
  document.head.appendChild(css);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
