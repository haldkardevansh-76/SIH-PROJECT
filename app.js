/**
 * Samudra Drishti demo visualizer (canvas charts + Leaflet map).
 * Surface data is fetched live from the Open-Meteo Marine API
 * (https://marine-api.open-meteo.com/v1/marine, no API key; attribution: DWD / Open-Meteo).
 * The depth profile is a physics-shaped DEMO curve anchored to fetched SST.
 * It is NOT deep-learning (ResU-Net) inference and has no Argo validation yet.
 */

const state = {
  lat: 15.0,
  lon: 88.0,
  date: new Date().toISOString().slice(0, 10),
  currentProfileData: null,
  activeView: '1d',
  sstLayerVisible: true,
  sstGridData: [],
  view3DAngle: { rotX: 30, rotY: -45 }
};

const MARINE_API = "https://marine-api.open-meteo.com/v1/marine";
const PS_DOMAIN = { latMin: 5, latMax: 30, lonMin: 45, lonMax: 105 };
let map, marker, sstLayerGroup;

document.addEventListener('DOMContentLoaded', () => {
  if (window.lucide) lucide.createIcons();
  initAmbientOceanCanvas();
  initLeafletMap();
  initDateInput();
  bindEvents();
  fetchSSTGrid();
  executeInference();
});

// ----------------------------------------------------
// 0. Ambient Living Oceanic Particles Background
// ----------------------------------------------------
function initAmbientOceanCanvas() {
  const canvas = document.getElementById('ambientOceanCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let width, height;
  let particles = [];
  const particleCount = 45;

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width;
    canvas.height = height;
  }
  resize();
  window.addEventListener('resize', resize);

  for (let i = 0; i < particleCount; i++) {
    particles.push({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.35,
      vy: -0.2 - Math.random() * 0.45,
      radius: Math.random() * 2.2 + 0.8,
      alpha: Math.random() * 0.5 + 0.2,
      color: Math.random() > 0.4 ? '#00f0ff' : '#00ffc2'
    });
  }

  function renderParticles() {
    ctx.clearRect(0, 0, width, height);

    // Draw connection lines for nearby particles
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const dx = particles[i].x - particles[j].x;
        const dy = particles[i].y - particles[j].y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 120) {
          ctx.beginPath();
          ctx.moveTo(particles[i].x, particles[i].y);
          ctx.lineTo(particles[j].x, particles[j].y);
          ctx.strokeStyle = `rgba(0, 240, 255, ${(1 - dist / 120) * 0.12})`;
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }
      }
    }

    // Draw individual glowing bioluminescent particles
    particles.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;

      if (p.x < 0) p.x = width;
      if (p.x > width) p.x = 0;
      if (p.y < 0) p.y = height;

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = p.alpha;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 8;
      ctx.fill();
      ctx.shadowBlur = 0;
    });
    ctx.globalAlpha = 1.0;

    requestAnimationFrame(renderParticles);
  }
  renderParticles();
}

// ----------------------------------------------------
// 0.1 High-Performance Geospatial Land-Mask Engine
// ----------------------------------------------------
function isPointOnLand(lat, lon) {
  if (typeof LAND_POLYGONS === 'undefined' || !Array.isArray(LAND_POLYGONS)) {
    return false;
  }
  let x = lon;
  const y = lat;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;

  for (let i = 0; i < LAND_POLYGONS.length; i++) {
    const entry = LAND_POLYGONS[i];
    const bbox = entry[0]; // [min_x, max_x, min_y, max_y]
    if (x < bbox[0] || x > bbox[1] || y < bbox[2] || y > bbox[3]) {
      continue;
    }
    const ring = entry[1];
    let inside = false;
    const n = ring.length;
    for (let j = 0; j < n; j++) {
      const p1 = ring[j];
      const p2 = ring[(j + 1) % n];
      if ((p1[1] > y) !== (p2[1] > y)) {
        if (x < ((p2[0] - p1[0]) * (y - p1[1])) / (p2[1] - p1[1]) + p1[0]) {
          inside = !inside;
        }
      }
    }
    if (inside) return true;
  }
  return false;
}

let landWarningTimeout = null;
function showLandWarning(lat, lon) {
  const banner = document.getElementById('mapLandWarning');
  const msg = document.getElementById('landWarningMsg');
  const title = document.getElementById('landWarningTitle');
  if (!banner) return;

  const latStr = lat >= 0 ? `${lat.toFixed(2)}°N` : `${Math.abs(lat).toFixed(2)}°S`;
  const lonStr = lon >= 0 ? `${lon.toFixed(2)}°E` : `${Math.abs(lon).toFixed(2)}°W`;

  if (title) title.innerText = `Land Point Selected (${latStr}, ${lonStr})`;
  if (msg) msg.innerText = `Please select a point in the ocean. No marine surface data exists on land.`;

  banner.style.display = 'block';
  if (window.lucide) lucide.createIcons();

  if (landWarningTimeout) clearTimeout(landWarningTimeout);
  landWarningTimeout = setTimeout(() => {
    hideLandWarning();
  }, 6000);
}

function hideLandWarning() {
  const banner = document.getElementById('mapLandWarning');
  if (banner) banner.style.display = 'none';
}

// ----------------------------------------------------
// 1. Map & Geospatial Layer
// ----------------------------------------------------
function initLeafletMap() {
  if (typeof L === 'undefined') {
    document.getElementById('oceanMap').innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#94a3b8;">Leaflet Map Library Initializing...</div>`;
    return;
  }

  map = L.map('oceanMap', {
    center: [state.lat, state.lon],
    zoom: 4,
    minZoom: 2,
    maxZoom: 12,
    zoomControl: true
  });

  // Free high-definition English basemap: renders all countries, cities, and regions purely in English
  // 100% public, zero API keys, and zero watermarks
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    attribution: 'Tiles &copy; Esri &bull; OpenStreetMap contributors &bull; Marine data: DWD / Open-Meteo'
  }).addTo(map);

  sstLayerGroup = L.layerGroup().addTo(map);

  const customIcon = L.divIcon({
    className: 'custom-ocean-marker',
    html: `<div style="
      width: 22px; 
      height: 22px; 
      border-radius: 50%; 
      background: #00d2ff; 
      border: 3px solid #ffffff; 
      box-shadow: 0 0 15px #00d2ff;
      transform: translate(-50%, -50%);
    "></div>`,
    iconSize: [22, 22]
  });

  marker = L.marker([state.lat, state.lon], {
    draggable: true,
    icon: customIcon
  }).addTo(map);

  marker.on('dragend', (e) => {
    const pos = e.target.getLatLng();
    handleMapSelection(pos.lat, pos.lng);
  });

  map.on('click', (e) => {
    handleMapSelection(e.latlng.lat, e.latlng.lng);
  });

  // Bind warning dismiss button if present
  const dismissBtn = document.getElementById('dismissLandWarningBtn');
  if (dismissBtn) {
    dismissBtn.addEventListener('click', hideLandWarning);
  }
}

function handleMapSelection(lat, lon) {
  const normLat = parseFloat(Number(lat).toFixed(2));
  let normLon = parseFloat(Number(lon).toFixed(2));
  while (normLon > 180) normLon -= 360;
  while (normLon < -180) normLon += 360;
  normLon = parseFloat(normLon.toFixed(2));

  if (isPointOnLand(normLat, normLon)) {
    showLandWarning(normLat, normLon);
    // Reset marker to previous valid ocean coordinates
    if (marker) marker.setLatLng([state.lat, state.lon]);
    return;
  }

  // Point is on ocean/water - proceed with query
  hideLandWarning();
  updateCoordinates(normLat, normLon);
  if (marker) marker.setLatLng([state.lat, state.lon]);
}

function updateCoordinates(lat, lon) {
  state.lat = parseFloat(lat.toFixed(2));
  state.lon = parseFloat(lon.toFixed(2));
  
  document.getElementById('latInput').value = state.lat;
  document.getElementById('lonInput').value = state.lon;
  
  const latStr = state.lat >= 0 ? `${state.lat.toFixed(2)}°N` : `${Math.abs(state.lat).toFixed(2)}°S`;
  const lonStr = state.lon >= 0 ? `${state.lon.toFixed(2)}°E` : `${Math.abs(state.lon).toFixed(2)}°W`;
  document.getElementById('selectedCoordBadge').innerText = `${latStr}, ${lonStr}`;
}

function initDateInput() {
  const el = document.getElementById('dateInput');
  if (!el) return;
  const today = new Date();
  const min = new Date(today); min.setDate(min.getDate() - 92);
  const max = new Date(today); max.setDate(max.getDate() + 7);
  el.min = min.toISOString().slice(0, 10);
  el.max = max.toISOString().slice(0, 10);
  el.value = state.date;
}
function showBanner(titleText, msgText) {
  const banner = document.getElementById('mapLandWarning');
  const title = document.getElementById('landWarningTitle');
  const msg = document.getElementById('landWarningMsg');
  if (!banner) return;
  if (title) title.innerText = titleText;
  if (msg) msg.innerText = msgText;
  banner.style.display = 'block';
  if (window.lucide) lucide.createIcons();
  if (landWarningTimeout) clearTimeout(landWarningTimeout);
  landWarningTimeout = setTimeout(hideLandWarning, 7000);
}
function validateCoords(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return "Latitude/longitude must be numbers.";
  if (lat < -90 || lat > 90) return "Latitude must be between -90 and 90.";
  if (lon < -180 || lon > 180) return "Longitude must be between -180 and 180.";
  return null;
}
function inPSDomain(lat, lon) {
  return lat >= PS_DOMAIN.latMin && lat <= PS_DOMAIN.latMax && lon >= PS_DOMAIN.lonMin && lon <= PS_DOMAIN.lonMax;
}
function pickHourIndex(times, dateStr) {
  const todayStr = new Date().toISOString().slice(0, 10);
  if (dateStr === todayStr) {
    const h = new Date().getUTCHours();
    const idx = times.findIndex(t => t === `${dateStr}T${String(h).padStart(2, '0')}:00`);
    if (idx >= 0) return idx;
  }
  const noon = times.findIndex(t => t === `${dateStr}T12:00`);
  return noon >= 0 ? noon : 0;
}
async function fetchSurfaceData(lat, lon, dateStr) {
  const vars = "sea_surface_temperature,sea_level_height_msl,ocean_current_velocity,ocean_current_direction,wave_height,wave_period";
  const url = `${MARINE_API}?latitude=${lat}&longitude=${lon}&hourly=${vars}&start_date=${dateStr}&end_date=${dateStr}&timezone=UTC`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo Marine API returned HTTP ${res.status}`);
  const data = await res.json();
  if (!data.hourly || !Array.isArray(data.hourly.time)) throw new Error("Open-Meteo returned no hourly data for this date.");
  const i = pickHourIndex(data.hourly.time, dateStr);
  const get = (k) => {
    const v = data.hourly[k] ? data.hourly[k][i] : null;
    return (v === null || v === undefined || Number.isNaN(v)) ? null : v;
  };
  const sst = get('sea_surface_temperature');
  if (sst === null) throw new Error("No sea-surface temperature at this point/date (likely land or outside model grid). Pick an ocean point.");
  return {
    sst, ssh: get('sea_level_height_msl'), currentKmh: get('ocean_current_velocity'),
    currentDir: get('ocean_current_direction'), waveHeight: get('wave_height'), wavePeriod: get('wave_period'),
    time: data.hourly.time[i], gridLat: data.latitude, gridLon: data.longitude
  };
}
async function fetchSSTGrid() {
  // Real Open-Meteo SST at North Indian Ocean grid points (multi-coordinate request).
  const pts = [];
  for (let lat = 6; lat <= 28; lat += 4) for (let lon = 50; lon <= 100; lon += 6) {
    if (!isPointOnLand(lat, lon)) pts.push([lat, lon]);
  }
  try {
    const lats = pts.map(p => p[0]).join(',');
    const lons = pts.map(p => p[1]).join(',');
    const url = `${MARINE_API}?latitude=${lats}&longitude=${lons}&hourly=sea_surface_temperature&start_date=${state.date}&end_date=${state.date}&timezone=UTC`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data) ? data : [data];
    const points = [];
    list.forEach((loc, idx) => {
      if (!loc.hourly) return;
      const i = pickHourIndex(loc.hourly.time, state.date);
      const t = loc.hourly.sea_surface_temperature[i];
      if (t !== null && t !== undefined && !Number.isNaN(t)) points.push([pts[idx][0], pts[idx][1], Math.round(t * 10) / 10]);
    });
    state.sstGridData = points;
    renderSSTHeatmap(points);
  } catch (e) {
    console.warn("SST grid fetch failed, layer left empty (no fake data):", e);
    if (sstLayerGroup) sstLayerGroup.clearLayers();
  }
}
function renderSSTHeatmap(points) {
  if (!sstLayerGroup) return;
  sstLayerGroup.clearLayers();
  points.forEach(([lat, lon, temp]) => {
    const color = getSSTColor(temp);
    const circle = L.circleMarker([lat, lon], { radius: 7, fillColor: color, color: color, weight: 0, fillOpacity: 0.55 });
    circle.bindTooltip(`Open-Meteo SST ${state.date}: ${temp}°C (${lat}°N, ${lon}°E)`, { sticky: true });
    sstLayerGroup.addLayer(circle);
  });
}
function getSSTColor(t) {
  if (t > 30) return '#b10dc9';
  if (t > 28) return '#ff4136';
  if (t > 24) return '#ff851b';
  if (t > 20) return '#ffdc00';
  if (t > 14) return '#2ecc40';
  if (t > 8) return '#0074d9';
  return '#001f3f';
}

// ----------------------------------------------------
// 2. Inference Execution Engine
// ----------------------------------------------------
async function executeInference() {
  const coordErr = validateCoords(state.lat, state.lon);
  if (coordErr) { showBanner("Invalid coordinates", coordErr); return; }
  if (isPointOnLand(state.lat, state.lon)) { showLandWarning(state.lat, state.lon); return; }
  if (!inPSDomain(state.lat, state.lon)) {
    showBanner("Outside SIH26066 domain", "PS domain is North Indian Ocean (5-30N, 45-105E). Showing demo anyway; results are outside the problem-statement region.");
  } else hideLandWarning();

  const btn = document.getElementById('runInferenceBtn');
  const status = document.getElementById('backendStatus');
  btn.disabled = true;
  btn.innerHTML = `<i data-lucide="loader-2" class="cta-icon spin"></i><span>Fetching real surface data...</span>`;
  if (status) status.innerText = "Fetching Open-Meteo data…";
  if (window.lucide) lucide.createIcons();
  const startTime = performance.now();
  try {
    const surface = await fetchSurfaceData(state.lat, state.lon, state.date);
    const resultData = computePhysicsDemoProfile(state.lat, state.lon, surface);
    const elapsed = (performance.now() - startTime).toFixed(0);
    document.getElementById('inferenceLatency').innerText = `${elapsed} ms (fetch+compute)`;
    if (status) status.innerText = `Open-Meteo data ${surface.time.replace('T', ' ')} UTC`;
    state.currentProfileData = resultData;
    updateUI(resultData);
  } catch (err) {
    console.error(err);
    if (status) status.innerText = "Surface data unavailable";
    showBanner("Could not fetch surface data", `${err.message} No profile was fabricated. Try another ocean point or date.`);
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i data-lucide="zap" class="cta-icon"></i><span>Fetch Data &amp; Build Demo Profile</span>`;
    if (window.lucide) lucide.createIcons();
  }
}

function computePhysicsDemoProfile(lat, lon, surface) {
  // Transparent physics-shaped DEMO curve anchored to fetched SST.
  // Mixed-layer depth here is an estimate from latitude only, labelled as such.
  const absLat = Math.abs(lat);
  const sst = surface.sst;
  const ssh = surface.ssh ?? 0;
  const wave = surface.waveHeight ?? 0.8;
  const wavePeriod = surface.wavePeriod ?? 7;
  const current = surface.currentKmh ?? 0.5;
  // Demo formula uses every fetched input so different locations/dates
  // visibly produce different profiles: waves+current deepen mixing,
  // sea-level height shifts thermocline, longitude sets basin character.
  const mldEstimate = Math.round(Math.max(12, Math.min(85,
    18 + absLat * 0.55 + wave * 9 + current * 4)) * 10) / 10;
  const depths = [0.5,5,10,15,20,25,30,35,40,50,60,70,80,90,100,125,150,175,200,225,250,300,350,400,450,500,600,700,800,900,1000,1100,1200,1300,1400,1500,1600,1750,1900,2000];
  const basin = lon < 78 ? 0.35 : (lon > 92 ? -0.25 : 0); // Arabian Sea warmer deep water than Andaman side (demo)
  const abyssal = 1.5 + 2.0 * Math.exp(-absLat / 30.0) + basin;
  const zThermo = Math.max(30, Math.min(300, mldEstimate + 45 + ssh * 85 + wavePeriod * 2.5));
  const gamma = Math.max(0.008, Math.min(0.04,
    0.012 + 0.010 * Math.max(0, Math.cos(lat * Math.PI / 180)) + current * 0.002 - wave * 0.002));
  let tchp = 0, d26 = 0, prevD = 0;
  const profile = depths.map(z => {
    const decay = 1.0 / (1.0 + Math.exp(gamma * (z - zThermo)));
    let t = z <= mldEstimate ? sst - 0.005 * z : abyssal + (sst - abyssal) * decay;
    t = Math.max(abyssal - 0.2, Math.min(sst + 0.2, t));
    const dz = z - prevD;
    if (t >= 26.0) { tchp += 1025.0 * 3985.0 * (t - 26.0) * dz; d26 = z; }
    prevD = z;
    return { depth: z, temperature: Math.round(t * 1000) / 1000,
             envelope_sigma: Math.round((0.3 + 0.001 * z) * 1000) / 1000 };
  });
  const tchpKj = tchp / 1e7;
  let risk = "LOW (demo profile)", color = "#10b981";
  if (tchpKj > 80) { risk = "HIGH heat content (demo profile, not a forecast)"; color = "#ef4444"; }
  else if (tchpKj > 40) { risk = "MODERATE heat content (demo profile)"; color = "#eab308"; }
  return {
    metadata: { latitude: lat, longitude: lon, date: state.date, fetched_time_utc: surface.time,
      grid_latitude: surface.gridLat, grid_longitude: surface.gridLon,
      data_source: "Open-Meteo Marine API (DWD / Open-Meteo), no API key",
      method: "Physics-based demo profile from fetched SST, sea level, waves and current; NOT ResU-Net inference",
      validation: "Pending comparison against real Argo profiles; no RMSE claimed" },
    surface_metrics: { sst_celsius: Math.round(sst * 100) / 100,
      ssh_meters: surface.ssh === null ? null : Math.round(surface.ssh * 1000) / 1000,
      ocean_current_kmh: surface.currentKmh, current_direction_deg: surface.currentDir,
      mixed_layer_depth_estimate_m: mldEstimate,
      significant_wave_height_m: surface.waveHeight, wave_period_s: surface.wavePeriod },
    ocean_dynamics: { tchp_kj_cm2: Math.round(tchpKj * 100) / 100, d26_isotherm_depth_m: d26,
      cyclone_intensification_risk: risk, risk_color: color,
      marine_heatwave_status: "Not assessed (needs climatology baseline)" },
    vertical_profile: profile
  };
}

function updateUI(data) {
  const sm = data.surface_metrics;
  const od = data.ocean_dynamics;

  document.getElementById('telSST').innerText = `${sm.sst_celsius} °C`;
  document.getElementById('telSSH').innerText = sm.ssh_meters === null ? 'n/a' : `${sm.ssh_meters > 0 ? '+' : ''}${sm.ssh_meters} m`;
  document.getElementById('telMLD').innerText = sm.ocean_current_kmh === null ? 'n/a' : `${sm.ocean_current_kmh} km/h`;
  document.getElementById('telWave').innerText = sm.significant_wave_height_m === null ? 'n/a' : `${sm.significant_wave_height_m} m`;
  document.getElementById('telWind').innerText = sm.wave_period_s === null ? 'n/a' : `${sm.wave_period_s} s`;
  document.getElementById('telSal').innerText = sm.current_direction_deg === null ? 'n/a' : `${Math.round(sm.current_direction_deg)} °`;

  document.getElementById('hazardBadge').innerText = od.cyclone_intensification_risk.split(' ')[0];
  document.getElementById('hazardBadge').style.color = od.risk_color;
  document.getElementById('hazardBadge').style.borderColor = od.risk_color;
  document.getElementById('tchpValue').innerHTML = `${od.tchp_kj_cm2} <small>kJ/cm²</small>`;
  document.getElementById('d26Value').innerHTML = `${od.d26_isotherm_depth_m} <small>m</small>`;
  const hazardWindEl = document.getElementById('hazardWindValue');
  if (hazardWindEl) {
    hazardWindEl.innerHTML = sm.ocean_current_kmh === null ? 'n/a' : `${sm.ocean_current_kmh} <small>km/h</small>`;
  }
  document.getElementById('mhwValue').innerText = od.marine_heatwave_status;
  
  const tchpPercent = Math.min(100, (od.tchp_kj_cm2 / 120) * 100);
  document.getElementById('tchpBar').style.width = `${Math.max(5, tchpPercent)}%`;

  renderThermoclinePlot(data.vertical_profile);
  renderVolumetricPlot(data.vertical_profile);
  renderTable(data.vertical_profile);
  renderSummary(data);
}

// ----------------------------------------------------
// 3. High-Performance Canvas 1D Thermocline Renderer
// ----------------------------------------------------
function renderThermoclinePlot(profile) {
  const container = document.getElementById('thermoclinePlot');
  container.innerHTML = `
    <div style="position: relative; width: 100%; height: 100%;">
      <canvas id="thermoCanvas" style="width:100%; height:100%; display:block;"></canvas>
      <div id="chartTooltip" style="
        position: absolute; display: none; pointer-events: none;
        background: rgba(14, 19, 32, 0.95); border: 1px solid #00d2ff;
        border-radius: 8px; padding: 10px 14px; font-size: 0.78rem;
        box-shadow: 0 4px 20px rgba(0,0,0,0.6); z-index: 10;
        font-family: 'JetBrains Mono', monospace; color: #f1f5f9;">
      </div>
    </div>
  `;

  const canvas = document.getElementById('thermoCanvas');
  const tooltip = document.getElementById('chartTooltip');
  const ctx = canvas.getContext('2d');

  // Handle High-DPI screens
  const dpr = window.devicePixelRatio || 1;
  const rect = container.getBoundingClientRect();
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);

  const width = rect.width;
  const height = rect.height;
  const margin = { top: 40, right: 40, bottom: 50, left: 70 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;

  // Find min/max ranges
  let minT = 0, maxT = 35;
  const minDepth = 0, maxDepth = 2000;

  function xCoord(temp) {
    return margin.left + ((temp - minT) / (maxT - minT)) * plotWidth;
  }
  function yCoord(depth) {
    // Log depth scale: expands top 500m where profile actually changes,
    // so different locations visibly differ instead of one flat curve.
    return margin.top + (Math.log1p(depth) / Math.log1p(maxDepth)) * plotHeight;
  }
  function tempFromX(x) {
    return minT + ((x - margin.left) / plotWidth) * (maxT - minT);
  }
  function depthFromY(y) {
    return Math.expm1(((y - margin.top) / plotHeight) * Math.log1p(maxDepth));
  }

  function draw(hoverPoint = null) {
    ctx.clearRect(0, 0, width, height);

    // 1. Background Grid & Axes
    ctx.fillStyle = 'rgba(10, 13, 20, 0.5)';
    ctx.fillRect(margin.left, margin.top, plotWidth, plotHeight);

    // Temperature Grid (Vertical Lines)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.font = "11px 'Inter', sans-serif";
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';

    for (let t = 0; t <= 35; t += 5) {
      const x = xCoord(t);
      ctx.beginPath();
      ctx.moveTo(x, margin.top);
      ctx.lineTo(x, margin.top + plotHeight);
      ctx.stroke();
      ctx.fillText(`${t}°C`, x, margin.top + plotHeight + 20);
    }

    // Depth Grid (Horizontal Lines)
    ctx.textAlign = 'right';
    for (const d of [0,10,25,50,100,200,500,1000,2000]) {
      const y = yCoord(d);
      ctx.beginPath();
      ctx.moveTo(margin.left, y);
      ctx.lineTo(margin.left + plotWidth, y);
      ctx.stroke();
      ctx.fillText(`${d}m`, margin.left - 12, y + 4);
    }

    // Axis Labels
    ctx.fillStyle = '#94a3b8';
    ctx.font = "600 12px 'Outfit', sans-serif";
    ctx.textAlign = 'center';
    ctx.fillText("Water Temperature (°C)", margin.left + plotWidth / 2, margin.top + plotHeight + 42);

    ctx.save();
    ctx.translate(22, margin.top + plotHeight / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText("Ocean Depth (m, log scale)", 0, 0);
    ctx.restore();

    // 2. 26°C Cyclone Fuel Threshold Line
    const x26 = xCoord(26);
    if (x26 >= margin.left && x26 <= margin.left + plotWidth) {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.7)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x26, margin.top);
      ctx.lineTo(x26, margin.top + plotHeight);
      ctx.stroke();
      ctx.setLineDash([]);
      
      ctx.fillStyle = '#ef4444';
      ctx.font = "600 11px 'Inter', sans-serif";
      ctx.textAlign = 'left';
      ctx.fillText("26°C Cyclone Fuel Threshold", x26 + 6, margin.top + 16);
    }

    // 3. ±1σ Uncertainty Envelope
    ctx.fillStyle = 'rgba(0, 210, 255, 0.12)';
    ctx.beginPath();
    profile.forEach((p, i) => {
      const x = xCoord(p.temperature + p.envelope_sigma);
      const y = yCoord(p.depth);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    for (let i = profile.length - 1; i >= 0; i--) {
      const p = profile[i];
      const x = xCoord(p.temperature - p.envelope_sigma);
      const y = yCoord(p.depth);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();

    // 4. Subsurface Water Column Gradient Glow
    const gradient = ctx.createLinearGradient(0, margin.top, 0, margin.top + plotHeight);
    gradient.addColorStop(0, 'rgba(0, 210, 255, 0.25)');
    gradient.addColorStop(0.3, 'rgba(0, 112, 243, 0.15)');
    gradient.addColorStop(1, 'rgba(15, 23, 42, 0.02)');

    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(margin.left, margin.top);
    profile.forEach((p) => {
      ctx.lineTo(xCoord(p.temperature), yCoord(p.depth));
    });
    ctx.lineTo(margin.left, margin.top + plotHeight);
    ctx.closePath();
    ctx.fill();

    // 5. Physics-based demo profile curve
    ctx.strokeStyle = '#00d2ff';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    profile.forEach((p, i) => {
      const x = xCoord(p.temperature);
      const y = yCoord(p.depth);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Reconstructed Nodes
    profile.forEach(p => {
      const x = xCoord(p.temperature);
      const y = yCoord(p.depth);
      ctx.fillStyle = '#00d2ff';
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    });

    // 7. Interactive Hover Cursor & Indicator
    if (hoverPoint) {
      const hx = xCoord(hoverPoint.temperature);
      const hy = yCoord(hoverPoint.depth);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(margin.left, hy);
      ctx.lineTo(margin.left + plotWidth, hy);
      ctx.moveTo(hx, margin.top);
      ctx.lineTo(hx, margin.top + plotHeight);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#00d2ff';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(hx, hy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // 8. Legend at Top
    const legY = 18;
    // AI
    ctx.fillStyle = '#00d2ff';
    ctx.fillRect(margin.left, legY - 5, 14, 4);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = "600 11px 'Inter', sans-serif";
    ctx.textAlign = 'left';
ctx.fillText("Physics-based demo profile", margin.left + 20, legY);
    ctx.fillStyle = 'rgba(0, 210, 255, 0.25)';
    ctx.fillRect(margin.left + 230, legY - 5, 14, 8);
    ctx.fillStyle = '#f1f5f9';
    ctx.fillText("Illustrative envelope (not validated)", margin.left + 250, legY);
  }

  draw();

  // Mouse Interactivity
  canvas.onmousemove = (e) => {
    const cRect = canvas.getBoundingClientRect();
    const mx = e.clientX - cRect.left;
    const my = e.clientY - cRect.top;

    if (mx < margin.left || mx > margin.left + plotWidth || my < margin.top || my > margin.top + plotHeight) {
      tooltip.style.display = 'none';
      draw();
      return;
    }

    const currentDepth = depthFromY(my);
    // Find closest depth node
    let closest = profile[0];
    let minDiff = Math.abs(closest.depth - currentDepth);
    for (let p of profile) {
      const diff = Math.abs(p.depth - currentDepth);
      if (diff < minDiff) {
        minDiff = diff;
        closest = p;
      }
    }

    draw(closest);

    tooltip.style.display = 'block';
    tooltip.style.left = `${Math.min(width - 240, mx + 15)}px`;
    tooltip.style.top = `${Math.min(height - 130, my - 30)}px`;
    tooltip.innerHTML = `
      <div style="color:#00d2ff; font-weight:700; margin-bottom:4px;">Depth: ${closest.depth.toFixed(1)} m</div>
      <div>Demo temp: <b style="color:#38bdf8">${closest.temperature.toFixed(2)} °C</b></div>
      <div>Method: physics-shaped curve from fetched SST</div>
      <div>Illustrative envelope: ±${closest.envelope_sigma.toFixed(2)} °C (not validated)</div>
    `;
  };

  canvas.onmouseleave = () => {
    tooltip.style.display = 'none';
    draw();
  };
}

// ----------------------------------------------------
// 4. Interactive 3D Volumetric Water Column Visualizer
// ----------------------------------------------------
function renderVolumetricPlot(profile) {
  const container = document.getElementById('volumetricPlot');
  container.innerHTML = `
    <div style="position: relative; width: 100%; height: 100%; overflow: hidden;">
      <canvas id="volCanvas" style="width:100%; height:100%; display:block; cursor:grab;"></canvas>
      <div style="position: absolute; bottom: 14px; left: 18px; font-size: 0.76rem; color: #94a3b8; background: rgba(14,19,32,0.85); padding: 6px 12px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.08); pointer-events: none;">
        <i data-lucide="rotate-3d"></i> Click & Drag to Orbit 3D Water Column &bull; Scroll to Zoom
      </div>
      <div style="position: absolute; top: 14px; right: 18px; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; pointer-events: none;">
        <span style="font-size: 0.72rem; font-weight: 700; color: #94a3b8;">TEMPERATURE COLOR SCALE</span>
        <div style="width: 140px; height: 8px; border-radius: 4px; background: linear-gradient(to right, #001f3f, #0074D9, #2ECC40, #FFDC00, #FF4136, #B10DC9);"></div>
        <div style="display: flex; justify-content: space-between; width: 140px; font-size: 0.68rem; color: #64748b;">
          <span>2°C (Abyssal)</span>
          <span>32°C (Surface)</span>
        </div>
      </div>
    </div>
  `;
  if (window.lucide) lucide.createIcons();

  const canvas = document.getElementById('volCanvas');
  const ctx = canvas.getContext('2d');

  const dpr = window.devicePixelRatio || 1;
  const rect = container.getBoundingClientRect();
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);

  const width = rect.width;
  const height = rect.height;

  // Build 3D voxel grid
  const voxels = [];
  const spatialOffsets = [-0.6, -0.3, 0, 0.3, 0.6];
  const depths = profile.map(p => p.depth);
  const temps = profile.map(p => p.temperature);

  spatialOffsets.forEach(dx => {
    spatialOffsets.forEach(dy => {
      for (let i = 0; i < depths.length; i += 2) {
        const d = depths[i];
        // Normalized 3D coords: X: [-1, 1], Y: [-1, 1], Z: [0, 2] (depth downwards)
        const x3 = dx / 0.6;
        const y3 = dy / 0.6;
        const z3 = (d / 2000) * 2.2;
        const t = temps[i] + Math.sin(dx * 4) * 0.4 - Math.cos(dy * 4) * 0.3;
        voxels.push({ x: x3, y: y3, z: z3, temp: t, depth: d, isCenter: dx === 0 && dy === 0 });
      }
    });
  });

  let rotX = 35; // degrees
  let rotY = -45;
  let zoom = 1.0;
  let isDragging = false;
  let lastMouse = { x: 0, y: 0 };

  function project(x, y, z) {
    const radX = (rotX * Math.PI) / 180;
    const radY = (rotY * Math.PI) / 180;

    // Rotate around Y axis
    let x1 = x * Math.cos(radY) + y * Math.sin(radY);
    let y1 = -x * Math.sin(radY) + y * Math.cos(radY);
    let z1 = z;

    // Rotate around X axis
    let y2 = y1 * Math.cos(radX) - z1 * Math.sin(radX);
    let z2 = y1 * Math.sin(radX) + z1 * Math.cos(radX);
    let x2 = x1;

    const scale = 110 * zoom;
    const cx = width / 2;
    const cy = height / 2 - 20;

    return {
      px: cx + x2 * scale,
      py: cy + y2 * scale,
      depthDist: z2
    };
  }

  function draw3D() {
    ctx.clearRect(0, 0, width, height);

    // Draw 3D Bounding Box Guide
    const corners = [
      [-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0],
      [-1, -1, 2.2], [1, -1, 2.2], [1, 1, 2.2], [-1, 1, 2.2]
    ];
    const projCorners = corners.map(c => project(c[0], c[1], c[2]));

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;

    // Top square
    ctx.beginPath();
    ctx.moveTo(projCorners[0].px, projCorners[0].py);
    ctx.lineTo(projCorners[1].px, projCorners[1].py);
    ctx.lineTo(projCorners[2].px, projCorners[2].py);
    ctx.lineTo(projCorners[3].px, projCorners[3].py);
    ctx.closePath();
    ctx.stroke();

    // Bottom square
    ctx.beginPath();
    ctx.moveTo(projCorners[4].px, projCorners[4].py);
    ctx.lineTo(projCorners[5].px, projCorners[5].py);
    ctx.lineTo(projCorners[6].px, projCorners[6].py);
    ctx.lineTo(projCorners[7].px, projCorners[7].py);
    ctx.closePath();
    ctx.stroke();

    // Vertical pillars
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(projCorners[i].px, projCorners[i].py);
      ctx.lineTo(projCorners[i + 4].px, projCorners[i + 4].py);
      ctx.stroke();
    }

    // Depth Layer Labels
    ctx.fillStyle = '#64748b';
    ctx.font = "10px 'JetBrains Mono', monospace";
    [0, 500, 1000, 1500, 2000].forEach(d => {
      const p = project(-1.1, -1, (d / 2000) * 2.2);
      ctx.fillText(`${d}m`, p.px - 35, p.py + 3);
    });

    // Project and sort voxels by painter's algorithm
    const projectedVoxels = voxels.map(v => {
      const p = project(v.x, v.y, v.z);
      return { ...v, px: p.px, py: p.py, depthDist: p.depthDist };
    });

    projectedVoxels.sort((a, b) => b.depthDist - a.depthDist);

    // Draw Voxels
    projectedVoxels.forEach(v => {
      const color = getSSTColor(v.temp);
      ctx.fillStyle = color;
      ctx.beginPath();
      const radius = v.isCenter ? 4.5 * zoom : 3.2 * zoom;
      ctx.arc(v.px, v.py, Math.max(1.5, radius), 0, Math.PI * 2);
      ctx.fill();

      if (v.isCenter) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    });
  }

  draw3D();

  // Mouse Interaction for 3D Orbit
  canvas.onmousedown = (e) => {
    isDragging = true;
    canvas.style.cursor = 'grabbing';
    lastMouse = { x: e.clientX, y: e.clientY };
  };

  window.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - lastMouse.x;
    const dy = e.clientY - lastMouse.y;
    rotY += dx * 0.6;
    rotX -= dy * 0.6;
    rotX = Math.max(-75, Math.min(75, rotX));
    lastMouse = { x: e.clientX, y: e.clientY };
    draw3D();
  });

  window.addEventListener('mouseup', () => {
    if (isDragging) {
      isDragging = false;
      canvas.style.cursor = 'grab';
    }
  });

  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom += e.deltaY * -0.001;
    zoom = Math.max(0.6, Math.min(2.0, zoom));
    draw3D();
  };
}

// ----------------------------------------------------
// 5. 40-Depth Matrix Table
// ----------------------------------------------------
function renderTable(profile) {
  const tbody = document.getElementById('depthTableBody');
  tbody.innerHTML = '';

  profile.forEach(p => {
    const sstRef = state.currentProfileData ? state.currentProfileData.surface_metrics.sst_celsius : p.temperature;
    const delta = (p.temperature - sstRef).toFixed(2);
    
    let zoneTag = '<span class="zone-tag zone-abyss">Abyssal (Deep)</span>';
    if (p.depth <= 50) zoneTag = '<span class="zone-tag zone-mixed">Mixed Layer</span>';
    else if (p.depth <= 300) zoneTag = '<span class="zone-tag zone-thermo">Thermocline</span>';
    else if (p.depth <= 1000) zoneTag = '<span class="zone-tag zone-deep">Intermediate</span>';

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${p.depth.toFixed(1)} m</strong></td>
      <td style="color: #00d2ff; font-weight: 700;">${p.temperature.toFixed(2)} °C</td>
      <td>${delta} °C</td>
      <td>Physics demo</td>
      <td>±${p.envelope_sigma.toFixed(3)} °C</td>
      <td>${zoneTag}</td>
    `;
    tbody.appendChild(tr);
  });
}

// ----------------------------------------------------
// 5b. Profile & Export Executive Summary
// ----------------------------------------------------
function renderSummary(data) {
  const container = document.getElementById('profileSummaryContent');
  if (!container || !data) return;

  const meta = data.metadata || {};
  const sm = data.surface_metrics || {};
  const od = data.ocean_dynamics || {};
  const profile = data.vertical_profile || [];

  // Calculate analytical statistics across 40 depth levels
  
  const temps = profile.map(p => p.temperature);
  const minTemp = temps.length ? Math.min(...temps).toFixed(2) : "--";
  const maxTemp = temps.length ? Math.max(...temps).toFixed(2) : "--";
  const surfaceTemp = profile.length ? profile[0].temperature.toFixed(2) : (sm.sst_celsius ?? "--");
  const bottomTemp = profile.length ? profile[profile.length - 1].temperature.toFixed(2) : "--";
  
  const thermoclineGrad = profile.length ? ((profile[0].temperature - profile[profile.length - 1].temperature) / 2000 * 100).toFixed(2) : "--";
  const latStr = state.lat >= 0 ? `${state.lat.toFixed(2)}°N` : `${Math.abs(state.lat).toFixed(2)}°S`;
  const lonStr = state.lon >= 0 ? `${state.lon.toFixed(2)}°E` : `${Math.abs(state.lon).toFixed(2)}°W`;

  container.innerHTML = `
    <!-- Mission Audit Card with Modern Glass Gradient -->
    <div class="summary-header-card">
      <div class="summary-title-group">
        <h4><i data-lucide="shield-check" style="color:#00f2fe;"></i> Subsurface Thermal Report</h4>
        <p>Demo profile across 40 depth levels (0–2000m), anchored to fetched SST</p>
      </div>
      <div class="summary-actions-group">
        <span class="validation-pass-pill"><i data-lucide="check-check"></i> Demo — not validated</span>
        <button id="summaryExportCsvBtn" class="btn-secondary" style="padding: 7px 14px; font-size: 0.8rem;">
          <i data-lucide="file-spreadsheet"></i> CSV Table
        </button>
        <button id="summaryExportNcBtn" class="btn-secondary" style="padding: 7px 14px; font-size: 0.8rem;">
          <i data-lucide="database"></i> NetCDF (.nc)
        </button>
      </div>
    </div>

    <!-- Quick Location & Temporal Metadata Pill -->
    <div class="export-readiness-box">
      <div class="export-readiness-info">
        <i data-lucide="navigation-2"></i>
        <div>
          <strong style="color: #38bdf8; font-size: 0.92rem;">${latStr}, ${lonStr}</strong>
          <div style="font-size: 0.76rem; color: #94a3b8;">
            Date: <b>${meta.date || state.date}</b> &bull; Fetched: <b>${meta.fetched_time_utc || "--"} UTC</b>
          </div>
        </div>
      </div>
      <span class="live-pulse-badge">REAL SURFACE DATA + DEMO PROFILE</span>
    </div>

    <!-- 4 High-Tech Visual Telemetry Cards -->
    <div class="summary-grid">
      <!-- Card 1: Boundary & Atmospheric Forcing -->
      <div class="summary-card">
        <div class="summary-card-title"><i data-lucide="radio"></i> Fetched Surface Data (Open-Meteo)</div>
        <div class="summary-stat-list">
          <div class="summary-stat-row">
            <span class="summary-stat-label">Sea Surface Temp (SST):</span>
            <span class="summary-stat-val" style="color: #00f2fe;">${sm.sst_celsius} °C</span>
          </div>
          <div class="summary-stat-row">
            <span class="summary-stat-label">Sea Level Height:</span>
            <span class="summary-stat-val">${sm.ssh_meters > 0 ? '+' : ''}${sm.ssh_meters} m</span>
          </div>
          <div class="summary-stat-row">
            <span class="summary-stat-label">Ocean Current:</span>
            <span class="summary-stat-val">${sm.ocean_current_kmh === null ? 'n/a' : sm.ocean_current_kmh + ' km/h'}</span>
          </div>
          <div class="summary-stat-row">
            <span class="summary-stat-label">Wave Height & Period:</span>
            <span class="summary-stat-val">${sm.significant_wave_height_m === null ? 'n/a' : sm.significant_wave_height_m + ' m'} &bull; ${sm.wave_period_s === null ? 'n/a' : sm.wave_period_s + ' s'}</span>
          </div>
        </div>
      </div>

      <!-- Card 2: Heat Dynamics & Cyclone Hazard -->
      <div class="summary-card">
        <div class="summary-card-title"><i data-lucide="zap"></i> Ocean Dynamics & Energy Storage</div>
        <div class="summary-stat-list">
          <div class="summary-stat-row">
            <span class="summary-stat-label">Tropical Cyclone Heat (TCHP):</span>
            <span class="summary-stat-val" style="color: #f59e0b; font-weight: 800;">${od.tchp_kj_cm2} kJ/cm²</span>
          </div>
          <div class="summary-stat-row">
            <span class="summary-stat-label">26°C Isotherm Depth (D26):</span>
            <span class="summary-stat-val">${od.d26_isotherm_depth_m} m</span>
          </div>
          <div class="summary-stat-row">
            <span class="summary-stat-label">Mixed Layer Depth (estimate):</span>
            <span class="summary-stat-val">${sm.mixed_layer_depth_estimate_m} m</span>
          </div>
          <div class="summary-stat-row">
            <span class="summary-stat-label">Hazard Potential Rating:</span>
            <span class="summary-stat-val" style="color:${od.risk_color}; font-weight:700;">${od.cyclone_intensification_risk.split(' ')[0]}</span>
          </div>
        </div>
      </div>

      <!-- Card 3: Vertical Thermal Strata -->
      <div class="summary-card">
        <div class="summary-card-title"><i data-lucide="bar-chart"></i> Vertical Thermal Strata (0–2000m)</div>
        <div class="summary-stat-list">
          <div class="summary-stat-row">
            <span class="summary-stat-label">Upper Epipelagic (0.5m):</span>
            <span class="summary-stat-val" style="color: #f43f5e;">${surfaceTemp} °C</span>
          </div>
          <div class="summary-stat-row">
            <span class="summary-stat-label">Abyssal Ocean (2000m):</span>
            <span class="summary-stat-val" style="color: #a855f7;">${bottomTemp} °C</span>
          </div>
          <div class="summary-stat-row">
            <span class="summary-stat-label">Water Column Temperature Span:</span>
            <span class="summary-stat-val">${minTemp}°C &rarr; ${maxTemp}°C</span>
          </div>
          <div class="summary-stat-row">
            <span class="summary-stat-label">Average Thermocline Lapse:</span>
            <span class="summary-stat-val">${thermoclineGrad} °C / 100m</span>
          </div>
        </div>
      </div>

      <!-- Card 4: Data source & validation status -->
      <div class="summary-card">
        <div class="summary-card-title"><i data-lucide="cpu"></i> Data Source &amp; Validation</div>
        <div class="summary-stat-list">
          <div class="summary-stat-row"><span class="summary-stat-label">Surface data:</span><span class="summary-stat-val">Open-Meteo Marine (DWD)</span></div>
          <div class="summary-stat-row"><span class="summary-stat-label">Method:</span><span class="summary-stat-val">Physics demo, not ResU-Net</span></div>
          <div class="summary-stat-row"><span class="summary-stat-label">Argo validation:</span><span class="summary-stat-val" style="color:#f59e0b;">Pending — no RMSE claimed</span></div>
          <div class="summary-stat-row"><span class="summary-stat-label">Grid cell:</span><span class="summary-stat-val">${meta.grid_latitude ?? '--'}, ${meta.grid_longitude ?? '--'}</span></div>
        </div>
      </div>
    </div>
  `;

  const sumCsvBtn = document.getElementById('summaryExportCsvBtn');
  if (sumCsvBtn) {
    sumCsvBtn.addEventListener('click', () => {
      document.getElementById('exportCsvBtn').click();
    });
  }

  const sumNcBtn = document.getElementById('summaryExportNcBtn');
  if (sumNcBtn) {
    sumNcBtn.addEventListener('click', () => {
      document.getElementById('exportNcBtn').click();
    });
  }

  if (window.lucide) lucide.createIcons();
}

// ----------------------------------------------------
// 6. Event Bindings & View Switchers
// ----------------------------------------------------
function bindEvents() {
  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      
      const lat = parseFloat(btn.getAttribute('data-lat'));
      const lon = parseFloat(btn.getAttribute('data-lon'));
      updateCoordinates(lat, lon);
      if (marker) marker.setLatLng([lat, lon]);
      if (map) map.setView([lat, lon], 5);
    });
  });

  document.getElementById('latInput').addEventListener('change', (e) => {
    const newLat = parseFloat(e.target.value);
    const err = validateCoords(newLat, state.lon);
    if (err) { window.__invalidCoordAt=Date.now(); showBanner("Invalid latitude", err); e.target.value = state.lat; return; }
    if (isPointOnLand(newLat, state.lon)) {
      showLandWarning(newLat, state.lon);
      e.target.value = state.lat;
      return;
    }
    hideLandWarning();
    state.lat = newLat;
    if (marker) marker.setLatLng([state.lat, state.lon]);
    if (map) map.panTo([state.lat, state.lon]);
    updateCoordinates(state.lat, state.lon);
  });

  document.getElementById('lonInput').addEventListener('change', (e) => {
    let newLon = parseFloat(e.target.value);
    const err = validateCoords(state.lat, newLon);
    if (err) { window.__invalidCoordAt=Date.now(); showBanner("Invalid longitude", err); e.target.value = state.lon; return; }
    while (newLon > 180) newLon -= 360;
    while (newLon < -180) newLon += 360;
    newLon = parseFloat(newLon.toFixed(2));
    if (isPointOnLand(state.lat, newLon)) {
      showLandWarning(state.lat, newLon);
      e.target.value = state.lon;
      return;
    }
    hideLandWarning();
    state.lon = newLon;
    if (marker) marker.setLatLng([state.lat, state.lon]);
    if (map) map.panTo([state.lat, state.lon]);
    updateCoordinates(state.lat, state.lon);
  });

  document.getElementById('dateInput').addEventListener('change', (e) => {
    if (!e.target.value) { showBanner("Invalid date", "Pick a date within the last 92 days to +7 days."); e.target.value = state.date; return; }
    state.date = e.target.value;
    fetchSSTGrid();
  });

  document.getElementById('runInferenceBtn').addEventListener('click', () => {
    if (window.__invalidCoordAt && Date.now()-window.__invalidCoordAt < 1500) return; // keep invalid-coord banner visible
    if (isPointOnLand(state.lat, state.lon)) {
      showLandWarning(state.lat, state.lon);
      return;
    }
    executeInference();
  });

  document.getElementById('toggleHeatmapBtn').addEventListener('click', function() {
    state.sstLayerVisible = !state.sstLayerVisible;
    if (state.sstLayerVisible) {
      this.classList.add('active');
      if (map) map.addLayer(sstLayerGroup);
    } else {
      this.classList.remove('active');
      if (map) map.removeLayer(sstLayerGroup);
    }
  });

  const views = [
    { btn: 'view1DBtn', cont: 'profilePlotContainer', fn: () => renderThermoclinePlot(state.currentProfileData.vertical_profile) },
    { btn: 'view3DBtn', cont: 'volumetricPlotContainer', fn: () => renderVolumetricPlot(state.currentProfileData.vertical_profile) },
    { btn: 'viewTableBtn', cont: 'tableContainer', fn: () => renderTable(state.currentProfileData.vertical_profile) }
  ];

  views.forEach(v => {
    document.getElementById(v.btn).addEventListener('click', function() {
      views.forEach(o => {
        document.getElementById(o.btn).classList.remove('active');
        document.getElementById(o.cont).classList.remove('active');
      });
      this.classList.add('active');
      document.getElementById(v.cont).classList.add('active');
      
      if (state.currentProfileData && v.fn) {
        v.fn();
      }
    });
  });

  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    if (!state.currentProfileData) { showBanner("Nothing to export", "Fetch surface data first."); return; }
    const blob = new Blob([generateClientCSV(state.currentProfileData)], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, `samudra_drishti_demo_profile_${state.lat}_${state.lon}_${state.date}.csv`);
  });
  document.getElementById('exportNcBtn').addEventListener('click', () => {
    if (!state.currentProfileData) { showBanner("Nothing to export", "Fetch surface data first."); return; }
    const ncBytes = generateClientNetCDF(state.currentProfileData, state.lat, state.lon);
    downloadBlob(new Blob([ncBytes], { type: 'application/x-netcdf' }),
      `samudra_drishti_demo_profile_${state.lat}_${state.lon}_${state.date}.nc`, 'application/x-netcdf');
  });

  const modal = document.getElementById('docsModal');
  document.getElementById('openDocsBtn').addEventListener('click', (e) => {
    e.preventDefault();
    modal.classList.add('active');
    document.getElementById('closeDocsBtn').focus();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') modal.classList.remove('active');
  });

  document.getElementById('closeDocsBtn').addEventListener('click', () => {
    modal.classList.remove('active');
  });

  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('active');
  });

  window.addEventListener('resize', () => {
    if (map) {
      map.invalidateSize();
    }
    if (state.currentProfileData) {
      renderThermoclinePlot(state.currentProfileData.vertical_profile);
      renderVolumetricPlot(state.currentProfileData.vertical_profile);
      renderSummary(state.currentProfileData);
    }
  });
}

function generateClientCSV(data) {
  const meta = data.metadata || {};
  const sm = data.surface_metrics || {};
  const od = data.ocean_dynamics || {};
  const profile = data.vertical_profile || [];

  let csv = `# Samudra Drishti Subsurface Profile Export (MoES SIH26066)\n`;
  csv += `# Latitude: ${meta.latitude ?? state.lat}, Longitude: ${meta.longitude ?? state.lon}\n`;
  csv += `# Date: ${meta.date ?? state.date}, fetched ${meta.fetched_time_utc ?? '--'} UTC\n# SST: ${sm.sst_celsius ?? '--'} C, sea level height: ${sm.ssh_meters ?? 'n/a'} m\n`;
  csv += `# TCHP: ${od.tchp_kj_cm2 ?? '--'} kJ/cm^2\n`;
  csv += `Depth_m,Demo_Profile_Temperature_C,Illustrative_Envelope_Sigma_C\n`;

  for (const row of profile) {
    csv += `${row.depth},${row.temperature},${row.envelope_sigma}\n`;
  }
  return csv;
}

/**
 * Pure JavaScript NetCDF-3 Classic (CDF-1) Binary File Generator.
 * NetCDF-3 classic layout; demo data, not CF-validated.
 */
function generateClientNetCDF(profileData, lat, lon) {
  const profile = (profileData && profileData.vertical_profile) || [];
  const depths = [];
  const temps = [];
  const uncs = [];
  for (let i = 0; i < profile.length; i++) {
    depths.push(Number(profile[i].depth != null ? profile[i].depth : 0));
    temps.push(Number(profile[i].temperature != null ? profile[i].temperature : 0));
    uncs.push(Number(profile[i].envelope_sigma != null ? profile[i].envelope_sigma : 0));
  }

  const parts = [];
  let totalLength = 0;

  function writeBytes(arr) {
    const u8 = new Uint8Array(arr);
    parts.push(u8);
    totalLength += u8.length;
  }

  function writePString(str) {
    const enc = new TextEncoder().encode(str);
    const len = enc.length;
    const pad = (4 - (len % 4)) % 4;
    const buf = new Uint8Array(4 + len + pad);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, len, false);
    buf.set(enc, 4);
    writeBytes(buf);
  }

  function writeU32(val) {
    const buf = new Uint8Array(4);
    new DataView(buf.buffer).setUint32(0, val, false);
    writeBytes(buf);
  }

  function writeFloat(val) {
    const buf = new Uint8Array(4);
    new DataView(buf.buffer).setFloat32(0, val, false);
    writeBytes(buf);
  }

  function writeCharAttr(name, val) {
    writePString(name);
    writeU32(2); // NC_CHAR
    const enc = new TextEncoder().encode(val);
    const len = enc.length;
    const pad = (4 - (len % 4)) % 4;
    const buf = new Uint8Array(4 + len + pad);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, len, false);
    buf.set(enc, 4);
    writeBytes(buf);
  }

  // 1. Magic Header 'CDF\x01'
  writeBytes([0x43, 0x44, 0x46, 0x01]);
  // 2. numrecs = 0
  writeU32(0);
  // 3. dim_list: 1 dimension ('depth')
  writeU32(10); // NC_DIMENSION tag
  writeU32(1);  // nelems
  writePString('depth');
  writeU32(depths.length);

  // 4. gatt_list: global attributes
  writeU32(12); // NC_ATTRIBUTE tag
  writeU32(4);  // 4 global attributes
  writeCharAttr('title', 'Samudra Drishti demo subsurface profile (not validated)');
  writeCharAttr('institution', 'Student prototype for MoES SIH26066');
  writeCharAttr('method', 'Physics-shaped demo curve anchored to Open-Meteo SST; not ResU-Net');
  writeCharAttr('source', 'Open-Meteo Marine API (DWD / Open-Meteo)');

  // 5. var_list: 3 variables (depth, thetao, uncertainty)
  const varNames = ['depth', 'thetao_demo', 'envelope'];
  const varUnits = ['m', 'degrees_C', 'degrees_C'];
  const varArrays = [depths, temps, uncs];
  const nVars = 3;

  function pstrLen(s) {
    const l = new TextEncoder().encode(s).length;
    return 4 + l + ((4 - (l % 4)) % 4);
  }

  let vhLen = 0;
  for (let i = 0; i < nVars; i++) {
    // name + dims(8) + vatt_list(8 + attr_name + attr_val) + type(4) + vsize(4) + begin(4)
    vhLen += pstrLen(varNames[i]) + 8 + 8 + pstrLen('units') + 8 + pstrLen(varUnits[i]) + 12;
  }

  const headerSize = totalLength + 8 + vhLen;
  writeU32(11); // NC_VARIABLE tag
  writeU32(nVars);

  let currentOffset = headerSize;
  for (let i = 0; i < nVars; i++) {
    writePString(varNames[i]);
    writeU32(1); // 1 dim
    writeU32(0); // dim index 0
    writeU32(12); // 1 attribute
    writeU32(1);
    writeCharAttr('units', varUnits[i]);
    writeU32(5); // NC_FLOAT = 5
    writeU32(depths.length * 4); // vsize
    writeU32(currentOffset);
    currentOffset += depths.length * 4;
  }

  // Write float array values (Big-Endian)
  for (let i = 0; i < nVars; i++) {
    const arr = varArrays[i];
    for (let j = 0; j < arr.length; j++) {
      writeFloat(arr[j]);
    }
  }

  const finalBuf = new Uint8Array(totalLength);
  let pos = 0;
  for (let i = 0; i < parts.length; i++) {
    finalBuf.set(parts[i], pos);
    pos += parts[i].length;
  }
  return finalBuf;
}

function downloadBlob(blob, filename, mimeType) {
  try {
    const finalBlob = mimeType && blob.type !== mimeType ? new Blob([blob], { type: mimeType }) : blob;
    const url = window.URL.createObjectURL(finalBlob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      window.URL.revokeObjectURL(url);
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 1500);
  } catch (err) {
    console.error("Direct blob download failed, falling back to direct navigation:", err);
    window.open(url, '_blank');
  }
}
