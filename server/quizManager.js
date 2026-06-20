// server/quizManager.js
// Central in-memory + DB-backed state manager for the quiz lifecycle.

const { db } = require('./db');
const { CATEGORIES } = require('../seed/data');

const CATEGORY_COLUMN = {
  'Nation Builder': 'cat_nation_builder',
  'Economic Reformer': 'cat_economic_reformer',
  'Strategic Realist': 'cat_strategic_realist',
  'Welfare Champion': 'cat_welfare_champion',
  'Institution Architect': 'cat_institution_architect',
};

const ARCHETYPE_INFO = {
  'Nation Builder': {
    focus: 'Long-term development and institution building',
    summary: 'You are a Nation Builder. You consistently choose decisions that prioritise long-term development, national cohesion, and durable institutions over short-term wins.',
  },
  'Economic Reformer': {
    focus: 'Markets, innovation, and growth',
    summary: 'You are an Economic Reformer. You consistently prioritise growth, innovation, and long-term economic transformation, even when it means short-term disruption.',
  },
  'Strategic Realist': {
    focus: 'Defence, geopolitics, and hard power',
    summary: 'You are a Strategic Realist. You consistently favour decisive, security-first action — willing to make tough calls under pressure to protect national interests.',
  },
  'Welfare Champion': {
    focus: 'Inclusion and welfare',
    summary: 'You are a Welfare Champion. You consistently prioritise the wellbeing of the most vulnerable, choosing inclusive and equitable paths even when they are slower.',
  },
  'Institution Architect': {
    focus: 'Governance and constitutional values',
    summary: 'You are an Institution Architect. You consistently favour strong institutions, checks and balances, and durable rules-based systems over ad-hoc decisions.',
  },
};

let timerInterval = null;
let io = null;

function setIo(ioInstance) {
  io = ioInstance;
}

function getState() {
  return db.prepare('SELECT * FROM quiz_state WHERE id = 1').get();
}

function updateState(fields) {
  const keys = Object.keys(fields);
  const setClause = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => fields[k]);
  db.prepare(`UPDATE quiz_state SET ${setClause} WHERE id = 1`).run(...values);
  return getState();
}

function getQuestionCount() {
  return db.prepare('SELECT COUNT(*) as c FROM questions').get().c;
}

function getQuestionByIndex(index) {
  return db.prepare('SELECT * FROM questions WHERE order_num = ?').get(index + 1);
}

function publicQuestion(q) {
  if (!q) return null;
  return {
    id: q.id,
    orderNum: q.order_num,
    year: q.year,
    title: q.title,
    scenario: q.scenario,
    options: {
      A: q.option_a,
      B: q.option_b,
      C: q.option_c,
      D: q.option_d,
    },
    timerSeconds: q.timer_seconds,
  };
}

function fullQuestion(q) {
  if (!q) return null;
  return {
    id: q.id,
    orderNum: q.order_num,
    year: q.year,
    title: q.title,
    scenario: q.scenario,
    options: { A: q.option_a, B: q.option_b, C: q.option_c, D: q.option_d },
    weights: { A: q.weight_a, B: q.weight_b, C: q.weight_c, D: q.weight_d },
    categories: { A: q.cat_a, B: q.cat_b, C: q.cat_c, D: q.cat_d },
    outcome: q.outcome,
    explanation: q.explanation,
    benefits: q.benefits,
    tradeoffs: q.tradeoffs,
    timerSeconds: q.timer_seconds,
  };
}

function getParticipants() {
  return db.prepare('SELECT * FROM participants ORDER BY created_at ASC').all();
}

function getLeaderboard(limit = 10) {
  return db
    .prepare('SELECT id, name, score FROM participants ORDER BY score DESC, created_at ASC LIMIT ?')
    .all(limit);
}

function getFullRanking() {
  return db.prepare('SELECT id, name, score FROM participants ORDER BY score DESC, created_at ASC').all();
}

function recordResponse(participantId, questionId, optionKey) {
  const existing = db
    .prepare('SELECT * FROM responses WHERE participant_id = ? AND question_id = ?')
    .get(participantId, questionId);
  if (existing) return false; // already answered

  db.prepare('INSERT INTO responses (participant_id, question_id, option_key) VALUES (?, ?, ?)').run(
    participantId,
    questionId,
    optionKey
  );

  const q = db.prepare('SELECT * FROM questions WHERE id = ?').get(questionId);
  const weightKey = `weight_${optionKey.toLowerCase()}`;
  const catKey = `cat_${optionKey.toLowerCase()}`;
  const score = q[weightKey];
  const category = q[catKey];
  const col = CATEGORY_COLUMN[category];

  db.prepare(`UPDATE participants SET score = score + ?, ${col} = ${col} + ? WHERE id = ?`).run(
    score,
    score,
    participantId
  );

  return true;
}

function getResponseCountsForQuestion(questionId) {
  const rows = db
    .prepare('SELECT option_key, COUNT(*) as c FROM responses WHERE question_id = ? GROUP BY option_key')
    .all(questionId);
  const counts = { A: 0, B: 0, C: 0, D: 0 };
  rows.forEach((r) => {
    counts[r.option_key] = r.c;
  });
  const total = counts.A + counts.B + counts.C + counts.D;
  const percentages = { A: 0, B: 0, C: 0, D: 0 };
  if (total > 0) {
    ['A', 'B', 'C', 'D'].forEach((k) => {
      percentages[k] = Math.round((counts[k] / total) * 100);
    });
  }
  return { counts, percentages, total };
}

function getResponseCount(questionId) {
  return db.prepare('SELECT COUNT(*) as c FROM responses WHERE question_id = ?').get(questionId).c;
}

function getParticipantArchetype(participant) {
  const scores = {
    'Nation Builder': participant.cat_nation_builder,
    'Economic Reformer': participant.cat_economic_reformer,
    'Strategic Realist': participant.cat_strategic_realist,
    'Welfare Champion': participant.cat_welfare_champion,
    'Institution Architect': participant.cat_institution_architect,
  };
  let dominant = 'Nation Builder';
  let max = -Infinity;
  Object.entries(scores).forEach(([cat, val]) => {
    if (val > max) {
      max = val;
      dominant = cat;
    }
  });
  return {
    archetype: dominant,
    focus: ARCHETYPE_INFO[dominant].focus,
    summary: ARCHETYPE_INFO[dominant].summary,
    breakdown: scores,
  };
}

function resetQuiz() {
  stopTimer();
  db.exec('DELETE FROM responses;');
  db.exec("DELETE FROM sqlite_sequence WHERE name='responses';");
  db.exec('DELETE FROM participants;');
  updateState({
    current_index: -1,
    status: 'lobby',
    timer_seconds: 30,
    timer_running: 0,
    timer_remaining: 30,
    leaderboard_visible: 0,
    results_visible: 0,
  });
}

// ---- Timer management ----

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function startTimer(onTick, onComplete) {
  stopTimer();
  updateState({ timer_running: 1 });
  timerInterval = setInterval(() => {
    const state = getState();
    if (!state.timer_running) return;
    const remaining = state.timer_remaining - 1;
    if (remaining <= 0) {
      updateState({ timer_remaining: 0, timer_running: 0 });
      stopTimer();
      onTick(0);
      onComplete();
    } else {
      updateState({ timer_remaining: remaining });
      onTick(remaining);
    }
  }, 1000);
}

function pauseTimer() {
  updateState({ timer_running: 0 });
}

function resumeTimer() {
  const state = getState();
  if (state.timer_remaining > 0) {
    updateState({ timer_running: 1 });
  }
}

function addTime(seconds) {
  const state = getState();
  updateState({ timer_remaining: state.timer_remaining + seconds });
  return getState().timer_remaining;
}

module.exports = {
  getState,
  updateState,
  getQuestionCount,
  getQuestionByIndex,
  publicQuestion,
  fullQuestion,
  getParticipants,
  getLeaderboard,
  getFullRanking,
  recordResponse,
  getResponseCountsForQuestion,
  getResponseCount,
  getParticipantArchetype,
  resetQuiz,
  startTimer,
  stopTimer,
  pauseTimer,
  resumeTimer,
  addTime,
  setIo,
  CATEGORIES,
  ARCHETYPE_INFO,
};
