/* Bale Ruang NTB — layer bahaya, kerentanan & risiko bencana inaRISK (BNPB).
 * Sumber: ArcGIS ImageServer publik BNPB, https://gis.bnpb.go.id/server/rest/services/inarisk/
 * Gambar diminta per ubin lewat /exportImage (f=image) sehingga tampil sebagai <img> biasa: tidak butuh izin CORS.
 * Modul mandiri: menambah satu baris di panel layer (setelah "Data provinsi"), satu pane peta, legenda & opacity. */
(function () {
  'use strict';
  var map = window.map, L = window.L;
  if (!map || !L) return;

  var BASE = 'https://gis.bnpb.go.id/server/rest/services/inarisk/';
  // Ubin hanya diminta di sekitar NTB agar hemat kuota & tidak membebani server BNPB.
  var NTB_BOUNDS = L.latLngBounds([-9.25, 115.55], [-8.0, 119.65]);
  var KINDS = [
    { id: 'bahaya', name: 'Bahaya' },
    { id: 'kerentanan', name: 'Kerentanan' },
    { id: 'risiko', name: 'Risiko' }
  ];
  var HAZARDS = [
    { id: 'banjir', name: 'Banjir' },
    { id: 'banjir_bandang', name: 'Banjir bandang' },
    { id: 'tanah_longsor', name: 'Tanah longsor' },
    { id: 'gempabumi', name: 'Gempa bumi' },
    { id: 'tsunami', name: 'Tsunami' },
    { id: 'letusan_gunungapi', name: 'Letusan gunung api' },
    { id: 'cuaca_ekstrim', name: 'Cuaca ekstrem' },
    { id: 'gelombang_ekstrim_dan_abrasi', name: 'Gelombang ekstrem & abrasi' },
    { id: 'kekeringan', name: 'Kekeringan' },
    { id: 'kebakaran_hutan_dan_lahan', name: 'Kebakaran hutan & lahan' },
    { id: 'likuefaksi', name: 'Likuefaksi' },
    { id: 'multi', name: 'Multi bahaya (gabungan)' }
  ];
  var KEY = 'baleRuangInarisk';
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) {}
  var state = {
    kind: KINDS.some(function (k) { return k.id === saved.kind; }) ? saved.kind : 'bahaya',
    hazard: HAZARDS.some(function (h) { return h.id === saved.hazard; }) ? saved.hazard : 'banjir',
    opacity: saved.opacity >= 0.1 && saved.opacity <= 1 ? Number(saved.opacity) : 0.65,
    layer: null, loading: 0, errors: 0, loaded: 0
  };
  function persist() { try { localStorage.setItem(KEY, JSON.stringify({ kind: state.kind, hazard: state.hazard, opacity: state.opacity })); } catch (e) {} }
  function serviceUrl() { return BASE + 'layer_' + state.kind + '_' + state.hazard + '/ImageServer'; }
  function label() {
    var k = KINDS.filter(function (x) { return x.id === state.kind; })[0], h = HAZARDS.filter(function (x) { return x.id === state.hazard; })[0];
    return k.name + ' ' + h.name.charAt(0).toLowerCase() + h.name.slice(1);
  }

  map.createPane('inariskPane');
  map.getPane('inariskPane').style.zIndex = 380; // di atas peta dasar & garis grid, di bawah poligon tata ruang
  map.getPane('inariskPane').style.pointerEvents = 'none';

  var InariskLayer = L.TileLayer.extend({
    getTileUrl: function (coords) {
      var size = this.getTileSize(),
        nw = L.CRS.EPSG3857.project(map.unproject(coords.scaleBy(size), coords.z)),
        se = L.CRS.EPSG3857.project(map.unproject(coords.add([1, 1]).scaleBy(size), coords.z));
      return this.options.service + '/exportImage?bbox=' + [nw.x, se.y, se.x, nw.y].join(',')
        + '&bboxSR=3857&imageSR=3857&size=' + size.x + ',' + size.y + '&format=png32&transparent=true&f=image';
    }
  });

  var ui = {};
  function setMeta(text, cls) {
    ui.meta.textContent = text;
    ui.row.classList.remove('loading', 'error');
    if (cls) ui.row.classList.add(cls);
  }
  function build() {
    if (state.layer) { map.removeLayer(state.layer); state.layer = null; }
    state.errors = 0; state.loaded = 0;
    var layer = new InariskLayer('', {
      service: serviceUrl(), pane: 'inariskPane', opacity: state.opacity, bounds: NTB_BOUNDS,
      minZoom: 8, maxZoom: 20, maxNativeZoom: 16, tileSize: 256, crossOrigin: false, className: 'inarisk-tiles',
      attribution: 'inaRISK &copy; BNPB'
    });
    layer.on('loading', function () { if (state.layer === layer) setMeta('Memuat ' + label() + '…', 'loading'); });
    layer.on('tileload', function () { state.loaded++; });
    layer.on('tileerror', function () { state.errors++; });
    layer.on('load', function () {
      if (state.layer !== layer) return;
      if (state.errors && !state.loaded) setMeta('Server inaRISK BNPB tidak merespons. Coba lagi nanti.', 'error');
      else setMeta(label() + ' • sumber BNPB');
    });
    state.layer = layer;
    layer.addTo(map);
  }
  function legendHtml() {
    var title = state.kind === 'bahaya' ? 'Indeks bahaya' : state.kind === 'kerentanan' ? 'Indeks kerentanan' : 'Indeks risiko';
    return '<div class="inarisk-legend-title">' + title + ' (0–1)</div>'
      + '<div class="inarisk-ramp"></div><div class="inarisk-ramp-labels"><span>Rendah</span><span>Sedang</span><span>Tinggi</span></div>'
      + '<p class="inarisk-note">Kajian risiko bencana BNPB (inaRISK), skala nasional. Gunakan sebagai informasi awal, bukan pengganti kajian detail atau dokumen KRB resmi.</p>'
      + '<a class="inarisk-link" href="https://inarisk.bnpb.go.id/" target="_blank" rel="noopener">Buka inaRISK <i class="fas fa-external-link-alt" aria-hidden="true"></i></a>';
  }

  function mount() {
    var theme = document.getElementById('themeList');
    if (!theme) return;
    var title = document.createElement('div');
    title.className = 'section-title'; title.style.marginTop = '14px'; title.textContent = 'Kebencanaan';
    var wrap = document.createElement('div'); wrap.id = 'inariskList';
    wrap.innerHTML = '<div class="layer inarisk-row"><div><div class="layer-title">Peta Risiko Bencana inaRISK'
      + '<span class="layer-legal">BNPB • bahaya, kerentanan, risiko</span></div>'
      + '<div class="layer-meta">Belum dimuat</div>'
      + '<div class="inarisk-controls">'
      + '<label>Jenis<select class="inarisk-kind">' + KINDS.map(function (k) { return '<option value="' + k.id + '">' + k.name + '</option>'; }).join('') + '</select></label>'
      + '<label>Bencana<select class="inarisk-hazard">' + HAZARDS.map(function (h) { return '<option value="' + h.id + '">' + h.name + '</option>'; }).join('') + '</select></label>'
      + '<label class="inarisk-opacity">Transparansi<input type="range" min="10" max="100" step="5"><output></output></label>'
      + '</div>'
      + '<button class="legend-toggle ready" type="button"><i class="fas fa-list-ul"></i> Lihat legenda</button><div class="legend-box"></div>'
      + '</div><label class="switch"><input type="checkbox" aria-label="Tampilkan peta risiko bencana inaRISK"><span class="track"></span></label></div>';
    theme.insertAdjacentElement('afterend', wrap);
    wrap.insertAdjacentElement('beforebegin', title);

    ui.row = wrap.querySelector('.layer'); ui.meta = wrap.querySelector('.layer-meta');
    ui.input = wrap.querySelector('.switch input'); ui.kind = wrap.querySelector('.inarisk-kind');
    ui.hazard = wrap.querySelector('.inarisk-hazard'); ui.range = wrap.querySelector('.inarisk-opacity input');
    ui.out = wrap.querySelector('.inarisk-opacity output'); ui.legendBtn = wrap.querySelector('.legend-toggle');
    ui.legend = wrap.querySelector('.legend-box');
    ui.kind.value = state.kind; ui.hazard.value = state.hazard;
    ui.range.value = Math.round(state.opacity * 100); ui.out.textContent = ui.range.value + '%';
    ui.legend.innerHTML = legendHtml();

    ui.input.addEventListener('change', function () {
      if (this.checked) {
        build();
        if (!NTB_BOUNDS.intersects(map.getBounds())) map.fitBounds(NTB_BOUNDS);
      } else {
        if (state.layer) { map.removeLayer(state.layer); state.layer = null; }
        setMeta('Belum dimuat');
      }
    });
    function changeSource() {
      state.kind = ui.kind.value; state.hazard = ui.hazard.value; persist();
      ui.legend.innerHTML = legendHtml();
      if (ui.input.checked) build(); else setMeta('Dipilih: ' + label());
    }
    ui.kind.addEventListener('change', changeSource);
    ui.hazard.addEventListener('change', changeSource);
    ui.range.addEventListener('input', function () {
      state.opacity = Number(this.value) / 100; ui.out.textContent = this.value + '%';
      if (state.layer) state.layer.setOpacity(state.opacity);
    });
    ui.range.addEventListener('change', persist);
    ui.legendBtn.addEventListener('click', function () {
      var open = ui.legend.classList.toggle('open');
      this.innerHTML = '<i class="fas fa-list-ul"></i> ' + (open ? 'Tutup legenda' : 'Lihat legenda');
    });
  }

  var css = document.createElement('style');
  css.textContent = '.inarisk-controls{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:7px}'
    + '.inarisk-controls label{display:flex;flex-direction:column;gap:3px;color:#40576e;font-size:9.5px;font-weight:700}'
    + '.inarisk-controls select{width:100%;min-height:30px;padding:4px 6px;border:1px solid #cfdeeb;border-radius:8px;background:#fff;color:#173752;font-size:10.5px}'
    + '.inarisk-controls .inarisk-opacity{grid-column:1/-1;flex-direction:row;align-items:center;gap:8px}'
    + '.inarisk-opacity input{flex:1;min-width:0;accent-color:#0b6fc0}.inarisk-opacity output{min-width:32px;text-align:right;font-weight:700;color:#173752}'
    + '.inarisk-legend-title{margin-bottom:6px;color:#173752;font-size:10px;font-weight:800}'
    + '.inarisk-ramp{height:12px;border:1px solid rgba(20,38,61,.3);border-radius:3px;background:linear-gradient(90deg,#38a800,#a3d600,#ffff00,#ffaa00,#ff0000)}'
    + '.inarisk-ramp-labels{display:flex;justify-content:space-between;margin-top:3px;color:#435971;font-size:9.5px}'
    + '.inarisk-note{margin:8px 0 6px;color:#5b6f84;font-size:9px;line-height:1.35}'
    + '.inarisk-link{color:#0870bd;font-size:9.5px;font-weight:700;text-decoration:none}';
  document.head.appendChild(css);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
