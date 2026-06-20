// public/js/admin.js
(function () {
  const socket = io();

  const themeToggle = document.getElementById('themeToggle');
  function applyTheme(dark) {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('id_theme_admin', dark ? 'dark' : 'light');
  }
  applyTheme(localStorage.getItem('id_theme_admin') === 'dark');
  themeToggle.addEventListener('click', () => applyTheme(!document.documentElement.classList.contains('dark')));

  let token = localStorage.getItem('id_admin_token') || null;
  const loginScreen = document.getElementById('loginScreen');
  const dashboard = document.getElementById('dashboard');

  function showDashboard() {
    loginScreen.classList.add('hidden');
    dashboard.classList.remove('hidden');
  }
  function showLogin() {
    loginScreen.classList.remove('hidden');
    dashboard.classList.add('hidden');
  }

  // ---------- Login ----------
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('adminUser').value.trim();
    const password = document.getElementById('adminPass').value;
    const errEl = document.getElementById('loginError');
    errEl.classList.add('hidden');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!data.success) {
        errEl.textContent = data.message || 'Invalid credentials.';
        errEl.classList.remove('hidden');
        return;
      }
      token = data.token;
      localStorage.setItem('id_admin_token', token);
      authenticate();
    } catch (err) {
      errEl.textContent = 'Could not reach server.';
      errEl.classList.remove('hidden');
    }
  });

  function authenticate() {
    socket.emit('admin:authenticate', { token }, (res) => {
      if (!res || !res.success) {
        localStorage.removeItem('id_admin_token');
        token = null;
        showLogin();
        return;
      }
      showDashboard();
      renderSnapshot(res.snapshot);
    });
  }

  socket.on('connect', () => {
    if (token) authenticate();
  });

  // ---------- Controls ----------
  function emitAdmin(event, payload = {}) {
    socket.emit(event, { token, ...payload });
  }

  document.getElementById('startQuizBtn').addEventListener('click', () => emitAdmin('admin:startQuiz'));
  document.getElementById('startRoundBtn').addEventListener('click', () => emitAdmin('admin:startRound'));
  document.getElementById('endRoundBtn').addEventListener('click', () => emitAdmin('admin:endRound'));
  document.getElementById('pauseBtn').addEventListener('click', () => emitAdmin('admin:pauseRound'));
  document.getElementById('resumeBtn').addEventListener('click', () => emitAdmin('admin:resumeRound'));
  document.getElementById('addTimeBtn').addEventListener('click', () => emitAdmin('admin:addTime', { seconds: 15 }));
  document.getElementById('nextBtn').addEventListener('click', () => emitAdmin('admin:nextQuestion'));
  document.getElementById('showLbBtn').addEventListener('click', () => emitAdmin('admin:showLeaderboard'));
  document.getElementById('hideLbBtn').addEventListener('click', () => emitAdmin('admin:hideLeaderboard'));
  document.getElementById('exportBtn').addEventListener('click', () => {
    window.open(`/api/admin/export?token=${encodeURIComponent(token)}`, '_blank');
  });
  document.getElementById('resetBtn').addEventListener('click', () => {
    if (confirm('Reset the entire quiz? This clears all participants and scores.')) {
      emitAdmin('admin:resetQuiz');
    }
  });

  // ---------- State rendering ----------
  socket.on('admin:state', (snapshot) => renderSnapshot(snapshot));
  socket.on('admin:analytics', (analytics) => renderAnalytics(analytics));
  socket.on('timer:tick', ({ remaining }) => {
    document.getElementById('timerDisplay').textContent = remaining;
  });
  socket.on('lobby:update', ({ count, participants }) => {
    document.getElementById('participantCount').textContent = count;
    document.getElementById('participantList').innerHTML = participants
      .map((p) => `<div>• ${escapeHtml(p.name)}</div>`)
      .join('');
  });

  function renderSnapshot(snapshot) {
    if (!snapshot) return;
    const { state, question, analytics, participantCount, participants, leaderboard } = snapshot;

    document.getElementById('statusLine').textContent = `Status: ${state.status}`;
    document.getElementById('curIndex').textContent = state.currentIndex >= 0 ? state.currentIndex + 1 : 0;
    document.getElementById('curTotal').textContent = state.totalQuestions;
    document.getElementById('timerDisplay').textContent = state.timerRemaining;

    document.getElementById('participantCount').textContent = participantCount;
    document.getElementById('participantList').innerHTML = participants
      .map((p) => `<div>${p.connected ? '●' : '○'} ${escapeHtml(p.name)} <span class="font-mono text-xs">(${p.score})</span></div>`)
      .join('');

    if (question) {
      document.getElementById('curYear').style.display = 'inline-block';
      document.getElementById('curYear').textContent = question.year;
      document.getElementById('curTitle').textContent = question.title;
      document.getElementById('curScenario').textContent = question.scenario;
    } else {
      document.getElementById('curYear').style.display = 'none';
      document.getElementById('curTitle').textContent = 'No question active';
      document.getElementById('curScenario').textContent = '';
    }

    if (analytics) renderAnalytics(analytics);
    renderAdminLeaderboard(leaderboard);
  }

  const colorMap = { A: 'var(--saffron)', B: 'var(--navy)', C: 'var(--ashoka-green)', D: 'var(--maroon)' };

  function renderAnalytics(analytics) {
    document.getElementById('respondedCount').textContent = analytics.responded || 0;
    const wrap = document.getElementById('analyticsBars');
    wrap.innerHTML = ['A', 'B', 'C', 'D']
      .map((key) => {
        const pct = analytics.percentages[key] || 0;
        const count = analytics.counts[key] || 0;
        return `
          <div>
            <div class="flex justify-between text-sm mb-1">
              <span class="font-medium">Option ${key}</span>
              <span class="text-soft">${count} (${pct}%)</span>
            </div>
            <div class="vote-bar-track"><div class="vote-bar-fill" style="width:${pct}%;background:${colorMap[key]};"></div></div>
          </div>`;
      })
      .join('');
  }

  function renderAdminLeaderboard(leaderboard) {
    const list = document.getElementById('adminLbList');
    if (!leaderboard || leaderboard.length === 0) {
      list.innerHTML = '<p class="text-xs text-soft">No scores yet.</p>';
      return;
    }
    list.innerHTML = leaderboard
      .map(
        (p, i) => `
        <div class="lb-row ${i === 0 ? 'rank-1' : ''}">
          <span class="lb-rank">#${i + 1}</span>
          <span class="font-medium truncate">${escapeHtml(p.name)}</span>
          <span class="font-mono font-semibold">${p.score}</span>
        </div>`
      )
      .join('');
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  if (token) authenticate();
})();
