// ========================================================
// CareerPilot AI — Interactive Client Application
// ========================================================

const state = {
  status: {},
  jobs: [],
  profile: {},
  config: {},
  filter: 'all',
  searchQuery: '',
  eventSource: null
};

// ─── Utilities ─────────────────────────────────────────────────────────────
function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <span>${type === 'success' ? '✅' : type === 'error' ? '❌' : 'ℹ️'}</span>
    <div>${message}</div>
  `;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

function stripAnsi(str) {
  // Simple regex to clean ANSI codes for HTML display
  return str.replace(/[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g, '');
}

function formatRelativeTime(dateStr) {
  if (!dateStr) return 'N/A';
  try {
    const d = new Date(dateStr);
    return d.toLocaleString('fr-FR', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return dateStr;
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ─── Theme Management ──────────────────────────────────────────────────────
function initTheme() {
  const saved = localStorage.getItem('ja_theme') || 'dark';
  setTheme(saved);

  document.getElementById('btnThemeToggle').addEventListener('click', () => {
    const current = document.body.classList.contains('light-theme') ? 'light' : 'dark';
    const next = current === 'dark' ? 'light' : 'dark';
    setTheme(next);
  });
}

function setTheme(theme) {
  if (theme === 'light') {
    document.body.classList.remove('dark-theme');
    document.body.classList.add('light-theme');
    document.getElementById('themeIcon').textContent = '🌙';
  } else {
    document.body.classList.remove('light-theme');
    document.body.classList.add('dark-theme');
    document.getElementById('themeIcon').textContent = '☀️';
  }
  localStorage.setItem('ja_theme', theme);
}

// ─── Tabs Navigation ───────────────────────────────────────────────────────
function initTabs() {
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabPanes = document.querySelectorAll('.tab-pane');

  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      tabPanes.forEach(p => p.classList.remove('active'));

      btn.classList.add('active');
      const targetId = btn.getAttribute('data-tab');
      const targetPane = document.getElementById(targetId);
      if (targetPane) targetPane.classList.add('active');

      if (targetId === 'tabJobs') loadJobs();
      if (targetId === 'tabProfile') loadProfile();
      if (targetId === 'tabSettings') loadConfig();
    });
  });
}

// ─── PDF Preview Modal ─────────────────────────────────────────────────────
function openPdfModal(url, title = 'Document Preview') {
  const modal = document.getElementById('pdfModal');
  const frame = document.getElementById('pdfFrame');
  const titleEl = document.getElementById('pdfModalTitle');
  const openTabBtn = document.getElementById('btnModalOpenTab');
  const downloadBtn = document.getElementById('btnModalDownload');

  titleEl.textContent = title;
  frame.src = url;
  openTabBtn.href = url;
  downloadBtn.href = `${url}?download=1`;

  modal.classList.remove('hidden');
}

function closePdfModal() {
  const modal = document.getElementById('pdfModal');
  const frame = document.getElementById('pdfFrame');
  frame.src = 'about:blank';
  modal.classList.add('hidden');
}

// ─── Live SSE Stream for Pipeline ──────────────────────────────────────────
function initLiveStream() {
  const term = document.getElementById('terminalOutput');
  const chkAutoScroll = document.getElementById('chkAutoScroll');
  const runPill = document.getElementById('pillRunStatus');
  const runDot = document.getElementById('runStatusDot');
  const runText = document.getElementById('runStatusText');
  const btnStart = document.getElementById('btnStartPipeline');
  const btnStop = document.getElementById('btnStopPipeline');

  if (state.eventSource) state.eventSource.close();

  const streamToken = sessionStorage.getItem('careerpilot_ui_token') || '';
  const streamUrl = streamToken ? `/api/run/stream?token=${encodeURIComponent(streamToken)}` : '/api/run/stream';
  const es = new EventSource(streamUrl);
  state.eventSource = es;

  es.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);

      if (data.type === 'log') {
        const cleaned = stripAnsi(data.line);
        term.textContent += cleaned;
        if (chkAutoScroll.checked) {
          term.scrollTop = term.scrollHeight;
        }
      }

      if (data.type === 'status') {
        const isRunning = data.status === 'running';

        if (isRunning) {
          runPill.className = 'status-pill run-badge running';
          runDot.className = 'dot dot-green';
          runText.textContent = data.details?.stage || 'Running...';
          btnStart.classList.add('hidden');
          btnStop.classList.remove('hidden');
        } else {
          runPill.className = 'status-pill run-badge';
          runDot.className = 'dot dot-gray';
          runText.textContent = 'Idle';
          btnStart.classList.remove('hidden');
          btnStop.classList.add('hidden');
          // Refresh metrics and jobs
          loadStatus();
          loadJobs();
        }
      }
    } catch (err) {
      console.error('SSE parse error:', err);
    }
  };

  es.onerror = () => {
    // SSE will automatically attempt reconnect
  };
}

// ─── Load Status & Metrics ─────────────────────────────────────────────────
async function loadStatus() {
  try {
    const res = await fetch('/api/status');
    const data = await res.json();
    state.status = data;

    // Update Header Pills
    const isOllama = data.ai_provider === 'ollama';
    const modelLabel = isOllama ? `Ollama (${data.ollama_model || 'mistral'})` : (data.gemini_model || 'gemini-3.5-flash');
    const lblAi = document.getElementById('lblAiModel') || document.getElementById('lblGeminiModel');
    if (lblAi) lblAi.textContent = modelLabel;

    const pillTg = document.getElementById('pillTelegram');
    pillTg.querySelector('.dot').className = `dot ${data.telegram_configured ? 'dot-green' : 'dot-red'}`;

    const pillFb = document.getElementById('pillFirebase');
    pillFb.querySelector('.dot').className = `dot ${data.firebase_configured ? 'dot-green' : 'dot-red'}`;

    // Update Metrics
    document.getElementById('valTotalJobs').textContent = data.metrics.total_processed || 0;
    document.getElementById('valMatchedJobs').textContent = data.metrics.matched_jobs || 0;
    document.getElementById('valPdfCount').textContent = data.metrics.pdf_count || 0;
    document.getElementById('tabJobsCount').textContent = data.metrics.total_processed || 0;

    const loc = data.job_location || 'Morocco';
    document.getElementById('valMarket').textContent = loc;

    // Update Active Target Roles Tags
    const tagsBox = document.getElementById('runnerTagsList');
    if (data.job_search_terms && data.job_search_terms.length > 0) {
      tagsBox.innerHTML = data.job_search_terms.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('');
    }
  } catch (err) {
    console.error('Failed to load status:', err);
  }
}

// ─── Load Jobs Tracker ─────────────────────────────────────────────────────
async function loadJobs() {
  const grid = document.getElementById('jobsGrid');
  try {
    const res = await fetch('/api/jobs');
    const data = await res.json();
    state.jobs = data.jobs || [];
    renderJobs();
  } catch (err) {
    grid.innerHTML = `<div class="empty-state">Failed to load applications: ${escapeHtml(err.message)}</div>`;
  }
}

function renderJobs() {
  const grid = document.getElementById('jobsGrid');
  let list = [...state.jobs];

  // Filter
  if (state.filter === 'matched') {
    list = list.filter(j => j.fit_score >= 60);
  } else if (state.filter === 'skipped') {
    list = list.filter(j => j.fit_score < 60 && j.fit_score >= 0);
  }

  // Search
  if (state.searchQuery) {
    const q = state.searchQuery.toLowerCase();
    list = list.filter(j => j.title.toLowerCase().includes(q) || j.company.toLowerCase().includes(q));
  }

  if (list.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <div class="empty-icon">🔍</div>
        <p>No job postings match your filter.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = list.map(job => {
    let badgeClass = 'score-skip';
    if (job.fit_score >= 80) badgeClass = 'score-high';
    else if (job.fit_score >= 65) badgeClass = 'score-mid';
    else if (job.fit_score >= 50) badgeClass = 'score-low';

    const hasDocs = job.has_cv || job.has_letter;

    return `
      <div class="job-card">
        <div>
          <div class="job-card-top">
            <span class="job-company">${escapeHtml(job.company)}</span>
            <span class="score-badge ${badgeClass}">${job.fit_score}%</span>
          </div>
          <h3 class="job-title">${escapeHtml(job.title)}</h3>
          <div class="job-meta">
            Processed: ${formatRelativeTime(job.processed_at)}
          </div>
        </div>

        <div class="job-actions">
          ${job.has_cv ? `
            <button class="btn btn-secondary btn-sm" onclick="openPdfModal('${job.cv_url}', 'CV — ${escapeHtml(job.company)}')">
              📄 View CV
            </button>
          ` : ''}
          ${job.has_letter ? `
            <button class="btn btn-secondary btn-sm" onclick="openPdfModal('${job.letter_url}', 'Lettre — ${escapeHtml(job.company)}')">
              ✉️ View Letter
            </button>
          ` : ''}
          ${!hasDocs ? (job.fit_score >= 60
            ? `<span class="text-muted text-sm">Documents unavailable${job.status === 'ERROR' || job.status === 'RETRYABLE' ? ` (${escapeHtml(job.status.toLowerCase())})` : ''}</span>`
            : '<span class="text-muted text-sm">Below threshold (no PDF)</span>') : ''}
        </div>
      </div>
    `;
  }).join('');
}

// ─── Master Profile Handlers ───────────────────────────────────────────────
async function loadProfile() {
  try {
    const res = await fetch('/api/profile');
    const data = await res.json();
    state.profile = data;

    const p = data.personal || {};
    document.getElementById('profName').value = p.name || '';
    document.getElementById('profHeadline').value = p.headline || '';
    document.getElementById('profEmail').value = p.email || '';
    document.getElementById('profPhone').value = p.phone || '';
    document.getElementById('profLocation').value = p.location || '';
    document.getElementById('profLinkedIn').value = p.linkedin || '';
    document.getElementById('profGitHub').value = p.github || '';

    const s = data.summary || {};
    document.getElementById('profSummaryFr').value = typeof s === 'object' ? (s.fr || '') : s;
    document.getElementById('profSummaryEn').value = typeof s === 'object' ? (s.en || '') : '';

    document.getElementById('profRawJson').value = JSON.stringify(data, null, 2);
  } catch (err) {
    showToast('Failed to load profile', 'error');
  }
}

async function saveProfile() {
  try {
    let profileData;
    // Check if user edited raw JSON
    const raw = document.getElementById('profRawJson').value.trim();
    try {
      profileData = JSON.parse(raw);
    } catch {
      profileData = state.profile || {};
    }

    if (!profileData.personal) profileData.personal = {};
    profileData.personal.name = document.getElementById('profName').value;
    profileData.personal.headline = document.getElementById('profHeadline').value;
    profileData.personal.email = document.getElementById('profEmail').value;
    profileData.personal.phone = document.getElementById('profPhone').value;
    profileData.personal.location = document.getElementById('profLocation').value;
    profileData.personal.linkedin = document.getElementById('profLinkedIn').value;
    profileData.personal.github = document.getElementById('profGitHub').value;

    profileData.summary = {
      fr: document.getElementById('profSummaryFr').value,
      en: document.getElementById('profSummaryEn').value
    };

    const res = await fetch('/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profileData)
    });

    if (res.ok) {
      showToast('Profile saved successfully!', 'success');
      loadProfile();
    } else {
      const err = await res.json();
      showToast(`Error: ${err.error}`, 'error');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ─── Settings & Configuration ──────────────────────────────────────────────
async function loadConfig() {
  try {
    const res = await fetch('/api/config');
    const data = await res.json();
    state.config = data;

    document.getElementById('cfgAiProvider').value = data.AI_PROVIDER || 'gemini';
    document.getElementById('cfgGeminiModel').value = data.GEMINI_MODEL || 'gemini-3.5-flash';
    document.getElementById('cfgSearchTerms').value = data.JOB_SEARCH_TERMS || '';
    document.getElementById('cfgLocation').value = data.JOB_LOCATION || 'Morocco';
    document.getElementById('cfgCountry').value = data.JOB_COUNTRY || 'morocco';
    document.getElementById('cfgLinkedInMode').value = data.AGENT_REACH_LINKEDIN_MODE || 'auto';
  } catch (err) {
    console.error('Failed to load config:', err);
  }
}

async function saveConfig(e) {
  e.preventDefault();
  const payload = {
    AI_PROVIDER: document.getElementById('cfgAiProvider').value,
    GEMINI_MODEL: document.getElementById('cfgGeminiModel').value,
    JOB_SEARCH_TERMS: document.getElementById('cfgSearchTerms').value,
    JOB_LOCATION: document.getElementById('cfgLocation').value,
    JOB_COUNTRY: document.getElementById('cfgCountry').value,
    AGENT_REACH_LINKEDIN_MODE: document.getElementById('cfgLinkedInMode').value
  };

  try {
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      showToast('Settings saved successfully!', 'success');
      loadStatus();
    } else {
      showToast('Failed to save settings', 'error');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ─── Event Listeners Initialization ────────────────────────────────────────
function initListeners() {
  // Slider values sync
  const sliderJobs = document.getElementById('inputMaxJobs');
  const lblJobs = document.getElementById('lblMaxJobsVal');
  sliderJobs.addEventListener('input', () => lblJobs.textContent = sliderJobs.value);

  const sliderScore = document.getElementById('inputMinScore');
  const lblScore = document.getElementById('lblMinScoreVal');
  sliderScore.addEventListener('input', () => lblScore.textContent = `${sliderScore.value}%`);

  // Start Pipeline
  const btnStart = document.getElementById('btnStartPipeline');
  const btnQuickRun = document.getElementById('btnQuickRun');

  async function startRun() {
    const maxJobs = sliderJobs.value;
    const minScore = sliderScore.value;

    try {
      const res = await fetch('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maxJobs, minScore })
      });
      const data = await res.json();
      if (res.ok) {
        showToast(`CareerPilot AI started (target: ${maxJobs} jobs)`, 'info');
      } else {
        showToast(data.error || 'Failed to start runner', 'error');
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  btnStart.addEventListener('click', startRun);
  btnQuickRun.addEventListener('click', () => {
    // Switch to runner tab and start
    document.querySelector('[data-tab="tabRunner"]').click();
    startRun();
  });

  // Stop Pipeline
  document.getElementById('btnStopPipeline').addEventListener('click', async () => {
    try {
      const res = await fetch('/api/stop', { method: 'POST' });
      if (res.ok) showToast('Stop signal sent to runner', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Clear Terminal
  document.getElementById('btnClearLogs').addEventListener('click', () => {
    document.getElementById('terminalOutput').textContent = '';
  });

  // Search & Filter Jobs
  document.getElementById('inputJobSearch').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderJobs();
  });

  document.querySelectorAll('.btn-filter').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.btn-filter').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.filter = btn.getAttribute('data-filter');
      renderJobs();
    });
  });

  // Modal Close
  document.getElementById('btnModalClose').addEventListener('click', closePdfModal);
  document.getElementById('pdfModal').addEventListener('click', (e) => {
    if (e.target.id === 'pdfModal') closePdfModal();
  });

  // Custom On-Demand Tailor Form
  document.getElementById('formCustomTailor').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btnSubmit = document.getElementById('btnCustomSubmit');
    const resultBox = document.getElementById('customResultBody');
    const badgeScore = document.getElementById('badgeResultScore');

    btnSubmit.disabled = true;
    btnSubmit.textContent = '⏳ Analyzing with AI & Rendering PDFs...';

    const payload = {
      title: document.getElementById('customJobTitle').value,
      company: document.getElementById('customCompany').value,
      location: document.getElementById('customLocation').value,
      url: document.getElementById('customJobUrl').value,
      description: document.getElementById('customJobDesc').value,
      sendTelegram: document.getElementById('customSendTelegram').checked
    };

    try {
      const res = await fetch('/api/tailor-single', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (res.ok) {
        showToast('Application successfully tailored!', 'success');
        badgeScore.textContent = `Fit Score: ${data.fit_score}%`;
        badgeScore.className = `badge ${data.fit_score >= 70 ? 'score-high' : 'score-mid'}`;

        resultBox.innerHTML = `
          <div class="analysis-block">
            <div class="analysis-title">Recruiter Match Summary</div>
            <p>${escapeHtml(data.match_summary) || 'ATS analysis completed.'}</p>
          </div>

          <div class="analysis-block">
            <div class="analysis-title">Matching Skills</div>
            <div class="keywords-pills">
              ${(data.matched_keywords || []).map(k => `<span class="kw-match">✓ ${escapeHtml(k)}</span>`).join('') || '<span class="text-muted">None listed</span>'}
            </div>
          </div>

          <div class="analysis-block">
            <div class="analysis-title">Missing Skills</div>
            <div class="keywords-pills">
              ${(data.missing_keywords || []).map(k => `<span class="kw-miss">✕ ${escapeHtml(k)}</span>`).join('') || '<span class="text-muted">None detected</span>'}
            </div>
          </div>

          <div class="runner-actions mt-4">
            <button class="btn btn-primary" onclick="openPdfModal('${data.cv_url}', 'CV — ${escapeHtml(payload.company)}')">
              📄 View Tailored CV
            </button>
            <button class="btn btn-secondary" onclick="openPdfModal('${data.letter_url}', 'Lettre — ${escapeHtml(payload.company)}')">
              ✉️ View Cover Letter
            </button>
          </div>
        `;
        loadStatus();
      } else {
        showToast(data.error || 'Tailoring failed', 'error');
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btnSubmit.disabled = false;
      btnSubmit.textContent = '🚀 Generate Tailored Application';
    }
  });

  // Profile Save
  document.getElementById('btnSaveProfile').addEventListener('click', saveProfile);

  // Profile Preview
  document.getElementById('btnPreviewDocuments').addEventListener('click', async () => {
    const btn = document.getElementById('btnPreviewDocuments');
    btn.disabled = true;
    btn.textContent = 'Generating Previews...';
    try {
      const res = await fetch('/api/generate-preview', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        openPdfModal(data.cv_pdf_url, 'Master Profile CV Preview');
      } else {
        showToast(`Preview failed: ${data.error}`, 'error');
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '👁️ Preview Current CV & Letter';
    }
  });

  // Settings Save
  document.getElementById('formSettings').addEventListener('submit', saveConfig);

  // Diagnostics: Test Ollama
  const btnTestOllama = document.getElementById('btnTestOllama');
  if (btnTestOllama) {
    btnTestOllama.addEventListener('click', async () => {
      const statusEl = document.getElementById('diagOllamaStatus');
      statusEl.textContent = 'Testing Ollama service...';
      try {
        const res = await fetch('/api/test/ollama', { method: 'POST' });
        const data = await res.json();
        if (res.ok) {
          statusEl.innerHTML = `<span class="text-accent">✅ Connected! Model: ${escapeHtml(data.model)} (${data.latency}ms)</span>`;
          showToast('Local Ollama connection verified!', 'success');
        } else {
          statusEl.innerHTML = `<span class="text-danger">❌ Error: ${escapeHtml(data.error)}</span>`;
          showToast('Ollama test failed', 'error');
        }
      } catch (err) {
        statusEl.textContent = `❌ ${err.message}`;
      }
    });
  }

  // Diagnostics: Test Gemini
  document.getElementById('btnTestGemini').addEventListener('click', async () => {
    const statusEl = document.getElementById('diagGeminiStatus');
    statusEl.textContent = 'Testing connection...';
    try {
      const res = await fetch('/api/test/gemini', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        statusEl.innerHTML = `<span class="text-accent">✅ Connected! Latency: ${data.latency}ms (${data.model})</span>`;
        showToast('Gemini connection verified!', 'success');
      } else {
        statusEl.innerHTML = `<span class="text-danger">❌ Error: ${escapeHtml(data.error)}</span>`;
        showToast('Gemini test failed', 'error');
      }
    } catch (err) {
      statusEl.textContent = `❌ ${err.message}`;
    }
  });

  // Diagnostics: Test Telegram
  document.getElementById('btnTestTelegram').addEventListener('click', async () => {
    const statusEl = document.getElementById('diagTelegramStatus');
    statusEl.textContent = 'Sending ping to Telegram...';
    try {
      const res = await fetch('/api/test/telegram', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        statusEl.innerHTML = `<span class="text-accent">✅ Alert sent! Check your Telegram app.</span>`;
        showToast('Test alert sent to Telegram!', 'success');
      } else {
        statusEl.innerHTML = `<span class="text-danger">❌ Failed: ${escapeHtml(data.error)}</span>`;
        showToast(data.error || 'Telegram test failed', 'error');
      }
    } catch (err) {
      statusEl.textContent = `❌ ${err.message}`;
    }
  });
}

// ─── Authenticated Fetch Wrapper ────────────────────────────────────────────
const nativeFetch = window.fetch.bind(window);

async function authFetch(input, init = {}) {
  const headers = new Headers(init.headers || {});
  const token = sessionStorage.getItem('careerpilot_ui_token');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let response = await nativeFetch(input, { ...init, headers });
  if (response.status === 401) {
    const tokenInput = window.prompt('Enter the CareerPilot UI authentication token');
    if (!tokenInput) throw new Error('Authentication required');
    sessionStorage.setItem('careerpilot_ui_token', tokenInput);
    headers.set('Authorization', `Bearer ${tokenInput}`);
    response = await nativeFetch(input, { ...init, headers });
  }
  return response;
}

window.fetch = authFetch;

// ─── App Initialization ───────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  initTheme();
  initTabs();
  initListeners();
  initLiveStream();
  loadStatus();
});

// Expose helper to global window for inline onclicks
window.openPdfModal = openPdfModal;
