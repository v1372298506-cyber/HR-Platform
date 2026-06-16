'use strict';
require('dotenv').config();

const express  = require('express');
const mysql    = require('mysql2/promise');
const jwt      = require('jsonwebtoken');
const multer   = require('multer');
const OSS      = require('ali-oss');
const path     = require('path');
const fs       = require('fs');
const cors     = require('cors');

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: false }));
app.use(express.static(path.join(__dirname, 'public')));

// ═══ MySQL 连接池 ═══
const pool = mysql.createPool({
  host:            process.env.DB_HOST     || '127.0.0.1',
  port:     parseInt(process.env.DB_PORT   || '3306'),
  user:            process.env.DB_USER     || 'root',
  password:        process.env.DB_PASS     || '',
  database:        process.env.DB_NAME     || 'hr_system',
  waitForConnections: true,
  connectionLimit: 20,
  charset: 'utf8mb4'
});

// ═══ 阿里云 OSS 客户端 ═══
const oss = new OSS({
  region:          process.env.OSS_REGION,
  accessKeyId:     process.env.OSS_KEY_ID,
  accessKeySecret: process.env.OSS_KEY_SECRET,
  bucket:          process.env.OSS_BUCKET
});

const JWT_SECRET = process.env.JWT_SECRET || 'hr_system_secret_CHANGE_ME';
const JWT_EXPIRES = '12h'; // Token 有效期 12 小时
const INDEX_FILE = path.join(__dirname, 'public', 'index.html');
const LOCAL_UPLOAD_DIR = process.env.LOCAL_UPLOAD_DIR || path.join(__dirname, 'uploads');
const OSS_READY = Boolean(process.env.OSS_REGION && process.env.OSS_KEY_ID && process.env.OSS_KEY_SECRET && process.env.OSS_BUCKET);
const ADMIN_DEFAULT_USERNAME = process.env.ADMIN_DEFAULT_USERNAME || 'admin';
const ADMIN_DEFAULT_PASSWORD = process.env.ADMIN_DEFAULT_PASSWORD || 'change_me_after_first_login';

// ═══ 工具函数 ═══
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function saveResumeObject(key, file) {
  if (OSS_READY) {
    try {
      await oss.put(key, file.buffer, { mime: file.mimetype || 'application/octet-stream' });
      return key;
    } catch (e) {
      console.warn('[files/upload] OSS unavailable, saving locally:', e.message);
    }
  }

  const localKey = `local:${key}`;
  const target = path.join(LOCAL_UPLOAD_DIR, key);
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  await fs.promises.writeFile(target, file.buffer);
  return localKey;
}

function localPathFromKey(objectKey) {
  if (!objectKey || !objectKey.startsWith('local:')) return null;
  const rel = objectKey.slice('local:'.length);
  const resolved = path.resolve(LOCAL_UPLOAD_DIR, rel);
  const root = path.resolve(LOCAL_UPLOAD_DIR);
  if (!resolved.startsWith(root + path.sep)) return null;
  return resolved;
}

function jsonp(res, cb, payload, status = 200) {
  const safeCb = /^[A-Za-z_$][\w$]*$/.test(cb || '') ? cb : 'callback';
  res.status(status);
  res.type('application/javascript');
  res.send(`${safeCb}(${JSON.stringify(payload)});`);
}

function formBridge(res, cb, payload, status = 200) {
  const safeCb = /^[A-Za-z_$][\w$]*$/.test(cb || '') ? cb : 'callback';
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  res.status(status);
  res.type('html');
  res.send(`<!doctype html><meta charset="utf-8"><script>parent.${safeCb}(${json});</script>`);
}

async function allDataPayload() {
  const [rows] = await pool.query('SELECT `key`, `value` FROM app_data');
  const result = {};
  rows.forEach(r => {
    try { result['hr_' + r.key] = JSON.parse(r.value); } catch { /* 跳过损坏的数据 */ }
  });
  return result;
}

function renderIndexWithBootstrap(res, payload) {
  const html = require('fs').readFileSync(INDEX_FILE, 'utf8');
  const safePayload = JSON.stringify(payload).replace(/</g, '\\u003c');
  const script = `<script>window.__HR_BOOTSTRAP__=${safePayload};window.addEventListener('load',function(){if(window.__HR_APPLY_BOOTSTRAP__)window.__HR_APPLY_BOOTSTRAP__(window.__HR_BOOTSTRAP__);});</script>`;
  res.type('html').send(html.replace('</body>', script + '</body>'));
}

// ═══ JWT 中间件 ═══
function auth(req, res, next) {
  // 支持 Authorization: Bearer <token> 或 ?token=<token>（用于文件下载重定向）
  const raw = req.headers.authorization || '';
  const token = raw.startsWith('Bearer ') ? raw.slice(7) : (req.query.token || req.body?.token || '');
  if (!token) return res.status(401).json({ error: '未登录' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: '登录已过期，请重新登录' });
  }
}

// ═══ 数据库辅助 ═══
async function dbGet(key) {
  const [rows] = await pool.query('SELECT `value` FROM app_data WHERE `key`=?', [key]);
  if (!rows.length) return null;
  try { return JSON.parse(rows[0].value); } catch { return null; }
}

async function dbSet(key, value) {
  const v = JSON.stringify(value);
  await pool.query(
    'INSERT INTO app_data(`key`,`value`) VALUES(?,?) ON DUPLICATE KEY UPDATE `value`=?',
    [key, v, v]
  );
}

async function loginPayload(username, password) {
  if (!username || !password) {
    return { status: 400, body: { error: '请输入用户名和密码' } };
  }

  let users = await dbGet('sysUsers');
  // 首次启动：初始化默认超级管理员
  if (!users || !users.length) {
    users = [{
      id: 'admin',
      username: ADMIN_DEFAULT_USERNAME,
      pwd: ADMIN_DEFAULT_PASSWORD,
      name: '超级管理员',
      role: '超级管理员',
      dept: '',
      status: '启用'
    }];
    await dbSet('sysUsers', users);
  }

  const user = users.find(u => u.username === username && u.pwd === password && u.status === '启用');
  if (!user) return { status: 401, body: { error: '用户名或密码错误' } };

  const token = jwt.sign(
    { id: user.id, username: user.username, name: user.name, role: user.role },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES }
  );

  return {
    status: 200,
    body: {
      token,
      user: { id: user.id, username: user.username, name: user.name, role: user.role, dept: user.dept || '' }
    }
  };
}

// GET /api/health — 上线后健康检查
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, service: 'hr-system', db: 'ok' });
  } catch (e) {
    console.error('[health]', e);
    res.status(500).json({ ok: false, service: 'hr-system', db: 'error' });
  }
});

// ═══════════════════════════════════
// ── 认证接口
// ═══════════════════════════════════

// POST /api/auth/login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const result = await loginPayload(username, password);
    res.status(result.status).json(result.body);
  } catch (e) {
    console.error('[login]', e);
    res.status(500).json({ error: '服务器内部错误' });
  }
});

// POST /api/auth/loginform — 表单兼容登录，给拦截普通 AJAX 的浏览器兜底
app.post('/api/auth/loginform', async (req, res) => {
  try {
    const result = await loginPayload(req.body.username, req.body.password);
    formBridge(res, req.body.cb, result.body, result.status);
  } catch (e) {
    console.error('[loginform]', e);
    formBridge(res, req.body.cb, { error: '服务器内部错误' }, 500);
  }
});

// GET /api/auth/me — 验证 token 并返回当前用户信息
app.get('/api/auth/me', auth, async (req, res) => {
  try {
    const users = await dbGet('sysUsers') || [];
    const user = users.find(u => u.id === req.user.id && u.status === '启用');
    if (!user) return res.status(401).json({ error: '账号已停用' });
    res.json({ id: user.id, username: user.username, name: user.name, role: user.role, dept: user.dept || '' });
  } catch (e) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// POST /api/login-page — 传统表单登录，兼容拦截 AJAX 的浏览器
app.post('/api/login-page', async (req, res) => {
  try {
    const result = await loginPayload(req.body.username, req.body.password);
    if (result.status !== 200) {
      renderIndexWithBootstrap(res, { error: result.body.error || '用户名或密码错误' });
      return;
    }
    const data = await allDataPayload();
    renderIndexWithBootstrap(res, { login: result.body, data });
  } catch (e) {
    console.error('[login-page]', e);
    renderIndexWithBootstrap(res, { error: '服务器内部错误' });
  }
});

// ═══════════════════════════════════
// ── 数据 KV 接口（对应 localStorage）
// ═══════════════════════════════════

// GET /api/data — 拉取全部数据（登录后首次加载）
app.get('/api/data', auth, async (req, res) => {
  try {
    res.json(await allDataPayload());
  } catch (e) {
    console.error('[data/get-all]', e);
    res.status(500).json({ error: '服务器错误' });
  }
});

// POST /api/dataform — 表单兼容数据加载，给拦截普通 AJAX 的浏览器兜底
app.post('/api/dataform', auth, async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT `key`, `value` FROM app_data');
    const result = {};
    rows.forEach(r => {
      try { result['hr_' + r.key] = JSON.parse(r.value); } catch { /* 跳过损坏的数据 */ }
    });
    formBridge(res, req.body.cb, result);
  } catch (e) {
    console.error('[data/form]', e);
    formBridge(res, req.body.cb, { error: '服务器错误' }, 500);
  }
});

// PUT /api/data/:key — 保存单个数据键
app.put('/api/data/:key', auth, async (req, res) => {
  try {
    const key = req.params.key;
    const { value } = req.body;
    if (value === undefined) return res.status(400).json({ error: '缺少 value' });
    await dbSet(key, value);
    res.json({ ok: true });
  } catch (e) {
    console.error('[data/put]', e);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ═══════════════════════════════════
// ── 简历文件接口（存 OSS，元数据存 MySQL）
// ═══════════════════════════════════

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 } // 最大 30MB
});

// POST /api/files/upload — 上传简历到 OSS
app.post('/api/files/upload', auth, upload.single('file'), async (req, res) => {
  try {
    const { candId } = req.body;
    if (!req.file) return res.status(400).json({ error: '未收到文件' });
    if (!candId)   return res.status(400).json({ error: '缺少 candId' });

    const id     = uid();
    const ext    = path.extname(req.file.originalname) || '';
    const objectKey = await saveResumeObject(`resumes/${candId}/${id}${ext}`, req.file);

    const now = new Date();
    const uploadDate = now.getFullYear() + '-'
      + String(now.getMonth() + 1).padStart(2, '0') + '-'
      + String(now.getDate()).padStart(2, '0') + 'T'
      + String(now.getHours()).padStart(2, '0') + ':'
      + String(now.getMinutes()).padStart(2, '0') + ':'
      + String(now.getSeconds()).padStart(2, '0');

    await pool.query(
      'INSERT INTO resume_files(id,cand_id,filename,oss_key,size,upload_date) VALUES(?,?,?,?,?,?)',
      [id, candId, req.file.originalname, objectKey, req.file.size, uploadDate]
    );

    res.json({ id, name: req.file.originalname, type: req.file.mimetype, size: req.file.size, uploadDate, candId });
  } catch (e) {
    console.error('[files/upload]', e);
    res.status(500).json({ error: '上传失败：' + e.message });
  }
});

// GET /api/files/cand/:candId — 查询候选人名下所有简历
app.get('/api/files/cand/:candId', auth, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, cand_id, filename, size, upload_date FROM resume_files WHERE cand_id=? ORDER BY created_at DESC',
      [req.params.candId]
    );
    res.json(rows.map(r => ({
      id:         r.id,
      name:       r.filename,
      size:       r.size,
      uploadDate: r.upload_date,
      candId:     r.cand_id
    })));
  } catch (e) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// GET /api/files/:id/download — 下载简历（跳转到 OSS 签名 URL）
app.get('/api/files/:id/download', auth, async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM resume_files WHERE id=?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: '文件不存在' });
    const r   = rows[0];
    const localFile = localPathFromKey(r.oss_key);
    if (localFile) {
      return res.download(localFile, r.filename);
    }
    const url = oss.signatureUrl(r.oss_key, {
      expires: 300,
      response: {
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(r.filename)}`
      }
    });
    res.redirect(url);
  } catch (e) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// GET /api/files/:id/view — 预览简历（跳转到 OSS 签名 URL）
app.get('/api/files/:id/view', auth, async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM resume_files WHERE id=?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: '文件不存在' });
    const localFile = localPathFromKey(rows[0].oss_key);
    if (localFile) {
      return res.sendFile(localFile);
    }
    const url = oss.signatureUrl(rows[0].oss_key, { expires: 300 });
    res.redirect(url);
  } catch (e) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// DELETE /api/files/:id — 删除简历
app.delete('/api/files/:id', auth, async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT oss_key FROM resume_files WHERE id=?', [req.params.id]);
    if (rows.length) {
      const localFile = localPathFromKey(rows[0].oss_key);
      if (localFile) {
        await fs.promises.unlink(localFile).catch(() => {});
      } else {
        await oss.delete(rows[0].oss_key).catch(() => {}); // OSS 删除失败不阻断
      }
      await pool.query('DELETE FROM resume_files WHERE id=?', [req.params.id]);
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// PUT /api/files/migrate — 候选人合并时迁移简历归属
app.put('/api/files/migrate', auth, async (req, res) => {
  try {
    const { fromId, toId } = req.body || {};
    if (!fromId || !toId) return res.status(400).json({ error: '缺少参数' });
    await pool.query('UPDATE resume_files SET cand_id=? WHERE cand_id=?', [toId, fromId]);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// ═══════════════════════════════════
// ── SPA 兜底：所有非 /api 请求返回 index.html
// ═══════════════════════════════════
app.get('*', (req, res) => {
  res.sendFile(INDEX_FILE);
});

// ═══ 启动 ═══
const PORT = parseInt(process.env.PORT || '3000');
app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n✅ HR System 运行中 → http://0.0.0.0:${PORT}`);
  console.log(`   默认管理员账号: ${ADMIN_DEFAULT_USERNAME}`);
  console.log(`   首次登录后请立即修改密码\n`);
});
