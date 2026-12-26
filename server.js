require('dotenv').config();
const express = require('express');
const session = require('express-session');
const multer = require('multer');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USER;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

if (!ADMIN_USER || !ADMIN_PASSWORD) {
  console.warn('[WARN] ADMIN_USER o ADMIN_PASSWORD no están definidos. Configúralos en tu archivo .env');
}

const ROOT = __dirname;
const DB_PATH = path.join(ROOT, 'data', 'media.db');
const UPLOADS_DIR = path.join(ROOT, 'uploads');
const COVERS_DIR = path.join(UPLOADS_DIR, 'covers');
const FILES_DIR = path.join(UPLOADS_DIR, 'files');

for (const dir of [UPLOADS_DIR, COVERS_DIR, FILES_DIR, path.join(ROOT, 'data')]) {
  fs.mkdirSync(dir, { recursive: true });
}

const db = new sqlite3.Database(DB_PATH);

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS media (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL CHECK(type IN ('movie','series','book')),
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    year TEXT DEFAULT '',
    genre TEXT DEFAULT '',
    cover_path TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS episodes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    media_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    file_path TEXT NOT NULL,
    episode_number INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(media_id) REFERENCES media(id) ON DELETE CASCADE
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    media_id INTEGER NOT NULL,
    file_path TEXT NOT NULL,
    original_name TEXT DEFAULT '',
    kind TEXT DEFAULT 'main',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(media_id) REFERENCES media(id) ON DELETE CASCADE
  )`);
});

// Enable foreign keys
db.run('PRAGMA foreign_keys = ON');

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 8 // 8 hours
  }
}));

app.use(express.static(path.join(ROOT, 'public')));
// Serve uploaded files (covers and media) under /uploads
app.use('/uploads', express.static(UPLOADS_DIR));

function safeName(name) {
  const ext = path.extname(name || '').toLowerCase();
  const base = path.basename(name || 'file', ext)
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'file';
  return `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${base}${ext}`;
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (file.fieldname === 'cover') return cb(null, COVERS_DIR);
    return cb(null, FILES_DIR);
  },
  filename: (req, file, cb) => cb(null, safeName(file.originalname))
});

function fileFilter(req, file, cb) {
  if (file.fieldname === 'cover') {
    const ok = /image\/(jpeg|png|webp|gif|jpg)/.test(file.mimetype);
    return cb(ok ? null : new Error('La portada debe ser una imagen (jpg, png, webp, gif)'), ok);
  }
  if (file.fieldname === 'mediaFile') {
    const ok = file.mimetype === 'video/mp4' || file.originalname.toLowerCase().endsWith('.mp4');
    return cb(ok ? null : new Error('El archivo de película debe ser .mp4'), ok);
  }
  if (file.fieldname === 'bookFile') {
    const ok = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
    return cb(ok ? null : new Error('El libro debe ser un archivo .pdf'), ok);
  }
  if (file.fieldname === 'episodes') {
    const ok = file.mimetype === 'video/mp4' || file.originalname.toLowerCase().endsWith('.mp4');
    return cb(ok ? null : new Error('Los capítulos deben ser archivos .mp4'), ok);
  }
  cb(null, true);
}

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 1024 * 1024 * 1024 * 2 // 2GB per file (adjust as needed)
  }
});

function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin) return next();
  return res.status(401).json({ error: 'No autorizado' });
}

function dbAll(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows));
  });
}
function dbGet(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => err ? reject(err) : resolve(row));
  });
}
function dbRun(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) reject(err);
      else resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

function publicMediaRow(row) {
  if (!row) return row;
  return {
    ...row,
    cover_url: row.cover_path ? `/uploads/covers/${path.basename(row.cover_path)}` : ''
  };
}

// ---------- Auth ----------
app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!ADMIN_USER || !ADMIN_PASSWORD) {
    return res.status(500).json({ error: 'Servidor no configurado: faltan credenciales de admin en .env' });
  }
  if (username === ADMIN_USER && password === ADMIN_PASSWORD) {
    req.session.isAdmin = true;
    req.session.username = username;
    return res.json({ ok: true, user: { username, role: 'admin' } });
  }
  return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ ok: true });
  });
});

app.get('/api/me', (req, res) => {
  if (req.session && req.session.isAdmin) {
    return res.json({ authenticated: true, user: { username: req.session.username, role: 'admin' } });
  }
  return res.json({ authenticated: false });
});

// ---------- Media (public read) ----------
app.get('/api/media', async (req, res) => {
  try {
    const { type, q } = req.query;
    let sql = 'SELECT * FROM media';
    const where = [];
    const params = [];
    if (type && ['movie','series','book'].includes(type)) {
      where.push('type = ?');
      params.push(type);
    }
    if (q && String(q).trim()) {
      where.push('(title LIKE ? OR description LIKE ? OR genre LIKE ?)');
      const like = `%${String(q).trim()}%`;
      params.push(like, like, like);
    }
    if (where.length) sql += ' WHERE ' + where.join(' AND ');
    sql += ' ORDER BY datetime(created_at) DESC, id DESC';
    const rows = await dbAll(sql, params);
    res.json(rows.map(publicMediaRow));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar medios' });
  }
});

app.get('/api/media/:id', async (req, res) => {
  try {
    const item = await dbGet('SELECT * FROM media WHERE id = ?', [req.params.id]);
    if (!item) return res.status(404).json({ error: 'No encontrado' });
    const episodes = await dbAll(
      'SELECT id, media_id, title, file_path, episode_number, created_at FROM episodes WHERE media_id = ? ORDER BY episode_number ASC, id ASC',
      [item.id]
    );
    const files = await dbAll(
      'SELECT id, media_id, file_path, original_name, kind, created_at FROM files WHERE media_id = ? ORDER BY id ASC',
      [item.id]
    );
    const mapFile = (f) => ({
      ...f,
      url: `/uploads/files/${path.basename(f.file_path)}`
    });
    res.json({
      ...publicMediaRow(item),
      episodes: episodes.map(e => ({ ...e, url: `/uploads/files/${path.basename(e.file_path)}` })),
      files: files.map(mapFile)
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el medio' });
  }
});

// ---------- Admin: create media ----------
const createUpload = upload.fields([
  { name: 'cover', maxCount: 1 },
  { name: 'mediaFile', maxCount: 1 }, // for movie
  { name: 'bookFile', maxCount: 1 },  // for book
  { name: 'episodes', maxCount: 200 } // for series
]);

app.post('/api/media', requireAdmin, (req, res) => {
  createUpload(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Error al subir archivos' });
    }
    try {
      const { type, title, description, year, genre } = req.body || {};
      const cleanType = String(type || '').trim();
      const cleanTitle = String(title || '').trim();
      if (!['movie', 'series', 'book'].includes(cleanType)) {
        return res.status(400).json({ error: 'Tipo inválido' });
      }
      if (!cleanTitle) {
        return res.status(400).json({ error: 'El título es obligatorio' });
      }

      const cover = (req.files && req.files.cover && req.files.cover[0]) || null;
      const coverPath = cover ? cover.path : '';

      const result = await dbRun(
        'INSERT INTO media (type, title, description, year, genre, cover_path) VALUES (?,?,?,?,?,?)',
        [cleanType, cleanTitle, String(description || '').trim(), String(year || '').trim(), String(genre || '').trim(), coverPath]
      );
      const mediaId = result.id;

      if (cleanType === 'movie') {
        const mediaFile = req.files && req.files.mediaFile && req.files.mediaFile[0];
        if (!mediaFile) {
          await dbRun('DELETE FROM media WHERE id = ?', [mediaId]);
          return res.status(400).json({ error: 'Debes subir un archivo .mp4 para la película' });
        }
        await dbRun(
          'INSERT INTO files (media_id, file_path, original_name, kind) VALUES (?,?,?,?)',
          [mediaId, mediaFile.path, mediaFile.originalname, 'main']
        );
      } else if (cleanType === 'book') {
        const bookFile = req.files && req.files.bookFile && req.files.bookFile[0];
        if (!bookFile) {
          await dbRun('DELETE FROM media WHERE id = ?', [mediaId]);
          return res.status(400).json({ error: 'Debes subir un archivo .pdf para el libro' });
        }
        await dbRun(
          'INSERT INTO files (media_id, file_path, original_name, kind) VALUES (?,?,?,?)',
          [mediaId, bookFile.path, bookFile.originalname, 'main']
        );
      } else if (cleanType === 'series') {
        const episodes = (req.files && req.files.episodes) || [];
        if (!episodes.length) {
          await dbRun('DELETE FROM media WHERE id = ?', [mediaId]);
          return res.status(400).json({ error: 'Debes subir al menos un capítulo (.mp4) para la serie' });
        }
        // Sort by original name to keep a natural order (ep1, ep2...)
        const sorted = episodes.slice().sort((a, b) => a.originalname.localeCompare(b.originalname, undefined, { numeric: true, sensitivity: 'base' }));
        let n = 1;
        for (const ep of sorted) {
          const epTitle = path.basename(ep.originalname, path.extname(ep.originalname));
          await dbRun(
            'INSERT INTO episodes (media_id, title, file_path, episode_number) VALUES (?,?,?,?)',
            [mediaId, epTitle, ep.path, n++]
          );
        }
      }

      const created = await dbGet('SELECT * FROM media WHERE id = ?', [mediaId]);
      res.status(201).json({ ok: true, item: publicMediaRow(created) });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Error al guardar en la base de datos' });
    }
  });
});

// ---------- Admin: add episodes to existing series ----------
const addEpisodesUpload = upload.fields([{ name: 'episodes', maxCount: 200 }]);
app.post('/api/media/:id/episodes', requireAdmin, (req, res) => {
  addEpisodesUpload(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Error al subir capítulos' });
    try {
      const media = await dbGet('SELECT * FROM media WHERE id = ?', [req.params.id]);
      if (!media) return res.status(404).json({ error: 'Serie no encontrada' });
      if (media.type !== 'series') return res.status(400).json({ error: 'Solo se pueden agregar capítulos a una serie' });
      const episodes = (req.files && req.files.episodes) || [];
      if (!episodes.length) return res.status(400).json({ error: 'No se recibieron capítulos' });

      const row = await dbGet('SELECT COALESCE(MAX(episode_number), 0) as maxn FROM episodes WHERE media_id = ?', [media.id]);
      let n = (row && row.maxn ? row.maxn : 0) + 1;
      const sorted = episodes.slice().sort((a, b) => a.originalname.localeCompare(b.originalname, undefined, { numeric: true, sensitivity: 'base' }));
      for (const ep of sorted) {
        const epTitle = path.basename(ep.originalname, path.extname(ep.originalname));
        await dbRun(
          'INSERT INTO episodes (media_id, title, file_path, episode_number) VALUES (?,?,?,?)',
          [media.id, epTitle, ep.path, n++]
        );
      }
      res.json({ ok: true, added: episodes.length });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Error al agregar capítulos' });
    }
  });
});

function unlinkIfExists(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (e) {
    console.warn('No se pudo borrar archivo:', filePath, e.message);
  }
}

// ---------- Admin: delete media ----------
app.delete('/api/media/:id', requireAdmin, async (req, res) => {
  try {
    const media = await dbGet('SELECT * FROM media WHERE id = ?', [req.params.id]);
    if (!media) return res.status(404).json({ error: 'No encontrado' });

    const episodes = await dbAll('SELECT file_path FROM episodes WHERE media_id = ?', [media.id]);
    const files = await dbAll('SELECT file_path FROM files WHERE media_id = ?', [media.id]);

    await dbRun('DELETE FROM episodes WHERE media_id = ?', [media.id]);
    await dbRun('DELETE FROM files WHERE media_id = ?', [media.id]);
    await dbRun('DELETE FROM media WHERE id = ?', [media.id]);

    unlinkIfExists(media.cover_path);
    for (const e of episodes) unlinkIfExists(e.file_path);
    for (const f of files) unlinkIfExists(f.file_path);

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al eliminar' });
  }
});

// ---------- Admin: delete single episode ----------
app.delete('/api/episodes/:id', requireAdmin, async (req, res) => {
  try {
    const ep = await dbGet('SELECT * FROM episodes WHERE id = ?', [req.params.id]);
    if (!ep) return res.status(404).json({ error: 'Capítulo no encontrado' });
    await dbRun('DELETE FROM episodes WHERE id = ?', [ep.id]);
    unlinkIfExists(ep.file_path);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Error al eliminar capítulo' });
  }
});

// Fallback to SPA
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
    return res.status(404).json({ error: 'No encontrado' });
  }
  res.sendFile(path.join(ROOT, 'public', 'index.html'));
});

// Global error handler (including multer size errors)
app.use((err, req, res, next) => {
  if (err) {
    console.error('Error:', err.message);
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Archivo demasiado grande (límite 2GB por archivo)' });
    }
    return res.status(400).json({ error: err.message || 'Error en la solicitud' });
  }
  next();
});

app.listen(PORT, () => {
  console.log(`Media Manager corriendo en http://localhost:${PORT}`);
});
