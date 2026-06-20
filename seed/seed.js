// seed/seed.js
// Loads the 25 scenarios into the questions table. Safe to re-run (clears and reloads).

const { db } = require('../server/db');
const { scenarios } = require('./data');

function seed() {
  db.exec('DELETE FROM questions;');
  db.exec("DELETE FROM sqlite_sequence WHERE name='questions';");

  const insert = db.prepare(`
    INSERT INTO questions
      (order_num, year, title, scenario, option_a, option_b, option_c, option_d,
       weight_a, cat_a, weight_b, cat_b, weight_c, cat_c, weight_d, cat_d,
       outcome, explanation, benefits, tradeoffs, timer_seconds)
    VALUES
      (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  scenarios.forEach((s, idx) => {
    insert.run(
      idx + 1,
      s.year,
      s.title,
      s.scenario,
      s.options.A,
      s.options.B,
      s.options.C,
      s.options.D,
      s.weights.A,
      s.cats.A,
      s.weights.B,
      s.cats.B,
      s.weights.C,
      s.cats.C,
      s.weights.D,
      s.cats.D,
      s.outcome,
      s.explanation,
      s.benefits,
      s.tradeoffs,
      30
    );
  });

  console.log(`Seeded ${scenarios.length} scenarios into questions table.`);

  // Reset quiz state and participants/responses for a clean run
  db.exec('DELETE FROM responses;');
  db.exec("DELETE FROM sqlite_sequence WHERE name='responses';");
  db.exec('DELETE FROM participants;');
  db.exec(`UPDATE quiz_state SET current_index = -1, status = 'lobby', timer_seconds = 30,
           timer_running = 0, timer_remaining = 30, leaderboard_visible = 0, results_visible = 0
           WHERE id = 1;`);
  console.log('Quiz state reset to lobby. Participants and responses cleared.');
}

seed();
