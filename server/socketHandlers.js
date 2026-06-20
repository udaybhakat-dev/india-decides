// server/socketHandlers.js
const { v4: uuidv4 } = require('uuid');
const { db } = require('./db');
const qm = require('./quizManager');

const PARTICIPANTS_ROOM = 'participants';
const ADMIN_ROOM = 'admins';

module.exports = function registerSocketHandlers(io, { getAdminToken }) {
  qm.setIo(io);

  // ---------- helpers ----------

  function broadcastLobby() {
    const participants = qm.getParticipants().filter((p) => p.connected);
    io.to(PARTICIPANTS_ROOM).to(ADMIN_ROOM).emit('lobby:update', {
      count: participants.length,
      participants: participants.map((p) => ({ id: p.id, name: p.name })),
    });
  }

  function buildAdminStateSnapshot() {
    const state = qm.getState();
    const total = qm.getQuestionCount();
    const participants = qm.getParticipants();
    let question = null;
    let analytics = null;

    if (state.current_index >= 0 && state.current_index < total) {
      const q = qm.getQuestionByIndex(state.current_index);
      question = qm.fullQuestion(q);
      analytics = qm.getResponseCountsForQuestion(q.id);
      analytics.responded = qm.getResponseCount(q.id);
    }

    return {
      state: {
        status: state.status,
        currentIndex: state.current_index,
        totalQuestions: total,
        timerRemaining: state.timer_remaining,
        timerRunning: !!state.timer_running,
        timerSeconds: state.timer_seconds,
        leaderboardVisible: !!state.leaderboard_visible,
        resultsVisible: !!state.results_visible,
      },
      question,
      analytics,
      participantCount: participants.filter((p) => p.connected).length,
      participants: participants.map((p) => ({ id: p.id, name: p.name, score: p.score, connected: !!p.connected })),
      leaderboard: qm.getLeaderboard(10),
    };
  }

  function pushAdminState() {
    io.to(ADMIN_ROOM).emit('admin:state', buildAdminStateSnapshot());
  }

  function pushAnalyticsOnly() {
    const state = qm.getState();
    const total = qm.getQuestionCount();
    if (state.current_index < 0 || state.current_index >= total) return;
    const q = qm.getQuestionByIndex(state.current_index);
    const analytics = qm.getResponseCountsForQuestion(q.id);
    analytics.responded = qm.getResponseCount(q.id);
    io.to(ADMIN_ROOM).emit('admin:analytics', analytics);
  }

  function emitQuestionToParticipants() {
    const state = qm.getState();
    const q = qm.getQuestionByIndex(state.current_index);
    const total = qm.getQuestionCount();
    io.to(PARTICIPANTS_ROOM).emit('question:show', {
      question: qm.publicQuestion(q),
      index: state.current_index,
      total,
      timerRemaining: state.timer_remaining,
      timerRunning: !!state.timer_running,
    });
  }

  function lockRoundAndShowResults() {
    const state = qm.getState();
    if (state.current_index < 0) return;
    qm.stopTimer();
    const q = qm.getQuestionByIndex(state.current_index);
    const distribution = qm.getResponseCountsForQuestion(q.id);
    qm.updateState({ status: 'results', timer_running: 0, results_visible: 1 });

    io.to(PARTICIPANTS_ROOM).emit('round:locked');
    io.to(PARTICIPANTS_ROOM).emit('results:show', {
      distribution,
      outcome: {
        title: q.title,
        year: q.year,
        outcome: q.outcome,
        explanation: q.explanation,
        benefits: q.benefits,
        tradeoffs: q.tradeoffs,
      },
    });
    pushAdminState();
  }

  function finishQuiz() {
    qm.stopTimer();
    qm.updateState({ status: 'finished' });
    const ranking = qm.getFullRanking();
    const total = ranking.length;

    // Send personalised final result to each connected participant
    const sockets = qm.getParticipants();
    sockets.forEach((p, idx) => {
      const rank = ranking.findIndex((r) => r.id === p.id) + 1;
      const archetypeInfo = qm.getParticipantArchetype(p);
      if (p.socket_id) {
        io.to(p.socket_id).emit('quiz:finished', {
          rank,
          totalParticipants: total,
          totalScore: p.score,
          archetype: archetypeInfo.archetype,
          focus: archetypeInfo.focus,
          summary: archetypeInfo.summary,
          breakdown: archetypeInfo.breakdown,
        });
      }
    });
    io.to(PARTICIPANTS_ROOM).emit('quiz:finished:leaderboard', { ranking: ranking.slice(0, 10) });
    pushAdminState();
  }

  function startTimerForCurrentRound() {
    qm.updateState({ status: 'question' });
    qm.startTimer(
      (remaining) => {
        io.to(PARTICIPANTS_ROOM).emit('timer:tick', { remaining });
        io.to(ADMIN_ROOM).emit('timer:tick', { remaining });
      },
      () => {
        lockRoundAndShowResults();
      }
    );
    io.to(PARTICIPANTS_ROOM).emit('timer:started', { remaining: qm.getState().timer_remaining });
    pushAdminState();
  }

  // ---------- connection ----------

  io.on('connection', (socket) => {
    // === PARTICIPANT EVENTS ===

    socket.on('participant:join', ({ name }, ack) => {
      const cleanName = (name || '').trim();
      if (!cleanName) {
        return ack && ack({ success: false, message: 'Name cannot be empty.' });
      }
      if (cleanName.length > 40) {
        return ack && ack({ success: false, message: 'Name is too long (max 40 characters).' });
      }
      const existing = db.prepare('SELECT * FROM participants WHERE name = ? COLLATE NOCASE').get(cleanName);
      if (existing) {
        return ack && ack({ success: false, message: 'That name is already taken. Please choose another.' });
      }

      const id = uuidv4();
      db.prepare(
        `INSERT INTO participants (id, name, socket_id, score, connected) VALUES (?, ?, ?, 0, 1)`
      ).run(id, cleanName, socket.id);

      socket.data.participantId = id;
      socket.join(PARTICIPANTS_ROOM);

      const state = qm.getState();
      ack &&
        ack({
          success: true,
          participant: { id, name: cleanName },
          quizState: { status: state.status },
        });

      broadcastLobby();
      pushAdminState();
    });

    socket.on('participant:rejoin', ({ participantId }, ack) => {
      if (!participantId) return ack && ack({ success: false });
      const p = db.prepare('SELECT * FROM participants WHERE id = ?').get(participantId);
      if (!p) return ack && ack({ success: false, message: 'Session not found. Please join again.' });

      db.prepare('UPDATE participants SET socket_id = ?, connected = 1 WHERE id = ?').run(socket.id, p.id);
      socket.data.participantId = p.id;
      socket.join(PARTICIPANTS_ROOM);

      const state = qm.getState();
      const total = qm.getQuestionCount();
      let payload = {
        success: true,
        participant: { id: p.id, name: p.name },
        quizState: {
          status: state.status,
          leaderboardVisible: !!state.leaderboard_visible,
        },
      };

      if (state.current_index >= 0 && state.current_index < total) {
        const q = qm.getQuestionByIndex(state.current_index);
        const alreadyAnswered = db
          .prepare('SELECT * FROM responses WHERE participant_id = ? AND question_id = ?')
          .get(p.id, q.id);

        payload.question = qm.publicQuestion(q);
        payload.index = state.current_index;
        payload.total = total;
        payload.timerRemaining = state.timer_remaining;
        payload.timerRunning = !!state.timer_running;
        payload.alreadyAnswered = !!alreadyAnswered;
        payload.answeredOption = alreadyAnswered ? alreadyAnswered.option_key : null;

        if (state.status === 'results') {
          const distribution = qm.getResponseCountsForQuestion(q.id);
          payload.resultsData = {
            distribution,
            outcome: {
              title: q.title,
              year: q.year,
              outcome: q.outcome,
              explanation: q.explanation,
              benefits: q.benefits,
              tradeoffs: q.tradeoffs,
            },
          };
        }
      }

      if (state.status === 'finished') {
        const ranking = qm.getFullRanking();
        const rank = ranking.findIndex((r) => r.id === p.id) + 1;
        const archetypeInfo = qm.getParticipantArchetype(p);
        payload.finalResult = {
          rank,
          totalParticipants: ranking.length,
          totalScore: p.score,
          archetype: archetypeInfo.archetype,
          focus: archetypeInfo.focus,
          summary: archetypeInfo.summary,
          breakdown: archetypeInfo.breakdown,
        };
      }

      ack && ack(payload);
      broadcastLobby();
      pushAdminState();
    });

    socket.on('participant:submitAnswer', ({ questionId, option }, ack) => {
      const participantId = socket.data.participantId;
      if (!participantId) return ack && ack({ success: false, message: 'Not joined.' });
      const state = qm.getState();
      if (state.status !== 'question') {
        return ack && ack({ success: false, message: 'Round is not active.' });
      }
      if (!['A', 'B', 'C', 'D'].includes(option)) {
        return ack && ack({ success: false, message: 'Invalid option.' });
      }
      const recorded = qm.recordResponse(participantId, questionId, option);
      if (!recorded) {
        return ack && ack({ success: false, message: 'You already answered this question.' });
      }
      ack && ack({ success: true });
      pushAnalyticsOnly();
    });

    socket.on('disconnect', () => {
      const participantId = socket.data.participantId;
      if (participantId) {
        db.prepare('UPDATE participants SET connected = 0 WHERE id = ?').run(participantId);
        broadcastLobby();
        pushAdminState();
      }
    });

    // === ADMIN EVENTS ===
    // Every admin event includes a `token` field validated against the active admin session.

    function isValidAdmin(token) {
      return token && token === getAdminToken();
    }

    socket.on('admin:authenticate', ({ token }, ack) => {
      if (!isValidAdmin(token)) return ack && ack({ success: false });
      socket.join(ADMIN_ROOM);
      socket.data.isAdmin = true;
      ack && ack({ success: true, snapshot: buildAdminStateSnapshot() });
    });

    socket.on('admin:getState', ({ token }, ack) => {
      if (!isValidAdmin(token)) return ack && ack({ success: false });
      ack && ack({ success: true, snapshot: buildAdminStateSnapshot() });
    });

    socket.on('admin:startQuiz', ({ token }) => {
      if (!isValidAdmin(token)) return;
      const total = qm.getQuestionCount();
      if (total === 0) return;
      qm.updateState({
        current_index: 0,
        status: 'question',
        timer_running: 0,
        timer_remaining: qm.getQuestionByIndex(0).timer_seconds,
        timer_seconds: qm.getQuestionByIndex(0).timer_seconds,
        leaderboard_visible: 0,
        results_visible: 0,
      });
      emitQuestionToParticipants();
      io.to(PARTICIPANTS_ROOM).emit('quiz:started');
      pushAdminState();
    });

    socket.on('admin:startRound', ({ token }) => {
      if (!isValidAdmin(token)) return;
      const state = qm.getState();
      if (state.current_index < 0) return;
      startTimerForCurrentRound();
    });

    socket.on('admin:pauseRound', ({ token }) => {
      if (!isValidAdmin(token)) return;
      qm.pauseTimer();
      io.to(PARTICIPANTS_ROOM).emit('timer:paused');
      pushAdminState();
    });

    socket.on('admin:resumeRound', ({ token }) => {
      if (!isValidAdmin(token)) return;
      qm.resumeTimer();
      io.to(PARTICIPANTS_ROOM).emit('timer:resumed');
      pushAdminState();
    });

    socket.on('admin:addTime', ({ token, seconds }) => {
      if (!isValidAdmin(token)) return;
      const remaining = qm.addTime(seconds || 15);
      io.to(PARTICIPANTS_ROOM).emit('timer:tick', { remaining });
      pushAdminState();
    });

    socket.on('admin:endRound', ({ token }) => {
      if (!isValidAdmin(token)) return;
      lockRoundAndShowResults();
    });

    socket.on('admin:nextQuestion', ({ token }) => {
      if (!isValidAdmin(token)) return;
      const state = qm.getState();
      const total = qm.getQuestionCount();
      const nextIndex = state.current_index + 1;

      if (nextIndex >= total) {
        finishQuiz();
        return;
      }

      const q = qm.getQuestionByIndex(nextIndex);
      qm.updateState({
        current_index: nextIndex,
        status: 'question',
        timer_running: 0,
        timer_remaining: q.timer_seconds,
        timer_seconds: q.timer_seconds,
        results_visible: 0,
      });
      emitQuestionToParticipants();
      pushAdminState();
    });

    socket.on('admin:showLeaderboard', ({ token }) => {
      if (!isValidAdmin(token)) return;
      qm.updateState({ leaderboard_visible: 1 });
      io.to(PARTICIPANTS_ROOM).emit('leaderboard:show', { leaderboard: qm.getLeaderboard(10) });
      pushAdminState();
    });

    socket.on('admin:hideLeaderboard', ({ token }) => {
      if (!isValidAdmin(token)) return;
      qm.updateState({ leaderboard_visible: 0 });
      io.to(PARTICIPANTS_ROOM).emit('leaderboard:hide');
      pushAdminState();
    });

    socket.on('admin:resetQuiz', ({ token }) => {
      if (!isValidAdmin(token)) return;
      qm.resetQuiz();
      io.to(PARTICIPANTS_ROOM).emit('quiz:reset');
      broadcastLobby();
      pushAdminState();
    });

    socket.on('admin:kickParticipant', ({ token, participantId }) => {
      if (!isValidAdmin(token)) return;
      const p = db.prepare('SELECT * FROM participants WHERE id = ?').get(participantId);
      if (p && p.socket_id) {
        io.to(p.socket_id).emit('participant:kicked');
      }
      db.prepare('DELETE FROM responses WHERE participant_id = ?').run(participantId);
      db.prepare('DELETE FROM participants WHERE id = ?').run(participantId);
      broadcastLobby();
      pushAdminState();
    });
  });
};
