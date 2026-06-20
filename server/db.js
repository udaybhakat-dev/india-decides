// server/db.js
// Database layer using Node's built-in node:sqlite (DatabaseSync).
// No native build step required — works out of the box with `npm install`.

const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'quiz.db');
const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function init() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS participants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      socket_id TEXT,
      score INTEGER NOT NULL DEFAULT 0,
      cat_nation_builder INTEGER NOT NULL DEFAULT 0,
      cat_economic_reformer INTEGER NOT NULL DEFAULT 0,
      cat_strategic_realist INTEGER NOT NULL DEFAULT 0,
      cat_welfare_champion INTEGER NOT NULL DEFAULT 0,
      cat_institution_architect INTEGER NOT NULL DEFAULT 0,
      connected INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_num INTEGER NOT NULL,
      year TEXT NOT NULL,
      title TEXT NOT NULL,
      scenario TEXT NOT NULL,
      option_a TEXT NOT NULL,
      option_b TEXT NOT NULL,
      option_c TEXT NOT NULL,
      option_d TEXT NOT NULL,
      weight_a INTEGER NOT NULL,
      cat_a TEXT NOT NULL,
      weight_b INTEGER NOT NULL,
      cat_b TEXT NOT NULL,
      weight_c INTEGER NOT NULL,
      cat_c TEXT NOT NULL,
      weight_d INTEGER NOT NULL,
      cat_d TEXT NOT NULL,
      outcome TEXT NOT NULL,
      explanation TEXT NOT NULL,
      benefits TEXT NOT NULL,
      tradeoffs TEXT NOT NULL,
      timer_seconds INTEGER NOT NULL DEFAULT 30
    );

    CREATE TABLE IF NOT EXISTS responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      participant_id TEXT NOT NULL,
      question_id INTEGER NOT NULL,
      option_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(participant_id, question_id),
      FOREIGN KEY(participant_id) REFERENCES participants(id),
      FOREIGN KEY(question_id) REFERENCES questions(id)
    );

    CREATE TABLE IF NOT EXISTS quiz_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      current_index INTEGER NOT NULL DEFAULT -1,
      status TEXT NOT NULL DEFAULT 'lobby',
      timer_seconds INTEGER NOT NULL DEFAULT 30,
      timer_running INTEGER NOT NULL DEFAULT 0,
      timer_remaining INTEGER NOT NULL DEFAULT 30,
      leaderboard_visible INTEGER NOT NULL DEFAULT 0,
      results_visible INTEGER NOT NULL DEFAULT 0
    );
  `);

  const existing = db.prepare('SELECT * FROM quiz_state WHERE id = 1').get();
  if (!existing) {
    db.prepare(
      `INSERT INTO quiz_state (id, current_index, status, timer_seconds, timer_running, timer_remaining, leaderboard_visible, results_visible)
       VALUES (1, -1, 'lobby', 30, 0, 30, 0, 0)`
    ).run();
  }
}

init();

module.exports = { db };
