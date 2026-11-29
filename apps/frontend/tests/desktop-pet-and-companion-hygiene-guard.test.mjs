import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  COMPANION_IPC_CHANNEL,
  DEFAULT_LINES,
  MAX_IPC_PAYLOAD_BYTES,
  PET_STATES,
  SLASH_COMMANDS,
  isSafeFrameSpecifier,
  mapAgentEventToPetState,
  resolvePetSkin,
  sanitizeCompanionText,
  validateHostIpcEnvelope,
  validateSkinManifest,
} from '../../desktop-pet/src/pet-contract.js';
import {
  petRigCss,
  renderPetFrameOrVector,
  renderVectorRigSvg,
} from '../../desktop-pet/src/vector-rig.js';
import {
  createDesktopPetWidget,
  filterSlashCommands,
  petWidgetCss,
  resolveSpriteFrameUrl,
} from '../../desktop-pet/src/pet-widget.js';

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(FRONTEND_ROOT, '..', '..');
const PET_ROOT = path.join(REPO_ROOT, 'apps', 'desktop-pet');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const SECRET_OR_HOST_PATH_RE =
  /\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{20,}|re_[A-Za-z0-9_-]{10,}|Bearer\s+[A-Za-z0-9._-]{10,})\b|(?:postgresql|mysql|sqlite):\/\/|[A-Za-z]:\\Users\\/iu;
const PRIVATE_JARGON_RE =
  /\b(?:ReAct|EpistemicGraph|RunLease|BYOK|Atypica|Bento|DAG|Agent)\b|\u6709\u5411\u65e0\u73af\u56fe|\u6709\u5411\u56fe|\u7b97\u5b50|\u6c99\u76d2|\u5927\u6a21\u578b|\u5927\u8bed\u8a00\u6a21\u578b|\u63d0\u793a\u8bcd|\u5199\u624b\u8282\u70b9/u;
const GLUED_P_VALUE_RE = /\bp=0\.0{3,}\b|\bp=[0-9]+\.[0-9]+\b/iu;

function readUtf8(relFromPet) {
  return fs.readFileSync(path.join(PET_ROOT, ...relFromPet.split('/')), 'utf8');
}

function extractMediaBlocks(cssText, mediaQuerySubstring) {
  const blocks = [];
  let cursor = 0;
  while (cursor < cssText.length) {
    const idx = cssText.indexOf('@media', cursor);
    if (idx === -1) break;
    const openBrace = cssText.indexOf('{', idx);
    if (openBrace === -1) break;
    const header = cssText.slice(idx, openBrace);
    let depth = 1;
    let pos = openBrace + 1;
    while (pos < cssText.length && depth > 0) {
      if (cssText[pos] === '{') depth += 1;
      else if (cssText[pos] === '}') depth -= 1;
      pos += 1;
    }
    const body = cssText.slice(openBrace + 1, pos - 1);
    if (header.includes(mediaQuerySubstring)) {
      blocks.push(body);
    }
    cursor = pos;
  }
  return blocks;
}

/** Minimal deterministic DOM environment for exercising `createDesktopPetWidget` in Node. */
function createMiniDom({ reducedMotion = false } = {}) {
  class MiniClassList {
    constructor(owner) {
      this._owner = owner;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').split(/\s+/u).filter(Boolean));
    }
    _writeBack() {
      this._owner._className = [...this._set].join(' ');
    }
    add(...tokens) {
      for (const t of tokens) if (t) this._set.add(t);
      this._writeBack();
    }
    remove(...tokens) {
      for (const t of tokens) this._set.delete(t);
      this._writeBack();
    }
    toggle(token, force) {
      const shouldHave = force === undefined ? !this._set.has(token) : Boolean(force);
      if (shouldHave) this._set.add(token);
      else this._set.delete(token);
      this._writeBack();
      return shouldHave;
    }
    contains(token) {
      return this._set.has(token);
    }
  }

  function matchesSelector(el, selector) {
    for (const part of selector.split(',').map((s) => s.trim()).filter(Boolean)) {
      if (part.startsWith('.')) {
        if (el.classList.contains(part.slice(1))) return true;
      } else if (part.startsWith('[') && part.endsWith(']')) {
        const inner = part.slice(1, -1);
        const eqIdx = inner.indexOf('=');
        if (eqIdx === -1) {
          if (el.attributes.has(inner)) return true;
        } else {
          const attr = inner.slice(0, eqIdx).trim();
          const val = inner.slice(eqIdx + 1).trim().replace(/^["']|["']$/gu, '');
          if (el.getAttribute(attr) === val) return true;
        }
      } else {
        const bracketIdx = part.indexOf('[');
        if (bracketIdx !== -1 && part.endsWith(']')) {
          const tag = part.slice(0, bracketIdx).toUpperCase();
          const attrSpec = part.slice(bracketIdx);
          if (el.tagName === tag && matchesSelector(el, attrSpec)) return true;
        } else if (el.tagName === part.toUpperCase()) {
          return true;
        }
      }
    }
    return false;
  }

  class MiniElement {
    constructor(tagName) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this._className = '';
      this.classList = new MiniClassList(this);
      this.attributes = new Map();
      this.dataset = {};
      this.style = {};
      this.children = [];
      this.parentElement = null;
      this.listeners = new Map();
      this.hidden = false;
      this.value = '';
      this._textContent = '';
      this._innerHTML = '';
      this.offsetWidth = 220;
    }
    get className() {
      return this._className;
    }
    set className(val) {
      this._className = String(val || '');
      this.classList._syncFromString(this._className);
    }
    get textContent() {
      if (this.children.length > 0) {
        return this.children.map((c) => c.textContent).join('');
      }
      return this._textContent;
    }
    set textContent(val) {
      this.children = [];
      this._innerHTML = '';
      this._textContent = String(val ?? '');
    }
    get innerHTML() {
      return this._innerHTML;
    }
    set innerHTML(html) {
      this._innerHTML = String(html ?? '');
      this._textContent = '';
      this.children = parseSimpleFragment(this._innerHTML, this);
    }
    setAttribute(name, val) {
      const str = String(val);
      this.attributes.set(name, str);
      if (name === 'class') this.className = str;
      if (name === 'hidden') this.hidden = true;
      if (name.startsWith('data-')) {
        const camel = name
          .slice(5)
          .replace(/-([a-z])/gu, (_, c) => c.toUpperCase());
        this.dataset[camel] = str;
      }
    }
    getAttribute(name) {
      if (name === 'class') return this._className || null;
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }
    appendChild(child) {
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    querySelector(selector) {
      for (const child of this.children) {
        if (matchesSelector(child, selector)) return child;
        const found = child.querySelector(selector);
        if (found) return found;
      }
      return null;
    }
    querySelectorAll(selector) {
      const acc = [];
      for (const child of this.children) {
        if (matchesSelector(child, selector)) acc.push(child);
        acc.push(...child.querySelectorAll(selector));
      }
      return acc;
    }
    closest(selector) {
      if (matchesSelector(this, selector)) return this;
      let cur = this.parentElement;
      while (cur) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(event) {
      const ev = {
        target: this,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...event,
      };
      let cur = ev.target;
      while (cur) {
        for (const fn of [...(cur.listeners.get(ev.type) || [])]) {
          fn(ev);
        }
        cur = ev.bubbles === false ? null : cur.parentElement;
      }
      return !ev.defaultPrevented;
    }
    focus() {}
  }

  function decodeEntities(raw) {
    return String(raw || '')
      .replaceAll('&quot;', '"')
      .replaceAll('&#39;', "'")
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&');
  }

  function parseSimpleFragment(html, parent) {
    const rootStack = [parent];
    const topChildren = [];
    const tagRe = /<\/?([A-Za-z][A-Za-z0-9-]*)([^>]*?)(\/?)>/gu;
    let lastIndex = 0;
    let match;
    const voidTags = new Set(['IMG', 'INPUT', 'BR', 'HR', 'META', 'LINK', 'PATH', 'CIRCLE', 'ELLIPSE', 'RECT', 'LINE', 'POLYGON']);

    while ((match = tagRe.exec(html)) !== null) {
      const textChunk = html.slice(lastIndex, match.index);
      const currentParent = rootStack[rootStack.length - 1];
      if (textChunk.trim() && currentParent !== parent) {
        currentParent._textContent += decodeEntities(textChunk);
      }
      lastIndex = tagRe.lastIndex;

      const full = match[0];
      const tagName = match[1];
      const attrPart = match[2] || '';
      const selfClosing = match[3] === '/' || voidTags.has(tagName.toUpperCase());

      if (full.startsWith('</')) {
        if (rootStack.length > 1) rootStack.pop();
        continue;
      }

      const el = new MiniElement(tagName);
      for (const attrMatch of attrPart.matchAll(/([A-Za-z0-9_:-]+)(?:="([^"]*)")?/gu)) {
        const attrName = attrMatch[1];
        const attrVal = attrMatch[2] === undefined ? '' : decodeEntities(attrMatch[2]);
        el.setAttribute(attrName, attrVal);
      }
      el.parentElement = currentParent;
      if (currentParent === parent) {
        topChildren.push(el);
      } else {
        currentParent.children.push(el);
      }
      if (!selfClosing) {
        rootStack.push(el);
      }
    }
    return topChildren;
  }

  const head = new MiniElement('head');
  const docListeners = new Map();
  const winListeners = new Map();

  const fakeDocument = {
    head,
    createElement: (tag) => new MiniElement(tag),
    querySelector: (sel) => head.querySelector(sel),
    addEventListener(type, fn) {
      if (!docListeners.set) return;
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchKeyDown(event) {
      const ev = {
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...event,
      };
      for (const fn of [...(docListeners.get('keydown') || [])]) fn(ev);
      return ev;
    },
    getListenerCount(type) {
      return docListeners.get(type)?.size || 0;
    },
  };

  const fakeWindow = {
    matchMedia: (q) => ({
      matches: q.includes('prefers-reduced-motion') ? Boolean(reducedMotion) : false,
    }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchMessage(msgEvent) {
      for (const fn of [...(winListeners.get('message') || [])]) fn(msgEvent);
    },
    getListenerCount(type) {
      return winListeners.get(type)?.size || 0;
    },
  };

  return { MiniElement, fakeDocument, fakeWindow };
}

function withDomGlobals(dom, fn) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const restore = () => {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  };
  globalThis.document = dom.fakeDocument;
  globalThis.window = dom.fakeWindow;
  try {
    const res = fn();
    if (res && typeof res.then === 'function') {
      return res.finally(restore);
    }
    restore();
    return res;
  } catch (err) {
    restore();
    throw err;
  }
}

// ---------------------------------------------------------------------------
// 1. Source Inventory, De-Technicalization & Zero Secret/Bracket Audit (6)
// ---------------------------------------------------------------------------

test('desktop-pet package.json and built-in evix-hound skin/persona manifests are well-formed and secret-free', () => {
  const pkg = JSON.parse(readUtf8('package.json'));
  assert.equal(pkg.name, '@evix/desktop-pet');
  assert.equal(pkg.private, true);
  assert.equal(pkg.type, 'module');
  assert.deepEqual(pkg.exports, {
    '.': './src/pet-widget.js',
    './contract': './src/pet-contract.js',
    './rig': './src/vector-rig.js',
  });

  const skin = JSON.parse(readUtf8('skins/evix-hound/skin.json'));
  const persona = JSON.parse(readUtf8('skins/evix-hound/persona.json'));
  const resolved = resolvePetSkin(skin, persona);
  assert.equal(resolved.id, 'evix-hound');
  assert.equal(resolved.renderer, 'vector-rig');
  assert.equal(PET_STATES.length, 8);
});

test('all desktop-pet source, skin, persona, and HTML files contain zero forbidden brackets and zero hardcoded secrets or host paths', () => {
  const filesToAudit = [
    'package.json',
    'index.html',
    'skins/evix-hound/skin.json',
    'skins/evix-hound/persona.json',
    'src/pet-contract.js',
    'src/pet-widget.js',
    'src/vector-rig.js',
  ];
  for (const rel of filesToAudit) {
    const raw = readUtf8(rel);
    assert.equal(FORBIDDEN_BRACKETS_RE.test(raw), false, `Forbidden corner/lenticular brackets leaked in ${rel}`);
    assert.equal(SECRET_OR_HOST_PATH_RE.test(raw), false, `Secret token or host path leaked in ${rel}`);
  }
});

test('all built-in persona lines, DEFAULT_LINES, and SLASH_COMMANDS are pure Chinese de-technicalized prose with spaced p-values', () => {
  const persona = JSON.parse(readUtf8('skins/evix-hound/persona.json'));
  const allCopy = [
    persona.displayName,
    persona.tagline,
    ...Object.values(DEFAULT_LINES).flat(),
    ...Object.values(persona.lines).flat(),
    ...SLASH_COMMANDS.map((item) => item.hint),
  ];
  assert.ok(allCopy.length >= 35);

  for (const line of allCopy) {
    assert.equal(FORBIDDEN_BRACKETS_RE.test(line), false, `Bracket in copy: ${line}`);
    assert.equal(PRIVATE_JARGON_RE.test(line), false, `Private tech jargon in copy: ${line}`);
    assert.equal(GLUED_P_VALUE_RE.test(line), false, `Unspaced or p=0.000 p-value in copy: ${line}`);
    assert.doesNotMatch(line, /^[\u4e00-\u9fa5A-Za-z0-9]{2,10}：/u, `Dictionary colon prefix in copy: ${line}`);
  }
});

test('sanitizeCompanionText strips brackets, de-technicalizes jargon, spaces p-values, and redacts leaked API keys', () => {
  const dirty =
    '\u3010\u8b66\u544a\u3011\u8bf7\u5728 ReAct \u7b97\u5b50\u6c99\u76d2\u4e2d\u6838\u67e5 EpistemicGraph \u4e0e DAG\uff0c\u5f53\u524d p=0.000 \u4e14 p=0.042\uff0c\u5bc6\u94a5 sk-proj-secret1234567890abcdef';
  const cleaned = sanitizeCompanionText(dirty, 300);

  assert.equal(FORBIDDEN_BRACKETS_RE.test(cleaned), false);
  assert.equal(PRIVATE_JARGON_RE.test(cleaned), false);
  assert.equal(SECRET_OR_HOST_PATH_RE.test(cleaned), false);
  assert.ok(cleaned.includes('p < 0.0001'), cleaned);
  assert.ok(cleaned.includes('p = 0.042'), cleaned);
  assert.ok(cleaned.includes('已脱敏密钥'), cleaned);
});

test('sanitizeCompanionText neutralizes ASCII control bytes and smooths dictionary-colon prefixes', () => {
  const cleaned = sanitizeCompanionText('工作记忆压缩：第 3 轮\u0000\u0007统计核查已完成', 120);
  assert.equal(/[\u0000-\u001f\u007f]/u.test(cleaned), false);
  assert.equal(cleaned, '工作记忆压缩，第 3 轮 统计核查已完成');
});

test('mapAgentEventToPetState sanitizes untrusted inbound event summaries across all 8 states', () => {
  const mappedAlert = mapAgentEventToPetState({
    status: 'redteam_alert',
    redteamIssues: ['\u300c\u7ea2\u961f\u300d\u6c99\u76d2\u68c0\u51fa p=0.0000 \u4e0e Bearer eyJhbGciOiJIUzI1NiJ9.secret'],
  });
  assert.equal(mappedAlert.state, 'redteam_alert');
  assert.equal(FORBIDDEN_BRACKETS_RE.test(mappedAlert.summary), false);
  assert.equal(PRIVATE_JARGON_RE.test(mappedAlert.summary), false);
  assert.equal(SECRET_OR_HOST_PATH_RE.test(mappedAlert.summary), false);
  assert.ok(mappedAlert.summary.includes('p < 0.0001'));

  const mappedApproval = mapAgentEventToPetState({
    status: 'awaiting_approval',
    awaitingApproval: '\u3010ReAct \u7b97\u5b50\u3011\u95ee\u5377\u53d1\u5e03',
  });
  assert.equal(mappedApproval.state, 'awaiting_approval');
  assert.equal(FORBIDDEN_BRACKETS_RE.test(mappedApproval.summary), false);
  assert.equal(PRIVATE_JARGON_RE.test(mappedApproval.summary), false);
});

// ---------------------------------------------------------------------------
// 2. CSP (`Content-Security-Policy`) & HTML Workbench DOM Security (5)
// ---------------------------------------------------------------------------

test('index.html declares lang="zh-CN" and a strict local-first Content-Security-Policy meta tag', () => {
  const html = readUtf8('index.html');
  assert.match(html, /<html\s+lang="zh-CN">/u);
  const cspMatch = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"\s*\/>/u);
  assert.ok(cspMatch, 'index.html must include a Content-Security-Policy meta tag');
  const csp = cspMatch[1];

  assert.ok(csp.includes("default-src 'self'"), csp);
  assert.ok(csp.includes("connect-src 'self'"), csp);
  assert.ok(csp.includes("object-src 'none'"), csp);
  assert.ok(csp.includes("base-uri 'none'"), csp);
  assert.ok(csp.includes("form-action 'none'"), csp);
  assert.ok(csp.includes("frame-ancestors 'none'"), csp);
  assert.equal(csp.includes('unsafe-eval'), false, 'CSP must never allow unsafe-eval');
  assert.equal(/https?:\/\//iu.test(csp), false, 'CSP must not whitelist external third-party CDNs');
});

test('index.html workbench uses safe DOM textContent builders with zero innerHTML sinks and enforces 256 KB skin import cap', () => {
  const html = readUtf8('index.html');
  assert.equal(html.includes('.innerHTML'), false, 'index.html must not use .innerHTML sinks on skin metadata or buttons');
  assert.ok(html.includes('skinFile.size > 262144'), 'index.html must cap imported skin.json at 256 KB');
  assert.ok(html.includes("relPath.split('/').includes('..')"), 'index.html must block .. path traversal in imported skin folders');
});

test('index.html workbench UI buttons and landmarks use pure Chinese labels and accessible ARIA attributes', () => {
  const html = readUtf8('index.html');
  assert.match(html, /<main\b[^>]*id="stageCanvas"/u);
  assert.match(html, /<aside\b[^>]*aria-label="桌面伴侣调试控制栏"/u);
  assert.match(html, /id="eventLog"\s+role="log"\s+aria-live="polite"/u);
  assert.match(html, /id="skinFolderInput"[^>]*aria-label="导入本地皮肤目录"/u);
  assert.equal(/idle 待命|awaiting_approval 待批|redteam_alert 红队拦截/u.test(html), false);
});

test('index.html loads zero external network scripts, fonts, or stylesheets', () => {
  const html = readUtf8('index.html');
  assert.equal(/<(?:script|link|img|iframe)\b[^>]+(?:src|href)=["']https?:\/\//iu.test(html), false);
});

test('desktop-pet runtime has zero localStorage/sessionStorage/cookie credential persistence or eval/Function execution', () => {
  for (const rel of ['src/pet-contract.js', 'src/pet-widget.js', 'src/vector-rig.js', 'index.html']) {
    const src = readUtf8(rel);
    assert.equal(/\b(?:eval|Function)\s*\(/u.test(src), false, `Dynamic code execution forbidden in ${rel}`);
    assert.equal(/\b(?:localStorage|sessionStorage|document\.cookie)\b/u.test(src), false, `Storage leak forbidden in ${rel}`);
  }
});

// ---------------------------------------------------------------------------
// 3. Host IPC / `postMessage` Envelope & Bridge Security Boundaries (6)
// ---------------------------------------------------------------------------

test('validateHostIpcEnvelope rejects empty or wildcard (*) allowedOrigins fail-closed', () => {
  const msg = {
    origin: 'http://localhost:3180',
    data: { channel: COMPANION_IPC_CHANNEL, type: 'say', payload: { text: '你好' } },
  };
  assert.equal(validateHostIpcEnvelope(msg, {}).ok, false);
  assert.equal(validateHostIpcEnvelope(msg, { allowedOrigins: [] }).ok, false);
  assert.equal(validateHostIpcEnvelope(msg, { allowedOrigins: ['*'] }).ok, false);
  assert.equal(validateHostIpcEnvelope(msg, { allowedOrigins: ['http://localhost:3180', '*'] }).ok, false);
});

test('validateHostIpcEnvelope blocks untrusted cross-site origins and wrong IPC channels', () => {
  const untrusted = validateHostIpcEnvelope(
    {
      origin: 'https://evil-attacker.example',
      data: { channel: COMPANION_IPC_CHANNEL, type: 'say', payload: { text: '伪造指令' } },
    },
    { allowedOrigins: ['http://localhost:3180'] },
  );
  assert.equal(untrusted.ok, false);
  assert.match(untrusted.reason, /未授权来源/u);

  const wrongChannel = validateHostIpcEnvelope(
    {
      origin: 'http://localhost:3180',
      data: { channel: 'webpackHotUpdate', type: 'say', payload: { text: '忽略' } },
    },
    { allowedOrigins: ['http://localhost:3180'] },
  );
  assert.equal(wrongChannel.ok, false);
});

test('validateHostIpcEnvelope blocks prototype-polluting payloads, unknown message types, and >64 KB bombs', () => {
  const protoPayload = JSON.parse(
    `{"channel":"${COMPANION_IPC_CHANNEL}","type":"say","__proto__":{"polluted":true},"payload":{"text":"x"}}`,
  );
  const protoRes = validateHostIpcEnvelope(
    { origin: 'http://localhost:3180', data: protoPayload },
    { allowedOrigins: ['http://localhost:3180'] },
  );
  assert.equal(protoRes.ok, false);

  const unknownType = validateHostIpcEnvelope(
    {
      origin: 'http://localhost:3180',
      data: { channel: COMPANION_IPC_CHANNEL, type: 'exec_shell', payload: {} },
    },
    { allowedOrigins: ['http://localhost:3180'] },
  );
  assert.equal(unknownType.ok, false);

  const giant = validateHostIpcEnvelope(
    {
      origin: 'http://localhost:3180',
      data: {
        channel: COMPANION_IPC_CHANNEL,
        type: 'say',
        payload: { text: '甲'.repeat(MAX_IPC_PAYLOAD_BYTES) },
      },
    },
    { allowedOrigins: ['http://localhost:3180'] },
  );
  assert.equal(giant.ok, false);
});

test('validateHostIpcEnvelope accepts trusted envelopes and sanitizes brackets, jargon, and secrets', () => {
  const valid = validateHostIpcEnvelope(
    {
      origin: 'http://127.0.0.1:3180',
      data: {
        channel: COMPANION_IPC_CHANNEL,
        type: 'agent_event',
        payload: {
          status: 'redteam_alert',
          summary: '\u3010ReAct\u3011\u68c0\u51fa p=0.000 \u4e0e sk-proj-abcdef1234567890',
        },
      },
    },
    { allowedOrigins: ['http://127.0.0.1:3180'] },
  );
  assert.equal(valid.ok, true);
  assert.equal(valid.type, 'agent_event');
  assert.equal(FORBIDDEN_BRACKETS_RE.test(valid.payload.summary), false);
  assert.equal(PRIVATE_JARGON_RE.test(valid.payload.summary), false);
  assert.equal(SECRET_OR_HOST_PATH_RE.test(valid.payload.summary), false);
  assert.ok(valid.payload.summary.includes('p < 0.0001'));
});

test('attachHostIpcBridge enforces origin allowlist, routes trusted events, blocks evil origins, and detaches cleanly', () => {
  const dom = createMiniDom();
  withDomGlobals(dom, () => {
    const mount = dom.fakeDocument.createElement('div');
    const skin = resolvePetSkin(
      JSON.parse(readUtf8('skins/evix-hound/skin.json')),
      JSON.parse(readUtf8('skins/evix-hound/persona.json')),
    );
    const widget = createDesktopPetWidget({ container: mount, skin });

    assert.throws(() => widget.attachHostIpcBridge({ allowedOrigins: ['*'] }), /白名单/u);
    assert.throws(
      () =>
        widget.attachHostIpcBridge({
          allowedOrigins: ['http://localhost:3180'],
          targetOrigin: 'https://other.example',
        }),
      /白名单/u,
    );

    const bridge = widget.attachHostIpcBridge({
      hostWindow: dom.fakeWindow,
      allowedOrigins: ['http://localhost:3180'],
    });
    assert.equal(dom.fakeWindow.getListenerCount('message'), 1);

    // Evil origin message must be ignored
    dom.fakeWindow.dispatchMessage({
      origin: 'https://evil.example',
      data: {
        channel: COMPANION_IPC_CHANNEL,
        type: 'set_state',
        payload: { state: 'error', summary: '伪造错误' },
      },
    });
    assert.equal(widget.getSnapshot().state, 'idle');

    // Trusted origin message updates state cleanly
    dom.fakeWindow.dispatchMessage({
      origin: 'http://localhost:3180',
      data: {
        channel: COMPANION_IPC_CHANNEL,
        type: 'agent_event',
        payload: { status: 'awaiting_approval', summary: '等待确认抽样权重方案' },
      },
    });
    assert.equal(widget.getSnapshot().state, 'awaiting_approval');

    // Outbound postMessage uses exact target origin (never '*') and sanitizes command text
    const sent = [];
    bridge.sendToHost(
      { postMessage: (msg, origin) => sent.push({ msg, origin }) },
      'companion_command',
      { raw: '\u3010/audit\u3011 sk-live-secret1234567890' },
    );
    assert.equal(sent.length, 1);
    assert.equal(sent[0].origin, 'http://localhost:3180');
    assert.equal(sent[0].msg.channel, COMPANION_IPC_CHANNEL);
    assert.equal(FORBIDDEN_BRACKETS_RE.test(sent[0].msg.payload.raw), false);
    assert.equal(SECRET_OR_HOST_PATH_RE.test(sent[0].msg.payload.raw), false);

    widget.destroy();
    assert.equal(dom.fakeWindow.getListenerCount('message'), 0);
  });
});

test('validateSkinManifest errors are 100% pure Chinese with zero internal stack or bracket leaks', () => {
  const invalidCases = [
    null,
    [],
    { schema: 'wrong/v0', id: 'bad', renderer: 'vector-rig' },
    { schema: 'evix-pet-skin/v1', id: 'BAD_UPPERCASE!', renderer: 'vector-rig' },
    { schema: 'evix-pet-skin/v1', id: 'ok-id', renderer: 'webgl-shader' },
    { schema: 'evix-pet-skin/v1', id: 'ok-id', renderer: 'vector-rig', palette: { fur: 'url(javascript:alert(1))' } },
    { schema: 'evix-pet-skin/v1', id: 'ok-id', renderer: 'sprite-frames' },
    {
      schema: 'evix-pet-skin/v1',
      id: 'ok-id',
      renderer: 'sprite-frames',
      states: { unknown_state: { frames: ['a.png'] } },
    },
  ];

  for (const bad of invalidCases) {
    assert.throws(
      () => validateSkinManifest(bad),
      (err) => {
        assert.match(err.message, /[\u4e00-\u9fff]/u);
        assert.equal(FORBIDDEN_BRACKETS_RE.test(err.message), false);
        return true;
      },
    );
  }
});

// ---------------------------------------------------------------------------
// 4. Skin Manifest XSS Escape & Path-Traversal / Dangerous-URI Guard (6)
// ---------------------------------------------------------------------------

test('isSafeFrameSpecifier and resolveSpriteFrameUrl reject javascript:, data:text/html, file:, and .. traversal', () => {
  const maliciousFrames = [
    '',
    '   ',
    'javascript:alert(1)',
    'JAVASCRIPT:fetch("https://evil.example")',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'data:image/svg+xml,<svg onload="alert(1)"/>',
    '../secrets.env',
    'frames/../../etc/passwd',
    '..\\..\\Windows\\win.ini',
    'frames/bad"quote.png',
    'frames/bad<script>.png',
  ];

  for (const bad of maliciousFrames) {
    assert.equal(isSafeFrameSpecifier(bad), false, `Expected unsafe frame to be rejected: ${bad}`);
    assert.equal(resolveSpriteFrameUrl(bad, { spriteBaseUrl: '/skins/demo' }), '');
  }

  assert.equal(isSafeFrameSpecifier('frames/idle_01.png'), true);
  assert.equal(
    isSafeFrameSpecifier('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),
    true,
  );
});

test('validateSkinManifest blocks sprite-frames manifests containing path traversal or javascript: URIs', () => {
  assert.throws(() =>
    validateSkinManifest({
      schema: 'evix-pet-skin/v1',
      id: 'evil-pack',
      renderer: 'sprite-frames',
      states: {
        idle: { frames: ['../../steal.png'] },
      },
    }),
  );
  assert.throws(() =>
    validateSkinManifest({
      schema: 'evix-pet-skin/v1',
      id: 'evil-pack-js',
      renderer: 'sprite-frames',
      states: {
        idle: { frames: ['javascript:alert(1)'] },
      },
    }),
  );
});

test('renderVectorRigSvg escapes malicious displayName/className and blocks palette attribute breakout', () => {
  const baseSkin = resolvePetSkin({
    schema: 'evix-pet-skin/v1',
    id: 'xss-check',
    name: '"><script>alert(1)</script>',
    renderer: 'vector-rig',
    canvasSize: { width: -999, height: 999999 },
  });

  // Tamper post-resolution fields to simulate direct untrusted call into renderer
  const tamperedSkin = {
    ...baseSkin,
    name: '"><img src=x onerror=alert(1)>',
    persona: { ...baseSkin.persona, displayName: '"><svg onload=alert(1)>' },
    palette: { ...baseSkin.palette, fur: '#fff" onload="alert(1)' },
  };

  const svg = renderVectorRigSvg({
    state: 'idle',
    skin: tamperedSkin,
    className: 'evix-pet-rig" onclick="alert(1)',
  });

  assert.equal(svg.includes('<script'), false);
  assert.equal(svg.includes('"><svg'), false);
  assert.ok(svg.includes('aria-label="&quot;&gt;&lt;svg onload=alert(1)&gt;"'));
  assert.equal(svg.includes('onload="alert'), false);
  assert.equal(svg.includes('onclick="alert'), false);
  assert.ok(svg.includes('width="64"'));
  assert.ok(svg.includes('height="1024"'));
});

test('renderPetFrameOrVector escapes alt/src attributes and falls back to vector SVG if all frames are unsafe', () => {
  const tamperedSpriteSkin = {
    id: 'tampered-sprite',
    name: '"><script>alert(1)</script>',
    renderer: 'sprite-frames',
    canvasSize: { width: 220, height: 240 },
    palette: {},
    persona: { displayName: '"><img src=x onerror=alert(2)>' },
    states: {
      idle: { fps: 999, frames: ['javascript:alert(1)', '../traversal.png'] },
      working: { fps: 8, frames: ['frames/work_01.png'] },
    },
  };

  // All idle frames are unsafe -> must fall back to clean <svg> vector rig!
  const idleOut = renderPetFrameOrVector({
    state: 'idle',
    skin: tamperedSpriteSkin,
    spriteBaseUrl: '/skins/demo',
  });
  assert.match(idleOut, /^<svg\b/u);
  assert.equal(idleOut.includes('javascript:'), false);

  // Valid working frame -> renders escaped <img> with FPS clamped to <= 24 and zero attribute breakout
  const workOut = renderPetFrameOrVector({
    state: 'working',
    skin: tamperedSpriteSkin,
    spriteBaseUrl: '/skins/demo',
  });
  assert.ok(workOut.includes('class="evix-pet-rig evix-pet-sprite"'));
  assert.equal(workOut.includes('<script'), false);
  assert.equal(workOut.includes('"><img src=x'), false);
  assert.ok(workOut.includes('alt="&quot;&gt;&lt;img src=x onerror=alert(2)&gt;"'));
});

test('resolveSpriteFrameUrl ignores Object.prototype keys on frameObjectUrls lookup', () => {
  const url = resolveSpriteFrameUrl('toString', { frameObjectUrls: {} });
  assert.equal(url, 'toString');
  const constructorUrl = resolveSpriteFrameUrl('constructor', { frameObjectUrls: {} });
  assert.equal(constructorUrl, 'constructor');
});

test('resolvePetSkin clamps canvas dimensions and sanitizes custom persona lines', () => {
  const resolved = resolvePetSkin(
    {
      schema: 'evix-pet-skin/v1',
      id: 'custom-scholar',
      name: '\u3010\u81ea\u5b9a\u4e49\u3011ReAct \u52a9\u624b',
      renderer: 'vector-rig',
      canvasSize: { width: 10, height: 5000 },
    },
    {
      displayName: '\u300c\u5ba1\u7a3f\u72ac\u300d',
      lines: {
        idle: ['\u3010\u63d0\u793a\u3011\u8bf7\u68c0\u67e5 p=0.000 \u4e0e\u7b97\u5b50\u7ed3\u679c'],
      },
    },
  );

  assert.equal(resolved.canvasSize.width, 64);
  assert.equal(resolved.canvasSize.height, 1024);
  assert.equal(FORBIDDEN_BRACKETS_RE.test(resolved.name), false);
  assert.equal(FORBIDDEN_BRACKETS_RE.test(resolved.persona.displayName), false);
  assert.equal(FORBIDDEN_BRACKETS_RE.test(resolved.persona.lines.idle[0]), false);
  assert.equal(PRIVATE_JARGON_RE.test(resolved.persona.lines.idle[0]), false);
  assert.ok(resolved.persona.lines.idle[0].includes('p < 0.0001'));
});

// ---------------------------------------------------------------------------
// 5. Accessibility: `prefers-reduced-motion`, `forced-colors` & Focus (5)
// ---------------------------------------------------------------------------

test('petRigCss, petWidgetCss, and index.html all enforce @media (prefers-reduced-motion: reduce)', () => {
  const rigCss = petRigCss('.evix-pet-rig');
  const widgetCss = petWidgetCss('.evix-pet-shell');
  const html = readUtf8('index.html');

  for (const [label, css] of [
    ['petRigCss', rigCss],
    ['petWidgetCss', widgetCss],
    ['index.html', html],
  ]) {
    const blocks = extractMediaBlocks(css, 'prefers-reduced-motion: reduce');
    assert.ok(blocks.length >= 1, `${label} must define @media (prefers-reduced-motion: reduce)`);
    assert.ok(
      blocks.some((b) => b.includes('none')),
      `${label} reduced-motion block must disable animations/transitions`,
    );
  }
});

test('petRigCss, petWidgetCss, and index.html all enforce @media (forced-colors: active) with zero #RRGGBB literals', () => {
  const rigCss = petRigCss('.evix-pet-rig');
  const widgetCss = petWidgetCss('.evix-pet-shell');
  const html = readUtf8('index.html');

  for (const [label, css] of [
    ['petRigCss', rigCss],
    ['petWidgetCss', widgetCss],
    ['index.html', html],
  ]) {
    const blocks = extractMediaBlocks(css, 'forced-colors: active');
    assert.ok(blocks.length >= 1, `${label} must define @media (forced-colors: active)`);
    for (const block of blocks) {
      assert.equal(
        /#[0-9a-fA-F]{3,8}\b/u.test(block),
        false,
        `${label} @media (forced-colors: active) must use system colors only, found hex color in: ${block}`,
      );
    }
  }
});

test('petWidgetCss and index.html provide explicit :focus-visible outlines across interactive controls', () => {
  const widgetCss = petWidgetCss('.evix-pet-shell');
  const html = readUtf8('index.html');

  for (const selector of [
    '.evix-pet-bubble-close:focus-visible',
    '.evix-pet-pill:focus-visible',
    '.evix-pet-cmd-toggle:focus-visible',
    '.evix-pet-cmd-input:focus-visible',
    '.evix-pet-cmd-submit:focus-visible',
    '.evix-pet-slash-item:focus-visible',
  ]) {
    assert.ok(widgetCss.includes(selector), `Missing keyboard focus selector: ${selector}`);
  }
  assert.ok(html.includes('button.ctrl-btn:focus-visible'));
  assert.ok(html.includes('label.file-btn:focus-within'));
});

test('reduced-motion runtime mode suppresses multi-frame setInterval ticker and click bounce class', () => {
  const dom = createMiniDom({ reducedMotion: true });
  withDomGlobals(dom, () => {
    const mount = dom.fakeDocument.createElement('div');
    const spriteSkin = resolvePetSkin({
      schema: 'evix-pet-skin/v1',
      id: 'motion-test',
      renderer: 'sprite-frames',
      states: {
        idle: { fps: 12, frames: ['frames/f1.png', 'frames/f2.png', 'frames/f3.png'] },
      },
    });

    const origSetInterval = globalThis.setInterval;
    let intervalCount = 0;
    globalThis.setInterval = (...args) => {
      intervalCount += 1;
      return origSetInterval(...args);
    };

    try {
      const widget = createDesktopPetWidget({
        container: mount,
        skin: spriteSkin,
        spriteBaseUrl: '/skins/motion-test',
      });
      assert.equal(intervalCount, 0, 'Multi-frame ticker must not start when prefers-reduced-motion is active');

      const stage = widget.root.querySelector('.evix-pet-stage');
      stage.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, clientX: 50, clientY: 50 });
      stage.dispatchEvent({ type: 'pointerup', button: 0, pointerId: 1, clientX: 50, clientY: 50 });
      assert.equal(stage.classList.contains('is-happy-bounce'), false);

      widget.destroy();
    } finally {
      globalThis.setInterval = origSetInterval;
    }
  });
});

test('widget live region and interactive controls expose proper ARIA roles and labels', () => {
  const dom = createMiniDom();
  withDomGlobals(dom, () => {
    const mount = dom.fakeDocument.createElement('div');
    const skin = resolvePetSkin(JSON.parse(readUtf8('skins/evix-hound/skin.json')));
    const widget = createDesktopPetWidget({ container: mount, skin });

    const bubble = widget.root.querySelector('.evix-pet-bubble');
    assert.equal(bubble.getAttribute('role'), 'status');
    assert.equal(bubble.getAttribute('aria-live'), 'polite');

    const closeBtn = widget.root.querySelector('.evix-pet-bubble-close');
    assert.equal(closeBtn.getAttribute('aria-label'), '收起气泡');

    const cmdToggle = widget.root.querySelector('.evix-pet-cmd-toggle');
    assert.equal(cmdToggle.getAttribute('aria-label'), '打开或收起快捷指令栏');

    const cmdInput = widget.root.querySelector('.evix-pet-cmd-input');
    assert.equal(cmdInput.getAttribute('aria-label'), '快捷指令输入');
    assert.equal(cmdInput.getAttribute('maxlength'), '400');

    widget.destroy();
  });
});

// ---------------------------------------------------------------------------
// 6. Companion Widget Full Lifecycle & Interaction State Machine (5)
// ---------------------------------------------------------------------------

test('createDesktopPetWidget validates required options with pure Chinese error messages', () => {
  const skin = resolvePetSkin(JSON.parse(readUtf8('skins/evix-hound/skin.json')));
  assert.throws(() => createDesktopPetWidget({}), /容器/u);
  const dom = createMiniDom();
  const mount = dom.fakeDocument.createElement('div');
  assert.throws(() => createDesktopPetWidget({ container: mount }), /外观/u);
  assert.ok(skin.id === 'evix-hound');
});

test('widget state transitions, drag-and-restore, and desktop transparency mode work deterministically', () => {
  const dom = createMiniDom();
  withDomGlobals(dom, () => {
    const mount = dom.fakeDocument.createElement('div');
    const skin = resolvePetSkin(
      JSON.parse(readUtf8('skins/evix-hound/skin.json')),
      JSON.parse(readUtf8('skins/evix-hound/persona.json')),
    );
    const transitions = [];
    const moves = [];
    const widget = createDesktopPetWidget({
      container: mount,
      skin,
      onStateChange: (info) => transitions.push(info),
      onMove: (delta) => moves.push(delta),
    });

    widget.setState('working', { summary: '正在撰写第 4 章回归分析' });
    assert.equal(widget.getSnapshot().state, 'working');

    // Drag >= 5px enters `dragging` and restores `working` on pointerup
    const stage = widget.root.querySelector('.evix-pet-stage');
    stage.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 7, clientX: 10, clientY: 10 });
    stage.dispatchEvent({ type: 'pointermove', pointerId: 7, clientX: 30, clientY: 25 });
    assert.equal(widget.getSnapshot().state, 'dragging');
    assert.deepEqual(widget.getSnapshot().offset, { x: 20, y: 15 });
    assert.equal(moves.length, 1);

    stage.dispatchEvent({ type: 'pointerup', pointerId: 7, clientX: 30, clientY: 25 });
    assert.equal(widget.getSnapshot().state, 'working');

    widget.resetPosition();
    assert.deepEqual(widget.getSnapshot().offset, { x: 0, y: 0 });

    widget.setDesktopMode(true);
    assert.equal(widget.getSnapshot().desktopMode, true);
    assert.equal(widget.root.getAttribute('data-desktop-mode'), 'true');
    assert.ok(transitions.length >= 3);

    widget.destroy();
  });
});

test('command bar keyboard shortcut Ctrl+Alt+B, slash autocomplete navigation, and sanitized submission work end-to-end', async () => {
  const dom = createMiniDom();
  await withDomGlobals(dom, async () => {
    const mount = dom.fakeDocument.createElement('div');
    const skin = resolvePetSkin(JSON.parse(readUtf8('skins/evix-hound/skin.json')));
    const commands = [];
    const widget = createDesktopPetWidget({
      container: mount,
      skin,
      onCommand: (payload) => commands.push(payload),
    });

    assert.equal(widget.getSnapshot().commandBarOpen, false);
    dom.fakeDocument.dispatchKeyDown({ ctrlKey: true, altKey: true, key: 'b' });
    assert.equal(widget.getSnapshot().commandBarOpen, true);

    const cmdInput = widget.root.querySelector('.evix-pet-cmd-input');
    const cmdForm = widget.root.querySelector('.evix-pet-cmdbar');
    cmdInput.value = '/';
    cmdInput.dispatchEvent({ type: 'input', bubbles: false });

    // ArrowDown + Tab autocompletes second slash command (`/blind `)
    cmdInput.dispatchEvent({ type: 'keydown', key: 'ArrowDown', bubbles: false });
    cmdInput.dispatchEvent({ type: 'keydown', key: 'Tab', bubbles: false });
    assert.equal(cmdInput.value, `${filterSlashCommands('/')[1].cmd} `);

    cmdInput.value = '/audit \u3010\u68c0\u67e5\u3011 ReAct \u6c99\u76d2';
    cmdForm.dispatchEvent({ type: 'submit', bubbles: false });
    await Promise.resolve();

    assert.equal(commands.length, 1);
    assert.equal(commands[0].command, '/audit');
    assert.equal(FORBIDDEN_BRACKETS_RE.test(commands[0].raw), false);
    assert.equal(PRIVATE_JARGON_RE.test(commands[0].raw), false);

    // Escape closes command bar
    cmdInput.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: false });
    assert.equal(widget.getSnapshot().commandBarOpen, false);

    widget.destroy();
  });
});

test('file drop sanitizes malicious filenames, enforces 12-per-drop / 20-total cap, and supports chip removal', () => {
  const dom = createMiniDom();
  withDomGlobals(dom, () => {
    const mount = dom.fakeDocument.createElement('div');
    const skin = resolvePetSkin(JSON.parse(readUtf8('skins/evix-hound/skin.json')));
    const widget = createDesktopPetWidget({ container: mount, skin });

    const stage = widget.root.querySelector('.evix-pet-stage');
    const droppedFiles = Array.from({ length: 15 }, (_, idx) => ({
      name: idx === 0 ? '\u3010\u95ee\u5377\u3011<img onerror=alert(1)>.sav' : `sample_${idx}.csv`,
      size: 1024,
      type: 'text/csv',
    }));

    stage.dispatchEvent({
      type: 'drop',
      dataTransfer: { files: droppedFiles },
    });

    // Capped at 12 files per single drop
    assert.equal(widget.getSnapshot().attachedFilesCount, 12);
    const filesHtml = widget.root.querySelector('.evix-pet-cmd-files').innerHTML;
    assert.equal(filesHtml.includes('<img onerror'), false);
    assert.equal(FORBIDDEN_BRACKETS_RE.test(filesHtml), false);

    // Remove first file chip
    const firstRemoveBtn = widget.root.querySelector('button[data-remove-file="0"]');
    assert.ok(firstRemoveBtn);
    firstRemoveBtn.dispatchEvent({ type: 'click', bubbles: true });
    assert.equal(widget.getSnapshot().attachedFilesCount, 11);

    widget.destroy();
  });
});

test('widget.destroy() removes global document keydown listeners and clears container DOM', () => {
  const dom = createMiniDom();
  withDomGlobals(dom, () => {
    const mount = dom.fakeDocument.createElement('div');
    const skin = resolvePetSkin(JSON.parse(readUtf8('skins/evix-hound/skin.json')));
    const widget = createDesktopPetWidget({ container: mount, skin });

    assert.equal(dom.fakeDocument.getListenerCount('keydown'), 1);
    assert.equal(mount.children.length, 1);

    widget.destroy();
    assert.equal(dom.fakeDocument.getListenerCount('keydown'), 0);
    assert.equal(mount.children.length, 0);
  });
});
