/**
 * LG Global Price Dashboard — Frontend Logic
 * Fetches parsed Excel data, renders KPIs, ATA bar, table, and charts.
 */

// ── State ──────────────────────────────────────────────
let DATA = {};
let activeCountry = null;
let sortCol = 'ata';
let sortDir = 'desc';
let ataSegmentFilter = null;
let currentPage = 1;
const ITEMS_PER_PAGE = 100;
let ataChartInstance = null;
let retailerChartInstance = null;

// ── Bootstrap ──────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  fetchData();
  document.getElementById('dateFilter').addEventListener('change', () => {
    // In a real API, we would pass the date to fetchData:
    // fetchData(document.getElementById('dateFilter').value);
    // For now, we just re-render to simulate
    renderCurrentCountry();
  });
  document.getElementById('categoryFilter').addEventListener('change', () => { currentPage = 1; renderCurrentCountry(); });
  document.getElementById('searchInput').addEventListener('input', () => { currentPage = 1; renderCurrentCountry(); });
  document.getElementById('priceOnlyToggle').addEventListener('click', function() {
    this.classList.toggle('active');
    currentPage = 1;
    renderCurrentCountry();
  });
  document.getElementById('ataAlertToggle').addEventListener('click', function() {
    this.classList.toggle('active');
    currentPage = 1;
    renderCurrentCountry();
  });
  
  const exportBtn = document.getElementById('exportExcelBtn');
  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
      const date = document.getElementById('dateFilter').value;
      if (!activeCountry) return;
      let url = `/api/export-excel?country=${encodeURIComponent(activeCountry)}`;
      if (date) url += `&date=${encodeURIComponent(date)}`;
      window.location.href = url;
    });
  }
});

async function fetchData(date = null) {
  try {
    const url = date ? `/api/excel-data?date=${date}` : '/api/excel-data';
    const res = await fetch(url);
    const json = await res.json();
    DATA = json.countries || {};
    initDates(json.dates || []);
    document.getElementById('lastUpdate').textContent = 'Data loaded · ' + new Date().toLocaleString('ko-KR');
    initTabs();
  } catch (e) {
    document.getElementById('lastUpdate').textContent = 'Error loading data';
    console.error(e);
  }
}

// ── Dates ──────────────────────────────────────────────
function initDates(dates) {
  const sel = document.getElementById('dateFilter');
  if (!dates.length) {
    sel.innerHTML = '<option value="">No Dates Available</option>';
    return;
  }
  sel.innerHTML = dates.map(d => `<option value="${d}">${d}</option>`).join('');
}

// ── Tabs ───────────────────────────────────────────────
function initTabs() {
  const tabsEl = document.getElementById('countryTabs');
  const countries = Object.keys(DATA);
  if (!countries.length) return;

  tabsEl.innerHTML = countries.map(c => {
    const d = DATA[c];
    return `<button class="country-tab" data-country="${c}">
      <span class="flag">${d.flag}</span>
      <span>${c}</span>
      <span class="count">${d.summary.models_with_ata} ATA</span>
    </button>`;
  }).join('');

  tabsEl.querySelectorAll('.country-tab').forEach(btn => {
    btn.addEventListener('click', () => switchCountry(btn.dataset.country));
  });

  switchCountry(countries[0]);
}

function switchCountry(country) {
  activeCountry = country;
  ataSegmentFilter = null;
  currentPage = 1;
  document.querySelectorAll('.country-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.country === country);
  });
  populateCategoryFilter(country);
  renderCurrentCountry();
}

function populateCategoryFilter(country) {
  const sel = document.getElementById('categoryFilter');
  const cats = DATA[country]?.categories || [];
  sel.innerHTML = '<option value="">All Categories</option>' +
    cats.map(c => `<option value="${c}">${c}</option>`).join('');
}

// ── Render Pipeline ────────────────────────────────────
function renderCurrentCountry() {
  if (!activeCountry || !DATA[activeCountry]) return;
  const countryData = DATA[activeCountry];
  let models = [...countryData.models];

  // Apply filters
  const catFilter = document.getElementById('categoryFilter').value;
  const search = document.getElementById('searchInput').value.toLowerCase().trim();
  const priceOnly = document.getElementById('priceOnlyToggle').classList.contains('active');
  const ataAlert = document.getElementById('ataAlertToggle').classList.contains('active');

  if (catFilter) models = models.filter(m => m.category === catFilter);
  if (search) models = models.filter(m => m.mpn.toLowerCase().includes(search));
  if (priceOnly) models = models.filter(m => m.ata !== null);
  if (ataAlert) models = models.filter(m => m.ata !== null && m.ata >= 120);

  // Apply ATA Bar click filter
  if (ataSegmentFilter === 'low') models = models.filter(m => m.ata !== null && m.ata < 90);
  if (ataSegmentFilter === 'normal') models = models.filter(m => m.ata !== null && m.ata >= 90 && m.ata < 110);
  if (ataSegmentFilter === 'warning') models = models.filter(m => m.ata !== null && m.ata >= 110 && m.ata < 120);
  if (ataSegmentFilter === 'danger') models = models.filter(m => m.ata !== null && m.ata >= 120);

  // Sort
  models.sort((a, b) => {
    let va = a[sortCol], vb = b[sortCol];
    if (va === null || va === undefined) va = sortDir === 'desc' ? -Infinity : Infinity;
    if (vb === null || vb === undefined) vb = sortDir === 'desc' ? -Infinity : Infinity;
    if (typeof va === 'string') return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
    return sortDir === 'asc' ? va - vb : vb - va;
  });

  renderKPIs(countryData, models);
  renderATABar(countryData);
  renderTable(countryData, models);
  renderCharts(countryData, models);
}

// ── KPI Cards ──────────────────────────────────────────
function renderKPIs(cd, models) {
  const s = cd.summary;
  const modelsWithATA = models.filter(m => m.ata !== null);
  const avgATA = modelsWithATA.length ? (modelsWithATA.reduce((a, m) => a + m.ata, 0) / modelsWithATA.length).toFixed(1) : '-';
  const above120 = modelsWithATA.filter(m => m.ata >= 120).length;
  const below90 = modelsWithATA.filter(m => m.ata < 90).length;

  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Total Models</div>
      <div class="kpi-value">${s.total_models.toLocaleString()}</div>
      <div class="kpi-sub">${cd.flag} ${activeCountry}</div>
    </div>
    <div class="kpi-card info">
      <div class="kpi-label">LG.com Prices</div>
      <div class="kpi-value">${s.models_with_lg_price}</div>
      <div class="kpi-sub">with official price</div>
    </div>
    <div class="kpi-card success">
      <div class="kpi-label">Retail Prices</div>
      <div class="kpi-value">${s.models_with_retail_price}</div>
      <div class="kpi-sub">with retailer data</div>
    </div>
    <div class="kpi-card ${getATAClass(parseFloat(avgATA))}">
      <div class="kpi-label">Average ATA</div>
      <div class="kpi-value">${avgATA}%</div>
      <div class="kpi-sub">${modelsWithATA.length} models compared</div>
    </div>
    <div class="kpi-card danger">
      <div class="kpi-label">ATA ≥ 120%</div>
      <div class="kpi-value">${above120}</div>
      <div class="kpi-sub">LG.com overpriced</div>
    </div>
    <div class="kpi-card info">
      <div class="kpi-label">ATA < 90%</div>
      <div class="kpi-value">${below90}</div>
      <div class="kpi-sub">LG.com competitive</div>
    </div>`;
}

// ── ATA Distribution Bar ───────────────────────────────
function renderATABar(cd) {
  const s = cd.summary;
  const total = s.models_with_ata || 1;
  const pct = v => Math.max(((v / total) * 100), 0).toFixed(1);

  const getActiveCls = (r) => ataSegmentFilter === r ? 'active-seg' : (ataSegmentFilter ? 'dim-seg' : '');
  const clearHtml = ataSegmentFilter ? `<span style="font-size:12px; font-weight:normal; color:var(--accent-primary); cursor:pointer; margin-left:12px;" id="clearAtaFilter">(Clear Filter)</span>` : '';

  document.getElementById('ataBarSection').innerHTML = `
    <div class="ata-bar-title">📊 ATA Distribution (${s.models_with_ata} models) ${clearHtml}</div>
    <div class="ata-stacked-bar">
      ${s.ata_below_90 > 0 ? `<div class="ata-segment low ${getActiveCls('low')}" data-range="low" style="width:${pct(s.ata_below_90)}%">${s.ata_below_90}</div>` : ''}
      ${s.ata_normal > 0 ? `<div class="ata-segment normal ${getActiveCls('normal')}" data-range="normal" style="width:${pct(s.ata_normal)}%">${s.ata_normal}</div>` : ''}
      ${s.ata_above_110 > 0 ? `<div class="ata-segment warning ${getActiveCls('warning')}" data-range="warning" style="width:${pct(s.ata_above_110)}%">${s.ata_above_110}</div>` : ''}
      ${s.ata_above_120 > 0 ? `<div class="ata-segment danger ${getActiveCls('danger')}" data-range="danger" style="width:${pct(s.ata_above_120)}%">${s.ata_above_120}</div>` : ''}
    </div>
    <div class="ata-legend">
      <div class="ata-legend-item"><div class="ata-legend-dot" style="background:var(--ata-low)"></div>&lt;90% Competitive</div>
      <div class="ata-legend-item"><div class="ata-legend-dot" style="background:var(--ata-normal)"></div>90-110% Normal</div>
      <div class="ata-legend-item"><div class="ata-legend-dot" style="background:var(--ata-warning)"></div>110-120% Warning</div>
      <div class="ata-legend-item"><div class="ata-legend-dot" style="background:var(--ata-danger)"></div>≥120% Alert</div>
    </div>`;

  document.querySelectorAll('.ata-segment').forEach(seg => {
    seg.addEventListener('click', () => {
      ataSegmentFilter = ataSegmentFilter === seg.dataset.range ? null : seg.dataset.range;
      currentPage = 1;
      renderCurrentCountry();
    });
  });

  const clearBtn = document.getElementById('clearAtaFilter');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      ataSegmentFilter = null;
      currentPage = 1;
      renderCurrentCountry();
    });
  }
}

// ── Table ──────────────────────────────────────────────
function renderTable(cd, models) {
  const retailers = cd.retailers || [];
  const currency = cd.currency;

  // Header
  const thBase = `
    <tr>
      <th class="sortable" data-col="mpn">MPN</th>
      <th class="sortable" data-col="category">Category</th>
      <th class="sortable" data-col="ata">ATA %</th>
      <th class="sortable" data-col="lg_dc_price">LG.com (${currency})</th>
      <th class="sortable" data-col="lowest_price">Lowest (${currency})</th>
      <th>Lowest @</th>
      ${retailers.map(r => `<th>${shortName(r)}<br><span style="font-weight:400;font-size:10px">${currency}</span></th>`).join('')}
    </tr>`;

  document.getElementById('tableHead').innerHTML = thBase;

  // Re-attach sort handlers
  document.querySelectorAll('.price-table th.sortable').forEach(th => {
    th.addEventListener('click', () => {
      const col = th.dataset.col;
      if (sortCol === col) sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      else { sortCol = col; sortDir = col === 'ata' ? 'desc' : 'asc'; }
      renderCurrentCountry();
    });
  });

  // Body
  const startIdx = (currentPage - 1) * ITEMS_PER_PAGE;
  const pagedModels = models.slice(startIdx, startIdx + ITEMS_PER_PAGE);

  const rows = pagedModels.map(m => {
    const ataHTML = m.ata !== null
      ? `<span class="ata-badge ${getATAClass(m.ata)}">${m.ata}%</span>`
      : '<span style="color:var(--text-muted)">—</span>';

    const lgOriginal = m.lg_price !== null && m.lg_price !== m.lg_dc_price ? `<br><del style="font-size:10px; color:var(--text-muted);">${formatPrice(m.lg_price)}</del>` : '';
    const lgPrice = m.lg_dc_price !== null ? formatPrice(m.lg_dc_price) + lgOriginal : '—';
    
    const lowestPrice = m.lowest_price !== null ? formatPrice(m.lowest_price) : '—';
    const lgDiscount = m.lg_discount_pct !== null && m.lg_discount_pct > 0
      ? `<span class="discount-badge">-${m.lg_discount_pct}%</span>` : '';

    const retailerCells = retailers.map(r => {
      const rp = m.retailer_prices[r];
      if (!rp) return '<td style="color:var(--text-muted)">—</td>';
      const mainPrice = rp.dc_price;
      const isLowest = r === m.lowest_retailer;
      const discStr = rp.discount_pct > 0 ? `<span class="discount-badge">-${rp.discount_pct}%</span>` : '';
      
      let priceHTML = '—';
      if (mainPrice !== null) {
        const origHTML = rp.price !== null && rp.price !== mainPrice ? `<br><del style="font-size:10px; color:var(--text-muted);">${formatPrice(rp.price)}</del>` : '';
        priceHTML = formatPrice(mainPrice) + origHTML;
      }
      return `<td class="price-cell ${isLowest ? 'lowest' : ''}">${priceHTML} ${discStr}</td>`;
    }).join('');

    return `<tr>
      <td><strong>${m.mpn}</strong></td>
      <td><span class="category-badge">${m.category}</span></td>
      <td>${ataHTML}</td>
      <td class="price-cell lg-price">${lgPrice} ${lgDiscount}</td>
      <td class="price-cell lowest">${lowestPrice}</td>
      <td><span class="retailer-name">${m.lowest_retailer || '—'}</span></td>
      ${retailerCells}
    </tr>`;
  }).join('');

  document.getElementById('tableBody').innerHTML = rows || '<tr><td colspan="99" class="empty-state">No matching models</td></tr>';
  document.getElementById('tableCount').textContent = `${models.length} models`;
  renderPagination(models.length);
}

function renderPagination(totalItems) {
  const totalPages = Math.ceil(totalItems / ITEMS_PER_PAGE) || 1;
  const container = document.getElementById('paginationControls');
  
  if (totalPages <= 1) {
    container.innerHTML = '';
    return;
  }

  let html = `<button class="pagination-btn" ${currentPage === 1 ? 'disabled' : ''} onclick="changePage(${currentPage - 1})">Prev</button>`;
  
  let startPage = Math.max(1, currentPage - 2);
  let endPage = Math.min(totalPages, startPage + 4);
  if (endPage - startPage < 4) {
    startPage = Math.max(1, endPage - 4);
  }

  if (startPage > 1) {
    html += `<button class="pagination-btn" onclick="changePage(1)">1</button>`;
    if (startPage > 2) html += `<span style="color:var(--text-muted);">...</span>`;
  }

  for (let i = startPage; i <= endPage; i++) {
    html += `<button class="pagination-btn ${i === currentPage ? 'active' : ''}" onclick="changePage(${i})">${i}</button>`;
  }

  if (endPage < totalPages) {
    if (endPage < totalPages - 1) html += `<span style="color:var(--text-muted);">...</span>`;
    html += `<button class="pagination-btn" onclick="changePage(${totalPages})">${totalPages}</button>`;
  }

  html += `<button class="pagination-btn" ${currentPage === totalPages ? 'disabled' : ''} onclick="changePage(${currentPage + 1})">Next</button>`;
  
  container.innerHTML = html;
}

window.changePage = function(page) {
  currentPage = page;
  renderCurrentCountry();
  const scrollEl = document.querySelector('.table-scroll');
  if (scrollEl) scrollEl.scrollTop = 0;
}

// ── Charts ─────────────────────────────────────────────
function renderCharts(cd, models) {
  const ataModels = models.filter(m => m.ata !== null);

  // ATA Distribution Histogram
  const bins = { '<80': 0, '80-90': 0, '90-100': 0, '100-110': 0, '110-120': 0, '120-150': 0, '150+': 0 };
  ataModels.forEach(m => {
    if (m.ata < 80) bins['<80']++;
    else if (m.ata < 90) bins['80-90']++;
    else if (m.ata < 100) bins['90-100']++;
    else if (m.ata < 110) bins['100-110']++;
    else if (m.ata < 120) bins['110-120']++;
    else if (m.ata < 150) bins['120-150']++;
    else bins['150+']++;
  });

  if (ataChartInstance) ataChartInstance.destroy();
  const ctx1 = document.getElementById('ataChart').getContext('2d');
  ataChartInstance = new Chart(ctx1, {
    type: 'bar',
    data: {
      labels: Object.keys(bins),
      datasets: [{
        label: 'Models',
        data: Object.values(bins),
        backgroundColor: ['#3b82f6','#3b82f6','#10b981','#10b981','#f59e0b','#ef4444','#ef4444'],
        borderRadius: 6,
        barPercentage: 0.7,
      }]
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8', font: { size: 11 } } },
        y: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8', font: { size: 11 } } }
      }
    }
  });

  // Retailer Avg Price Chart (Use D/C price)
  const retailers = cd.retailers || [];
  const retailerAvgs = retailers.map(r => {
    const prices = models.filter(m => m.retailer_prices[r])
      .map(m => m.retailer_prices[r].dc_price)
      .filter(p => p !== null);
    return prices.length ? (prices.reduce((a, b) => a + b, 0) / prices.length) : 0;
  });

  // Also include LG store avg (Use D/C price)
  const lgPrices = models.filter(m => m.lg_dc_price !== null).map(m => m.lg_dc_price);
  const lgAvg = lgPrices.length ? lgPrices.reduce((a, b) => a + b, 0) / lgPrices.length : 0;

  const labels = [cd.lg_store, ...retailers.map(r => shortName(r))];
  const values = [lgAvg, ...retailerAvgs];
  const colors = ['#a855f7', ...retailers.map(() => '#6366f1')];

  if (retailerChartInstance) retailerChartInstance.destroy();
  const ctx2 = document.getElementById('retailerChart').getContext('2d');
  retailerChartInstance = new Chart(ctx2, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: `Avg Price (${cd.currency})`,
        data: values.map(v => Math.round(v)),
        backgroundColor: colors,
        borderRadius: 6,
        barPercentage: 0.6,
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8', font: { size: 11 }, callback: v => formatPrice(v) } },
        y: { grid: { display: false }, ticks: { color: '#94a3b8', font: { size: 11 } } }
      }
    }
  });
}

// ── Helpers ─────────────────────────────────────────────
function getATAClass(ata) {
  if (ata === null || isNaN(ata)) return '';
  if (ata >= 120) return 'danger';
  if (ata >= 110) return 'warning';
  if (ata >= 90) return 'normal';
  return 'low';
}

function formatPrice(n) {
  if (n === null || n === undefined) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

function shortName(retailer) {
  return retailer.replace('.com', '').replace('.co.za', '').replace('.sa', '').replace('.com.tr', '').replace('.co', '');
}
