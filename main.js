// main.js - Handles UI interactions, API calls, and basic session management

const API_BASE = 'http://127.0.0.1:5000/api'; 

// ---------------- Session / Auth (API-based) ----------------

async function getCurrentUser() {
  try {
    const response = await fetch(`${API_BASE}/user`, { credentials: 'include' });
    const data = await response.json();
    return data.email ? { email: data.email } : null;
  } catch (error) {
    console.error('Error fetching user:', error);
    return null;
  }
}

async function logout() {
  try {
    await fetch(`${API_BASE}/logout`, { method: 'POST', credentials: 'include' });
  } catch (error) {
    console.error('Logout error:', error);
  }
}

async function signup(email, password) {
  try {
    const response = await fetch(`${API_BASE}/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email, password })
    });
    if (!response.ok) {
      const err = await response.json().catch(()=>({msg: `HTTP ${response.status}`}));
      throw new Error(err.msg || err.error || 'Signup failed');
    }
    return await response.json();
  } catch (error) {
    console.error('Signup error:', error);
    alert(`Signup failed: ${error.message}`);
  }
}

async function login(email, password) {
  try {
    const response = await fetch(`${API_BASE}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email, password })
    });
    if (!response.ok) {
      const err = await response.json().catch(()=>({msg: `HTTP ${response.status}`}));
      throw new Error(err.msg || err.error || 'Login failed');
    }
    return await response.json();
  } catch (error) {
    console.error('Login error:', error);
    alert(`Login failed: ${error.message}`);
  }
}

// ---------------- Summaries (API-based) ----------------

async function getSummaryById(id) {
  try {
    const response = await fetch(`${API_BASE}/summaries/${id}`, { credentials: 'include' });
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.error('Error fetching summary:', error);
    return null;
  }
}

async function renderSummaries() {
  const grid = document.getElementById('summariesGrid');
  const noEl = document.getElementById('noSummaries');
  if (!grid || !noEl) return;
  
  try {
    const response = await fetch(`${API_BASE}/summaries`, { credentials: 'include' });
    if (!response.ok) { 
      if (response.status === 401) { window.location.href = 'login.html'; return; }
      throw new Error('Failed to fetch summaries');
    }
    
    const arr = await response.json();
    grid.innerHTML = '';
    
    if (!arr.length) { 
      noEl.style.display='block'; 
      return; 
    }
    
    noEl.style.display='none';
    arr.forEach(item => {
      const card = document.createElement('div');
      card.className = 'card small glass';
      // Fallback for missing summary (shouldn't happen but safe)
      const hasSummary = typeof item.summary === 'string' && item.summary.length > 0;
      const summarySnippet = hasSummary ? item.summary.slice(0,180) : 'Summary unavailable.';
      card.innerHTML = `
        <h4 style="margin:0 0 6px 0">${escapeHtml(item.title)}</h4>
        <p class="muted" style="font-size:14px; margin-bottom:8px">${escapeHtml(summarySnippet)}${hasSummary && item.summary.length>180?'...':''}</p>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <a class="btn ghost" href="summary.html?id=${item.id}">View Summary</a>
          <a class="btn primary" href="quiz.html?id=${item.id}">Take Quiz</a>
          <button class="btn ghost" onclick='downloadSummary(${item.id})'>Download</button>
        </div>
      `;
      grid.appendChild(card);
    });

  } catch (error) {
    console.error('Error rendering summaries:', error);
    grid.innerHTML = '<p class="error">Failed to load summaries. Please try logging in again.</p>';
    noEl.style.display='none';
  }
}


// Download functionality
async function downloadSummary(id){
  const s = await getSummaryById(id);
  if (!s) return alert('Not found');
  const content = `Title: ${s.title}\nDate: ${new Date(s.createdAt).toLocaleDateString()}\n\nSummary:\n${s.summary}\n\nTranscript (for reference):\n${s.transcript}`;
  
  const blob = new Blob([content], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); 
  a.href = url; 
  a.download = `${s.title.replace(/[^a-z0-9]/gi, '_')}-summary.txt`; 
  a.click(); 
  URL.revokeObjectURL(url);
}


// ---------------- Quiz modal (API-based) ----------------
let currentQuizData = null; // Store fetched quiz data globally for evaluation
let currentSummaryData = null;

async function openQuiz(id){
  const item = await getSummaryById(id);
  if (!item) return alert('Quiz not found');
  
  currentQuizData = item; // Store the fetched item data
  
  const modal = document.getElementById('quizModal');
  const title = document.getElementById('quizTitle');
  const qbox = document.getElementById('quizQuestions');
  const scoreEl = document.getElementById('quizScore');
  
  title.textContent = `Quiz — ${item.title}`;
  qbox.innerHTML = '';
  if (scoreEl) scoreEl.textContent = '';
  
  if (!item.quiz || item.quiz.length === 0) {
      qbox.innerHTML = '<p class="muted">No quiz available for this summary.</p>';
  } else {
    item.quiz.forEach(q=>{
      const div = document.createElement('div');
      div.style.marginBottom = '12px';
      // Use the quiz statement and ID from the fetched data
      div.innerHTML = `
        <div style="margin-bottom:6px;">${escapeHtml(q.statement)}</div>
        <label><input type="radio" name="q${q.id}" value="True"> True</label>
        <label style="margin-left:12px;"><input type="radio" name="q${q.id}" value="False"> False</label>
      `;
      qbox.appendChild(div);
    });
  }
  
  modal.setAttribute('aria-hidden','false');
}

function evaluateQuiz(){
  if (!currentQuizData || !currentQuizData.quiz) { 
    alert('Quiz data missing!'); 
    return; 
  }
  
  const qbox = document.getElementById('quizQuestions');
  let correct = 0, total = currentQuizData.quiz.length;
  
  currentQuizData.quiz.forEach(q => {
    // Check the selected radio button for this specific question
    const sel = qbox.querySelector(`input[name="q${q.id}"]:checked`);
    if (sel && sel.value.toLowerCase() === q.answer.toLowerCase()) correct++;
  });
  
  const scoreEl = document.getElementById('quizScore');
  if (scoreEl) {
    scoreEl.textContent = `Score: ${correct} / ${total}`;
  }

  // Persist attempt (modal flow)
  try {
    fetch(`${API_BASE}/quiz-attempts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ summary_id: currentQuizData.id, score: correct, total })
    }).then(()=>{
      if (scoreEl) scoreEl.textContent = `Score: ${correct} / ${total} (saved)`;
    }).catch(()=>{});
  } catch (_) {}
}

// Summary modal helpers
async function openSummary(id){
  const item = await getSummaryById(id);
  if (!item) return alert('Summary not found');
  
  currentSummaryData = item; // Store the fetched item data
  
  const modal = document.getElementById('summaryModal');
  const title = document.getElementById('summaryTitle');
  const content = document.getElementById('summaryContent');
  
  title.textContent = `Summary — ${item.title}`;
  content.innerHTML = `
    <p>${escapeHtml(item.summary)}</p>
    <p>Transcript: ${escapeHtml(item.transcript)}</p>
  `;
  
  modal.setAttribute('aria-hidden','false');
}

// Summary page renderer (targets #summaryPage)
async function renderSummaryPage(){
  const container = document.getElementById('summaryPage');
  if (!container) return;
  const idStr = new URLSearchParams(window.location.search).get('id');
  const id = parseInt(idStr || '0', 10);
  if (!id) { container.innerHTML = '<p class="error">Invalid summary ID.</p>'; return; }
  const item = await getSummaryById(id);
  if (!item) { container.innerHTML = '<p class="error">Summary not found.</p>'; return; }
  const body = escapeHtml(item.summary || 'No summary available.');
  container.innerHTML = `
    <div class="card solid">
      <h2 style="margin-bottom:8px;">${escapeHtml(item.title)}</h2>
      <p class="muted" style="margin:0 0 16px 0;">Generated summary</p>
      <div style="white-space:pre-wrap; line-height:1.6;">${body}</div>
      <div class="buttons" style="justify-content:flex-start; gap:10px; margin-top:16px;">
        <a class="btn primary" href="quiz.html?id=${item.id}">Take Quiz</a>
        <a class="btn ghost" href="dashboard.html">Back to Dashboard</a>
      </div>
    </div>
  `;
}

// Quiz page renderer (targets #quizPage)
async function renderQuizPage(){
  const wrap = document.getElementById('quizPage');
  if (!wrap) return;
  const idStr = new URLSearchParams(window.location.search).get('id');
  const id = parseInt(idStr || '0', 10);
  if (!id) { wrap.innerHTML = '<p class="error">Invalid quiz ID.</p>'; return; }
  const item = await getSummaryById(id);
  if (!item) { wrap.innerHTML = '<p class="error">Quiz not found.</p>'; return; }
  currentQuizData = item;
  const qs = (item.quiz || []).map(q => `
    <div class="card solid question-card">
      <div class="q-text">${escapeHtml(q.statement)}</div>
      <div class="q-opts">
        <label><input type="radio" name="q${q.id}" value="True"> True</label>
        <label><input type="radio" name="q${q.id}" value="False"> False</label>
      </div>
    </div>`).join('');
  wrap.innerHTML = `
    <div class="card solid">
      <h2 style="margin-bottom:8px;">${escapeHtml(item.title)}</h2>
      <p class="muted" style="margin:0 0 16px 0;">Answer the questions below</p>
      <div id="quizQuestionsPage" class="quiz-grid">${qs || '<p class="muted">No quiz available.</p>'}</div>
      <div id="quizScorePage" class="muted" style="margin-top:10px;"></div>
      <div class="buttons" style="justify-content:flex-start; gap:10px; margin-top:16px;">
        <button class="btn primary" id="submitQuizPage">Submit</button>
        <a class="btn ghost" href="summary.html?id=${item.id}">View Summary</a>
        <a class="btn ghost" href="dashboard.html">Back</a>
      </div>
    </div>
  `;
  const submitBtn = document.getElementById('submitQuizPage');
  if (submitBtn) submitBtn.addEventListener('click', evaluateQuizPage);
}

function evaluateQuizPage(){
  if (!currentQuizData || !currentQuizData.quiz) return;
  const qbox = document.getElementById('quizQuestionsPage');
  let correct = 0, total = currentQuizData.quiz.length;
  currentQuizData.quiz.forEach(q => {
    const sel = qbox.querySelector(`input[name="q${q.id}"]:checked`);
    if (sel && sel.value.toLowerCase() === q.answer.toLowerCase()) correct++;
  });
  const scoreEl = document.getElementById('quizScorePage');
  if (scoreEl) scoreEl.textContent = `Score: ${correct} / ${total}`;

  // Persist attempt (page flow)
  try {
    fetch(`${API_BASE}/quiz-attempts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ summary_id: currentQuizData.id, score: correct, total })
    }).then(()=>{
      if (scoreEl) scoreEl.textContent = `Score: ${correct} / ${total} (saved)`;
    }).catch(()=>{});
  } catch (_) {}
}

// ---------------- Upload/Processing (API-based) ----------------
async function mockProcessing(file, progBar, progText){
  // Keep the animated steps while the API call is running in the background
  return new Promise(resolve => {
    let p = 5;
    progBar.style.width = p + '%'; progText.textContent = 'Extracting audio...';
    const steps = [
      { delay: 700, text:'Transcribing audio...' },
      { delay: 900, text:'Cleaning transcript...' },
      { delay: 900, text:'Generating summary...' },
      { delay: 600, text:'Creating quiz...' },
    ];
    let i = 0;
    function step(){
      if (i >= steps.length){ progBar.style.width = '100%'; progText.textContent = 'Done'; setTimeout(resolve, 500); return; }
      p += 20;
      progBar.style.width = p + '%';
      progText.textContent = steps[i].text;
      setTimeout(()=>{ i++; step(); }, steps[i].delay);
    }
    setTimeout(step, 600);
  });
}

// ---------------- DOMContentLoaded Handler ----------------
document.addEventListener('DOMContentLoaded', async () => {
  // fill year spans
  document.querySelectorAll('[id^="year"]').forEach(el => el.textContent = new Date().getFullYear());

  const authLink = document.getElementById('auth-link');
  // Check auth state from API
  const currentUser = await getCurrentUser(); 
  
  if (authLink) {
    if (currentUser) {
      authLink.textContent = 'Logout';
      authLink.href = '#';
      authLink.onclick = async (e) => { 
        e.preventDefault(); 
        await logout(); 
        window.location.href = 'index.html'; 
      };
    } else {
      authLink.textContent = 'Login / Signup';
      authLink.href = 'login.html';
    }
  }
  
  // Upload page behavior
  const fileInput = document.getElementById('fileInput');
  const uploadForm = document.getElementById('uploadForm');
  const progressBox = document.getElementById('progressBox');
  const progressBar = document.getElementById('progressBar');
  const progressText = document.getElementById('progressText');
  const uploadMsg = document.getElementById('uploadMsg');
  const dropZone = document.getElementById('dropZone');
  const selectedFileEl = document.getElementById('selectedFile');
  const urlInput = document.getElementById('urlInput');


  if (uploadForm) {
    if (!currentUser) { 
      // If user is not logged in, show a message instead of the form
      uploadForm.innerHTML = '<p class="error">You must be logged in to upload content. <a href="login.html">Login here</a>.</p>';
    } else {
      // Setup Drag & Drop handlers
      if (dropZone && fileInput) {
        dropZone.addEventListener('click', () => fileInput.click());
        ['dragenter','dragover'].forEach(evt => dropZone.addEventListener(evt, (e)=>{ e.preventDefault(); dropZone.classList.add('drag'); }));
        ['dragleave','drop'].forEach(evt => dropZone.addEventListener(evt, (e)=>{ e.preventDefault(); dropZone.classList.remove('drag'); }));
        dropZone.addEventListener('drop', (e) => {
          if (e.dataTransfer.files && e.dataTransfer.files.length) {
            fileInput.files = e.dataTransfer.files;
            if (selectedFileEl) { selectedFileEl.style.display='block'; selectedFileEl.textContent = `Selected: ${fileInput.files[0].name}`; }
          }
        });
      }

      // Reflect file chosen via picker
      if (fileInput) {
        fileInput.addEventListener('change', () => {
          if (fileInput.files && fileInput.files.length && selectedFileEl) {
            selectedFileEl.style.display='block';
            selectedFileEl.textContent = `Selected: ${fileInput.files[0].name}`;
          }
        });
      }


      uploadForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const urlVal = urlInput ? urlInput.value.trim() : '';
        const files = fileInput.files;
        const haveFile = files && files.length > 0;
        if (!urlVal && !haveFile) { alert('Provide a URL or choose a file'); return; }
        const file = haveFile ? files[0] : null;

        // Reset and show progress box
        if (progressBox) { progressBox.style.display = 'block'; progressBar.style.width = '4%'; progressText.textContent = 'Starting upload...'; }
        uploadMsg.textContent = '';
        
        // Start the frontend processing animation while the actual upload runs
        mockProcessing(file, progressBar, progressText); 
        
        // --- ACTUAL API UPLOAD AND PROCESSING ---
        const formData = new FormData();
        if (urlVal) formData.append('url', urlVal);
        if (file) formData.append('file', file);
        
        try {
          const response = await fetch(`${API_BASE}/upload`, {
            method: 'POST',
            body: formData,
            credentials: 'include'
          });

          const result = await response.json();
          
          if (response.ok) {
            uploadMsg.textContent = `Processed "${file.name}" — summary saved to Dashboard. Redirecting...`;
            setTimeout(()=> window.location.href = 'dashboard.html', 1500);
          } else {
            uploadMsg.textContent = `Error: ${result.error || 'Failed to process file.'}`;
            progressBox.style.display = 'none';
          }
        } catch (error) {
          console.error('Upload failed:', error);
          uploadMsg.textContent = 'A network error occurred during upload. Check console for details.';
          progressBox.style.display = 'none';
        }
      });
    }
  }

  // Login behavior
  const loginForm = document.getElementById('loginForm');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('loginEmail').value.trim();
      const password = document.getElementById('loginPassword').value;
      const ok = await login(email, password);
      if (ok) window.location.href = 'dashboard.html';
      else document.getElementById('loginError').textContent = 'Invalid credentials';
    });
  }

  // Signup behavior
  const signupForm = document.getElementById('signupForm');
  if (signupForm) {
    signupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('signupEmail').value.trim();
      const password = document.getElementById('signupPassword').value;
      const res = await signup(email, password);
      if (res) window.location.href = 'dashboard.html';
      else document.getElementById('signupError').textContent = 'Signup failed.';
    });
  }

  // Dashboard: load summaries
  if (document.getElementById('summariesGrid')) {
    renderSummaries();
  }

  // Summary page renderer
  if (document.getElementById('summaryPage')) {
    renderSummaryPage();
  }

  // Quiz page renderer
  if (document.getElementById('quizPage')) {
    renderQuizPage();
  }

  // Quiz modal handlers
  const quizModal = document.getElementById('quizModal');
  const closeModal = document.getElementById('closeModal');
  const closeQuiz = document.getElementById('closeQuiz');
  const submitQuiz = document.getElementById('submitQuiz');
  if (closeModal) closeModal.addEventListener('click', ()=> toggleModal(false));
  if (closeQuiz) closeQuiz.addEventListener('click', ()=> toggleModal(false));
  if (submitQuiz) submitQuiz.addEventListener('click', evaluateQuiz);

  // Summary modal handlers
  const summaryModal = document.getElementById('summaryModal');
  const closeSummary = document.getElementById('closeSummary');
  const closeSummaryBtn = document.getElementById('closeSummaryBtn');
  if (closeSummary) closeSummary.addEventListener('click', ()=> toggleSummary(false));
  if (closeSummaryBtn) closeSummaryBtn.addEventListener('click', ()=> toggleSummary(false));

});


// ---------------- Utilities ----------------
function toggleModal(show){
  const modal = document.getElementById('quizModal');
  if (!modal) return;
  modal.setAttribute('aria-hidden', show ? 'false' : 'true');
}

function toggleSummary(show){
  const modal = document.getElementById('summaryModal');
  if (!modal) return;
  modal.setAttribute('aria-hidden', show ? 'false' : 'true');
}

function escapeHtml(s){ 
  if(!s) return ''; 
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;'); 
}