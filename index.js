/**
 * Host half of the merged dev-hub plugin (研发助手).
 *
 * Registers two same-origin HTTP prefixes on the host webServer:
 *  - /yapi-proxy/*    : logs into the intranet YApi, holds the session cookie,
 *                       and proxies read-only queries for the Client panel
 *                       (/meta for config visibility, /api/* passthrough).
 *  - /zentao-plugin/* : proxies the intranet ZenTao (禅道) web session API:
 *                       GET /bugs → 我的地盘 → 指派给我
 *                       GET /bug/<id> → 详情（含历史记录与评论）
 *                       GET /file/<file-*> → 步骤/评论图片
 *                       GET /attach/<id> → 附件（支持 Range，供视频拖动）
 *
 * The browser half calls these paths same-origin, so no CORS and no
 * browser-held credentials are involved. Account passwords live only in this
 * plugin's Host config (plain text on this machine, accepted by design).
 *
 * All config fields are declared volatile: edits through the settings store
 * apply live without reloading this plugin, and every consumer reads values
 * through cfg() accessors instead of captured properties.
 */
import Schema from '@deepseek-ai/schemastery';
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const Config = Schema.object({
  yapi: Schema.object({
    baseURL: Schema.string().default('').description('YApi 内网地址（例如 http://yapi.example.com:8002/）').volatile(),
    email: Schema.string().default('').description('YApi 登录邮箱').volatile(),
    password: Schema.string().default('').description('YApi 登录密码').volatile(),
    showLeftSidebar: Schema.boolean().default(true).description('在左侧边栏展示 YApi 入口').volatile(),
    showRightSidebar: Schema.boolean().default(true).description('在右侧边栏展示 YApi 入口').volatile(),
  }).description('YApi 接口文档'),
  zentao: Schema.object({
    baseUrl: Schema.string().default('').description('禅道内网地址（含 /zentao 路径）').volatile(),
    username: Schema.string().default('').description('用户名').volatile(),
    password: Schema.string().default('').description('密码').volatile(),
    showLeftSidebar: Schema.boolean().default(true).description('在左侧边栏展示禅道入口').volatile(),
    showRightSidebar: Schema.boolean().default(true).description('在右侧边栏展示禅道入口').volatile(),
  }).description('禅道 Bug 查询'),
});

/** Unwrap one Schemastery volatile reference (live accessors expose `.get()`). */
function unwrap(value) {
  if (value && typeof value === 'object' && typeof value.get === 'function') return value.get();
  return value;
}

export function apply(ctx, config) {
  /** Path-resilient config read: unwraps volatile references at every level. */
  function cfg(...path) {
    let value = config;
    for (const key of path) {
      value = unwrap(value);
      value = value == null ? undefined : value[key];
    }
    return unwrap(value);
  }

  function sendJson(res, code, body) {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(body));
  }

  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'prefix',
      path: '/yapi-proxy',
      handler: (req, res) => handleYapi(req, res).catch((error) => {
        sendJson(res, 502, { errcode: 502, errmsg: error instanceof Error ? error.message : String(error) });
      }),
    }), 'dev-hub: yapi proxy route');
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'prefix',
      path: '/zentao-plugin',
      handler: (req, res) => handleZentao(req, res).catch((error) => {
        sendJson(res, 502, { error: String((error && error.message) || error) });
      }),
    }), 'dev-hub: zentao proxy route');
  });

  /** ----------------------------------------------------------------
   * YApi subsystem: cookie session, single-flight login, read-only proxy.
   */
  const yapi = { cookie: '', creds: null, loginInFlight: null };

  /** The credential triple this cookie was logged in with. A mismatch forces
   *  re-login, so switching or clearing accounts can never reuse an old
   *  user's session. */
  function yapiCredsKey() {
    return [cfg('yapi', 'baseURL'), cfg('yapi', 'email'), cfg('yapi', 'password')]
      .map((v) => String(v ?? '')).join('\u0000');
  }

  function yapiBase() {
    const url = String(cfg('yapi', 'baseURL') || '').replace(/\/+$/, '');
    if (!url) throw new Error('请先在「设置 → 研发助手 → YApi 服务」中配置 YApi 地址');
    return url;
  }

  /** Login once; concurrent callers share a single in-flight attempt. */
  function yapiLogin() {
    yapi.loginInFlight ??= (async () => {
      try {
        const res = await fetch(`${yapiBase()}/api/user/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: cfg('yapi', 'email'), password: cfg('yapi', 'password') }),
        });
        const setCookies =
          typeof res.headers.getSetCookie === 'function'
            ? res.headers.getSetCookie()
            : [];
        const next = setCookies.map((row) => row.split(';')[0]).join('; ');
        let body = null;
        try {
          body = JSON.parse(await res.text());
        } catch {}
        if (!body || body.errcode !== 0) {
          throw new Error(
            body?.errmsg || `YApi login failed with HTTP ${res.status}`,
          );
        }
        yapi.cookie = next;
        yapi.creds = yapiCredsKey();
      } finally {
        yapi.loginInFlight = null;
      }
    })();
    return yapi.loginInFlight;
  }

  async function handleYapi(req, res) {
    const rest = req.url.slice('/yapi-proxy'.length);
    if (rest === '/meta' && req.method === 'GET') {
      const baseURL = String(cfg('yapi', 'baseURL') || '');
      const email = String(cfg('yapi', 'email') || '');
      sendJson(res, 200, {
        errcode: 0,
        data: {
          baseURL,
          email,
          configured: !!(baseURL.trim() && email.trim()),
        },
      });
      return;
    }
    if (req.method !== 'GET' || !rest.startsWith('/api/')) {
      sendJson(res, 404, { errcode: 404, errmsg: 'Not found' });
      return;
    }
    // A credentials change (incl. clearing) must never reuse the previous session.
    if (yapi.cookie && yapi.creds !== yapiCredsKey()) {
      yapi.cookie = '';
      yapi.creds = null;
    }
    const call = () =>
      fetch(`${yapiBase()}${rest}`, {
        headers: { cookie: yapi.cookie, accept: 'application/json' },
      });
    if (!yapi.cookie) await yapiLogin();
    let upstream = await call();
    let text = await upstream.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {}
    // YApi answers "please login" with errcode 40011: relogin once and retry.
    if (data && (data.errcode === 40011 || data.errcode === 401)) {
      await yapiLogin();
      upstream = await call();
      text = await upstream.text();
      try {
        data = JSON.parse(text);
      } catch {}
    }
    if (upstream.status !== 200) {
      sendJson(res, upstream.status, { errcode: upstream.status, errmsg: text.slice(0, 300) });
      return;
    }
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    });
    res.end(text);
  }

  /** ----------------------------------------------------------------
   * ZenTao subsystem: zentaosid web session (no cookie jar needed — the
   * session id travels in the URL query, matching ZenTao's own API
   * conventions; a Cookie header is sent as well for safety).
   */
  let sid = null;
  /** The credential triple this sid was logged in with. A mismatch forces
   *  re-login, so switching or clearing accounts can never reuse an old
   *  user's session. */
  let sidCreds = null;

  function zentaoCredsKey() {
    return [cfg('zentao', 'baseUrl'), cfg('zentao', 'username'), cfg('zentao', 'password')]
      .map((v) => String(v ?? '')).join('\u0000');
  }

  function zentaoSessionValid() {
    return !!sid && sidCreds === zentaoCredsKey();
  }

  function zentaoBase() {
    const url = String(cfg('zentao', 'baseUrl') || '').replace(/\/+$/, '');
    if (!url) throw new Error('请先在「设置 → 研发助手 → 禅道」中配置禅道地址');
    return url;
  }

  async function zentaoRaw(pathname, { post } = {}) {
    const url = zentaoBase() + pathname + (pathname.includes('?') ? '&' : '?') + 'zentaosid=' + sid;
    const res = await fetch(url, {
      method: post ? 'POST' : 'GET',
      headers: {
        Cookie: 'zentaosid=' + sid,
        'X-Requested-With': 'XMLHttpRequest',
        ...(post ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error('禅道 HTTP ' + res.status + '（' + pathname + '）');
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      // ZenTao 偶发返回 HTML（PHP 报错页/会话异常页）而非 JSON，标记后由
      // zenGet 重新登录并重试一次。
      const err = new Error('HTML_RESPONSE');
      err.html = text;
      throw err;
    }
  }

  async function zentaoLogin() {
    const url = zentaoBase() + '/api-getsessionid.json';
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    const env = await res.json();
    const info = typeof env.data === 'string' ? JSON.parse(env.data) : env.data;
    if (!info || !info.sessionID) throw new Error('无法获取禅道会话 ID');
    sid = info.sessionID;
    const body = new URLSearchParams({
      account: String(cfg('zentao', 'username') || ''),
      password: String(cfg('zentao', 'password') || ''),
    });
    const lr = await fetch(zentaoBase() + '/user-login.json?zentaosid=' + sid, {
      method: 'POST',
      headers: {
        Cookie: 'zentaosid=' + sid,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(20000),
    });
    const lenv = await lr.json();
    if (lenv.status !== 'success' || String(lenv.locate || '').includes('user-login')) {
      sid = null;
      sidCreds = null;
      throw new Error('禅道登录失败，请检查设置中的用户名和密码');
    }
    sidCreds = zentaoCredsKey();
  }

  /** GET a ZenTao JSON page; re-login when the session is missing, bound to
   *  different credentials, has expired, or ZenTao returned an HTML page. */
  async function zenGet(pathname) {
    if (!zentaoSessionValid()) await zentaoLogin();
    let env;
    try {
      env = await zentaoRaw(pathname);
    } catch (e) {
      if (!e || e.message !== 'HTML_RESPONSE') throw e;
      // HTML 响应：会话可能已被服务端作废，重登后重试一次。
      sid = null;
      await zentaoLogin();
      env = await zentaoRaw(pathname);
    }
    let data = typeof env.data === 'string' ? JSON.parse(env.data) : env.data;
    const loggedOut = env.status !== 'success'
      || !data || /^(用户登录|访问受限)/.test(String(data.title || ''));
    if (loggedOut) {
      sid = null;
      await zentaoLogin();
      env = await zentaoRaw(pathname);
      data = typeof env.data === 'string' ? JSON.parse(env.data) : env.data;
    }
    if (!data) throw new Error('禅道返回了空数据（' + pathname + '）');
    return data;
  }

  /** Rewrite ZenTao file links through the Host proxy (browser has no ZenTao session). */
  function absolutize(html) {
    if (typeof html !== 'string') return html || '';
    return html
      // /zentao/file-xxx.png | http(s)://host/zentao/file-xxx.png → /zentao-plugin/file/file-xxx.png
      .replace(/(src|href)="(?:https?:\/\/[^"]+)?\/zentao\/(file-[^"?#]+)([^"]*)"/g,
        '$1="/zentao-plugin/file/$2"')
      // Drop inline size handlers (setImageSize is a page global, undefined here).
      .replace(/\son(load|error|click)="[^"]*"/gi, '')
      .replace(/\son(load|error|click)='[^']*'/gi, '');
  }

  /** Fetch one ZenTao file with the session and stream it back. */
  const fileCache = new Map();
  async function fileBytes(name) {
    const hit = fileCache.get(name);
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit;
    if (!zentaoSessionValid()) await zentaoLogin();
    const url = zentaoBase() + '/' + name + '?zentaosid=' + sid;
    let res = await fetch(url, {
      headers: { Cookie: 'zentaosid=' + sid },
      signal: AbortSignal.timeout(30000),
    });
    // 会话过期或 PHP 报错页（重定向/HTML 响应）：重登并重试一次。
    const expired = (r2) => (r2.status >= 300 && r2.status < 400)
      || String(r2.headers.get('content-type') || '').includes('text/html');
    if (expired(res)) {
      sid = null;
      await zentaoLogin();
      res = await fetch(zentaoBase() + '/' + name + '?zentaosid=' + sid, {
        headers: { Cookie: 'zentaosid=' + sid },
        signal: AbortSignal.timeout(30000),
      });
    }
    if (!res.ok) throw new Error('取图失败 HTTP ' + res.status);
    const type = String(res.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim();
    if (type.includes('text/html')) throw new Error('禅道返回了错误页面而非图片（' + name + '）');
    const buf = Buffer.from(await res.arrayBuffer());
    const entry = { at: Date.now(), type, buf };
    if (fileCache.size > 120) fileCache.clear();
    fileCache.set(name, entry);
    return entry;
  }

  let productsCache = { at: 0, map: {} };
  async function productNames() {
    if (Date.now() - productsCache.at < 10 * 60 * 1000 && productsCache.map) return productsCache.map;
    try {
      const data = await zenGet('/product-all.json');
      const map = {};
      const raw = data.products || {};
      if (raw && typeof raw === 'object') {
        for (const [id, name] of Object.entries(raw)) map[String(id)] = String(name);
      }
      productsCache = { at: Date.now(), map };
      return map;
    } catch {
      return productsCache.map || {};
    }
  }

  let bugsCache = { at: 0, payload: null };

  /** Read a urlencoded POST body (resolve form fields). */
  function readFormBody(req) {
    return new Promise((resolve, reject) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
        if (raw.length > 2 * 1024 * 1024) reject(new Error('Body too large'));
      });
      req.on('end', () => resolve(new URLSearchParams(raw)));
      req.on('error', reject);
    });
  }

  /** Read a raw POST body as Buffer (multipart passthrough for resolve attachments). */
  function readRawBody(req, limit) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > limit) {
          reject(new Error('Body too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  /** Normalize a ZenTao modal POST response (.json): {result} branch vs view envelope vs non-JSON. */
  function parseActionResponse(text) {
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { parsed = null; }
    if (parsed && parsed.result === 'success') return { ok: true, result: 'success', message: null, load: parsed.load || parsed.locate || null };
    if (parsed && parsed.result === 'fail') return { ok: false, result: 'fail', message: parsed.message || parsed.data || '禅道返回 fail', load: null };
    if (parsed) return { ok: false, result: null, message: '禅道未处理提交（' + String(parsed.status || '未知响应') + '）：请检查表单字段', load: null };
    return { ok: false, result: null, message: '禅道返回了非 JSON 响应：' + String(text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150), load: null };
  }

  /** Forward a POST body to a ZenTao modal endpoint with the web session;
   *  re-login and retry once when the reply is not JSON (expired session). */
  async function relayModalPost(zentaoPath, body, contentType, timeoutMs) {
    if (!zentaoSessionValid()) await zentaoLogin();
    const post = () => fetch(zentaoBase() + zentaoPath + (zentaoPath.includes('?') ? '&' : '?') + 'zentaosid=' + sid, {
      method: 'POST',
      headers: {
        Cookie: 'zentaosid=' + sid,
        'Content-Type': contentType,
        'X-Requested-With': 'XMLHttpRequest',
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    let upstream = await post();
    let text = await upstream.text();
    let probe = null;
    try { probe = JSON.parse(text); } catch { probe = null; }
    if (!probe || (upstream.status >= 300 && upstream.status < 400)) {
      sid = null;
      await zentaoLogin();
      upstream = await post();
      text = await upstream.text();
    }
    return parseActionResponse(text);
  }

  /** Read a POST body as forwardable {body, ct, timeoutMs}; multipart passes through raw. */
  async function readForwardBody(req, rawLimit) {
    const contentType = String(req.headers['content-type'] || '');
    if (contentType.includes('multipart/form-data')) {
      return { body: await readRawBody(req, rawLimit), ct: contentType, timeoutMs: 600000 };
    }
    const params = await readFormBody(req);
    return { body: params.toString(), ct: 'application/x-www-form-urlencoded', timeoutMs: 30000 };
  }

  async function handleZentao(req, res) {
    const { pathname } = new URL(req.url, 'http://x');
    // 配置不完整一律拒绝查询（清空配置后即使旧会话未过期也不可再用）。
    if (!cfg('zentao', 'baseUrl') || !cfg('zentao', 'username') || !cfg('zentao', 'password')) {
      return sendJson(res, 400, { error: '请先在「设置 → 研发助手 → 禅道」中完整配置禅道地址、用户名和密码' });
    }
    if (pathname === '/zentao-plugin/bugs') {
      const force = new URL(req.url, 'http://x').searchParams.get('refresh') === '1';
      const ck = zentaoCredsKey();
      if (!force && bugsCache.payload && bugsCache.ck === ck && Date.now() - bugsCache.at < 30000) {
        return sendJson(res, 200, bugsCache.payload);
      }
      const first = await zenGet('/my-work-bug-assignedTo--id_desc-0-500-1.json');
      // 禅道该接口的 recPerPage/page 参数只在 PATH_INFO 形式下生效
      // （my-work-bug-assignedTo--id_desc-<total>-<per>-<page>）。一次取全量；
      // 若单页容量不够（接口未来收紧上限）再按 pager 翻完剩余页。
      const pager = first.pager || {};
      const recTotal = Number(pager.recTotal) || 0;
      const perPage = Number(pager.recPerPage) || 500;
      const pageTotal = Math.min(Number(pager.pageTotal) || 1, 50);
      const rawAll = { ...(first.bugs && typeof first.bugs === 'object' ? first.bugs : {}) };
      for (let page = 2; page <= pageTotal; page++) {
        const data = await zenGet(`/my-work-bug-assignedTo--id_desc-${recTotal}-${perPage}-${page}.json`);
        const rb = data.bugs && typeof data.bugs === 'object' ? data.bugs : {};
        Object.assign(rawAll, rb);
      }
      const products = await productNames();
      const bugs = Object.values(rawAll).map((b) => ({
        id: String(b.id),
        title: String(b.title || ''),
        product: String(b.product || ''),
        productName: products[String(b.product)] || ('产品 ' + b.product),
        severity: Number(b.severity) || 0,
        pri: Number(b.pri) || 0,
        status: String(b.status || ''),
        openedBy: String(b.openedBy || ''),
        openedDate: String(b.openedDate || ''),
      })).sort((a, b) => Number(b.id) - Number(a.id));
      const payload = { bugs, total: bugs.length, webBase: zentaoBase() };
      bugsCache = { at: Date.now(), payload, ck };
      return sendJson(res, 200, payload);
    }
    // ZenTao attachment/step image: proxied so the browser needs no ZenTao session.
    const f = /^\/zentao-plugin\/file\/(file-[A-Za-z0-9_.\-]+)$/.exec(pathname);
    if (f) {
      const file = await fileBytes(f[1]);
      res.writeHead(200, {
        'Content-Type': file.type,
        'Content-Length': file.buf.length,
        'Cache-Control': 'private, max-age=300',
      });
      return res.end(file.buf);
    }
    // ZenTao attachment (bug.files / file-download-*): streamed to the browser
    // with the session; large files are also cached to disk so that the
    // video player can seek (Range requests are served from the cache).
    const at = /^\/zentao-plugin\/attach\/(\d+)$/.exec(pathname);
    if (at) {
      const q = new URL(req.url, 'http://x').searchParams;
      const ext = (q.get('ext') || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const EXT_TYPES = {
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
        webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml',
        mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
        txt: 'text/plain; charset=utf-8', log: 'text/plain; charset=utf-8',
        pdf: 'application/pdf', doc: 'application/msword',
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        xls: 'application/vnd.ms-excel',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        zip: 'application/zip', rar: 'application/x-rar-compressed', '7z': 'application/x-7z-compressed',
      };
      const type = EXT_TYPES[ext] || 'application/octet-stream';
      const dl = q.get('dl') === '1';
      const disposition = dl ? 'attachment' : (type.startsWith('image/') || type.startsWith('video/') ? 'inline' : 'attachment');
      const name = (q.get('name') || ('attachment-' + at[1])).replace(/["\r\n]/g, '');
      const dispositionValue = disposition + "; filename*=UTF-8''" + encodeURIComponent(name);
      const headers = {
        'Content-Type': type,
        'Cache-Control': 'private, max-age=300',
        'Accept-Ranges': 'bytes',
        'Content-Disposition': dispositionValue,
      };

      // Disk cache: the first request downloads from ZenTao (streaming through
      // to the browser as it arrives), later requests — including Range
      // requests for video seeking — are served straight from the cache file.
      const cacheFile = join(tmpdir(), 'dsh-zentao-attach-' + at[1]);
      const rangeHeader = req.headers.range;
      if (existsSync(cacheFile)) {
        const st = statSync(cacheFile);
        const m2 = rangeHeader ? /^bytes=(\d*)-(\d*)$/.exec(rangeHeader) : null;
        if (m2) {
          let start = m2[1] === '' ? null : parseInt(m2[1], 10);
          let end = m2[2] === '' ? st.size - 1 : parseInt(m2[2], 10);
          if (start === null) start = Math.max(0, st.size - end);
          else if (Number.isNaN(end) || end >= st.size) end = st.size - 1;
          if (Number.isNaN(start) || start >= st.size || end < start) {
            res.writeHead(416, { 'Content-Range': 'bytes */' + st.size });
            return res.end();
          }
          res.writeHead(206, {
            'Content-Type': type,
            'Content-Length': end - start + 1,
            'Content-Range': 'bytes ' + start + '-' + end + '/' + st.size,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'private, max-age=300',
            'Content-Disposition': dispositionValue,
          });
          const rs = createReadStream(cacheFile, { start, end });
          rs.on('error', () => res.destroy());
          return rs.pipe(res);
        }
        res.writeHead(200, {
          'Content-Type': type,
          'Content-Length': st.size,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'private, max-age=300',
          'Content-Disposition': dispositionValue,
        });
        const rs = createReadStream(cacheFile);
        rs.on('error', () => res.destroy());
        return rs.pipe(res);
      }

      // Not cached yet: fetch from ZenTao (re-login on session expiry), tee
      // the stream — one branch to the browser (immediate playback), one to a
      // `.part` file. Only a COMPLETE download is promoted to the cache file:
      // browsers abort full-body requests mid-way (e.g. after reading video
      // metadata), and an interrupted tee must never become the cache.
      if (!zentaoSessionValid()) await zentaoLogin();
      const partFile = cacheFile + '.part';
      try { rmSync(partFile, { force: true }); } catch { /* best effort */ }
      let upstream = await fetch(zentaoBase() + '/file-download-' + at[1] + '.json?zentaosid=' + sid, {
        headers: { Cookie: 'zentaosid=' + sid },
        signal: AbortSignal.timeout(600000),
      });
      if (upstream.status >= 300 && upstream.status < 400
        || String(upstream.headers.get('content-type') || '').includes('text/html')) {
        sid = null;
        await zentaoLogin();
        upstream = await fetch(zentaoBase() + '/file-download-' + at[1] + '.json?zentaosid=' + sid, {
          headers: { Cookie: 'zentaosid=' + sid },
          signal: AbortSignal.timeout(600000),
        });
      }
      if (!upstream.ok) throw new Error('取附件失败 HTTP ' + upstream.status);
      const upstreamType = upstream.headers.get('content-type');
      if (upstreamType && upstreamType.includes('text/html')) throw new Error('禅道返回了错误页面而非附件（file-download-' + at[1] + '）');
      const length = Number(upstream.headers.get('content-length')) || undefined;
      // 禅道对附件统一返回 octet-stream：保留按扩展名推断的类型（视频播放需要）。
      if (upstreamType && !upstreamType.includes('octet-stream')) headers['Content-Type'] = upstreamType;
      if (length) headers['Content-Length'] = length;
      res.writeHead(200, headers);
      const ws = createWriteStream(partFile);
      let bytes = 0;
      let upstreamError = null;
      ws.on('error', () => {});
      const nodeStream = Readable.fromWeb(upstream.body);
      nodeStream.on('data', (chunk) => { bytes += chunk.length; ws.write(chunk); });
      nodeStream.on('error', (err) => { upstreamError = err; });
      nodeStream.on('end', () => {
        ws.end(() => {
          const complete = !upstreamError && (length === undefined || bytes === length);
          if (complete) {
            try { rmSync(cacheFile, { force: true }); renameSync(partFile, cacheFile); } catch { /* best effort */ }
          } else {
            try { rmSync(partFile, { force: true }); } catch { /* best effort */ }
          }
        });
      });
      nodeStream.on('error', () => { res.destroy(); });
      nodeStream.pipe(res);
      return;
    }
    // 解决表单数据：解决版本下拉（builds）与指派人下拉（users）+ 默认指派人（创建人）。
    const rf = /^\/zentao-plugin\/bug\/(\d+)\/resolve-form$/.exec(pathname);
    if (rf && req.method === 'GET') {
      const data = await zenGet('/bug-resolve-' + rf[1] + '.json');
      const buildMap = data.builds && typeof data.builds === 'object' ? data.builds : {};
      const builds = Object.values(buildMap)
        .map((b2) => ({ value: String((b2 && b2.value) ?? ''), text: String((b2 && b2.text) ?? '') }))
        .filter((b2) => b2.value);
      const userMap = data.users && typeof data.users === 'object' ? data.users : {};
      const users = Object.entries(userMap)
        .map(([account, label]) => ({ account, label: String(label).replace(/^[A-Z]:/, '') }))
        .filter((u) => u.account);
      const bug = data.bug || {};
      return sendJson(res, 200, {
        ok: true,
        builds,
        users,
        openedBy: String(bug.openedBy || ''),
        assignedTo: String((bug.assignedTo && typeof bug.assignedTo === 'object' ? bug.assignedTo.account : bug.assignedTo) || ''),
      });
    }
    // 提交解决：urlencoded 走白名单重建；multipart（附件随表单一次提交）原样透传。
    // 失败（会话过期）时重登重试一次。
    const rs = /^\/zentao-plugin\/bug\/(\d+)\/resolve$/.exec(pathname);
    if (rs && req.method === 'POST') {
      const contentType = String(req.headers['content-type'] || '');
      let forwardBody = null;
      let forwardCt = null;
      let timeoutMs = 30000;
      if (contentType.includes('multipart/form-data')) {
        forwardBody = await readRawBody(req, 130 * 1024 * 1024);
        forwardCt = contentType;
        timeoutMs = 600000;
      } else {
        const raw = await readFormBody(req);
        const allowed = ['resolution', 'resolvedBuild', 'resolvedDate', 'assignedTo', 'comment', 'buildName', 'createBuild'];
        const out = new URLSearchParams();
        for (const key of allowed) {
          const v = raw.get(key);
          if (v !== null && v !== '') out.set(key, v);
        }
        if (!out.get('resolution')) {
          return sendJson(res, 400, { ok: false, error: '请选择解决方案' });
        }
        forwardBody = out.toString();
        forwardCt = 'application/x-www-form-urlencoded';
      }
      return sendJson(res, 200, await relayModalPost('/bug-resolve-' + rs[1] + '.json', forwardBody, forwardCt, timeoutMs));
    }
    // 指派表单数据：指派人下拉（users，与解决表单同构）。
    const af = /^\/zentao-plugin\/bug\/(\d+)\/assign-form$/.exec(pathname);
    if (af && req.method === 'GET') {
      const data = await zenGet('/bug-assignTo-' + af[1] + '.json');
      const userMap = data.users && typeof data.users === 'object' ? data.users : {};
      const users = Object.entries(userMap)
        .map(([acc, label]) => ({ account: acc, label: String(label).replace(/^[A-Z]:/, '') }))
        .filter((u) => u.account);
      const bug = data.bug || {};
      return sendJson(res, 200, { ok: true, users, openedBy: String(bug.openedBy || '') });
    }
    // 提交指派：multipart（mailto[] 多选）原样透传；urlencoded 走白名单重建。
    const as = /^\/zentao-plugin\/bug\/(\d+)\/assign$/.exec(pathname);
    if (as && req.method === 'POST') {
      const contentType = String(req.headers['content-type'] || '');
      let forwardBody = null;
      let forwardCt = null;
      const timeoutMs = 30000;
      if (contentType.includes('multipart/form-data')) {
        forwardBody = await readRawBody(req, 8 * 1024 * 1024);
        forwardCt = contentType;
      } else {
        const raw = await readFormBody(req);
        const out = new URLSearchParams();
        const at = raw.get('assignedTo');
        if (!at) {
          return sendJson(res, 400, { ok: false, error: '请选择指派给' });
        }
        out.set('assignedTo', at);
        for (const v of raw.getAll('mailto[]')) {
          if (v) out.append('mailto[]', v);
        }
        const cm = raw.get('comment');
        if (cm) out.set('comment', cm);
        forwardBody = out.toString();
        forwardCt = 'application/x-www-form-urlencoded';
      }
      return sendJson(res, 200, await relayModalPost('/bug-assignTo-' + as[1] + '.json', forwardBody, forwardCt, timeoutMs));
    }
    // 激活表单数据：指派人下拉 + 影响版本下拉（该接口 builds 为 {id: 名称} 平面映射）。
    const avf = /^\/zentao-plugin\/bug\/(\d+)\/activate-form$/.exec(pathname);
    if (avf && req.method === 'GET') {
      const data = await zenGet('/bug-activate-' + avf[1] + '.json');
      const userMap = data.users && typeof data.users === 'object' ? data.users : {};
      const users = Object.entries(userMap)
        .map(([acc, label]) => ({ account: acc, label: String(label).replace(/^[A-Z]:/, '') }))
        .filter((u) => u.account);
      const buildMap = data.builds && typeof data.builds === 'object' ? data.builds : {};
      const builds = Object.entries(buildMap)
        .map(([k, v]) => ({ value: String(k), text: String(v) }))
        .filter((b2) => b2.value);
      const bug = data.bug || {};
      return sendJson(res, 200, { ok: true, users, builds, openedBy: String(bug.openedBy || '') });
    }
    // 提交关闭（仅备注）与激活（指派给 + 影响版本 + 备注 + 附件），透传规则同上。
    const cs = /^\/zentao-plugin\/bug\/(\d+)\/close$/.exec(pathname);
    if (cs && req.method === 'POST') {
      const fwd = await readForwardBody(req, 8 * 1024 * 1024);
      return sendJson(res, 200, await relayModalPost('/bug-close-' + cs[1] + '.json', fwd.body, fwd.ct, fwd.timeoutMs));
    }
    const av = /^\/zentao-plugin\/bug\/(\d+)\/activate$/.exec(pathname);
    if (av && req.method === 'POST') {
      const fwd = await readForwardBody(req, 130 * 1024 * 1024);
      return sendJson(res, 200, await relayModalPost('/bug-activate-' + av[1] + '.json', fwd.body, fwd.ct, fwd.timeoutMs));
    }
    const m = /^\/zentao-plugin\/bug\/(\d+)$/.exec(pathname);
    if (m) {
      const data = await zenGet('/bug-view-' + m[1] + '.json');
      const b = data.bug || {};
      const actionsSrc = data.actions && typeof data.actions === 'object' ? data.actions : {};
      const actions = Object.values(actionsSrc).map((a) => ({
        id: String(a.id || ''),
        action: String(a.action || ''),
        actor: String(a.actor || ''),
        date: String(a.date || ''),
        comment: absolutize(a.comment),
        history: Array.isArray(a.history) ? a.history.map((h) => ({
          field: String(h.field || ''),
          old: String(h.old ?? ''),
          new: String(h.new ?? ''),
        })) : [],
      }));
      const bug = {
        id: String(b.id),
        title: String(b.title || ''),
        product: String(b.product || ''),
        productName: (await productNames())[String(b.product)] || ('产品 ' + b.product),
        severity: Number(b.severity) || 0,
        pri: Number(b.pri) || 0,
        status: String(b.status || ''),
        type: String(b.type || ''),
        os: String(b.os || ''),
        browser: String(b.browser || ''),
        module: (() => {
          const p = Array.isArray(data.modulePath) ? data.modulePath[data.modulePath.length - 1] : '';
          const v = p && typeof p === 'object' ? (p.name || p.title || '') : (p || b.module || '');
          return String(v);
        })(),
        openedBy: String(b.openedBy || ''),
        openedDate: String(b.openedDate || ''),
        assignedTo: String((b.assignedTo && b.assignedTo.realname) || (typeof b.assignedTo === 'object' ? '' : b.assignedTo) || ''),
        assignedDate: String(b.assignedDate || ''),
        resolvedBy: String((b.resolvedBy && b.resolvedBy.realname) || (typeof b.resolvedBy === 'object' ? '' : b.resolvedBy) || ''),
        resolvedDate: String(b.resolvedDate || ''),
        resolution: String(b.resolution || ''),
        deadline: String(b.deadline || ''),
        steps: absolutize(b.steps),
        webUrl: zentaoBase() + '/bug-view-' + m[1] + '.html',
      };
      const filesSrc = b.files && typeof b.files === 'object' ? b.files : {};
      const attachments = Object.values(filesSrc).map((a) => ({
        id: String(a.id || ''),
        title: String(a.title || a.name || ''),
        extension: String(a.extension || '').toLowerCase(),
        size: Number(a.size) || 0,
        addedBy: String(a.addedBy || ''),
        addedDate: String(a.addedDate || ''),
        url: '/zentao-plugin/attach/' + a.id + '?ext=' + encodeURIComponent(String(a.extension || '')) + '&name=' + encodeURIComponent(String(a.title || a.name || a.id || 'file')),
      }));
      return sendJson(res, 200, { bug, attachments, actions });
    }
    return sendJson(res, 404, { error: 'not found' });
  }
}
