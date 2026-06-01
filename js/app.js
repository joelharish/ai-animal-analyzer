/* ================================================================
   STATE
================================================================ */
const VALID_MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'];
const _savedModel  = localStorage.getItem('aa_model');
if (_savedModel && !VALID_MODELS.includes(_savedModel)) {
  localStorage.removeItem('aa_model');
}

const S = {
  model: VALID_MODELS.includes(_savedModel) ? _savedModel : 'gemini-2.5-flash',
  theme: localStorage.getItem('aa_theme') || 'dark',
  file: null,
  result: null,
  settingsOpen: false,
  history: JSON.parse(localStorage.getItem('aa_hist') || '[]'),
  loadTimer: null,
};

const STEP_NAMES = ['Uploading Image', 'Detecting Species', 'Breed Analysis', 'Generating Report'];
const STEP_MSGS  = ['Sending image to server...', 'Identifying animal species...', 'Analyzing breed characteristics...', 'Generating comprehensive report...'];

/* ================================================================
   INIT
================================================================ */
function init() {
  document.documentElement.setAttribute('data-theme', S.theme);
  updateThemeIcon();

  document.querySelectorAll('.mopt').forEach(el => {
    el.classList.toggle('on', el.dataset.model === S.model);
  });

  renderHist();
}

/* ================================================================
   THEME
================================================================ */
document.getElementById('themeBtn').addEventListener('click', () => {
  S.theme = S.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', S.theme);
  localStorage.setItem('aa_theme', S.theme);
  updateThemeIcon();
});

function updateThemeIcon() {
  document.getElementById('themeIcon').className = S.theme === 'dark' ? 'fas fa-sun' : 'fas fa-moon';
}

/* ================================================================
   SETTINGS (model selection)
================================================================ */
function toggleSettings() {
  S.settingsOpen = !S.settingsOpen;
  document.getElementById('apiBody').classList.toggle('hide', !S.settingsOpen);
  document.getElementById('chevron').style.transform = S.settingsOpen ? '' : 'rotate(-90deg)';
}

function pickModel(el) {
  document.querySelectorAll('.mopt').forEach(e => e.classList.remove('on'));
  el.classList.add('on');
  S.model = el.dataset.model;
  localStorage.setItem('aa_model', S.model);
  toast(`Model switched to ${el.querySelector('.mn').textContent}`);
}

/* ================================================================
   FILE UPLOAD
================================================================ */
function onDragOver(e) { e.preventDefault(); document.getElementById('dropZone').classList.add('over'); }
function onDragLeave()  { document.getElementById('dropZone').classList.remove('over'); }
function onDrop(e) {
  e.preventDefault();
  document.getElementById('dropZone').classList.remove('over');
  if (e.dataTransfer.files[0]) processFile(e.dataTransfer.files[0]);
}
function onFileSelect(e) { if (e.target.files[0]) processFile(e.target.files[0]); }

function processFile(file) {
  const valid = ['image/jpeg', 'image/png', 'image/webp'];
  if (!valid.includes(file.type)) { showErr('Invalid file type. Please upload JPG, PNG, or WEBP.'); return; }
  if (file.size > 10 * 1024 * 1024) { showErr('File too large. Maximum size is 10 MB.'); return; }
  hideErr();
  S.file = file;

  const reader = new FileReader();
  reader.onload = e => showPreview(file, e.target.result);
  reader.readAsDataURL(file);
}

function showPreview(file, src) {
  document.getElementById('dropZone').style.display = 'none';
  document.getElementById('prevBox').classList.add('on');
  document.getElementById('resBox').classList.remove('on');
  document.getElementById('prevImg').src = src;
  document.getElementById('prevName').textContent = file.name;
  document.getElementById('prevType').textContent = file.type.replace('image/', '').toUpperCase();
  document.getElementById('prevSize').textContent = fmtSize(file.size);

  const img = new Image();
  img.onload = () => { document.getElementById('prevDim').textContent = `${img.width} × ${img.height} px`; };
  img.src = src;
}

function reset() {
  S.file = null; S.result = null;
  document.getElementById('fileIn').value = '';
  document.getElementById('dropZone').style.display = '';
  document.getElementById('prevBox').classList.remove('on');
  document.getElementById('loadBox').classList.remove('on');
  document.getElementById('resBox').classList.remove('on');
  clearInterval(S.loadTimer);
  hideErr();
}

/* ================================================================
   ANALYZE  — sends image to backend /api/analyze
================================================================ */
async function analyze() {
  if (!S.file) { showErr('Please upload an image first.'); return; }

  document.getElementById('prevBox').classList.remove('on');
  document.getElementById('resBox').classList.remove('on');
  document.getElementById('loadBox').classList.add('on');
  hideErr();
  startLoadAnim();

  try {
    const data = await callBackend();
    clearInterval(S.loadTimer);
    document.getElementById('loadBox').classList.remove('on');

    if (data.isAnimal === false) {
      S.file = null; S.result = null;
      document.getElementById('fileIn').value = '';
      document.getElementById('prevBox').classList.remove('on');
      document.getElementById('resBox').classList.remove('on');
      document.getElementById('dropZone').style.display = '';
      showErr('No Animals Detected In This Image');
      document.getElementById('errBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    S.result = data;
    saveHist(data);
    renderResults(data);
    document.getElementById('resBox').classList.add('on');
    setTimeout(() => document.getElementById('resBox').scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  } catch (err) {
    clearInterval(S.loadTimer);
    document.getElementById('loadBox').classList.remove('on');
    document.getElementById('prevBox').classList.add('on');
    showErr(err.message || 'Unexpected error. Please try again.');
  }
}

async function callBackend() {
  const formData = new FormData();
  formData.append('image', S.file);
  formData.append('model', S.model);

  const res = await fetch('/api/analyze', { method: 'POST', body: formData });

  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw new Error(e.error || `Server error ${res.status}`);
  }

  return res.json();
}

/* ================================================================
   LOADING ANIMATION
================================================================ */
function startLoadAnim() {
  const ids = ['ls1', 'ls2', 'ls3', 'ls4'];
  ids.forEach(id => { document.getElementById(id).className = 'lstep'; });
  document.getElementById(ids[0]).classList.add('active');
  document.getElementById('loadStatus').textContent = STEP_MSGS[0];
  let cur = 0;
  clearInterval(S.loadTimer);
  S.loadTimer = setInterval(() => {
    if (cur < ids.length - 1) {
      document.getElementById(ids[cur]).className = 'lstep done';
      document.getElementById(ids[cur]).innerHTML = `<i class="fas fa-check"></i> ${STEP_NAMES[cur]}`;
      cur++;
      document.getElementById(ids[cur]).classList.add('active');
      document.getElementById('loadStatus').textContent = STEP_MSGS[cur];
    } else {
      clearInterval(S.loadTimer);
    }
  }, 2200);
}

/* ================================================================
   RENDER RESULTS
================================================================ */
function renderResults(d) {
  const bc = d.breedCharacteristics || {};

  const resultImg = document.getElementById('resultImg');
  const previewSrc = document.getElementById('prevImg').src;
  if (previewSrc) {
    resultImg.src = previewSrc;
    resultImg.classList.add('on');
  }

  document.getElementById('rName').textContent  = d.animalName     || 'Unknown Animal';
  document.getElementById('rSci').textContent   = d.scientificName || '';
  document.getElementById('rBreed').textContent = d.breed          || 'Unknown';

  const conf = parseInt(d.confidence) || 0;
  document.getElementById('confRing').style.setProperty('--p', conf);
  document.getElementById('confVal').textContent = conf + '%';

  document.getElementById('statsGrid').innerHTML =
    sc('🐾', 'Size', bc.size || 'N/A') +
    sc('⚖️', 'Weight', bc.weight || 'N/A') +
    sc('⏳', 'Lifespan', bc.lifespan || 'N/A') +
    sc('🌍', 'Origin', bc.origin || 'N/A') +
    sc('😊', 'Temperament', (bc.temperament || 'N/A').split(',')[0].trim());

  renderBreed(d);
  renderTrain(d);
  renderGrowth(d);
  renderBreed2(d);
  renderHealth(d);
  renderFacts(d);

  tab('breed', document.querySelector('.tbtn'));
}

function sc(emoji, label, value) {
  return `<div class="sc"><div class="si">${emoji}</div><div class="sl">${label}</div><div class="sv">${value}</div></div>`;
}

function renderBreed(d) {
  const bc = d.breedCharacteristics || {};
  document.getElementById('tp-breed').innerHTML = `
    <div class="iblock">
      <div class="iblock-title"><i class="fas fa-info-circle"></i> About This Breed</div>
      <p class="itext">${bc.description || 'No description available.'}</p>
    </div>
    <div class="two-col">
      <div class="iblock">
        <div class="iblock-title"><i class="fas fa-ruler"></i> Physical Stats</div>
        <ul class="ilist">
          <li><i class="fas fa-expand-arrows-alt"></i><span><strong>Size:</strong> ${bc.size||'N/A'}</span></li>
          <li><i class="fas fa-weight"></i><span><strong>Weight:</strong> ${bc.weight||'N/A'}</span></li>
          <li><i class="fas fa-hourglass-half"></i><span><strong>Lifespan:</strong> ${bc.lifespan||'N/A'}</span></li>
          <li><i class="fas fa-map-marker-alt"></i><span><strong>Origin:</strong> ${bc.origin||'N/A'}</span></li>
        </ul>
      </div>
      <div class="iblock">
        <div class="iblock-title"><i class="fas fa-heart"></i> Temperament</div>
        <div class="tags">
          ${(bc.temperament||'').split(',').map(t => `<span class="tag tg">${t.trim()}</span>`).join('')}
        </div>
      </div>
    </div>`;
}

function renderTrain(d) {
  const tg = d.trainingGuide || {};
  const diff = (tg.difficulty || 'medium').toLowerCase();
  const diffIcon = diff === 'easy' ? 'smile' : diff === 'hard' ? 'fire' : 'star';
  document.getElementById('tp-train').innerHTML = `
    <div class="iblock">
      <div class="iblock-title"><i class="fas fa-signal"></i> Training Overview</div>
      <div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;margin-bottom:14px">
        <div><div style="font-size:.72rem;color:var(--tm);margin-bottom:4px">DIFFICULTY</div>
          <div class="diff diff-${diff}"><i class="fas fa-${diffIcon}"></i> ${tg.difficulty||'Medium'}</div></div>
        <div><div style="font-size:.72rem;color:var(--tm);margin-bottom:4px">SESSION DURATION</div>
          <div class="tag tb">${tg.duration||'15–30 min'}</div></div>
      </div>
    </div>
    <div class="two-col">
      <div class="iblock">
        <div class="iblock-title"><i class="fas fa-lightbulb"></i> Training Tips</div>
        <ul class="ilist">${(tg.tips||[]).map(t=>`<li><i class="fas fa-check-circle"></i><span>${t}</span></li>`).join('')}</ul>
      </div>
      <div class="iblock">
        <div class="iblock-title"><i class="fas fa-terminal"></i> Commands to Teach</div>
        <div class="tags">${(tg.commands||[]).map(c=>`<span class="tag tg">${c}</span>`).join('')}</div>
      </div>
    </div>`;
}

function renderGrowth(d) {
  const gf = d.growthAndFeeding || {};
  const fp = gf.feedingPlan || {};
  document.getElementById('tp-growth').innerHTML = `
    <div class="iblock">
      <div class="iblock-title"><i class="fas fa-chart-line"></i> Growth Stages</div>
      <ul class="ilist">${(gf.growthStages||[]).map((s,i)=>`<li><i class="fas fa-circle-dot"></i><span><strong>Stage ${i+1}:</strong> ${s}</span></li>`).join('')}</ul>
    </div>
    <div class="two-col">
      <div class="iblock">
        <div class="iblock-title"><i class="fas fa-utensils"></i> Feeding Plan</div>
        <ul class="ilist">
          <li><i class="fas fa-leaf"></i><span><strong>Diet:</strong> ${fp.type||'N/A'}</span></li>
          <li><i class="fas fa-clock"></i><span><strong>Frequency:</strong> ${fp.frequency||'N/A'}</span></li>
          <li><i class="fas fa-balance-scale"></i><span><strong>Amount:</strong> ${fp.amount||'N/A'}</span></li>
        </ul>
      </div>
      <div class="iblock">
        <div class="iblock-title"><i class="fas fa-apple-alt"></i> Nutrition Tips</div>
        <ul class="ilist">${(gf.nutritionTips||[]).map(t=>`<li><i class="fas fa-check-circle"></i><span>${t}</span></li>`).join('')}</ul>
      </div>
    </div>`;
}

function renderBreed2(d) {
  const bi = d.breedingInfo || {};
  document.getElementById('tp-breed2').innerHTML = `
    <div class="iblock">
      <div class="iblock-title"><i class="fas fa-info-circle"></i> Key Breeding Data</div>
      <div class="stats-grid" style="margin-bottom:18px">
        ${sc('🎂','Mating Age', bi.matingAge||'N/A')}
        ${sc('🤰','Gestation',  bi.gestationPeriod||'N/A')}
        ${sc('🐣','Litter Size',bi.litterSize||'N/A')}
        ${sc('🌸','Season',     bi.breedingSeason||'N/A')}
      </div>
    </div>
    <div class="iblock">
      <div class="iblock-title"><i class="fas fa-lightbulb"></i> Breeding Tips</div>
      <ul class="ilist">${(bi.breedingTips||[]).map(t=>`<li><i class="fas fa-heart"></i><span>${t}</span></li>`).join('')}</ul>
    </div>`;
}

function renderHealth(d) {
  const diseases = d.diseases || [];
  document.getElementById('tp-health').innerHTML = `
    <div class="iblock">
      <div class="iblock-title"><i class="fas fa-shield-alt"></i> Common Diseases &amp; Conditions</div>
      ${diseases.map(dis => `
        <div class="dis-card">
          <div class="dis-name"><i class="fas fa-virus"></i>${dis.name}</div>
          <div class="dis-grid">
            <div>
              <div class="dfl">Symptoms</div>
              <div class="dfv">${(dis.symptoms||[]).map(s=>`<span class="tag tgo" style="display:inline-block;margin:2px">${s}</span>`).join('')}</div>
            </div>
            <div>
              <div class="dfl">Treatment</div>
              <div class="dfv">${dis.treatment||'Consult a veterinarian.'}</div>
            </div>
            <div>
              <div class="dfl">Prevention</div>
              <div class="dfv">${dis.prevention||'Regular veterinary check-ups.'}</div>
            </div>
          </div>
        </div>`).join('')}
    </div>`;
}

function renderFacts(d) {
  const facts = d.funFacts || [];
  document.getElementById('tp-facts').innerHTML = `
    <div class="iblock">
      <div class="iblock-title"><i class="fas fa-star"></i> Fascinating Facts</div>
      <div class="facts-grid">
        ${facts.map((f,i)=>`<div class="fact-card"><div class="fact-n">${i+1}</div><div class="fact-t">${f}</div></div>`).join('')}
      </div>
    </div>`;
}

/* ================================================================
   TABS
================================================================ */
function tab(id, btn) {
  document.querySelectorAll('.tpane').forEach(p => p.classList.remove('on'));
  document.querySelectorAll('.tbtn').forEach(b => b.classList.remove('on'));
  document.getElementById('tp-' + id).classList.add('on');
  btn.classList.add('on');
}

/* ================================================================
   HISTORY
================================================================ */
function saveHist(data) {
  const imgSrc = document.getElementById('prevImg').src;
  const entry = {
    id: Date.now(),
    animalName: data.animalName,
    breed: data.breed,
    confidence: data.confidence,
    img: imgSrc.length > 200000 ? '' : imgSrc,
    ts: new Date().toISOString(),
    data
  };
  S.history.unshift(entry);
  if (S.history.length > 15) S.history = S.history.slice(0, 15);
  try { localStorage.setItem('aa_hist', JSON.stringify(S.history)); } catch {
    S.history = S.history.slice(0, 5);
    try { localStorage.setItem('aa_hist', JSON.stringify(S.history)); } catch {}
  }
  renderHist();
}

function renderHist() {
  const cont = document.getElementById('histCont');
  const clearBtn = document.getElementById('clearBtn');
  if (!S.history.length) {
    clearBtn.classList.add('hidden');
    cont.innerHTML = `<div class="empty-hist"><i class="fas fa-history"></i><p>No analyses yet. Upload an animal image to get started!</p></div>`;
    return;
  }
  clearBtn.classList.remove('hidden');
  cont.innerHTML = `<div class="hist-grid">${S.history.map(e => `
    <div class="hcard" onclick="loadHist(${e.id})">
      ${e.img
        ? `<img src="${e.img}" alt="${e.animalName}" onerror="this.style.display='none'">`
        : `<div style="aspect-ratio:4/3;background:var(--bg2);display:flex;align-items:center;justify-content:center;color:var(--tm);font-size:2rem"><i class="fas fa-paw"></i></div>`}
      <div class="hcard-info">
        <div class="hc-name">${e.animalName || 'Unknown'}</div>
        <div class="hc-breed">${e.breed || ''}</div>
        <div class="hc-conf">${e.confidence || '?'}% confidence</div>
        <div class="hc-time"><i class="fas fa-clock"></i>${fmtTime(e.ts)}</div>
      </div>
    </div>`).join('')}</div>`;
}

function loadHist(id) {
  const entry = S.history.find(h => h.id === id);
  if (!entry) return;
  S.result = entry.data;
  if (entry.img) document.getElementById('prevImg').src = entry.img;
  document.getElementById('dropZone').style.display = 'none';
  document.getElementById('prevBox').classList.add('on');
  renderResults(entry.data);
  document.getElementById('resBox').classList.add('on');
  setTimeout(() => document.getElementById('resBox').scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
}

function clearHist() {
  if (!confirm('Clear all analysis history?')) return;
  S.history = [];
  localStorage.removeItem('aa_hist');
  renderHist();
}

/* ================================================================
   DOWNLOAD REPORT
================================================================ */
function dlReport() {
  if (!S.result) return;
  const d = S.result;
  const bc = d.breedCharacteristics || {};
  const tg = d.trainingGuide || {};
  const gf = d.growthAndFeeding || {};
  const fp = gf.feedingPlan || {};
  const bi = d.breedingInfo || {};

  const txt = `
╔══════════════════════════════════════════════╗
║         AI ANIMAL ANALYZER REPORT           ║
║         Generated: ${new Date().toLocaleString().padEnd(25)}║
╚══════════════════════════════════════════════╝

▶ ANIMAL IDENTIFICATION
  Name:           ${d.animalName}
  Scientific:     ${d.scientificName}
  Breed:          ${d.breed}
  AI Confidence:  ${d.confidence}%

▶ BREED CHARACTERISTICS
  Size:       ${bc.size}
  Weight:     ${bc.weight}
  Lifespan:   ${bc.lifespan}
  Origin:     ${bc.origin}
  Temperament:${bc.temperament}

  ${bc.description}

▶ TRAINING GUIDE
  Difficulty: ${tg.difficulty}   Duration: ${tg.duration}
  Tips:
${(tg.tips||[]).map((t,i)=>`    ${i+1}. ${t}`).join('\n')}
  Commands: ${(tg.commands||[]).join(', ')}

▶ GROWTH & FEEDING
  Stages:
${(gf.growthStages||[]).map((s,i)=>`    Stage ${i+1}: ${s}`).join('\n')}
  Diet: ${fp.type}
  Frequency: ${fp.frequency}   Amount: ${fp.amount}
  Nutrition Tips:
${(gf.nutritionTips||[]).map((t,i)=>`    ${i+1}. ${t}`).join('\n')}

▶ BREEDING
  Mating Age: ${bi.matingAge}    Gestation: ${bi.gestationPeriod}
  Litter Size: ${bi.litterSize}  Season: ${bi.breedingSeason}
  Tips:
${(bi.breedingTips||[]).map((t,i)=>`    ${i+1}. ${t}`).join('\n')}

▶ COMMON DISEASES
${(d.diseases||[]).map(dis=>`
  ◆ ${dis.name}
    Symptoms:   ${(dis.symptoms||[]).join(', ')}
    Treatment:  ${dis.treatment}
    Prevention: ${dis.prevention}`).join('\n')}

▶ FUN FACTS
${(d.funFacts||[]).map((f,i)=>`  ${i+1}. ${f}`).join('\n')}

══════════════════════════════════════════════
Report by AI Animal Analyzer
`.trim();

  const blob = new Blob([txt], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(d.animalName||'animal').replace(/\s+/g,'_')}_report.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ================================================================
   UTILS
================================================================ */
function showErr(msg) {
  const box = document.getElementById('errBox');
  document.getElementById('errMsg').textContent = msg;
  box.classList.add('on');
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function hideErr() { document.getElementById('errBox').classList.remove('on'); }

function fmtSize(b) {
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
  return (b / 1048576).toFixed(1) + ' MB';
}

function fmtTime(iso) {
  const d = new Date(iso), now = new Date(), diff = now - d;
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return Math.floor(diff / 60000) + ' min ago';
  if (diff < 86400000) return Math.floor(diff / 3600000) + ' hr ago';
  return d.toLocaleDateString();
}

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

/* ================================================================
   BOOT
================================================================ */
init();
