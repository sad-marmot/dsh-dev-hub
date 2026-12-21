/**
 * Client half of the merged dev-hub plugin (研发助手).
 *
 * Registers:
 *  - `sidebar.panellist` ×2     : 「YApi」/「禅道」 icons in the left start panel.
 *  - `main` (keyed) ×2          : the YApi browser and the ZenTao list/detail page.
 *  - `sidebarRightTabs` ×2      : right-sidebar tab types + guide entries.
 *  - `sidebar.right.pane.tab` ×2: right-sidebar page bodies.
 *  - `settings.section` ×1      : 设置 → 研发助手，含「YApi 服务」/「禅道」两个标签页
 *                                 （configForms 快照 + 失焦自动保存）。
 *
 * Data comes from the same-origin proxies `/yapi-proxy/*` and
 * `/zentao-plugin/*` served by the Host half, so the browser holds no
 * intranet credentials.
 */
window.__ModuleLoader__.load({
  id: 'dsh-dev-hub',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useRef, useState, useSyncExternalStore } = React;

    const FORM_ID = 'dev-hub';      // profile entry id: configForms + settings.mutate key
    const NS = 'yapiSidebar';       // locale namespace for the YApi dictionaries
    const API = '/yapi-proxy';

    /** The plugin's settings form, assigned during apply(); panels read the
     *  credential snapshot from it to react to changes (incl. clearing). */
    let settingsForm = null;

    /** ----------------------------------------------------------------
     * YApi constants & helpers.
     */
    const CIRCLE_COLORS = ['#34bfc4', '#f56a00', '#2196f3', '#4caf50', '#9c27b0', '#ff9800', '#e91e63', '#00bcd4'];
    const METHOD_COLORS = {
      GET: '#2196f3', POST: '#f56a00', PUT: '#9c27b0', DELETE: '#f44336',
      PATCH: '#ff9800', HEAD: '#607d8b', OPTIONS: '#607d8b',
    };
    /** execCommand fallback for copy when the async clipboard API is absent. */
    function fallbackCopy(text) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      ta.remove();
    }

    async function api(path) {
      const res = await fetch(`${API}${path}`);
      const data = await res.json();
      if (!res.ok || (data && data.errcode !== 0)) {
        throw new Error((data && data.errmsg) || `HTTP ${res.status}`);
      }
      return data.data;
    }

    function pretty(text) {
      if (typeof text !== 'string' || text.trim() === '') return '';
      try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
    }

    // ---------- styles (YApi panel) ----------
    const css = `
.ys-root{display:flex;flex-direction:column;height:100%;min-height:0;color:var(--dsw-alias-label-primary);font-size:13px;}
.ys-header{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none;min-width:0;}
.ys-header-title{font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ys-header-path{color:var(--dsw-alias-label-secondary);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ys-back{flex:none;border:none;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:2px 6px;border-radius:6px;font-size:14px;line-height:1;}
.ys-back:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);}
.ys-body{flex:1;min-height:0;overflow:auto;padding:12px;}
.ys-grid{display:flex;flex-wrap:wrap;gap:16px;}
.ys-card{width:84px;display:flex;flex-direction:column;align-items:center;gap:6px;cursor:pointer;border:none;background:transparent;padding:4px;border-radius:8px;color:var(--dsw-alias-label-primary);}
.ys-card:hover{background:var(--dsw-alias-bg-layer-2);}
.ys-circle{width:52px;height:52px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-size:18px;font-weight:600;}
.ys-card-label{font-size:12px;text-align:center;line-height:1.3;word-break:break-all;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
.ys-browser{display:flex;height:100%;min-height:0;}
.ys-side{flex:none;width:100%;max-width:100%;display:flex;flex-direction:column;border-right:1px solid var(--dsw-alias-border-l1);min-height:0;}
.ys-split .ys-side{width:44%;max-width:44%;}
.ys-search{margin:8px;flex:none;}
.ys-search-box{position:relative;display:flex;align-items:center;}
.ys-search-box input{width:100%;box-sizing:border-box;padding:5px 24px 5px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:12px;outline:none;}
.ys-search-box input:focus{border-color:var(--dsw-alias-brand-primary);}
.ys-search-clear{all:unset;position:absolute;right:4px;width:16px;height:16px;display:flex;align-items:center;justify-content:center;border-radius:50%;cursor:pointer;font-size:10px;line-height:1;color:var(--dsw-alias-label-secondary);}
.ys-search-clear:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);}
.ys-gsearch{position:relative;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none;}
.ys-gsearch-box input{width:100%;box-sizing:border-box;padding:5px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:12px;outline:none;}
.ys-gsearch-box input:focus{border-color:var(--dsw-alias-brand-primary);}
.ys-gsearch-drop{position:absolute;top:100%;left:10px;right:10px;z-index:50;margin-top:4px;max-height:280px;overflow:auto;background:var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1));border:1px solid var(--dsw-alias-border-l1);border-radius:8px;box-shadow:0 8px 20px rgba(0,0,0,0.25);}
.ys-gsearch-group{padding:5px 10px;font-size:11px;color:var(--dsw-alias-label-secondary);font-weight:600;}
.ys-gsearch-item{padding:5px 10px;cursor:pointer;font-size:12px;color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ys-gsearch-item:hover{background:var(--dsw-alias-bg-layer-2);}
.ys-gsearch-empty{padding:10px;font-size:12px;color:var(--dsw-alias-label-secondary);text-align:center;}
.rs-overlay{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;}
.rs-card{background:var(--dsw-alias-bg-layer-1, #2b2b30);color:inherit;border:1px solid var(--dsw-alias-border, rgba(128,128,128,0.3));border-radius:10px;padding:16px 18px;width:980px;height:480px;max-width:92vw;display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;box-shadow:0 8px 24px rgba(0,0,0,0.35);}
.rs-body{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;}
.rs-title{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;margin-bottom:12px;}
.rs-close{all:unset;cursor:pointer;margin-left:auto;font-size:16px;line-height:1;opacity:0.7;}
.rs-close:hover{opacity:1;}
.rs-row{display:flex;align-items:center;gap:10px;margin-bottom:10px;}
.rs-label{flex:0 0 72px;font-size:13px;opacity:0.75;}
.rs-input{flex:1;min-width:0;padding:5px 9px;border-radius:6px;border:1px solid var(--dsw-alias-border, rgba(128,128,128,0.35));background:transparent;color:inherit;font-size:13px;outline:none;box-sizing:border-box;}
.rs-input:focus{border-color:var(--dsw-alias-state-business-primary, #3b82f6);}
.rs-textarea{flex:1;min-width:0;min-height:0;padding:6px 9px;border-radius:6px;border:1px solid var(--dsw-alias-border, rgba(128,128,128,0.35));background:transparent;color:inherit;font-size:13px;outline:none;font-family:inherit;resize:none;overflow-y:auto;box-sizing:border-box;line-height:1.5;}
.rs-grow{flex:1 1 auto;min-height:94px;}
.rs-select{flex:1;min-width:0;padding:5px 6px;border-radius:6px;border:1px solid var(--dsw-alias-border, rgba(128,128,128,0.35));background:transparent;color:inherit;font-size:13px;outline:none;}
.rs-drop{z-index:30;overflow-y:auto;background:var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1, #2b2b30));color:inherit;border:1px solid var(--dsw-alias-border, rgba(128,128,128,0.3));border-radius:8px;box-shadow:0 8px 20px rgba(0,0,0,0.3);}
.rs-filezone{all:unset;display:flex;flex-direction:column;align-items:center;gap:2px;padding:10px;border:1px dashed var(--dsw-alias-border, rgba(128,128,128,0.4));border-radius:8px;cursor:pointer;font-size:13px;width:100%;box-sizing:border-box;}
.rs-filezone:hover{border-color:var(--dsw-alias-state-business-primary, #3b82f6);color:var(--dsw-alias-state-business-primary, #3b82f6);}
.rs-chip{display:inline-flex;align-items:center;gap:4px;padding:1px 8px;border-radius:999px;font-size:12px;border:1px solid var(--dsw-alias-border, rgba(128,128,128,0.35));}
.rs-item{padding:5px 10px;font-size:13px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.rs-item:hover{background:var(--dsw-alias-bg-layer-2, rgba(128,128,128,0.15));}
.rs-empty{padding:8px 10px;font-size:12px;opacity:0.6;}
.rs-err{color:#e05666;font-size:12px;margin-bottom:10px;}
.rs-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:4px;}
.rs-btn{all:unset;cursor:pointer;font-size:13px;padding:6px 16px;border-radius:8px;border:1px solid var(--dsw-alias-border, rgba(128,128,128,0.35));}
.rs-primary{background:var(--dsw-alias-state-business-primary, #3b82f6);border-color:var(--dsw-alias-state-business-primary, #3b82f6);color:#fff;}
.rs-check{display:flex;align-items:center;gap:6px;font-size:12px;opacity:0.85;flex:0 0 auto;}
.ys-cats{flex:1;min-height:0;overflow:auto;padding-bottom:8px;}
.ys-cat{padding:4px 10px;color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:600;display:flex;align-items:center;gap:5px;}
.ys-cat-toggle{cursor:pointer;user-select:none;}
.ys-cat-toggle:hover{color:var(--dsw-alias-label-primary);}
.ys-cat-arrow{flex:none;font-size:9px;width:10px;}
.ys-item{display:flex;align-items:center;gap:6px;padding:4px 10px;cursor:pointer;min-width:0;}
.ys-item:hover{background:var(--dsw-alias-bg-layer-2);}
.ys-item.active{background:var(--dsw-alias-bg-layer-2);}
.ys-item-title{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px;}
.ys-method{flex:none;font-size:10px;font-weight:700;color:#fff;border-radius:4px;padding:1px 5px;}
.ys-detail{flex:1;min-width:0;overflow:auto;padding:12px 14px;display:none;}
.ys-split .ys-detail{display:block;}
.ys-dragger{flex:none;width:5px;margin:0 -1px;cursor:col-resize;background:transparent;}
.ys-dragger:hover,.ys-dragger:active{background:var(--dsw-alias-brand-primary);opacity:0.55;}
.ys-section{margin-bottom:16px;}
.ys-section-title{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;border-left:3px solid var(--dsw-alias-brand-primary);padding-left:8px;margin-bottom:8px;}
.ys-import{all:unset;cursor:pointer;margin-left:auto;font-size:12px;color:var(--dsw-alias-link, #3b82f6);white-space:nowrap;}
.ys-import:hover{text-decoration:underline;}
.ys-table{width:100%;border-collapse:collapse;font-size:12px;}
.ys-table th,.ys-table td{border:1px solid var(--dsw-alias-border-l1);padding:4px 8px;text-align:left;word-break:break-all;}
.ys-table th{background:var(--dsw-alias-bg-layer-2);font-weight:600;}
.ys-pre{margin:0;padding:8px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:6px;font-size:11px;line-height:1.5;overflow:auto;max-height:320px;white-space:pre-wrap;word-break:break-all;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;}
.ys-kv{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;}
.ys-chip{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:1px 8px;font-size:11px;color:var(--dsw-alias-label-secondary);}
.ys-status{color:var(--dsw-alias-state-success-primary);}
.ys-open{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:10px;padding:2px 10px;font-size:11px;cursor:pointer;}
.ys-open:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);}
.ys-chip-copy{cursor:pointer;}
.ys-chip-copy:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);}
.ys-toast{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:60;background:rgba(30,30,34,0.92);color:#fff;font-size:12px;padding:5px 14px;border-radius:14px;box-shadow:0 4px 14px rgba(0,0,0,0.3);pointer-events:none;}
.ys-msg{padding:24px 12px;text-align:center;color:var(--dsw-alias-label-secondary);}
.ys-err{color:var(--dsw-alias-state-error-primary);}
.ys-retry{margin-top:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:6px;padding:3px 10px;cursor:pointer;}
.ys-titlechip{display:inline-flex;align-items:center;gap:6px;}
.ys-spacer{flex:1;}
`;
    let styleEl = null;

    // ---------- small building blocks ----------
    function Spinner() {
      return h('div', { className: 'ys-msg' }, '…');
    }
    function ErrorBox({ error, onRetry }) {
      return h('div', { className: 'ys-msg' },
        h('div', { className: 'ys-err' }, String(error && error.message || error)),
        onRetry && h('button', { className: 'ys-retry', onClick: onRetry }, '↻'));
    }
    function CircleCard({ label, color, onClick }) {
      return h('button', { className: 'ys-card', onClick, title: label },
        h('span', { className: 'ys-circle', style: { background: color } }, (label || '?').trim().charAt(0).toUpperCase()),
        h('span', { className: 'ys-card-label' }, label));
    }
    function MethodTag({ method }) {
      const m = String(method || 'GET').toUpperCase();
      return h('span', { className: 'ys-method', style: { background: METHOD_COLORS[m] || '#607d8b' } }, m);
    }
    function ParamTable({ rows }) {
      if (!rows || rows.length === 0) return null;
      return h('table', { className: 'ys-table' },
        h('thead', null, h('tr', null,
          h('th', null, '名称'), h('th', null, '必填'), h('th', null, '示例'), h('th', null, '备注'))),
        h('tbody', null, rows.map((r, i) => h('tr', { key: i },
          h('td', null, r.name || ''), h('td', null, String(r.required) === '1' || r.required === true ? '是' : '否'),
          h('td', null, r.value || r.example || ''), h('td', null, r.desc || '')))));
    }
    function SchemaBlock({ text }) {
      if (!text) return null;
      return h('pre', { className: 'ys-pre' }, pretty(text));
    }
    /** Flatten a JSON-Schema tree into YApi-style table rows. */
    function schemaRows(schema, depth, out) {
      if (!schema || typeof schema !== 'object') return;
      const props = schema.properties;
      if (props && typeof props === 'object') {
        const req = Array.isArray(schema.required) ? schema.required : [];
        for (const [name, prop] of Object.entries(props)) {
          if (!prop || typeof prop !== 'object') continue;
          const type = prop.type || (prop.items ? 'array' : '*');
          out.push({
            name, depth, type,
            required: req.includes(name) || prop.required === true,
            default: prop.default,
            desc: prop.description || prop.title || '',
          });
          if (type === 'object') schemaRows(prop, depth + 1, out);
          else if (type === 'array') schemaRows(prop.items, depth + 1, out);
        }
      } else if (schema.type === 'array') {
        schemaRows(schema.items, depth, out);
      }
    }
    /** YApi-style parameter table rendered from a JSON-Schema text. */
    function SchemaTable({ text }) {
      if (!text || typeof text !== 'string' || text.trim() === '') {
        return h('div', { className: 'ys-msg' }, '—');
      }
      let schema = null;
      try { schema = JSON.parse(text); } catch {}
      const rows = [];
      if (schema && typeof schema === 'object') {
        if (schema.type === 'array') {
          const item = schema.items || {};
          schemaRows(item.items ? { type: 'array', items: item } : item, 0, rows);
        } else {
          schemaRows(schema, 0, rows);
        }
      }
      if (rows.length === 0) return h(SchemaBlock, { text });
      return h('table', { className: 'ys-table' },
        h('thead', null, h('tr', null,
          h('th', null, '名称'), h('th', null, '类型'), h('th', null, '是否必须'),
          h('th', null, '默认值'), h('th', null, '备注'))),
        h('tbody', null, rows.map((r, i) => h('tr', { key: i },
          h('td', { style: { paddingLeft: 8 + r.depth * 18 } }, r.name),
          h('td', null, r.type),
          h('td', null, r.required ? '必须' : '非必须'),
          h('td', null, r.default !== undefined ? String(r.default) : ''),
          h('td', null, r.desc)))));
    }

    /** Format a YApi param row list as a Markdown table for the composer. */
    function paramRowsToText(label, rows) {
      if (!rows || rows.length === 0) return '';
      const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
      const lines = [`**${label}**`, '',
        '| 名称 | 必填 | 示例 | 备注 |', '| --- | --- | --- | --- |'];
      for (const r of rows) {
        const req = String(r.required) === '1' || r.required === true ? '是' : '否';
        lines.push(`| ${cell(r.name)} | ${req} | ${cell(r.value || r.example)} | ${cell(r.desc)} |`);
      }
      return lines.join('\n');
    }
    /** Format a JSON-Schema text as a Markdown table (fallback: pretty JSON code block). */
    function schemaOrJson(text) {
      if (!text || typeof text !== 'string' || !text.trim()) return '';
      let schema = null;
      try { schema = JSON.parse(text); } catch {}
      const rows = [];
      if (schema && typeof schema === 'object') {
        if (schema.type === 'array') {
          const item = schema.items || {};
          schemaRows(item.items ? { type: 'array', items: item } : item, 0, rows);
        } else {
          schemaRows(schema, 0, rows);
        }
      }
      if (rows.length > 0) {
        const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
        const lines = ['| 名称 | 类型 | 是否必须 | 默认值 | 备注 |', '| --- | --- | --- | --- | --- |'];
        for (const r of rows) {
          const indent = '　'.repeat(r.depth);
          lines.push(`| ${indent}${cell(r.name)} | ${cell(r.type)} | ${r.required ? '必须' : '非必须'} | ${r.default !== undefined ? cell(String(r.default)) : ''} | ${cell(r.desc)} |`);
        }
        return lines.join('\n');
      }
      const prettyValue = pretty(text);
      return prettyValue ? '```json\n' + prettyValue + '\n```' : '';
    }

    /** Global header search: mirrors the YApi web global search (interfaces + projects). */
    function GlobalSearch({ onOpenInterface, onOpenProject }) {
      const [keyword, setKeyword] = React.useState('');
      const [results, setResults] = React.useState(null);
      const [open, setOpen] = React.useState(false);
      const boxRef = React.useRef(null);
      const timerRef = React.useRef(null);
      const search = React.useCallback((kw) => {
        const q = kw.trim();
        if (!q) { setResults(null); setOpen(false); return; }
        // YApi 全局搜索接口：/api/project/search?q= → { project: [...], interface: [...] }
        api(`/api/project/search?q=${encodeURIComponent(q)}`).then((d) => {
          setResults({
            interfaces: (d && Array.isArray(d.interface)) ? d.interface : [],
            projects: (d && Array.isArray(d.project)) ? d.project : [],
          });
          setOpen(true);
        }).catch(() => { setResults(null); setOpen(false); });
      }, []);
      const onChange = (e) => {
        const kw = e.target.value;
        setKeyword(kw);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => search(kw), 300);
      };
      React.useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);
      // 下拉打开时点击外部区域关闭。
      React.useEffect(() => {
        if (!open) return undefined;
        const onDoc = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
        document.addEventListener('mousedown', onDoc);
        return () => document.removeEventListener('mousedown', onDoc);
      }, [open]);
      const pick = (fn, arg) => { setOpen(false); setKeyword(''); setResults(null); fn(arg); };
      const its = (results && results.interfaces) || [];
      const prjs = (results && results.projects) || [];
      return h('div', { className: 'ys-gsearch', ref: boxRef },
        h('div', { className: 'ys-gsearch-box' },
          h('input', {
            placeholder: '全局搜索 接口 / 项目', value: keyword, spellCheck: false,
            onChange,
            onFocus: () => { if (results) setOpen(true); },
            onKeyDown: (e) => { if (e.key === 'Escape') setOpen(false); },
          })),
        open && results ? h('div', { className: 'ys-gsearch-drop' },
          its.length === 0 && prjs.length === 0 ? h('div', { className: 'ys-gsearch-empty' }, '无匹配结果') : null,
          its.length > 0 ? h('div', { className: 'ys-gsearch-group' }, '接口') : null,
          its.map((it) => h('div', {
            key: 'i' + it._id, className: 'ys-gsearch-item',
            title: `${it.title}${it.path ? ' · ' + it.path : ''}`,
            onClick: () => pick(onOpenInterface, it),
          }, `接口: ${it.title}`)),
          prjs.length > 0 ? h('div', { className: 'ys-gsearch-group' }, '项目') : null,
          prjs.map((p) => h('div', {
            key: 'p' + p._id, className: 'ys-gsearch-item',
            title: p.name || String(p._id),
            onClick: () => pick(onOpenProject, p),
          }, `项目: ${p.name || p._id}`)),
        ) : null,
      );
    }

    // ---------- YApi views ----------
    function NotConfigured({ onRetry }) {
      return h('div', { className: 'ys-msg' },
        h('div', { style: { marginBottom: 8 } }, '尚未配置 YApi 服务，无法使用。'),
        h('div', { style: { marginBottom: 10, fontSize: 12 } },
          '请前往 设置 → 研发助手 → YApi 服务 填写 YApi 地址、登录邮箱和密码。'),
        onRetry && h('button', { className: 'ys-retry', onClick: onRetry }, '重新检查'));
    }
    /** Fetch /meta; resolve false when the service is not configured. */
    async function metaConfigured() {
      try {
        const res = await fetch(`${API}/meta`);
        const d = await res.json();
        if (d && d.errcode === 0 && d.data) return !!d.data.configured;
      } catch {}
      return false;
    }
    function GroupsView({ onSelect }) {
      const [state, setState] = React.useState({ kind: 'loading' });
      const load = React.useCallback(() => {
        setState({ kind: 'loading' });
        metaConfigured().then((ok) => {
          if (!ok) { setState({ kind: 'unconfigured' }); return; }
          return api('/api/group/list').then((list) => setState({ kind: 'ready', list }));
        }).catch((error) => setState({ kind: 'error', error }));
      }, []);
      React.useEffect(load, [load]);
      if (state.kind === 'loading') return h(Spinner);
      if (state.kind === 'unconfigured') return h(NotConfigured, { onRetry: load });
      if (state.kind === 'error') return h(ErrorBox, { error: state.error, onRetry: load });
      return h('div', { className: 'ys-grid' },
        state.list.map((g, i) => h(CircleCard, {
          key: g._id, label: g.group_name || g.groupName || `分组 ${g._id}`,
          color: CIRCLE_COLORS[i % CIRCLE_COLORS.length],
          onClick: () => onSelect(g),
        })));
    }

    function ProjectsView({ group, onSelect }) {
      const [state, setState] = React.useState({ kind: 'loading' });
      const load = React.useCallback(() => {
        setState({ kind: 'loading' });
        api(`/api/project/list?group_id=${group._id}&page=1&limit=100`)
          .then((page) => setState({ kind: 'ready', list: page.list || [] }))
          .catch((error) => setState({ kind: 'error', error }));
      }, [group._id]);
      React.useEffect(load, [load]);
      if (state.kind === 'loading') return h(Spinner);
      if (state.kind === 'error') return h(ErrorBox, { error: state.error, onRetry: load });
      if (state.list.length === 0) return h('div', { className: 'ys-msg' }, '∅');
      return h('div', { className: 'ys-grid' },
        state.list.map((p, i) => h(CircleCard, {
          key: p._id, label: p.name, color: CIRCLE_COLORS[i % CIRCLE_COLORS.length],
          onClick: () => onSelect(p),
        })));
    }

    function InterfaceList({ project, keyword, activeId, onSelect, urlPrefix }) {
      const [cats, setCats] = React.useState(null);
      const [error, setError] = React.useState(null);
      // Expanded categories; every category starts folded. A category with
      // search matches is force-expanded while a keyword is in force.
      const [expanded, setExpanded] = React.useState(() => new Set());
      const load = React.useCallback(() => {
        setError(null); setCats(null);
        setExpanded(new Set());
        api(`/api/interface/list_menu?project_id=${project._id}`).then(setCats).catch(setError);
      }, [project._id]);
      React.useEffect(load, [load]);
      if (error) return h(ErrorBox, { error, onRetry: load });
      if (!cats) return h(Spinner);
      const kw = keyword.trim().toLowerCase();
      const fullPathOf = (it) => `${urlPrefix || ''}${it.path || ''}`;
      const matches = (it) => !kw
        || String(it.title || '').toLowerCase().includes(kw)
        || String(it.path || '').toLowerCase().includes(kw);
      const toggle = (id) => setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
      });
      return h('div', { className: 'ys-cats' },
        cats.map((cat) => {
          const list = (cat.list || []).filter(matches);
          if (kw && list.length === 0) return null;
          const open = kw ? true : expanded.has(cat._id);
          return h('div', { key: cat._id },
            h('div', {
              className: 'ys-cat' + (kw ? '' : ' ys-cat-toggle'),
              onClick: kw ? undefined : () => toggle(cat._id),
              title: kw ? undefined : (open ? '折叠' : '展开'),
            },
              h('span', { className: 'ys-cat-arrow' }, open ? '▾' : '▸'),
              `${cat.name} (${list.length})`),
            open && list.map((it) => {
              const full = fullPathOf(it);
              return h('div', {
              key: it._id,
              className: 'ys-item' + (it._id === activeId ? ' active' : ''),
              onClick: () => onSelect(it),
            }, h(MethodTag, { method: it.method }),
              h('span', { className: 'ys-item-title', title: `${it.title} ${full}` }, `${it.title} ${full}`));
            }));
        }));
    }

    function InterfaceDetail({ projectId, interfaceId, baseURL, urlPrefix, title, inputActions }) {
      const [detail, setDetail] = React.useState(null);
      const [error, setError] = React.useState(null);
      const [toast, setToast] = React.useState(null);
      const [imported, setImported] = React.useState(null);
      const toastTimer = React.useRef(null);
      const showToast = (text) => {
        setToast(text);
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(null), 1500);
      };
      const load = React.useCallback(() => {
        setError(null); setDetail(null);
        api(`/api/interface/get?id=${interfaceId}`).then(setDetail).catch(setError);
      }, [interfaceId]);
      React.useEffect(load, [load]);
      React.useEffect(() => () => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
      }, []);
      if (error) return h(ErrorBox, { error, onRetry: load });
      if (!detail) return h(Spinner);
      const fullPath = `${urlPrefix || ''}${detail.path || ''}`;
      const fmtTime = (sec) => {
        if (!sec) return '-';
        const d = new Date(sec * 1000);
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
      };
      const openInBrowser = () => {
        window.open(`${baseURL}/project/${projectId}/interface/api/${interfaceId}`, '_blank', 'noopener');
      };
      const creator = detail.username || (detail.uid ? `uid:${detail.uid}` : '-');
      const copyPath = () => {
        const text = fullPath;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(
            () => showToast('复制成功'),
            () => { fallbackCopy(text); showToast('复制成功'); },
          );
        } else {
          fallbackCopy(text);
          showToast('复制成功');
        }
      };
      /** Insert text into the conversation composer through the session-scope toolkit. */
      const doImport = (kind, text) => {
        if (!inputActions || !text) return;
        const span = inputActions.captureInsertion();
        // 尾部补一个换行：连续多次导入的内容不会粘连在同一行。
        if (inputActions.insertText(text + '\n', span)) {
          setImported(kind);
          setTimeout(() => setImported(null), 1500);
        }
      };
      /** One section header with an optional per-section import button. */
      const sectionHead = (label, kind, getText) => h('div', { className: 'ys-section-title' },
        h('span', null, label),
        inputActions ? h('button', {
          className: 'ys-import',
          title: '将该部分内容插入当前对话输入框',
          onClick: () => doImport(kind, getText()),
        }, imported === kind ? '已导入' : '导入') : null,
      );
      /** Full import: address + Headers + Query + Body + response schema. */
      const importAll = () => {
        const parts = [`接口地址：${String(detail.method || 'GET').toUpperCase()} ${fullPath}`];
        const headersText = paramRowsToText('Headers', detail.req_headers);
        if (headersText) parts.push(headersText);
        const queryText = paramRowsToText('Query', detail.req_query);
        if (queryText) parts.push(queryText);
        if (detail.req_body_type === 'json' && detail.req_body_other) {
          const bodyText = schemaOrJson(detail.req_body_other);
          if (bodyText) parts.push(bodyText);
        } else if (detail.req_body_type === 'form' && detail.req_body_form && detail.req_body_form.length > 0) {
          const bodyText = paramRowsToText('请求 Body（form）', detail.req_body_form);
          if (bodyText) parts.push(bodyText);
        }
        const resText = schemaOrJson(detail.res_body);
        if (resText) parts.push(`返回数据：\n\n${resText}`);
        doImport('all', parts.join('\n\n'));
      };
      return [
        toast ? h('div', { className: 'ys-toast', key: 'toast' }, toast) : null,
        h('div', { className: 'ys-section', key: 'basic' },
          sectionHead('基本信息', 'basic', () => `${String(detail.method || 'GET').toUpperCase()} ${fullPath}`),
          h('div', { className: 'ys-kv' },
            h('span', { className: 'ys-chip' }, '接口名称: ', detail.title || title || '-'),
            h('span', {
              className: 'ys-chip ys-chip-copy',
              onClick: copyPath,
              title: '点击复制请求路径',
            }, h(MethodTag, { method: detail.method }), fullPath),
            h('span', { className: 'ys-chip' }, '状态: ', h('span', { className: 'ys-status' }, detail.status === 'done' ? '已完成' : detail.status || '-')),
          ),
          h('div', { className: 'ys-kv' },
            h('span', { className: 'ys-chip' }, '创 建 人: ', creator),
            h('span', { className: 'ys-chip' }, '更新时间: ', fmtTime(detail.up_time)),
            h('button', {
              className: 'ys-open',
              onClick: openInBrowser,
              title: '在浏览器中打开 YApi 原页面',
            }, '在浏览器查看 ↗'),
            inputActions ? h('button', {
              className: 'ys-open',
              onClick: importAll,
              disabled: imported === 'all',
              title: '将接口地址、Headers、Query、Body 和返回数据全部插入当前对话输入框',
            }, imported === 'all' ? '已全量导入' : '全量导入') : null,
          ),
        ),
        h('div', { className: 'ys-section', key: 'headers' },
          sectionHead('Headers', 'headers', () => paramRowsToText('Headers', detail.req_headers)),
          detail.req_headers && detail.req_headers.length > 0
            ? h(ParamTable, { rows: detail.req_headers })
            : h('div', { className: 'ys-msg' }, '—')),
        detail.req_query && detail.req_query.length > 0
          ? h('div', { className: 'ys-section', key: 'query' },
            sectionHead('Query', 'query', () => paramRowsToText('Query', detail.req_query)),
            h(ParamTable, { rows: detail.req_query }))
          : null,
        // Hide the Body section entirely when this interface has no request body.
        ((detail.req_body_type === 'json' && detail.req_body_other)
          || (detail.req_body_type === 'form' && detail.req_body_form && detail.req_body_form.length > 0))
          ? h('div', { className: 'ys-section', key: 'body' },
            sectionHead('请求 Body', 'body', () => {
              if (detail.req_body_type === 'json' && detail.req_body_other) return schemaOrJson(detail.req_body_other);
              return paramRowsToText('请求 Body（form）', detail.req_body_form);
            }),
            detail.req_body_type === 'json'
              ? h(SchemaTable, { text: detail.req_body_other })
              : h(ParamTable, { rows: detail.req_body_form }))
          : null,
        h('div', { className: 'ys-section', key: 'res' },
          sectionHead('返回数据', 'res', () => schemaOrJson(detail.res_body)),
          h(SchemaTable, { text: detail.res_body })),
      ];
    }

    function BrowserView({ project, baseURL, inputActions, initialActive }) {
      const [keyword, setKeyword] = React.useState('');
      const [active, setActive] = React.useState(initialActive || null); // {id, title}
      // Split ratio of the interface-list column (0..1), draggable via the handle.
      const [ratio, setRatio] = React.useState(0.44);
      const containerRef = React.useRef(null);
      const dragRef = React.useRef(null);
      const urlPrefix = `${project.basepath || ''}`;
      const startDrag = (e) => {
        e.preventDefault();
        dragRef.current = { rect: containerRef.current.getBoundingClientRect() };
        const onMove = (ev) => {
          const rect = dragRef.current && dragRef.current.rect;
          if (!rect) return;
          const next = Math.min(0.75, Math.max(0.25, (ev.clientX - rect.left) / rect.width));
          setRatio(next);
        };
        const onUp = () => {
          dragRef.current = null;
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      };
      const detail = active
        ? h(InterfaceDetail, {
          projectId: project._id, interfaceId: active.id, baseURL, urlPrefix, title: active.title, inputActions,
        })
        : null;
      return h('div', { ref: containerRef, style: { height: '100%', minHeight: 0 } },
        h('div', { className: 'ys-body', style: { padding: 0, height: '100%' } },
          h('div', { className: 'ys-browser' + (active ? ' ys-split' : '') },
            h('div', { className: 'ys-side', style: active ? { width: `${ratio * 100}%`, maxWidth: 'none' } : null },
              h('div', { className: 'ys-search' },
                h('div', { className: 'ys-search-box' },
                  h('input', {
                    placeholder: '搜索接口 (名称 / 路径)', value: keyword,
                    onChange: (e) => setKeyword(e.target.value),
                  }),
                  keyword
                    ? h('button', {
                      className: 'ys-search-clear',
                      title: '清空搜索',
                      onClick: () => setKeyword(''),
                    }, '✕')
                    : null)),
              h(InterfaceList, {
                project, keyword, activeId: active && active.id, urlPrefix,
                onSelect: (it) => setActive({ id: it._id, title: it.title }),
              })),
            active ? h('div', {
              className: 'ys-dragger',
              onMouseDown: startDrag,
              title: '拖拽调整两侧宽度',
            }) : null,
            active ? h('div', { className: 'ys-detail' }, detail) : null)),
      );
    }

    /** Render errors surface here instead of blanking the whole tab. */
    class ViewBoundary extends React.Component {
      constructor(props) { super(props); this.state = { error: null }; }
      static getDerivedStateFromError(error) { return { error }; }
      render() {
        if (this.state.error) {
          console.error('[dev-hub] yapi render error:', this.state.error);
          return h('div', { className: 'ys-msg' },
            h('div', { className: 'ys-err' },
              String((this.state.error && this.state.error.message) || this.state.error)),
            h('button', {
              className: 'ys-retry',
              onClick: () => { this.setState({ error: null }); this.props.onReset(); },
            }, '重置页面'));
        }
        return this.props.children;
      }
    }

    function YapiBody(props) {
      // 右侧栏会话作用域 slot 会注入会话输入工具包（左侧主面板为 root 作用域，无此值）。
      const inputActions = props && props.inputActions;
      const [view, setView] = React.useState({ name: 'groups' });
      const [mockBase, setMockBase] = React.useState('');
      // 全局搜索点选接口后待打开的 {id, title}：作为 BrowserView 的初始详情。
      const [pendingOpen, setPendingOpen] = React.useState(null);
      const groupName = (g) => (g && (g.group_name || g.groupName)) || '';
      React.useEffect(() => {
        fetch(`${API}/meta`).then((r) => r.json()).then((d) => {
          if (d && d.errcode === 0 && d.data && d.data.baseURL) setMockBase(d.data.baseURL);
        }).catch(() => {});
      }, []);
      /** 全局搜索点选接口：取项目详情后进入该项目并直接打开接口详情。 */
      const openInterfaceFromSearch = React.useCallback((it) => {
        const projectId = it.projectId || it.project_id;
        if (!projectId) return;
        api(`/api/project/get?id=${projectId}`).then((project) => {
          setPendingOpen({ id: it._id, title: it.title });
          setView({ name: 'project', project, group: null });
        }).catch(() => {});
      }, []);
      /** 全局搜索点选项目：取项目详情后进入该项目（列表默认折叠）。 */
      const openProjectFromSearch = React.useCallback((p) => {
        if (!p || !p._id) return;
        api(`/api/project/get?id=${p._id}`).then((project) => {
          setPendingOpen(null);
          setView({ name: 'project', project, group: null });
        }).catch(() => {});
      }, []);
      let content;
      if (view.name === 'groups') {
        content = h(GroupsView, { onSelect: (group) => setView({ name: 'projects', group }) });
      } else if (view.name === 'projects') {
        content = h(ProjectsView, {
          group: view.group,
          onSelect: (project) => { setPendingOpen(null); setView({ name: 'project', project, group: view.group }); },
        });
      } else {
        content = h(BrowserView, {
          key: pendingOpen ? 'go-' + pendingOpen.id : 'browse',
          project: view.project, baseURL: mockBase, inputActions, initialActive: pendingOpen,
          onBack: () => setView({ name: 'groups' }),
        });
      }
      const header = view.name !== 'groups'
        ? h('div', { className: 'ys-header', style: { flex: 'none' } },
          h('button', {
            className: 'ys-back',
            onClick: () => setView(view.name === 'project'
              ? (view.group ? { name: 'projects', group: view.group } : { name: 'groups' })
              : { name: 'groups' }),
            title: '返回',
          }, '←'),
          h('span', { className: 'ys-header-title' },
            view.name === 'projects' ? groupName(view.group) : view.project.name))
        : null;
      return h(ViewBoundary, { onReset: () => setView({ name: 'groups' }) },
        h('div', { className: 'ys-root' },
          h(GlobalSearch, { onOpenInterface: openInterfaceFromSearch, onOpenProject: openProjectFromSearch }),
          header, h('div', { className: 'ys-body' }, content)));
    }

    /** The official YApi icon artwork (same paths as the previous plugin icon). */
    function YapiGlyph({ size = 16 }) {
      return h('svg', {
        viewBox: '0 0 1024 1024', width: size, height: size, 'aria-hidden': true,
        style: { display: 'block' },
      },
        h('path', { d: 'M590.94411935 419.69108325v313.84026697a73.37549488 73.37549488 0 0 1-73.31243028 73.45432545c-40.48738095 0-73.28089823-36.26206258-73.28089821-72.145738V419.70684934c0-35.91520801 32.80928338-72.33493156 73.29666393-72.14573805 40.48738095 0.18919323 73.29666435 36.23053006 73.29666456 72.12997196z', fill: '#2359F1' }),
        h('path', { d: 'M826.0808593 329.27021163s-229.01275536 137.80955357-272.01014896 156.60821667c-43.03258353 18.80077585-79.7956773 8.60388378-100.03936779-26.45922867-20.24369059-35.06309679-5.23658878-81.59414961 25.83958866-99.53598728L752.78419502 202.31666818c31.08983096-17.94972061 79.0270003-7.75956093 99.12837015 27.40390274 20.07984906 35.15769343 5.25812513 81.59991971-25.83170587 99.54964071z', fill: '#57CF27' }),
        h('path', { d: 'M281.20789809 202.31338887l271.77999544 156.91225041a73.37549488 73.37549488 0 0 1 26.95709086 100.21758798c-20.24369059 35.06309679-68.04430978 45.33208719-99.12048691 27.39024928L207.91123363 329.26693235c-31.08983096-17.94972061-46.2256-64.57325759-25.82382266-99.56329437 20.39964879-34.9548465 68.03065618-45.33997022 99.12048712-27.39024911z', fill: '#FF561B' }));
    }

    /** Left-sidebar panellist icon; the sidebar passes `size` (16/18). */
    function YapiEntryIcon({ size = 16 }) {
      return h(YapiGlyph, { size });
    }

    const zhDict = {
      'type.label': 'YApi',
    };
    const enDict = {
      'type.label': 'YApi',
    };

    /** ----------------------------------------------------------------
     * ZenTao list/detail views.
     */
    const SEVERITY = {
      1: { label: 'S1', color: '#dc2626' },
      2: { label: 'S2', color: '#ea580c' },
      3: { label: 'S3', color: '#2563eb' },
      4: { label: 'S4', color: '#6b7280' },
    };
    const PRI = {
      1: { label: 'P1', color: '#dc2626' },
      2: { label: 'P2', color: '#ea580c' },
      3: { label: 'P3', color: '#2563eb' },
      4: { label: 'P4', color: '#6b7280' },
    };
    const STATUS = {
      active: { label: '激活', color: '#dc2626' },
      resolved: { label: '已解决', color: '#16a34a' },
      closed: { label: '已关闭', color: '#6b7280' },
    };
    const ACTION_LABEL = {
      opened: '创建', assigned: '指派', resolved: '解决', closed: '关闭',
      activated: '激活', edited: '编辑', comment: '评论', confirmed: '确认',
      assignto: '指派', started: '开始', finished: '完成', paused: '暂停',
      cancelled: '取消', mailto: '抄送', plan: '计划',
    };

    function badge(text, color) {
      return h('span', {
        style: {
          display: 'inline-block', padding: '1px 8px', borderRadius: 999,
          fontSize: 11, lineHeight: '18px', whiteSpace: 'nowrap',
          color, background: 'color-mix(in srgb, ' + color + ' 14%, transparent)',
          border: '1px solid color-mix(in srgb, ' + color + ' 35%, transparent)',
        },
      }, text);
    }

    /** Same artwork as the previous plugin icon; themed by currentColor. */
    const ZENTAO_ICON_PATH = 'M90.52467136 370.1611846S107.57730298 90.125 383.88322351 90.125c248.9950654 0 269.46710513 208.27302649 375.24671109 280.0361846 102.31578974 75.40460513 136.42105298 3.59703973 160.3125-86.15131622 0 0 57.99671027 219.01973676-54.62171109 226.21381622-112.52960513 7.14967136-197.79276325-46.71710513-266.00328891-86.15131622-71.67434189-35.97039487-252.45888162-28.7763154-293.40296109 111.28618459-40.89967136 140.01809189 10.2138154 254.9013154 160.3125 254.90131541s160.3125-71.8075654 160.3125-111.28618378c0-39.52302649-40.89967136-86.19572351-105.69078891-86.19572433-64.83552649 0-68.2549346 104.13651324-27.31085596 140.01809271 0 0-81.84375 14.38815811-81.84375-140.01809271 0-118.48026324 146.67927649-111.2861846 187.57894785-111.28618378 40.94407864 0 187.62335513 46.62828974 187.62335513 226.16940811 0 175.94407864-231.9424346 226.2138154-320.625 226.2138154-88.72697351 0-337.72203974-53.86677649-375.24671026-280.0361846 0 0 37.52467136 82.5986846 105.73519702 57.41940811 68.2549346-25.13486838 0-100.53947351 0-168.75s40.94407864-150.80921026 81.88815811-168.75c40.94407864-17.94078973 61.41611838-100.53947351 0-111.28618377C216.73190811 244.53125 121.21052649 294.80098676 90.52467136 370.1611846z';

    function ZenTaoGlyph({ size }) {
      return h('svg', {
        viewBox: '0 0 1024 1024', width: size, height: size, 'aria-hidden': true,
        style: { display: 'block' },
      }, h('path', { fill: 'currentColor', d: ZENTAO_ICON_PATH }));
    }

    /** Left sidebar start-panel icon row. The sidebar passes `size`
     *  (16 expanded / 18 collapsed), so the glyph keeps the built-in
     *  icons' box and the label stays aligned. */
    function ZenTaoIcon({ size = 16 }) {
      return h(ZenTaoGlyph, { size });
    }

    /** 解决方案枚举（与禅道网页端一致；duplicate「重复Bug」需要重复Bug选择器，v1 暂不提供）。 */
    const RESOLUTIONS = [
      { value: 'fixed', label: '已解决' },
      { value: 'bydesign', label: '设计如此' },
      { value: 'external', label: '外部原因' },
      { value: 'notreproducible', label: '无法重现' },
      { value: 'postponed', label: '延期处理' },
      { value: 'willnotfix', label: '不予解决' },
    ];

    /** HTML escape for the resolve comment (ZenTao stores comments as HTML). */
    function escapeHtml(s) {
      return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    const humanSize = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? (n / 1024).toFixed(0) + ' KB' : n + ' B';

    /** Extract a display message from a plugin route error payload. */
    function routeErrMsg(d, res) {
      if (d && d.message && typeof d.message === 'object') {
        return Object.entries(d.message).map(([k, v]) => k + ': ' + (Array.isArray(v) ? v.join(';') : String(v))).join('；');
      }
      return String((d && d.message) || (d && d.error) || ('HTTP ' + (res ? res.status : '')));
    }

    /** Searchable account picker for the resolve form (server sends the full user list). */
    function UserPicker({ users, value, onChange }) {
      const [kw, setKw] = useState('');
      const [open, setOpen] = useState(false);
      const boxRef = React.useRef(null);
      const [dropPos, setDropPos] = useState(null); // { top, left, width } viewport coords
      /** fixed 定位展开下拉：逃出弹窗滚动容器，不会被裁剪。 */
      const openDrop = () => {
        if (boxRef.current) {
          const r = boxRef.current.getBoundingClientRect();
          setDropPos({ top: r.bottom + 4, left: r.left, width: r.width });
        }
        setOpen(true);
      };
      useEffect(() => {
        if (!open) return undefined;
        const onDoc = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
        const onScroll = () => setOpen(false);
        document.addEventListener('mousedown', onDoc);
        document.addEventListener('scroll', onScroll, true);
        return () => {
          document.removeEventListener('mousedown', onDoc);
          document.removeEventListener('scroll', onScroll, true);
        };
      }, [open]);
      const list = users || [];
      const selected = list.find((u) => u.account === value);
      const q = kw.trim().toLowerCase();
      const matches = list
        .filter((u) => !q || u.label.toLowerCase().includes(q) || u.account.toLowerCase().includes(q))
        .slice(0, 50);
      const dropStyle = dropPos
        ? {
          position: 'fixed',
          top: dropPos.top,
          left: dropPos.left,
          width: dropPos.width,
          maxHeight: Math.max(120, Math.min(220, (window.innerHeight || 900) - dropPos.top - 8)),
        }
        : { maxHeight: 220 };
      return h('div', { ref: boxRef, style: { position: 'relative', flex: 1, minWidth: 0 } },
        h('input', {
          className: 'rs-input',
          value: open ? kw : (selected ? selected.label : value),
          placeholder: '搜索或选择指派人',
          onChange: (e) => { setKw(e.target.value); openDrop(); },
          onFocus: () => { setKw(''); openDrop(); },
          onKeyDown: (e) => { if (e.key === 'Escape') setOpen(false); },
        }),
        open ? h('div', { className: 'rs-drop', style: dropStyle },
          matches.length === 0 ? h('div', { className: 'rs-empty' }, '无匹配用户') : null,
          matches.map((u) => h('div', {
            key: u.account,
            className: 'rs-item',
            onClick: () => { onChange(u.account); setOpen(false); setKw(''); },
          }, u.label + '（' + u.account + '）')),
        ) : null,
      );
    }

    /** Multi-select account picker for 抄送给 (checkbox list, fixed-position dropdown). */
    function MultiUserPicker({ users, values, onChange }) {
      const [kw, setKw] = useState('');
      const [open, setOpen] = useState(false);
      const [dropPos, setDropPos] = useState(null);
      const boxRef = React.useRef(null);
      const openDrop = () => {
        if (boxRef.current) {
          const r = boxRef.current.getBoundingClientRect();
          setDropPos({ top: r.bottom + 4, left: r.left, width: r.width });
        }
        setOpen(true);
      };
      useEffect(() => {
        if (!open) return undefined;
        const onDoc = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
        const onScroll = () => setOpen(false);
        document.addEventListener('mousedown', onDoc);
        document.addEventListener('scroll', onScroll, true);
        return () => {
          document.removeEventListener('mousedown', onDoc);
          document.removeEventListener('scroll', onScroll, true);
        };
      }, [open]);
      const list = users || [];
      const selected = list.filter((u) => values.includes(u.account));
      const q = kw.trim().toLowerCase();
      const matched = list.filter((u) => !q || u.label.toLowerCase().includes(q) || u.account.toLowerCase().includes(q));
      const shown = matched.slice(0, 50);
      const toggle = (acc) => onChange(values.includes(acc) ? values.filter((a) => a !== acc) : [...values, acc]);
      const dropStyle = dropPos
        ? {
          position: 'fixed',
          top: dropPos.top,
          left: dropPos.left,
          width: dropPos.width,
          maxHeight: Math.max(120, Math.min(240, (window.innerHeight || 900) - dropPos.top - 8)),
        }
        : { maxHeight: 240 };
      const linkStyle = { all: 'unset', cursor: 'pointer', fontSize: 12, color: 'var(--dsw-alias-link, #3b82f6)' };
      return h('div', { ref: boxRef, style: { flex: 1, minWidth: 0 } },
        selected.length > 0 ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 4 } },
          selected.map((u) => h('span', { key: u.account, className: 'rs-chip' },
            u.label,
            h('button', { type: 'button', className: 'rs-close', title: '移除', style: { fontSize: 11 }, onClick: () => toggle(u.account) }, '×'),
          )),
        ) : null,
        h('input', {
          className: 'rs-input',
          value: open ? kw : selected.map((u) => u.label).join('、'),
          placeholder: '搜索或选择抄送人（可多选）',
          onChange: (e) => { setKw(e.target.value); openDrop(); },
          onFocus: () => { setKw(''); openDrop(); },
          onKeyDown: (e) => { if (e.key === 'Escape') setOpen(false); },
        }),
        open ? h('div', { className: 'rs-drop', style: dropStyle },
          shown.map((u) => h('div', {
            key: u.account,
            className: 'rs-item',
            onClick: () => toggle(u.account),
          }, (values.includes(u.account) ? '☑ ' : '☐ ') + u.label + '（' + u.account + '）')),
          matched.length > 50 ? h('div', { className: 'rs-empty' }, '还有 ' + (matched.length - 50) + ' 个未显示，可尝试搜索') : null,
          matched.length > 0 ? h('div', { style: { display: 'flex', gap: 12, padding: '5px 10px', borderTop: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.25))' } },
            h('button', { type: 'button', style: linkStyle, onClick: () => onChange([...new Set([...values, ...matched.map((u) => u.account)])]) }, '全选'),
            h('button', { type: 'button', style: linkStyle, onClick: () => onChange([]) }, '清空'),
          ) : null,
        ) : null,
      );
    }

    /** Attachment pick zone + selected file list (shared by resolve & activate modals). */
    function AttachmentPicker({ files, onAdd, onRemove }) {
      return h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 } },
        h('label', {
          className: 'rs-filezone',
          onDragOver: (e) => e.preventDefault(),
          onDrop: (e) => { e.preventDefault(); onAdd(e.dataTransfer.files); },
        },
          h('input', {
            type: 'file',
            multiple: true,
            style: { display: 'none' },
            onChange: (e) => { onAdd(e.target.files); e.target.value = ''; },
          }),
          h('span', { style: { fontWeight: 600 } }, '选择文件'),
          h('span', { style: { fontSize: 12, opacity: 0.6 } }, '可点击添加或拖拽上传，单个不超过 100MB'),
        ),
        files.length > 0 ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
          files.map((f, idx) => h('div', { key: idx, style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 } },
            h('span', null, '📄'),
            h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 } }, f.name),
            h('span', { style: { opacity: 0.55, flex: '0 0 auto' } }, humanSize(f.size)),
            h('button', {
              type: 'button',
              className: 'rs-close',
              title: '移除',
              onClick: () => onRemove(idx),
            }, '×'),
          )),
        ) : null,
      );
    }

    /** Bug list view (paged) and detail view. */
    function ZenTaoPanel(props) {
      // 右侧栏 session 作用域 slot 会注入会话输入工具包（左侧主面板为 root 作用域，无此值）。
      const inputActions = props && props.inputActions;
      // 当前对话输入框中的附件 id 列表（用于编号基准与全量导入前清空）。
      const attachmentIds = props && props.useInput
        ? (props.useInput((s) => (s && s.attachmentIds) || []) || [])
        : [];
      const [view, setView] = useState('list');
      const [list, setList] = useState(null);
      const [error, setError] = useState('');
      const [page, setPage] = useState(1);
      const [pageSize, setPageSize] = useState(20);
      const [detail, setDetail] = useState(null);
      const [detailId, setDetailId] = useState(null);
      const [detailLoading, setDetailLoading] = useState(false);

      const loadList = useCallback(async (force) => {
        setError('');
        setList(null);
        try {
          const res = await fetch('/zentao-plugin/bugs' + (force ? '?refresh=1' : ''));
          const body = await res.json();
          if (!res.ok) throw new Error(body.error || 'HTTP ' + res.status);
          setList(body);
        } catch (err) {
          setError(String((err && err.message) || err));
        }
      }, []);

      useEffect(() => { loadList(); }, [loadList]);

      // 凭据/地址变化（含清空配置）时自动重新拉取：
      // 清空后面板立即转为报错状态，不再显示旧数据。
      const credSnap = useSyncExternalStore(
        (cb) => settingsForm.subscribe(cb),
        () => settingsForm.getSnapshot(),
        () => settingsForm.getSnapshot(),
      );
      const credKey = [
        credSnap && credSnap.value && credSnap.value.zentao && credSnap.value.zentao.baseUrl,
        credSnap && credSnap.value && credSnap.value.zentao && credSnap.value.zentao.username,
        credSnap && credSnap.value && credSnap.value.zentao && credSnap.value.zentao.password,
      ].map((v) => (v ? '1' : '0')).join('');
      useEffect(() => { loadList(true); }, [credKey, loadList]);

      // keepContent: 刷新详情时保留当前内容，避免整页闪成加载中。
      const openDetail = useCallback(async (id, keepContent) => {
        setView('detail');
        setDetailId(id);
        setDetailLoading(true);
        setError('');
        if (!keepContent) setDetail(null);
        try {
          const res = await fetch('/zentao-plugin/bug/' + id);
          const body = await res.json();
          if (!res.ok) throw new Error(body.error || 'HTTP ' + res.status);
          setDetail(body);
        } catch (err) {
          setError(String((err && err.message) || err));
        } finally {
          setDetailLoading(false);
        }
      }, []);

      if (view === 'detail') {
        return h(DetailView, { detail, loading: detailLoading, error, onBack: () => { setView('list'); loadList(true); }, onRefresh: () => openDetail(detailId, true), inputActions, attachmentIds });
      }
      return h(ListView, { list, error, page, setPage, pageSize, setPageSize, openDetail, onRefresh: () => loadList(true) });
    }

    function ListView({ list, error, page, setPage, pageSize, setPageSize, openDetail, onRefresh }) {
      const bugs = (list && list.bugs) || [];
      const totalPages = Math.max(1, Math.ceil(bugs.length / pageSize));
      const current = Math.min(page, totalPages);
      const rows = bugs.slice((current - 1) * pageSize, current * pageSize);

      const th = { textAlign: 'left', padding: '6px 10px', fontSize: 12, opacity: 0.65, fontWeight: 500, borderBottom: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.3))', whiteSpace: 'nowrap' };
      const td = { padding: '7px 10px', fontSize: 13, borderBottom: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.18))', verticalAlign: 'top' };
      const pageBtn = (disabled) => ({ all: 'unset', cursor: disabled ? 'default' : 'pointer', fontSize: 13, opacity: disabled ? 0.35 : 0.85 });
      const selectStyle = { padding: '2px 6px', borderRadius: 6, border: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.35))', background: 'transparent', color: 'inherit', fontSize: 12 };

      return h('div', { style: { height: '100%', display: 'flex', flexDirection: 'column', padding: '16px 20px', boxSizing: 'border-box' } },
        // ── 固定头部 ──
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 12, flex: '0 0 auto' } },
          h('h1', { style: { fontSize: 17, fontWeight: 600, margin: 0 } }, '禅道 · 指派给我的 Bug'),
          list ? h('span', { style: { fontSize: 12, opacity: 0.55 } }, '共 ' + list.total + ' 条') : null,
          h('span', { style: { flex: 1 } }),
          h('button', {
            type: 'button', onClick: onRefresh,
            style: { all: 'unset', cursor: 'pointer', fontSize: 12, opacity: 0.7 },
          }, '刷新'),
        ),
        error ? h('div', { style: { color: '#e05666', fontSize: 13, margin: '8px 0', flex: '0 0 auto' } }, '加载失败：' + error) : null,
        // ── 列表：占满剩余空间，空间不够时内部滚动 ──
        h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } },
          h('table', { style: { width: '100%', borderCollapse: 'collapse' } },
            h('thead', null, h('tr', null,
              h('th', { style: { ...th, position: 'sticky', top: 0, background: 'var(--dsw-alias-panel, var(--dsw-specific-panel, inherit))' } }, 'ID'),
              h('th', { style: { ...th, position: 'sticky', top: 0 } }, '严重程度'),
              h('th', { style: { ...th, position: 'sticky', top: 0 } }, '优先级'),
              h('th', { style: { ...th, position: 'sticky', top: 0 } }, '状态'),
              h('th', { style: { ...th, width: '45%', position: 'sticky', top: 0 } }, '标题'),
              h('th', { style: { ...th, position: 'sticky', top: 0 } }, '产品'),
              h('th', { style: { ...th, position: 'sticky', top: 0 } }, ''),
            )),
            h('tbody', null, rows.map((b) => {
              const sev = SEVERITY[b.severity] || SEVERITY[4];
              const pri = PRI[b.pri] || PRI[4];
              const st = STATUS[b.status] || { label: b.status, color: '#6b7280' };
              return h('tr', { key: b.id },
                h('td', { style: { ...td, fontFamily: 'monospace', whiteSpace: 'nowrap' } }, '#' + b.id),
                h('td', { style: td }, badge(sev.label, sev.color)),
                h('td', { style: td }, badge(pri.label, pri.color)),
                h('td', { style: td }, badge(st.label, st.color)),
                h('td', { style: td },
                  h('a', {
                    href: (list && list.webBase ? list.webBase : '') + '/bug-view-' + b.id + '.html',
                    target: '_blank', rel: 'noreferrer',
                    title: '在面板中查看详情',
                    style: { color: 'inherit', textDecoration: 'none', cursor: 'pointer' },
                    onClick: (e) => { e.preventDefault(); openDetail(b.id); },
                  }, b.title),
                ),
                h('td', { style: { ...td, opacity: 0.8, whiteSpace: 'nowrap' } }, b.productName),
                h('td', { style: td },
                  h('button', {
                    type: 'button',
                    title: '在系统浏览器中打开该 Bug',
                    onClick: () => window.open((list && list.webBase ? list.webBase : '') + '/bug-view-' + b.id + '.html', '_blank'),
                    style: {
                      all: 'unset', cursor: 'pointer', fontSize: 12,
                      color: 'var(--dsw-alias-link, #3b82f6)', whiteSpace: 'nowrap',
                    },
                  }, '详情'),
                ),
              );
            })),
          ),
          !list && !error ? h('div', { style: { padding: '20px 0', opacity: 0.55, fontSize: 13 } }, '加载中…') : null,
          list && bugs.length === 0 ? h('div', { style: { padding: '20px 0', opacity: 0.55, fontSize: 13 } }, '没有指派给你的未关闭 Bug。') : null,
        ),
        // ── 固定底部分页条 ──
        h('div', { style: { flex: '0 0 auto', display: 'flex', alignItems: 'center', gap: 14, paddingTop: 10, marginTop: 2, borderTop: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.25))' } },
          h('span', { style: { fontSize: 12, opacity: 0.65 } }, '共 ' + bugs.length + ' 条'),
          h('span', { style: { flex: 1 } }),
          h('button', {
            type: 'button', disabled: current <= 1, onClick: () => setPage(current - 1),
            style: pageBtn(current <= 1),
          }, '‹ 上一页'),
          h('span', { style: { fontSize: 12, opacity: 0.65, whiteSpace: 'nowrap' } }, current + ' / ' + totalPages),
          h('button', {
            type: 'button', disabled: current >= totalPages, onClick: () => setPage(current + 1),
            style: pageBtn(current >= totalPages),
          }, '下一页 ›'),
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, opacity: 0.75 } },
            '每页',
            h('select', {
              value: pageSize,
              onChange: (e) => { setPageSize(Number(e.target.value) || 20); setPage(1); },
              style: selectStyle,
            }, [20, 50, 100].map((n) => h('option', { value: n, key: n }, n))),
            '条'),
        ),
      );
    }

    /** Parse steps HTML into plain text (images become 【截图N】placeholders) and
     *  the ordered list of proxied image URLs. */
    function stepsToTextAndImages(html) {
      const container = document.createElement('div');
      container.innerHTML = html || '';
      const images = [];
      let seq = 0;
      const out = [];
      const walk = (node) => {
        for (const child of Array.from(node.childNodes)) {
          if (child.nodeType === 3) {
            const t = child.textContent.replace(/\s+/g, ' ');
            if (t.trim()) out.push(t);
            continue;
          }
          if (child.nodeType !== 1) continue;
          const tag = child.tagName.toLowerCase();
          if (tag === 'br') { out.push('\n'); continue; }
          if (tag === 'img') {
            seq += 1;
            const src = child.getAttribute('src') || '';
            try { images.push({ seq, url: new URL(src, location.origin).href }); } catch { /* malformed src: skip */ }
            out.push('【截图' + seq + '】');
            continue;
          }
          const block = ['p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'blockquote', 'pre', 'table', 'ul', 'ol'].includes(tag);
          if (block) out.push('\n');
          walk(child);
          if (block) out.push('\n');
        }
      };
      walk(container);
      const text = out.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      return { text, images };
    }

    /** Fetch proxied images as File objects and attach them to the current
     *  conversation composer through the document-level file paste route. */
    async function importStepImages(images) {
      const files = [];
      for (const img of images) {
        try {
          const res = await fetch(img.url);
          if (!res.ok) continue;
          const blob = await res.blob();
          const m = /\.([a-z0-9]+)(?:$|\?)/i.exec(img.url);
          const ext = (m ? m[1] : 'png').toLowerCase();
          const type = blob.type || 'image/' + (ext === 'jpg' ? 'jpeg' : ext);
          files.push(new File([blob], '截图' + img.seq + '.' + ext, { type }));
        } catch { /* failed image: skip */ }
      }
      if (files.length === 0) return 0;
      const dt = new DataTransfer();
      for (const f of files) dt.items.add(f);
      // 文档级粘贴路由：无焦点的文件粘贴进入最近聚焦或主对话 composer。
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      return files.length;
    }

    function DetailView({ detail, loading, error, onBack, onRefresh, inputActions, attachmentIds }) {
      // Hook 必须在早退分支之前调用（React Hook 规则）。
      const [preview, setPreview] = useState(null);
      const [imported, setImported] = useState(null);
      const [resolveOpen, setResolveOpen] = useState(false);
      const [resolveData, setResolveData] = useState(null); // { builds, users, openedBy }
      const [resolveErr, setResolveErr] = useState('');
      const [resolveBusy, setResolveBusy] = useState(false);
      const [rForm, setRForm] = useState(null); // { resolution, resolvedBuild, resolvedDate, assignedTo, buildName, createBuild, comment }
      const [resolveFiles, setResolveFiles] = useState([]); // File objects, sent with the resolve POST
      const [assignOpen, setAssignOpen] = useState(false);
      const [assignData, setAssignData] = useState(null); // { users, openedBy }
      const [assignErr, setAssignErr] = useState('');
      const [assignBusy, setAssignBusy] = useState(false);
      const [aForm, setAForm] = useState(null); // { assignedTo, mailto: [], comment }
      const [closeOpen, setCloseOpen] = useState(false);
      const [closeErr, setCloseErr] = useState('');
      const [closeBusy, setCloseBusy] = useState(false);
      const [closeForm, setCloseForm] = useState(null); // { comment }
      const [actOpen, setActOpen] = useState(false);
      const [actData, setActData] = useState(null); // { users, builds, openedBy }
      const [actErr, setActErr] = useState('');
      const [actBusy, setActBusy] = useState(false);
      const [actForm, setActForm] = useState(null); // { assignedTo, openedBuild, comment }
      const [actFiles, setActFiles] = useState([]);
      if (loading) return h('div', { style: { padding: '16px 20px', fontSize: 13, opacity: 0.6 } }, '加载详情中…');
      if (error) return h('div', { style: { padding: '16px 20px' } },
        h('button', { type: 'button', onClick: onBack, style: { all: 'unset', cursor: 'pointer', fontSize: 13, opacity: 0.7 } }, '‹ 返回列表'),
        h('div', { style: { color: '#e05666', fontSize: 13, marginTop: 10 } }, '加载失败：' + error),
      );
      if (!detail) return null;
      const b = detail.bug;
      const st = STATUS[b.status] || { label: b.status, color: '#6b7280' };
      const sev = SEVERITY[b.severity] || SEVERITY[4];

      /** 打开解决弹窗：默认解决日期=现在、指派给=创建人；拉取解决版本与用户列表。 */
      const openResolve = () => {
        setResolveErr('');
        setResolveData(null);
        setResolveFiles([]);
        setResolveOpen(true);
        const now = new Date();
        const p2 = (n) => String(n).padStart(2, '0');
        const dateStr = now.getFullYear() + '-' + p2(now.getMonth() + 1) + '-' + p2(now.getDate())
          + 'T' + p2(now.getHours()) + ':' + p2(now.getMinutes());
        setRForm({ resolution: 'fixed', resolvedBuild: '', resolvedDate: dateStr, assignedTo: b.openedBy || '', buildName: '', createBuild: false, comment: '' });
        fetch('/zentao-plugin/bug/' + b.id + '/resolve-form')
          .then((r) => r.json())
          .then((d) => {
            if (!d.ok) throw new Error(d.error || 'HTTP ' + res);
            setResolveData(d);
            setRForm((f) => (f ? { ...f, resolvedBuild: (d.builds && d.builds[0] && d.builds[0].value) || '', assignedTo: f.assignedTo || d.openedBy || '' } : f));
          })
          .catch((e) => setResolveErr('加载表单数据失败：' + String((e && e.message) || e)));
      };

      /** 添加待上传文件（100MB 单文件上限，与网页端一致）。 */
      const MAX_FILE_SIZE = 100 * 1024 * 1024;
      const addFiles = (list) => {
        const accepted = [];
        for (const f of Array.from(list || [])) {
          if (f.size > MAX_FILE_SIZE) {
            setResolveErr('文件「' + f.name + '」超过 100MB，未添加');
            continue;
          }
          accepted.push(f);
        }
        if (accepted.length) setResolveFiles((l) => [...l, ...accepted]);
      };

      /** 提交解决；成功后关闭弹窗并刷新当前 Bug 详情（状态、历史与操作栏同步更新）。 */
      const submitResolve = async () => {
        if (!rForm) return;
        if (!rForm.resolution) { setResolveErr('请选择解决方案'); return; }
        if (rForm.resolution === 'fixed' && !rForm.resolvedBuild && !rForm.createBuild) { setResolveErr('请选择解决版本'); return; }
        if (rForm.createBuild && !rForm.buildName.trim()) { setResolveErr('请填写新版本名称'); return; }
        setResolveBusy(true);
        setResolveErr('');
        try {
          // multipart 一次提交：字段 + files[] + labels[]（与禅道网页端 fileSelector 一致）。
          const fd = new FormData();
          fd.append('resolution', rForm.resolution);
          if (rForm.resolution === 'fixed' && rForm.resolvedBuild) fd.append('resolvedBuild', rForm.resolvedBuild);
          if (rForm.createBuild && rForm.buildName.trim()) {
            fd.append('createBuild', '1');
            fd.append('buildName', rForm.buildName.trim());
          }
          fd.append('resolvedDate', rForm.resolvedDate.replace('T', ' ') + ':00');
          fd.append('assignedTo', rForm.assignedTo);
          fd.append('comment', escapeHtml(rForm.comment).replace(/\r?\n/g, '<br />'));
          for (const f of resolveFiles) {
            fd.append('files[]', f, f.name);
            fd.append('labels[]', f.name);
          }
          const res = await fetch('/zentao-plugin/bug/' + b.id + '/resolve', {
            method: 'POST',
            body: fd,
          });
          const d = await res.json();
          if (d.ok) {
            setResolveOpen(false);
            if (onRefresh) onRefresh();
          } else {
            const msg = d.message && typeof d.message === 'object'
              ? Object.entries(d.message).map(([k, v]) => k + ': ' + (Array.isArray(v) ? v.join(';') : String(v))).join('；')
              : String(d.message || d.error || ('HTTP ' + res.status));
            setResolveErr('解决失败：' + msg);
          }
        } catch (e) {
          setResolveErr('解决失败：' + String((e && e.message) || e));
        } finally {
          setResolveBusy(false);
        }
      };

      /** 打开指派弹窗：默认指派给当前处理人；拉取全站用户列表。 */
      const openAssign = () => {
        setAssignErr('');
        setAssignData(null);
        setAssignOpen(true);
        const current = b.assignedTo && b.assignedTo !== 'closed' ? b.assignedTo : '';
        setAForm({ assignedTo: current, mailto: [], comment: '' });
        fetch('/zentao-plugin/bug/' + b.id + '/assign-form')
          .then((r) => r.json())
          .then((d) => {
            if (!d.ok) throw new Error(d.error || 'HTTP');
            setAssignData(d);
            setAForm((f) => (f ? { ...f, assignedTo: f.assignedTo || d.openedBy || '' } : f));
          })
          .catch((e) => setAssignErr('加载表单数据失败：' + String((e && e.message) || e)));
      };

      /** 提交指派；成功后关闭弹窗并刷新当前 Bug 详情。 */
      const submitAssign = async () => {
        if (!aForm) return;
        if (!aForm.assignedTo) { setAssignErr('请选择指派给'); return; }
        setAssignBusy(true);
        setAssignErr('');
        try {
          const fd = new FormData();
          fd.append('assignedTo', aForm.assignedTo);
          for (const m of aForm.mailto) fd.append('mailto[]', m);
          const cm = aForm.comment.trim();
          if (cm) fd.append('comment', escapeHtml(cm).replace(/\r?\n/g, '<br />'));
          const res = await fetch('/zentao-plugin/bug/' + b.id + '/assign', { method: 'POST', body: fd });
          const d = await res.json();
          if (d.ok) {
            setAssignOpen(false);
            if (onRefresh) onRefresh();
          } else {
            const msg = d.message && typeof d.message === 'object'
              ? Object.entries(d.message).map(([k, v]) => k + ': ' + (Array.isArray(v) ? v.join(';') : String(v))).join('；')
              : String(d.message || d.error || ('HTTP ' + res.status));
            setAssignErr('指派失败：' + msg);
          }
        } catch (e) {
          setAssignErr('指派失败：' + String((e && e.message) || e));
        } finally {
          setAssignBusy(false);
        }
      };

      /** 打开关闭弹窗（仅备注）。 */
      const openClose = () => {
        setCloseErr('');
        setCloseOpen(true);
        setCloseForm({ comment: '' });
      };

      /** 提交关闭；成功后关闭弹窗并刷新当前 Bug 详情。 */
      const submitClose = async () => {
        if (!closeForm) return;
        setCloseBusy(true);
        setCloseErr('');
        try {
          const fd = new FormData();
          // comment 必须始终携带（空串也要传）：禅道 close 控件以 if($_POST) 判定提交，
          // 空表单体会让 $_POST 为空而走重新渲染分支，导致“未处理提交”错误。
          const cm = closeForm.comment.trim();
          fd.append('comment', cm ? escapeHtml(cm).replace(/\r?\n/g, '<br />') : '');
          const res = await fetch('/zentao-plugin/bug/' + b.id + '/close', { method: 'POST', body: fd });
          const d = await res.json();
          if (d.ok) {
            setCloseOpen(false);
            if (onRefresh) onRefresh();
          } else {
            setCloseErr('关闭失败：' + routeErrMsg(d, res));
          }
        } catch (e) {
          setCloseErr('关闭失败：' + String((e && e.message) || e));
        } finally {
          setCloseBusy(false);
        }
      };

      /** 打开激活弹窗：默认指派给创建人、影响版本取第一项；拉取用户与版本列表。 */
      const openActivate = () => {
        setActErr('');
        setActData(null);
        setActFiles([]);
        setActOpen(true);
        setActForm({ assignedTo: b.openedBy && b.openedBy !== 'closed' ? b.openedBy : '', openedBuild: '', comment: '' });
        fetch('/zentao-plugin/bug/' + b.id + '/activate-form')
          .then((r) => r.json())
          .then((d) => {
            if (!d.ok) throw new Error(d.error || 'HTTP');
            setActData(d);
            setActForm((f) => (f ? {
              ...f,
              assignedTo: f.assignedTo || d.openedBy || '',
              openedBuild: f.openedBuild || (d.builds && d.builds[0] && d.builds[0].value) || '',
            } : f));
          })
          .catch((e) => setActErr('加载表单数据失败：' + String((e && e.message) || e)));
      };

      const addActFiles = (list) => {
        const accepted = [];
        for (const f of Array.from(list || [])) {
          if (f.size > MAX_FILE_SIZE) {
            setActErr('文件「' + f.name + '」超过 100MB，未添加');
            continue;
          }
          accepted.push(f);
        }
        if (accepted.length) setActFiles((l) => [...l, ...accepted]);
      };

      /** 提交激活；成功后关闭弹窗并刷新当前 Bug 详情。 */
      const submitActivate = async () => {
        if (!actForm) return;
        if (!actForm.assignedTo) { setActErr('请选择指派给'); return; }
        if (!actForm.openedBuild) { setActErr('请选择影响版本'); return; }
        setActBusy(true);
        setActErr('');
        try {
          const fd = new FormData();
          fd.append('assignedTo', actForm.assignedTo);
          fd.append('openedBuild', actForm.openedBuild);
          const cm = actForm.comment.trim();
          if (cm) fd.append('comment', escapeHtml(cm).replace(/\r?\n/g, '<br />'));
          for (const f of actFiles) {
            fd.append('files[]', f, f.name);
            fd.append('labels[]', f.name);
          }
          const res = await fetch('/zentao-plugin/bug/' + b.id + '/activate', { method: 'POST', body: fd });
          const d = await res.json();
          if (d.ok) {
            setActOpen(false);
            if (onRefresh) onRefresh();
          } else {
            setActErr('激活失败：' + routeErrMsg(d, res));
          }
        } catch (e) {
          setActErr('激活失败：' + String((e && e.message) || e));
        } finally {
          setActBusy(false);
        }
      };

      const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'];
      const VIDEO_EXTS = ['mp4', 'm4v', 'mov', 'webm'];
      const kindOf = (ext) => IMAGE_EXTS.includes(ext) ? 'image' : VIDEO_EXTS.includes(ext) ? 'video' : 'file';

      const field = (label, value) => h('div', { style: { display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.7 } },
        h('span', { style: { opacity: 0.55, flex: '0 0 84px' } }, label),
        h('span', { style: { minWidth: 0, wordBreak: 'break-word' } }, value || '—'),
      );

      /** 底部操作栏按钮统一样式（各按钮仅覆写颜色）。固定行高：✓/emoji 等
       *  回退字体字形的度量更高，会把行盒撑高导致按钮高矮不一。 */
      const barBtnStyle = {
        all: 'unset', cursor: 'pointer', fontSize: 13, lineHeight: '17px', padding: '6px 14px',
        borderRadius: 8, border: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.35))',
      };

      return h('div', { style: { height: '100%', display: 'flex', flexDirection: 'column', padding: '16px 20px', boxSizing: 'border-box' } },
        h('button', { type: 'button', onClick: onBack, style: { all: 'unset', cursor: 'pointer', fontSize: 13, opacity: 0.7, marginBottom: 10, display: 'block', flex: '0 0 auto' } }, '‹ 返回列表'),
        h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 } },
          h('span', { style: { fontFamily: 'monospace', fontSize: 15, fontWeight: 600 } }, '#' + b.id),
          h('span', { style: { fontSize: 15, fontWeight: 600 } }, b.title),
          badge(st.label, st.color),
          badge(sev.label, sev.color),
          inputActions ? h('button', {
            type: 'button',
            title: '将 Bug 标题插入当前对话输入框',
            onClick: () => {
              const span = inputActions.captureInsertion();
              if (inputActions.insertText(b.title + '\n', span)) {
                setImported('title');
                setTimeout(() => setImported(null), 1500);
              }
            },
            style: { all: 'unset', cursor: 'pointer', fontSize: 12, color: 'var(--dsw-alias-link, #3b82f6)', whiteSpace: 'nowrap' },
          }, imported === 'title' ? '已导入' : '导入') : null,
        ),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '2px 24px', margin: '8px 0 14px' } },
          field('产品', b.productName),
          field('所属模块', b.module),
          field('类型', b.type),
          field('优先级', 'P' + b.pri),
          field('创建人', b.openedBy + (b.openedDate ? ' · ' + b.openedDate : '')),
          field('当前指派', b.assignedTo + (b.assignedDate ? ' · ' + b.assignedDate : '')),
          field('解决者', b.resolvedBy ? b.resolvedBy + (b.resolvedDate ? ' · ' + b.resolvedDate : '') + (b.resolution ? '（' + b.resolution + '）' : '') : ''),
          field('截止日期', b.deadline),
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 6px' } },
          h('div', { style: { fontSize: 13, fontWeight: 600 } }, '重现步骤'),
          inputActions ? h('button', {
            type: 'button',
            title: '将重现步骤文本与截图插入当前对话输入框',
            onClick: async () => {
              const parsed = stepsToTextAndImages(b.steps);
              // 编号基准 = 输入框当前附件数：删过图片后编号自动回落。
              const offset = (attachmentIds || []).length;
              const renumbered = parsed.text.replace(/【截图(\d+)】/g, (m, n) => '【截图' + (offset + Number(n)) + '】');
              parsed.images.forEach((img, k) => { img.seq = offset + k + 1; });
              const attached = await importStepImages(parsed.images);
              let payload = renumbered;
              if (attached > 0) payload += (payload ? '\n\n' : '') + '（已附带 ' + attached + ' 张截图）';
              if (!payload && attached === 0) return;
              const span = inputActions.captureInsertion();
              if (inputActions.insertText(payload + '\n', span)) {
                setImported('steps');
                setTimeout(() => setImported(null), 1500);
              }
            },
            style: { all: 'unset', cursor: 'pointer', fontSize: 12, color: 'var(--dsw-alias-link, #3b82f6)', whiteSpace: 'nowrap' },
          }, imported === 'steps' ? '已导入' : '导入') : null,
        ),
        h('div', {
          className: 'dev-hub-steps',
          style: { fontSize: 13, lineHeight: 1.65, border: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.25))', borderRadius: 8, padding: '10px 12px', wordBreak: 'break-word' },
          dangerouslySetInnerHTML: { __html: b.steps || '（无）' },
        }),
        (detail.attachments || []).length > 0 ? h('div', { style: { fontSize: 13, fontWeight: 600, margin: '16px 0 6px' } }, '附件') : null,
        (detail.attachments || []).length > 0 ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } }, detail.attachments.map((a) => {
              const kind = kindOf(a.extension);
              return h('div', { key: a.id, style: { display: 'flex', alignItems: 'center', gap: 10, border: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.2))', borderRadius: 8, padding: '7px 12px', fontSize: 13 } },
                h('span', { style: { opacity: 0.7, fontSize: 12, flex: '0 0 auto' } }, kind === 'video' ? '🎬' : kind === 'image' ? '🖼' : '📄'),
                h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, a.title),
                h('span', { style: { opacity: 0.55, fontSize: 12, flex: '0 0 auto' } }, humanSize(a.size)),
                h('span', { style: { opacity: 0.55, fontSize: 12, flex: '0 0 auto' } }, a.addedBy + (a.addedDate ? ' · ' + a.addedDate : '')),
                h('span', { style: { flex: 1 } }),
                (kind === 'image' || kind === 'video') ? h('button', {
                  type: 'button', onClick: () => setPreview(a),
                  style: { all: 'unset', cursor: 'pointer', fontSize: 12, color: 'var(--dsw-alias-link, #3b82f6)', whiteSpace: 'nowrap' },
                }, '预览') : null,
                h('a', {
                  href: a.url + '&dl=1', download: a.title || 'attachment',
                  onClick: (e) => {
                    e.preventDefault();
                    // window.open 在桌面端弹窗受限，改用隐藏 <a download> 触发下载
                    const link = document.createElement('a');
                    link.href = a.url + '&dl=1';
                    link.download = a.title || 'attachment';
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                  },
                  style: { all: 'unset', cursor: 'pointer', fontSize: 12, color: 'var(--dsw-alias-link, #3b82f6)', whiteSpace: 'nowrap' },
                }, '下载'),
              );
            })) : null,
        h('div', { style: { fontSize: 13, fontWeight: 600, margin: '16px 0 6px' } }, '历史记录与评论'),
        (detail.actions || []).length === 0
          ? h('div', { style: { fontSize: 13, opacity: 0.55 } }, '暂无记录。')
          : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } }, detail.actions.map((a) => {
              const commentImportable = !!(inputActions && a.comment && a.comment.trim());
              return h('div', { key: a.id, style: { border: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.2))', borderRadius: 8, padding: '8px 12px', fontSize: 13 } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, opacity: 0.7, fontSize: 12, marginBottom: a.comment || a.history.length ? 4 : 0 } },
                  h('span', { style: { flex: 1, minWidth: 0 } }, (ACTION_LABEL[a.action] || a.action) + ' · ' + a.actor + ' · ' + a.date),
                  commentImportable ? h('button', {
                    type: 'button',
                    title: '将该评论内容（含图片）插入当前对话输入框',
                    onClick: async () => {
                      const parsed = stepsToTextAndImages(a.comment);
                      const offset = (attachmentIds || []).length;
                      const renumbered = parsed.text.replace(/【截图(\d+)】/g, (m, n) => '【截图' + (offset + Number(n)) + '】');
                      parsed.images.forEach((img, k) => { img.seq = offset + k + 1; });
                      const attached = await importStepImages(parsed.images);
                      let payload = renumbered;
                      if (attached > 0) payload += (payload ? '\n\n' : '') + '（已附带 ' + attached + ' 张图片）';
                      if (!payload && attached === 0) return;
                      const span = inputActions.captureInsertion();
                      if (inputActions.insertText(payload + '\n', span)) {
                        setImported(a.id);
                        setTimeout(() => setImported(null), 1500);
                      }
                    },
                    style: { all: 'unset', cursor: 'pointer', fontSize: 12, color: 'var(--dsw-alias-link, #3b82f6)', whiteSpace: 'nowrap', flex: '0 0 auto' },
                  }, imported === a.id ? '已导入' : '导入') : null,
                ),
                a.history.length ? h('div', { style: { fontSize: 12, opacity: 0.8, marginBottom: a.comment ? 4 : 0 } },
                  a.history.map((hi, i) => h('div', { key: i }, hi.field + '：' + hi.old + ' → ' + hi.new))) : null,
                a.comment ? h('div', {
                  className: 'dev-hub-steps',
                  style: { lineHeight: 1.6, wordBreak: 'break-word' },
                  dangerouslySetInnerHTML: { __html: a.comment },
                }) : null,
              );
            })),
        ), // ── 滚动内容区结束 ──
        // ── 固定底部操作栏 ──
        h('div', { style: { flex: '0 0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingTop: 10, borderTop: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.25))' } },
          inputActions ? h('button', {
            type: 'button',
            onClick: async () => {
              // 标题 + 重现步骤 + 有实质内容的评论，覆盖写入对话输入框。
              // 覆盖 = 文本 setDraft 替换 + 既有附件先清空；图片序号从 1 重排。
              for (const id of (attachmentIds || [])) {
                try { inputActions.removeAttachment(id); } catch { /* busy phase: skip */ }
              }
              const stepLines = [b.title];
              const steps = stepsToTextAndImages(b.steps);
              const allImages = [...steps.images];
              if (steps.text) {
                stepLines.push('');
                stepLines.push('【重现步骤】');
                stepLines.push(steps.text);
              }
              for (const c of (detail.actions || [])) {
                if (!c.comment || !c.comment.trim()) continue;
                const parsed = stepsToTextAndImages(c.comment);
                if (!parsed.text && parsed.images.length === 0) continue;
                const offset = allImages.length;
                const renumbered = parsed.text.replace(/【截图(\d+)】/g, (m, n) => '【截图' + (offset + Number(n)) + '】');
                parsed.images.forEach((img, k) => { img.seq = offset + k + 1; });
                allImages.push(...parsed.images);
                stepLines.push('');
                stepLines.push('【评论 · ' + (ACTION_LABEL[c.action] || c.action) + ' · ' + c.actor + '】');
                stepLines.push(renumbered);
              }
              if (allImages.length > 0) {
                stepLines.push('');
                stepLines.push('（已附带 ' + allImages.length + ' 张截图）');
              }
              await importStepImages(allImages);
              inputActions.setDraft(stepLines.join('\n').trim());
              setImported('all');
              setTimeout(() => setImported(null), 1500);
            },
            disabled: imported === 'all',
            title: '将标题、重现步骤和评论内容覆盖写入当前对话输入框（含图片）',
            style: {
              ...barBtnStyle,
              color: 'var(--dsw-alias-link, #3b82f6)',
              opacity: imported === 'all' ? 0.6 : 1,
            },
          }, imported === 'all' ? '已导入' : '导入到对话') : null,
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
          b.status !== 'closed' ? h('button', {
            type: 'button',
            onClick: openAssign,
            title: '重新指派该 Bug（可抄送他人）',
            style: { ...barBtnStyle, color: 'inherit' },
          }, '指派') : null,
          b.status === 'active' ? h('button', {
            type: 'button',
            onClick: openResolve,
            title: '解决该 Bug（填写解决方案并指派回退）',
            style: { ...barBtnStyle, color: '#16a34a' },
          }, '✓ 解决') : null,
          b.status === 'resolved' ? h('button', {
            type: 'button',
            onClick: openClose,
            title: '关闭该 Bug',
            style: { ...barBtnStyle, color: '#fff' },
          }, '关闭') : null,
          (b.status === 'resolved' || b.status === 'closed') ? h('button', {
            type: 'button',
            onClick: openActivate,
            title: '激活该 Bug（重新指派处理）',
            style: { ...barBtnStyle, color: '#d97706' },
          }, '激活') : null,
          h('button', {
            type: 'button',
            onClick: () => onRefresh && onRefresh(),
            title: '重新获取 Bug 详情（附件、历史与评论）',
            style: { ...barBtnStyle, color: 'inherit' },
          }, '刷新'),
          h('button', {
            type: 'button',
            onClick: () => window.open(b.webUrl, '_blank'),
            title: '在系统默认浏览器中打开该 Bug',
            style: { ...barBtnStyle, color: 'var(--dsw-alias-link, #3b82f6)' },
          }, '🌐 在浏览器打开'),
          ),
        ),
        // ── 附件预览浮层（图片/视频）──
        preview ? h('div', {
          onClick: (e) => { if (e.target === e.currentTarget) setPreview(null); },
          style: { position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center' },
        },
          h('div', { style: { position: 'relative', maxWidth: '92vw', maxHeight: '88vh', display: 'flex', flexDirection: 'column', gap: 8 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 12 } },
              h('span', { style: { color: '#fff', fontSize: 13 } }, preview.title + ' · ' + humanSize(preview.size)),
              h('span', { style: { flex: 1 } }),
              h('button', {
                type: 'button', onClick: () => setPreview(null), 'aria-label': '关闭预览',
                style: { all: 'unset', cursor: 'pointer', color: '#fff', fontSize: 20, lineHeight: 1 },
              }, '×'),
            ),
            kindOf(preview.extension) === 'video'
              ? h('video', {
                  src: preview.url, controls: true, autoPlay: true,
                  style: { maxWidth: '92vw', maxHeight: '78vh', borderRadius: 8 },
                })
              : h('img', {
                  src: preview.url, alt: preview.title,
                  style: { maxWidth: '92vw', maxHeight: '78vh', borderRadius: 8, display: 'block' },
                }),
          ),
        ) : null,
        // ── 解决弹窗（与禅道网页端解决表单一致）──
        resolveOpen && rForm ? h('div', {
          className: 'rs-overlay',
        },
          h('div', { className: 'rs-card', role: 'dialog', 'aria-modal': true, 'aria-label': '解决Bug' },
            h('div', { className: 'rs-title' },
              '解决 Bug #' + b.id,
              h('button', { className: 'rs-close', onClick: () => { if (!resolveBusy) setResolveOpen(false); }, 'aria-label': '关闭' }, '×'),
            ),
            h('div', { className: 'rs-body' },
            resolveErr ? h('div', { className: 'rs-err' }, resolveErr) : null,
            resolveData ? null : h('div', { style: { fontSize: 13, opacity: 0.6, padding: '8px 0' } }, '加载表单数据…'),
            h('div', { className: 'rs-row' },
              h('label', { className: 'rs-label' }, '解决方案'),
              h('select', {
                className: 'rs-select',
                value: rForm.resolution,
                onChange: (e) => setRForm((f) => ({ ...f, resolution: e.target.value })),
              }, RESOLUTIONS.map((r2) => h('option', { key: r2.value, value: r2.value }, r2.label))),
            ),
            rForm.resolution === 'fixed' ? h('div', { className: 'rs-row' },
              h('label', { className: 'rs-label' }, '解决版本'),
              h('select', {
                className: 'rs-select',
                value: rForm.resolvedBuild,
                onChange: (e) => setRForm((f) => ({ ...f, resolvedBuild: e.target.value })),
              }, (resolveData ? resolveData.builds : []).map((b2) => h('option', { key: b2.value, value: b2.value }, b2.text))),
              h('label', { className: 'rs-check' },
                h('input', {
                  type: 'checkbox',
                  checked: rForm.createBuild,
                  onChange: (e) => setRForm((f) => ({ ...f, createBuild: e.target.checked })),
                }),
                '创建',
              ),
            ) : null,
            rForm.resolution === 'fixed' && rForm.createBuild ? h('div', { className: 'rs-row' },
              h('label', { className: 'rs-label' }, '版本名称'),
              h('input', {
                className: 'rs-input',
                value: rForm.buildName,
                placeholder: '新版本名称',
                onChange: (e) => setRForm((f) => ({ ...f, buildName: e.target.value })),
              }),
            ) : null,
            h('div', { className: 'rs-row' },
              h('label', { className: 'rs-label' }, '解决日期'),
              h('input', {
                className: 'rs-input',
                type: 'datetime-local',
                value: rForm.resolvedDate,
                onChange: (e) => setRForm((f) => ({ ...f, resolvedDate: e.target.value })),
              }),
            ),
            h('div', { className: 'rs-row' },
              h('label', { className: 'rs-label' }, '指派给'),
              resolveData
                ? h(UserPicker, {
                    users: resolveData.users,
                    value: rForm.assignedTo,
                    onChange: (v) => setRForm((f) => ({ ...f, assignedTo: v })),
                  })
                : h('div', { style: { flex: 1, fontSize: 12, opacity: 0.6 } }, '…'),
            ),
            h('div', { className: 'rs-row', style: { alignItems: 'flex-start' } },
              h('label', { className: 'rs-label', style: { alignSelf: 'flex-start', paddingTop: 8 } }, '附件'),
              h(AttachmentPicker, {
                files: resolveFiles,
                onAdd: addFiles,
                onRemove: (idx) => setResolveFiles((l) => l.filter((_, i) => i !== idx)),
              }),
            ),
            h('div', { className: 'rs-row rs-grow', style: { alignItems: 'stretch' } },
              h('label', { className: 'rs-label', style: { alignSelf: 'flex-start', paddingTop: 8 } }, '备注'),
              h('textarea', {
                className: 'rs-textarea',
                value: rForm.comment,
                placeholder: '可为空；支持换行',
                onChange: (e) => setRForm((f) => ({ ...f, comment: e.target.value })),
              }),
            ),
            ), // ── rs-body 结束（内容过高时此处滚动）──
            h('div', { className: 'rs-actions' },
              h('button', { className: 'rs-btn', onClick: () => { if (!resolveBusy) setResolveOpen(false); } }, '取消'),
              h('button', { className: 'rs-btn rs-primary', onClick: submitResolve, disabled: resolveBusy }, resolveBusy ? '提交中…' : '解决'),
            ),
          ),
        ) : null,
        // ── 指派弹窗（与禅道网页端指派表单一致）──
        assignOpen && aForm ? h('div', {
          className: 'rs-overlay',
        },
          h('div', { className: 'rs-card', role: 'dialog', 'aria-modal': true, 'aria-label': '指派Bug', style: { width: 720, height: 'auto', maxHeight: '80vh', overflowY: 'auto' } },
            h('div', { className: 'rs-title' },
              '指派 Bug #' + b.id,
              h('button', { className: 'rs-close', onClick: () => { if (!assignBusy) setAssignOpen(false); }, 'aria-label': '关闭' }, '×'),
            ),
            assignErr ? h('div', { className: 'rs-err' }, assignErr) : null,
            assignData ? null : h('div', { style: { fontSize: 13, opacity: 0.6, padding: '8px 0' } }, '加载表单数据…'),
            h('div', { className: 'rs-row' },
              h('label', { className: 'rs-label' }, '指派给'),
              assignData
                ? h(UserPicker, {
                    users: assignData.users,
                    value: aForm.assignedTo,
                    onChange: (v) => setAForm((f) => ({ ...f, assignedTo: v })),
                  })
                : h('div', { style: { flex: 1, fontSize: 12, opacity: 0.6 } }, '…'),
            ),
            h('div', { className: 'rs-row', style: { alignItems: 'flex-start' } },
              h('label', { className: 'rs-label', style: { paddingTop: 8 } }, '抄送给'),
              assignData
                ? h(MultiUserPicker, {
                    users: assignData.users,
                    values: aForm.mailto,
                    onChange: (v) => setAForm((f) => ({ ...f, mailto: v })),
                  })
                : h('div', { style: { flex: 1, fontSize: 12, opacity: 0.6 } }, '…'),
            ),
            h('div', { className: 'rs-row', style: { alignItems: 'flex-start' } },
              h('label', { className: 'rs-label', style: { paddingTop: 8 } }, '备注'),
              h('textarea', {
                className: 'rs-textarea',
                style: { height: 84 },
                value: aForm.comment,
                placeholder: '可为空；支持换行',
                onChange: (e) => setAForm((f) => ({ ...f, comment: e.target.value })),
              }),
            ),
            h('div', { className: 'rs-actions' },
              h('button', { className: 'rs-btn', onClick: () => { if (!assignBusy) setAssignOpen(false); } }, '取消'),
              h('button', { className: 'rs-btn rs-primary', onClick: submitAssign, disabled: assignBusy }, assignBusy ? '提交中…' : '指派'),
            ),
          ),
        ) : null,
        // ── 关闭弹窗（与禅道网页端一致：仅备注）──
        closeOpen && closeForm ? h('div', {
          className: 'rs-overlay',
        },
          h('div', { className: 'rs-card', role: 'dialog', 'aria-modal': true, 'aria-label': '关闭Bug', style: { width: 720, height: 'auto', maxHeight: '80vh', overflowY: 'auto' } },
            h('div', { className: 'rs-title' },
              '关闭 Bug #' + b.id,
              h('button', { className: 'rs-close', onClick: () => { if (!closeBusy) setCloseOpen(false); }, 'aria-label': '关闭' }, '×'),
            ),
            closeErr ? h('div', { className: 'rs-err' }, closeErr) : null,
            h('div', { className: 'rs-row', style: { alignItems: 'flex-start' } },
              h('label', { className: 'rs-label', style: { paddingTop: 8 } }, '备注'),
              h('textarea', {
                className: 'rs-textarea',
                style: { height: 84 },
                value: closeForm.comment,
                placeholder: '可为空；支持换行',
                onChange: (e) => setCloseForm((f) => ({ ...f, comment: e.target.value })),
              }),
            ),
            h('div', { className: 'rs-actions' },
              h('button', { className: 'rs-btn', onClick: () => { if (!closeBusy) setCloseOpen(false); } }, '取消'),
              h('button', { className: 'rs-btn rs-primary', onClick: submitClose, disabled: closeBusy }, closeBusy ? '提交中…' : '关闭'),
            ),
          ),
        ) : null,
        // ── 激活弹窗（与禅道网页端一致：指派给 + 影响版本 + 备注 + 附件）──
        actOpen && actForm ? h('div', {
          className: 'rs-overlay',
        },
          h('div', { className: 'rs-card', role: 'dialog', 'aria-modal': true, 'aria-label': '激活Bug', style: { width: 720, height: 'auto', maxHeight: '80vh', overflowY: 'auto' } },
            h('div', { className: 'rs-title' },
              '激活 Bug #' + b.id,
              h('button', { className: 'rs-close', onClick: () => { if (!actBusy) setActOpen(false); }, 'aria-label': '关闭' }, '×'),
            ),
            actErr ? h('div', { className: 'rs-err' }, actErr) : null,
            actData ? null : h('div', { style: { fontSize: 13, opacity: 0.6, padding: '8px 0' } }, '加载表单数据…'),
            h('div', { className: 'rs-row' },
              h('label', { className: 'rs-label' }, '指派给'),
              actData
                ? h(UserPicker, {
                    users: actData.users,
                    value: actForm.assignedTo,
                    onChange: (v) => setActForm((f) => ({ ...f, assignedTo: v })),
                  })
                : h('div', { style: { flex: 1, fontSize: 12, opacity: 0.6 } }, '…'),
            ),
            h('div', { className: 'rs-row' },
              h('label', { className: 'rs-label' }, h('span', { style: { color: '#e05666' } }, '* '), '影响版本'),
              h('select', {
                className: 'rs-select',
                value: actForm.openedBuild,
                onChange: (e) => setActForm((f) => ({ ...f, openedBuild: e.target.value })),
              }, (actData ? actData.builds : []).map((b2) => h('option', { key: b2.value, value: b2.value }, b2.text))),
            ),
            h('div', { className: 'rs-row', style: { alignItems: 'flex-start' } },
              h('label', { className: 'rs-label', style: { paddingTop: 8 } }, '备注'),
              h('textarea', {
                className: 'rs-textarea',
                style: { height: 84 },
                value: actForm.comment,
                placeholder: '可为空；支持换行',
                onChange: (e) => setActForm((f) => ({ ...f, comment: e.target.value })),
              }),
            ),
            h('div', { className: 'rs-row', style: { alignItems: 'flex-start' } },
              h('label', { className: 'rs-label', style: { alignSelf: 'flex-start', paddingTop: 8 } }, '附件'),
              h(AttachmentPicker, {
                files: actFiles,
                onAdd: addActFiles,
                onRemove: (idx) => setActFiles((l) => l.filter((_, i) => i !== idx)),
              }),
            ),
            h('div', { className: 'rs-actions' },
              h('button', { className: 'rs-btn', onClick: () => { if (!actBusy) setActOpen(false); } }, '取消'),
              h('button', { className: 'rs-btn rs-primary', onClick: submitActivate, disabled: actBusy }, actBusy ? '提交中…' : '激活'),
            ),
          ),
        ) : null,
      );
    }

    /** ----------------------------------------------------------------
     * Settings section (设置 → 研发助手)：YApi / 禅道 两个标签页，
     * configForms 快照 + 失焦自动保存 + 开关即时生效。
     */

    /** Accessible switch control (role="switch"), themed by tokens. */
    function Switch({ checked, onChange, label }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': !!checked,
        'aria-label': label,
        onClick: () => onChange(!checked),
        style: {
          all: 'unset', cursor: 'pointer', position: 'relative', flex: '0 0 36px',
          width: 36, height: 20, borderRadius: 999, boxSizing: 'border-box',
          background: checked
            ? 'var(--dsw-alias-state-business-primary, #3b82f6)'
            : 'var(--dsw-alias-border, rgba(128,128,128,0.45))',
          transition: 'background 0.15s ease',
        },
      }, h('span', {
        'aria-hidden': true,
        style: {
          position: 'absolute', top: 2, left: 2, width: 16, height: 16,
          borderRadius: '50%', background: '#fff',
          boxShadow: '0 1px 2px rgba(0,0,0,0.25)',
          transform: checked ? 'translateX(16px)' : 'translateX(0)',
          transition: 'transform 0.15s ease',
        },
      }));
    }

    /** Credential fields per group, used for the「清空配置」action. */
    const CRED_FIELDS = {
      yapi: ['baseURL', 'email', 'password'],
      zentao: ['baseUrl', 'username', 'password'],
    };

    function SettingsTabs({ ctx, form }) {
      // 订阅设置快照：写入被接受后面板自动重渲染，开关状态才不会弹回。
      const snap = useSyncExternalStore(
        (cb) => form.subscribe(cb),
        () => form.getSnapshot(),
        () => form.getSnapshot(),
      );
      const value = (snap && snap.value) || {};
      const [tab, setTab] = useState('yapi');
      const [status, setStatus] = useState(null);
      const [drafts, setDrafts] = useState({});
      const [confirmClear, setConfirmClear] = useState(null); // 'yapi' | 'zentao' | null
      const statusSeq = useRef(0);

      const showStatus = (ok, msg) => {
        const seq = ++statusSeq.current;
        setStatus({ ok, msg });
        setTimeout(() => { if (statusSeq.current === seq) setStatus(null); }, 8000);
      };

      const save = async (ops) => {
        try {
          const resp = await ctx.remote.settings.mutate(FORM_ID, ops, snap.revision);
          showStatus(!!resp.ok, resp.ok
            ? '已保存。'
            : '保存被拒: ' + ((resp.error && resp.error.message) || JSON.stringify(resp.error)));
          return !!resp.ok;
        } catch (err) {
          showStatus(false, '保存异常: ' + String((err && err.message) || err));
          return false;
        }
      };

      const getIn = (path) => {
        let v = value;
        for (const key of path) v = v == null ? undefined : v[key];
        return v;
      };
      const pathKey = (path) => path.join('.');
      // 输入框为受控组件：草稿跟随用户输入，配置被清空时重置为空。
      const draftOf = (path) => drafts[pathKey(path)] !== undefined ? drafts[pathKey(path)] : String(getIn(path) ?? '');
      const setDraft = (path, v) => setDrafts((d) => ({ ...d, [pathKey(path)]: v }));
      const saveField = (path, v) => save([{ op: 'set', path, value: v }]);

      const clearGroup = async (group) => {
        setConfirmClear(null);
        const ops = CRED_FIELDS[group].map((f) => ({ op: 'unset', path: [group, f] }));
        const ok = await save(ops);
        if (ok) {
          setDrafts((d) => {
            const next = { ...d };
            for (const f of CRED_FIELDS[group]) delete next[group + '.' + f];
            return next;
          });
        }
      };

      const inputStyle = { padding: '5px 9px', borderRadius: 6, border: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.35))', background: 'transparent', color: 'inherit', minWidth: 0, flex: 1, fontSize: 13 };
      const rowStyle = { display: 'flex', gap: 10, alignItems: 'center', maxWidth: 560 };
      const labelStyle = { fontSize: 12, opacity: 0.75, flex: '0 0 96px' };
      const btnStyle = { all: 'unset', cursor: 'pointer', fontSize: 13, padding: '6px 16px', borderRadius: 8, border: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.35))' };

      const fieldRow = (label, path, { type = 'text', placeholder = '', trim = true, spellCheck } = {}) => h('div', { style: rowStyle },
        h('label', { style: labelStyle }, label),
        h('input', {
          type, style: inputStyle, value: draftOf(path),
          placeholder, spellCheck,
          onChange: (e) => setDraft(path, e.target.value),
          onBlur: (e) => {
            const v = trim ? e.target.value.trim() : e.target.value;
            if (v !== String(getIn(path) ?? '')) saveField(path, v);
          },
        }),
      );

      const switchRow = (label, path, text) => h('div', { style: rowStyle },
        h('label', { style: labelStyle }, label),
        h(Switch, {
          checked: getIn(path) !== false,
          onChange: (v) => saveField(path, v),
          label: text,
        }),
        h('span', { style: { fontSize: 13 } }, text),
      );

      const hasAny = (group) => CRED_FIELDS[group].some((f) => getIn([group, f]));
      const clearBtn = (group) => h('div', { style: { display: 'flex', justifyContent: 'flex-start' } },
        h('button', {
          type: 'button',
          onClick: () => setConfirmClear(group),
          disabled: !hasAny(group),
          title: group === 'yapi'
            ? '清空 YApi 地址、登录邮箱和密码'
            : '清空禅道地址、用户名和密码',
          style: { all: 'unset', cursor: hasAny(group) ? 'pointer' : 'default', fontSize: 12, color: '#e05666', opacity: hasAny(group) ? 0.9 : 0.4 },
        }, '清空配置'),
      );

      const TABS = [
        { id: 'yapi', label: 'YApi 服务' },
        { id: 'zentao', label: '禅道' },
      ];

      return h('div', { style: { position: 'relative', padding: '4px 2px', maxWidth: 640, height: '100%', overflowY: 'auto', boxSizing: 'border-box' } },
        h('h2', { style: { fontSize: 16, fontWeight: 600, margin: '0 0 4px' } }, '研发助手'),
        // ── 标签行 ──
        h('div', {
          role: 'tablist',
          style: { display: 'flex', gap: 4, margin: '8px 0 14px', borderBottom: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.25))' },
        },
          TABS.map((t2) => h('button', {
            key: t2.id,
            type: 'button',
            role: 'tab',
            'aria-selected': tab === t2.id,
            onClick: () => setTab(t2.id),
            style: {
              all: 'unset', cursor: 'pointer', fontSize: 13, padding: '6px 14px',
              marginBottom: -1, borderRadius: '6px 6px 0 0', whiteSpace: 'nowrap',
              fontWeight: tab === t2.id ? 600 : 400,
              color: tab === t2.id ? 'var(--dsw-alias-state-business-primary, #3b82f6)' : 'inherit',
              opacity: tab === t2.id ? 1 : 0.6,
              borderBottom: tab === t2.id
                ? '2px solid var(--dsw-alias-state-business-primary, #3b82f6)'
                : '2px solid transparent',
            },
          }, t2.label)),
        ),
        // ── YApi 服务 标签页 ──
        tab === 'yapi' ? h('div', { role: 'tabpanel' },
          h('div', { style: { fontSize: 12, opacity: 0.65, marginBottom: 14 } },
            '配置 YApi 内网地址和账号。凭据保存在本机配置文件中（明文），仅用于本机向 YApi 登录并代理接口查询。'),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
            fieldRow('YApi 地址', ['yapi', 'baseURL'], { placeholder: 'http://yapi.example.com:8002', spellCheck: false }),
            fieldRow('登录邮箱', ['yapi', 'email'], { type: 'email', placeholder: 'name@example.com', spellCheck: false }),
            fieldRow('登录密码', ['yapi', 'password'], { type: 'password', placeholder: '输入后点击其他位置保存', trim: false }),
            clearBtn('yapi'),
            switchRow('左侧边栏', ['yapi', 'showLeftSidebar'], '在左侧边栏展示 YApi 入口'),
            switchRow('右侧边栏', ['yapi', 'showRightSidebar'], '在右侧边栏展示 YApi 入口'),
          ),
        ) : h('div', { role: 'tabpanel' },
          // ── 禅道 标签页 ──
          h('div', { style: { fontSize: 12, opacity: 0.65, marginBottom: 14 } },
            '配置禅道内网地址和账号。凭据保存在本机配置文件中（明文），仅用于本机向禅道发起查询。'),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
            fieldRow('禅道地址', ['zentao', 'baseUrl'], { placeholder: 'http://zentao.example.com/zentao', spellCheck: false }),
            fieldRow('用户名', ['zentao', 'username'], {}),
            fieldRow('密码', ['zentao', 'password'], { type: 'password', placeholder: '输入后点击其他位置保存', trim: false }),
            clearBtn('zentao'),
            switchRow('左侧边栏', ['zentao', 'showLeftSidebar'], '在左侧边栏展示禅道入口'),
            switchRow('右侧边栏', ['zentao', 'showRightSidebar'], '在右侧边栏展示禅道入口'),
          ),
        ),
        h('div', { style: { fontSize: 12, opacity: 0.55, marginTop: 10, height: 16 } },
          status ? (status.ok ? status.msg : h('span', { style: { color: '#e05666' } }, status.msg)) : '修改后自动保存；开关即时生效。'),
        // ── 清空配置确认浮层 ──
        confirmClear ? h('div', {
          onClick: (e) => { if (e.target === e.currentTarget) setConfirmClear(null); },
          style: { position: 'absolute', inset: 0, zIndex: 20, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
        },
          h('div', {
            role: 'dialog', 'aria-modal': true, 'aria-label': '清空配置',
            style: {
              background: 'var(--dsw-alias-button-elevated-fill, #2b2b30)', color: 'inherit',
              borderRadius: 10, padding: '18px 20px', maxWidth: 380, width: '86%',
              border: '1px solid var(--dsw-alias-border, rgba(128,128,128,0.3))',
              boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
            },
          },
            h('div', { style: { fontSize: 14, fontWeight: 600, marginBottom: 8 } }, '清空配置'),
            h('div', { style: { fontSize: 13, lineHeight: 1.6, marginBottom: 16, opacity: 0.85 } },
              confirmClear === 'yapi'
                ? '将清空 YApi 地址、登录邮箱、登录密码，并退出当前 YApi 登录；清空后 YApi 面板需重新配置才能使用。确定要清空吗？'
                : '将清空禅道地址、用户名和密码，禅道面板将无法查询数据；重新填写后才能恢复使用。确定要清空吗？'),
            h('div', { style: { display: 'flex', gap: 10, justifyContent: 'flex-end' } },
              h('button', { type: 'button', style: btnStyle, onClick: () => setConfirmClear(null) }, '取消'),
              h('button', {
                type: 'button', onClick: () => clearGroup(confirmClear),
                style: { ...btnStyle, background: '#dc2626', borderColor: '#dc2626', color: '#fff' },
              }, '确认清空'),
            ),
          ),
        ) : null,
      );
    }

    /** ----------------------------------------------------------------
     * Registration.
     */
    const YAPI_KIND = 'yapi';
    const ZENTAO_KIND = 'zentao-bugs';

    /** Entry visibility per group from the accepted settings snapshot (default: both on). */
    function entryFlags(form) {
      const snap = form.getSnapshot();
      const v = (snap && snap.value) || {};
      const g = (name) => (v && typeof v === 'object' && v[name]) || {};
      return {
        yapi: { left: g('yapi').showLeftSidebar !== false, right: g('yapi').showRightSidebar !== false },
        zentao: { left: g('zentao').showLeftSidebar !== false, right: g('zentao').showRightSidebar !== false },
      };
    }

    /** (Re)register the entries that are currently enabled; returns a disposer. */
    function registerEntries(ctx, form, flags, t) {
      const disposers = [];
      // ---- YApi ----
      if (flags.yapi.left) {
        // 左侧边栏"开始面板"的 YApi 图标 + 点击后在主窗口打开的页面。
        disposers.push(ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'yapi-sidebar',
          order: 60,
          label: 'YApi',
        }, YapiEntryIcon)), 'dev-hub: yapi panellist entry'));
        disposers.push(ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          id: 'yapi-sidebar-main',
          key: 'yapi-sidebar',
        }, YapiBody)), 'dev-hub: yapi main page'));
      }
      if (flags.yapi.right) {
        // 右侧栏：页类型 + "开始"页胶囊入口 + 页面正文。
        disposers.push(ctx.effect(() => ctx.sidebarRightTabs.register({
          id: 'dsh-dev-hub:yapi',
          kind: YAPI_KIND,
          title: () => t('type.label'),
          keepMounted: true,
          guide: [{
            id: 'yapi',
            kind: YAPI_KIND,
            title: () => t('type.label'),
            description: () => '内网 YApi 接口浏览',
            order: 60,
            icon: YapiGlyph,
          }],
        }), 'dev-hub: yapi right sidebar tab type'));
        disposers.push(ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: 'dsh-dev-hub:yapi',
          locale: NS,
        }, YapiBody)), 'dev-hub: yapi right sidebar pane'));
      }
      // ---- ZenTao ----
      if (flags.zentao.left) {
        // 开始界面（面板列表）中的"禅道"入口 + 主面板页面（列表 + 详情）。
        disposers.push(ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'zentao-bugs',
          order: 40,
          label: '禅道',
        }, ZenTaoIcon)), 'dev-hub: zentao panellist entry'));
        disposers.push(ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          id: 'zentao-bugs-main',
          key: 'zentao-bugs',
        }, ZenTaoPanel)), 'dev-hub: zentao main page'));
      }
      if (flags.zentao.right) {
        // 右侧栏：注册页类型；带 guide 入口即出现在右侧栏"开始"页，
        // 点击胶囊在该格打开（默认自动替换引导页）。
        disposers.push(ctx.effect(() => ctx.sidebarRightTabs.register({
          id: 'dsh-dev-hub:zentao',
          kind: ZENTAO_KIND,
          title: () => '禅道',
          keepMounted: true,
          guide: [{
            id: 'zentao-bugs',
            kind: ZENTAO_KIND,
            title: () => '禅道',
            description: () => '指派给我的禅道 Bug',
            order: 50,
            icon: ZenTaoGlyph,
          }],
        }), 'dev-hub: zentao right sidebar tab type'));
        // 右侧栏页面正文：与主面板同一套列表/详情组件。
        disposers.push(ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: 'dsh-dev-hub:zentao',
        }, ZenTaoPanel)), 'dev-hub: zentao right sidebar pane'));
      }
      return () => disposers.forEach((d) => { try { d(); } catch { /* already gone */ } });
    }

    return {
      inject: ['slots', 'locale', 'configForms', 'sidebarRightTabs', 'remote', 'remote.settings'],
      apply(ctx) {
        const form = ctx.configForms.get(FORM_ID);
        settingsForm = form;
        const t = ctx.locale.bind(NS);

        ctx.effect(() => ctx.locale.register(NS, { zh: zhDict, en: enDict }), 'dev-hub: yapi dictionaries');
        ctx.effect(() => {
          styleEl = document.createElement('style');
          styleEl.textContent = css;
          document.head.appendChild(styleEl);
          return () => { styleEl.remove(); styleEl = null; };
        }, 'dev-hub: styles');

        // 四个入口开关跟随设置：变化时先注销再按需重注册。
        ctx.effect(() => {
          let last = null;
          let cleanup = null;
          const sync = () => {
            const flags = entryFlags(form);
            const key = [
              flags.yapi.left ? 'L' : '-', flags.yapi.right ? 'R' : '-',
              flags.zentao.left ? 'L' : '-', flags.zentao.right ? 'R' : '-',
            ].join('');
            if (key === last) return;
            last = key;
            if (cleanup) cleanup();
            cleanup = registerEntries(ctx, form, flags, t);
          };
          sync();
          const unsub = form.subscribe(sync);
          return () => { unsub(); if (cleanup) cleanup(); cleanup = null; };
        }, 'dev-hub: entry toggles');

        // 设置界面中的「研发助手」分区（YApi 服务 / 禅道 两个标签页）。
        function SettingsSectionBound() {
          return h(SettingsTabs, { ctx, form });
        }
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: FORM_ID,
          order: 900,
          label: '研发助手',
        }, SettingsSectionBound));
      },
    };
  },
});
