// public/js/app.js
(function () {
  const socket = io();

  // ---------- Theme ----------
  const themeToggle = document.getElementById('themeToggle');
  function applyTheme(dark) {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('id_theme', dark ? 'dark' : 'light');
  }
  applyTheme(localStorage.getItem('id_theme') === 'dark');
  themeToggle.addEventListener('click', () => {
    applyTheme(!document.documentElement.classList.contains('dark'));
  });

  // ---------- Screen management ----------
  const screens = {
    join: document.getElementById('screen-join'),
    lobby: document.getElementById('screen-lobby'),
    question: document.getElementById('screen-question'),
    results: document.getElementById('screen-results'),
    leaderboard: document.getElementById('screen-leaderboard'),
    final: document.getElementById('screen-final'),
  };
  function showScreen(name) {
    Object.entries(screens).forEach(([key, el]) => {
      el.classList.toggle('hidden', key !== name);
    });
  }

  let myParticipant = JSON.parse(localStorage.getItem('id_participant') || 'null');
  let currentQuestion = null;
  let hasAnsweredCurrent = false;
  let leaderboardOverlayActive = false;

  // ---------- Ashoka Chakra timer ----------
  const SPOKES = 24;
  function buildChakra(container) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    const cx = 50, cy = 50, rOuter = 44, rInner = 14;

    const rim = document.createElementNS(ns, 'circle');
    rim.setAttribute('cx', cx); rim.setAttribute('cy', cy); rim.setAttribute('r', rOuter);
    rim.setAttribute('class', 'chakra-rim');
    svg.appendChild(rim);

    const group = document.createElementNS(ns, 'g');
    group.setAttribute('class', 'chakra-idle-spin');
    group.setAttribute('id', 'chakraSpokesGroup');
    for (let i = 0; i < SPOKES; i++) {
      const angle = (i * 360) / SPOKES;
      const rad = (angle * Math.PI) / 180;
      const x1 = cx + rInner * Math.cos(rad);
      const y1 = cy + rInner * Math.sin(rad);
      const x2 = cx + rOuter * Math.cos(rad);
      const y2 = cy + rOuter * Math.sin(rad);
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', x1); line.setAttribute('y1', y1);
      line.setAttribute('x2', x2); line.setAttribute('y2', y2);
      line.setAttribute('class', 'chakra-spoke');
      line.setAttribute('data-idx', i);
      group.appendChild(line);
    }
    svg.appendChild(group);

    const text = document.createElementNS(ns, 'text');
    text.setAttribute('x', cx); text.setAttribute('y', cy + 4);
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('font-size', '20');
    text.setAttribute('class', 'chakra-center-text');
    text.setAttribute('id', 'chakraText');
    text.textContent = '';
    svg.appendChild(text);

    container.innerHTML = '';
    container.appendChild(svg);
  }
  buildChakra(document.getElementById('timerChakra'));

  function updateChakra(remaining, total) {
    const group = document.getElementById('chakraSpokesGroup');
    const text = document.getElementById('chakraText');
    if (!group || !text) return;
    group.classList.remove('chakra-idle-spin');
    text.textContent = remaining;
    const fraction = total > 0 ? remaining / total : 0;
    const litSpokes = Math.round(fraction * SPOKES);
    const spokes = group.querySelectorAll('.chakra-spoke');
    spokes.forEach((s, i) => {
      s.classList.toggle('active', i < litSpokes && remaining > 5);
      s.classList.toggle('urgent', i < litSpokes && remaining <= 5 && remaining > 0);
    });
  }

  // ---------- Join flow ----------
  const joinForm = document.getElementById('joinForm');
  const nameInput = document.getElementById('nameInput');
  const joinError = document.getElementById('joinError');

  joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    joinError.classList.add('hidden');
    socket.emit('participant:join', { name }, (res) => {
      if (!res.success) {
        joinError.textContent = res.message;
        joinError.classList.remove('hidden');
        return;
      }
      myParticipant = res.participant;
      localStorage.setItem('id_participant', JSON.stringify(myParticipant));
      document.getElementById('lobbyName').textContent = myParticipant.name;
      routeByStatus(res.quizState.status);
    });
  });

  function routeByStatus(status) {
    if (status === 'lobby') showScreen('lobby');
    else if (status === 'question') showScreen('question');
    else if (status === 'results') showScreen('results');
    else if (status === 'finished') showScreen('final');
    else showScreen('lobby');
  }

  // ---------- Auto rejoin on load ----------
  socket.on('connect', () => {
    if (myParticipant && myParticipant.id) {
      socket.emit('participant:rejoin', { participantId: myParticipant.id }, (res) => {
        if (!res || !res.success) {
          localStorage.removeItem('id_participant');
          myParticipant = null;
          showScreen('join');
          return;
        }
        document.getElementById('lobbyName').textContent = res.participant.name;

        if (res.finalResult) {
          renderFinal(res.finalResult);
          return;
        }

        if (res.question) {
          renderQuestion(res.question, res.index, res.total);
          if (res.alreadyAnswered) markAnswered(res.answeredOption);
          if (res.quizState.status === 'question') {
            updateChakra(res.timerRemaining, currentQuestion.timerSeconds);
          }
          if (res.quizState.status === 'results' && res.resultsData) {
            renderResults(res.resultsData);
            return;
          }
        } else {
          showScreen('lobby');
        }

        if (res.quizState.leaderboardVisible) {
          // leaderboard shown as overlay handled separately if needed
        }
      });
    }
  });

  // ---------- Lobby updates ----------
  socket.on('lobby:update', ({ count, participants }) => {
    const countEl = document.getElementById('lobbyCount');
    const listEl = document.getElementById('lobbyList');
    if (countEl) countEl.textContent = count;
    if (listEl) {
      listEl.innerHTML = participants.map((p) => `<div>• ${escapeHtml(p.name)}</div>`).join('');
    }
  });

  // ---------- Quiz lifecycle ----------
  socket.on('quiz:started', () => {});

  socket.on('question:show', ({ question, index, total, timerRemaining, timerRunning }) => {
    renderQuestion(question, index, total);
    updateChakra(timerRemaining, question.timerSeconds);
    if (!timerRunning) {
      document.getElementById('chakraSpokesGroup').classList.add('chakra-idle-spin');
    }
    showScreen('question');
  });

  socket.on('timer:started', () => {
    const group = document.getElementById('chakraSpokesGroup');
    if (group) group.classList.remove('chakra-idle-spin');
  });

  socket.on('timer:tick', ({ remaining }) => {
    if (currentQuestion) updateChakra(remaining, currentQuestion.timerSeconds);
  });

  socket.on('timer:paused', () => {});
  socket.on('timer:resumed', () => {});

  socket.on('round:locked', () => {
    document.getElementById('lockedNote').classList.remove('hidden');
    document.querySelectorAll('.option-card').forEach((b) => (b.disabled = true));
  });

  socket.on('results:show', (data) => {
    renderResults(data);
    showScreen('results');
  });

  socket.on('leaderboard:show', ({ leaderboard }) => {
    renderLeaderboard(leaderboard);
    leaderboardOverlayActive = true;
    showScreen('leaderboard');
  });

  socket.on('leaderboard:hide', () => {
    leaderboardOverlayActive = false;
    showScreen('results');
  });

  socket.on('quiz:finished', (data) => {
    renderFinal(data);
  });

  socket.on('quiz:reset', () => {
    localStorage.removeItem('id_participant');
    myParticipant = null;
    window.location.reload();
  });

  socket.on('participant:kicked', () => {
    localStorage.removeItem('id_participant');
    window.location.reload();
  });

  // ---------- Renderers ----------
  function renderQuestion(question, index, total) {
    currentQuestion = question;
    hasAnsweredCurrent = false;
    document.getElementById('qIndex').textContent = index + 1;
    document.getElementById('qTotal').textContent = total;
    document.getElementById('qYear').textContent = question.year;
    document.getElementById('qTitle').textContent = question.title;
    document.getElementById('qScenario').textContent = question.scenario;
    document.getElementById('answeredNote').classList.add('hidden');
    document.getElementById('lockedNote').classList.add('hidden');

    const grid = document.getElementById('optionsGrid');
    grid.innerHTML = '';
    ['A', 'B', 'C', 'D'].forEach((key) => {
      const btn = document.createElement('button');
      btn.className = 'option-card p-4 flex items-start gap-3';
      btn.setAttribute('data-key', key);
      btn.innerHTML = `<span class="option-letter">${key}</span><span class="text-sm sm:text-[0.95rem] pt-1">${escapeHtml(question.options[key])}</span>`;
      btn.addEventListener('click', () => submitAnswer(question.id, key, btn));
      grid.appendChild(btn);
    });
  }

  function submitAnswer(questionId, key, btnEl) {
    if (hasAnsweredCurrent) return;
    document.querySelectorAll('.option-card').forEach((b) => (b.disabled = true));
    btnEl.classList.add('selected');
    socket.emit('participant:submitAnswer', { questionId, option: key }, (res) => {
      if (res.success) {
        hasAnsweredCurrent = true;
        document.getElementById('answeredNote').classList.remove('hidden');
      } else {
        document.querySelectorAll('.option-card').forEach((b) => (b.disabled = false));
        btnEl.classList.remove('selected');
        alert(res.message || 'Could not submit your answer.');
      }
    });
  }

  function markAnswered(optionKey) {
    hasAnsweredCurrent = true;
    document.querySelectorAll('.option-card').forEach((b) => {
      b.disabled = true;
      if (b.getAttribute('data-key') === optionKey) b.classList.add('selected');
    });
    document.getElementById('answeredNote').classList.remove('hidden');
  }

  const colorMap = { A: 'var(--saffron)', B: 'var(--navy)', C: 'var(--ashoka-green)', D: 'var(--maroon)' };

  function renderResults({ distribution, outcome }) {
    const wrap = document.getElementById('voteBars');
    wrap.innerHTML = '';
    ['A', 'B', 'C', 'D'].forEach((key) => {
      const pct = distribution.percentages[key] || 0;
      const row = document.createElement('div');
      row.innerHTML = `
        <div class="flex justify-between text-sm mb-1">
          <span class="font-medium">Option ${key}</span>
          <span class="text-soft">${pct}%</span>
        </div>
        <div class="vote-bar-track"><div class="vote-bar-fill" style="background:${colorMap[key]};"></div></div>
      `;
      wrap.appendChild(row);
      requestAnimationFrame(() => {
        setTimeout(() => {
          row.querySelector('.vote-bar-fill').style.width = pct + '%';
        }, 50);
      });
    });

    document.getElementById('outcomeTitle').textContent = `${outcome.year} — ${outcome.title}`;
    document.getElementById('outcomeText').textContent = outcome.outcome;
    document.getElementById('explanationText').textContent = outcome.explanation;
    document.getElementById('benefitsText').textContent = outcome.benefits;
    document.getElementById('tradeoffsText').textContent = outcome.tradeoffs;
  }

  function renderLeaderboard(leaderboard) {
    const list = document.getElementById('lbList');
    list.innerHTML = leaderboard
      .map(
        (p, i) => `
        <div class="lb-row ${i === 0 ? 'rank-1' : ''} scale-in" style="animation-delay:${i * 60}ms">
          <span class="lb-rank">#${i + 1}</span>
          <span class="font-medium truncate">${escapeHtml(p.name)}</span>
          <span class="font-mono font-semibold">${p.score}</span>
        </div>`
      )
      .join('');
  }

  function renderFinal(data) {
    document.getElementById('finalRank').textContent = `#${data.rank} / ${data.totalParticipants}`;
    document.getElementById('finalScore').textContent = data.totalScore;
    document.getElementById('archetypeName').textContent = data.archetype;
    document.getElementById('archetypeSummary').textContent = data.summary;
    showScreen('final');
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // ---------- Initial screen ----------
  if (myParticipant && myParticipant.id) {
    document.getElementById('lobbyName').textContent = myParticipant.name;
    showScreen('lobby'); // will be corrected by rejoin handler once connected
  } else {
    showScreen('join');
  }
})();
