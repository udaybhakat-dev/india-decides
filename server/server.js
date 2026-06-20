// server/server.js
const path = require('path');
const fs = require('fs');

// Load .env if present (Node's built-in loader — no extra dependency required).
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(envPath);
  } catch (e) {
    console.warn('Could not load .env file:', e.message);
  }
}

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const { db } = require('./db');
const registerSocketHandlers = require('./socketHandlers');

const PORT = process.env.PORT || 3000;
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'IndiaDecides@2026';

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// Simple admin login endpoint — issues an opaque token kept client-side in localStorage.
// This is intentionally lightweight (suitable for a single-event admin), not a full auth system.
const crypto = require('crypto');
let activeAdminToken = null;

app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body || {};
  if (username === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
    activeAdminToken = crypto.randomBytes(24).toString('hex');
    return res.json({ success: true, token: activeAdminToken });
  }
  return res.status(401).json({ success: false, message: 'Invalid credentials' });
});

app.post('/api/admin/verify', (req, res) => {
  const { token } = req.body || {};
  if (token && token === activeAdminToken) {
    return res.json({ valid: true });
  }
  return res.json({ valid: false });
});

// Export results as CSV
app.get('/api/admin/export', (req, res) => {
  const { token } = req.query;
  if (!token || token !== activeAdminToken) {
    return res.status(401).send('Unauthorized');
  }
  const participants = db.prepare('SELECT * FROM participants ORDER BY score DESC').all();
  const header = 'Rank,Name,Score,NationBuilder,EconomicReformer,StrategicRealist,WelfareChampion,InstitutionArchitect\n';
  const rows = participants
    .map((p, i) =>
      [
        i + 1,
        `"${p.name.replace(/"/g, '""')}"`,
        p.score,
        p.cat_nation_builder,
        p.cat_economic_reformer,
        p.cat_strategic_realist,
        p.cat_welfare_champion,
        p.cat_institution_architect,
      ].join(',')
    )
    .join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="india-decides-results.csv"');
  res.send(header + rows);
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'admin.html'));
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
});

function getAdminToken() {
  return activeAdminToken;
}

registerSocketHandlers(io, { getAdminToken });

server.listen(PORT, () => {
  console.log('================================================');
  console.log(' India Decides: The Choices That Shaped a Nation');
  console.log('================================================');
  console.log(`Server running at: http://localhost:${PORT}`);
  console.log(`Admin dashboard at: http://localhost:${PORT}/admin`);
  console.log(`Admin username: ${ADMIN_USERNAME}`);
  console.log(`Admin password: ${ADMIN_PASSWORD}`);
  console.log('================================================');
});
