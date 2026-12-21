#!/usr/bin/env node
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { buildThermalJob } from './thermal-raster.mjs';

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.ACTIVELABEL_BRIDGE_PORT || 28172);
const HOST = '127.0.0.1';

const AI_CONFIG_DIR = path.join(os.homedir(), '.activelabel');
const AI_CONFIG_PATH = path.join(AI_CONFIG_DIR, 'ai-config.json');
const WORKSPACE_STATE_PATH = path.join(AI_CONFIG_DIR, 'workspace-state.json');

function loadWorkspaceState() {
  try {
    if (!fs.existsSync(WORKSPACE_STATE_PATH)) {
      return { activeDoc: null, recentJobs: [], versionsByDocId: {} };
    }
    const raw = JSON.parse(fs.readFileSync(WORKSPACE_STATE_PATH, 'utf8'));
    return {
      activeDoc: raw?.activeDoc || null,
      recentJobs: Array.isArray(raw?.recentJobs) ? raw.recentJobs : [],
      versionsByDocId:
        raw?.versionsByDocId && typeof raw.versionsByDocId === 'object' ? raw.versionsByDocId : {},
    };
  } catch {
    return { activeDoc: null, recentJobs: [], versionsByDocId: {} };
  }
}

function saveWorkspaceState(next) {
  try {
    fs.mkdirSync(AI_CONFIG_DIR, { recursive: true, mode: 0o700 });
    fs.writeFileSync(WORKSPACE_STATE_PATH, `${JSON.stringify(next, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // ignore write error
  }
}

/**
 * Local AI provider configuration (persisted with 0600 permissions in ~/.activelabel/ai-config.json).
 */
let aiConfig = {
  configured: false,
  endpoint: '',
  model: '',
  apiKey: '',
  maxTokens: 900,
  authMode: 'none',
  accountEmail: null,
  source: null,
  verified: false,
  latencyMs: null,
  maskedKey: null,
};

function loadPersistedAiConfig() {
  try {
    if (!fs.existsSync(AI_CONFIG_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(AI_CONFIG_PATH, 'utf8'));
    if (raw && raw.configured && raw.endpoint && raw.model) {
      aiConfig = {
        ...aiConfig,
        ...raw,
        maskedKey: raw.maskedKey || maskSecretKey(raw.apiKey),
      };
    }
  } catch {
    // ignore unreadable config
  }
}

function savePersistedAiConfig(cfg) {
  try {
    if (!cfg || !cfg.configured) {
      if (fs.existsSync(AI_CONFIG_PATH)) fs.unlinkSync(AI_CONFIG_PATH);
      return;
    }
    fs.mkdirSync(AI_CONFIG_DIR, { recursive: true, mode: 0o700 });
    fs.writeFileSync(AI_CONFIG_PATH, `${JSON.stringify(cfg, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.chmodSync(AI_CONFIG_PATH, 0o600);
  } catch {
    // ignore write error
  }
}

loadPersistedAiConfig();

function maskSecretKey(key) {
  const s = String(key || '').trim();
  if (!s) return null;
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function getAiStatusPayload() {
  return {
    configured: aiConfig.configured,
    model: aiConfig.configured ? aiConfig.model : null,
    endpoint: aiConfig.configured ? aiConfig.endpoint : null,
    authMode: aiConfig.authMode,
    accountEmail: aiConfig.accountEmail,
    source: aiConfig.source,
    verified: aiConfig.configured ? aiConfig.verified : false,
    latencyMs: aiConfig.configured ? aiConfig.latencyMs : null,
    maskedKey: aiConfig.configured ? aiConfig.maskedKey : null,
  };
}

export function normalizeChatEndpoint(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.endsWith('/chat/completions') || trimmed.endsWith('/messages')) {
    return trimmed;
  }
  if (trimmed.endsWith('/v1') || trimmed.endsWith('/openai')) {
    return `${trimmed}/chat/completions`;
  }
  return trimmed;
}

export function isLocalHttpEndpoint(urlStr) {
  try {
    const parsed = new URL(urlStr);
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

export function isGeminiCliEndpoint(urlStr) {
  return String(urlStr || '').trim().toLowerCase().startsWith('gemini-cli://');
}

let geminiAuthSession = {
  inProgress: false,
  completed: false,
  error: null,
  authUrl: null,
  child: null,
};

function getGeminiDir() {
  return path.join(os.homedir(), '.gemini');
}

function hasGeminiOAuthCreds() {
  try {
    const credsPath = path.join(getGeminiDir(), 'oauth_creds.json');
    return fs.existsSync(credsPath) && fs.statSync(credsPath).size > 10;
  } catch {
    return false;
  }
}

function ensureGeminiOAuthPersonalSetting() {
  const dir = getGeminiDir();
  fs.mkdirSync(dir, { recursive: true });
  const settingsPath = path.join(dir, 'settings.json');
  let current = {};
  try {
    if (fs.existsSync(settingsPath)) {
      current = JSON.parse(fs.readFileSync(settingsPath, 'utf8')) || {};
    }
  } catch {
    current = {};
  }
  current.security = current.security && typeof current.security === 'object' ? current.security : {};
  current.security.auth =
    current.security.auth && typeof current.security.auth === 'object' ? current.security.auth : {};
  if (current.security.auth.selectedType !== 'oauth-personal') {
    current.security.auth.selectedType = 'oauth-personal';
    fs.writeFileSync(settingsPath, `${JSON.stringify(current, null, 2)}\n`, 'utf8');
  }
}

function setGeminiCliConfigured() {
  aiConfig = {
    configured: true,
    endpoint: 'gemini-cli://local',
    model: 'gemini-2.5-flash',
    apiKey: '',
    maxTokens: 1600,
    authMode: 'gemini-cli',
    accountEmail: null,
    source: 'Gemini CLI (Google Account)',
  };
}

function findGeminiCliBinary() {
  const candidates = [
    'gemini',
    '/opt/homebrew/bin/gemini',
    '/usr/local/bin/gemini',
    path.join(os.homedir(), '.local', 'bin', 'gemini'),
    path.join(os.homedir(), '.npm-global', 'bin', 'gemini'),
  ];
  for (const c of candidates) {
    if (c === 'gemini') continue;
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      // ignore
    }
  }
  return 'gemini';
}

async function callGeminiCli(messages) {
  const bin = findGeminiCliBinary();
  const combinedPrompt = messages
    .map((m) => {
      const content = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
      return `[${m.role.toUpperCase()}]\n${content}`;
    })
    .join('\n\n');

  const args = ['-p', combinedPrompt, '--output-format', 'json'];
  if (aiConfig.model && aiConfig.model !== 'auto') {
    args.push('-m', aiConfig.model);
  }

  try {
    const { stdout } = await execFileAsync(bin, args, {
      timeout: 60000,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        ...process.env,
        GEMINI_CLI_TRUST_WORKSPACE: 'true',
        NO_COLOR: '1',
      },
    });
    const raw = String(stdout || '').trim();
    try {
      const cliJson = JSON.parse(raw);
      if (typeof cliJson?.response === 'string') return cliJson.response;
      if (typeof cliJson?.text === 'string') return cliJson.text;
    } catch {
      // fallback to raw stdout
    }
    return raw;
  } catch (err) {
    const stderr = err && typeof err === 'object' && 'stderr' in err ? String(err.stderr || '').trim() : '';
    const msg = stderr || (err instanceof Error ? err.message : String(err));
    if (msg.includes('ENOENT')) {
      throw new Error(
        'ยังไม่ได้ติดตั้ง Gemini CLI ในเครื่อง กรุณารัน `npm install -g @google/gemini-cli` แล้วรัน `gemini` เพื่อล็อกอินด้วยบัญชี Google ครับ',
      );
    }
    if (msg.includes('EPERM') || msg.includes('operation not permitted')) {
      throw new Error(
        'Bridge ยังไม่มีสิทธิ์เข้าถึง ~/.gemini หรือเครือข่าย กรุณารัน Bridge ด้วยสิทธิ์เต็มหรือใน Terminal ของคุณครับ',
      );
    }
    throw new Error(`Gemini CLI error: ${msg}`);
  }
}

function applyCommandsToDoc(doc, commands) {
  const next = structuredClone(doc);
  for (const c of commands) {
    if (!c || typeof c !== 'object') continue;
    if (c.op === 'resize' && Number(c.width) > 0 && Number(c.height) > 0) {
      next.width = Number(c.width);
      next.height = Number(c.height);
    } else if (c.op === 'add' && c.object && typeof c.object === 'object') {
      next.objects = Array.isArray(next.objects) ? next.objects : [];
      next.objects.push(c.object);
    } else if (c.op === 'remove' && c.id) {
      next.objects = (next.objects || []).filter((o) => o.id !== c.id);
    } else if (c.op === 'update' && c.id && c.changes && typeof c.changes === 'object') {
      const target = (next.objects || []).find((o) => o.id === c.id);
      if (target) Object.assign(target, c.changes);
    } else if (c.op === 'setTitle' && typeof c.title === 'string') {
      next.title = c.title;
    } else if (c.op === 'setDocumentSettings' && c.settings) {
      next.settings = c.settings;
    } else if (c.op === 'setVariables' && Array.isArray(c.variables)) {
      next.variables = c.variables;
    }
  }
  next.revision = Number(next.revision || 0) + 1;
  return next;
}

function buildProposalDiff(doc, commands, warnings = []) {
  const diff = {
    added: [],
    updated: [],
    removed: [],
    resized: null,
    warnings: [...warnings],
  };
  const objectsById = new Map((doc.objects || []).map((o) => [o.id, o]));
  for (const c of commands) {
    if (!c || typeof c !== 'object') continue;
    if (c.op === 'resize') {
      diff.resized = [Number(c.width), Number(c.height)];
    } else if (c.op === 'add' && c.object) {
      diff.added.push(`${c.object.name || c.object.id} (${c.object.kind || 'text'})`);
    } else if (c.op === 'update') {
      const existing = objectsById.get(c.id);
      diff.updated.push(existing ? `${existing.name || existing.id}` : String(c.id));
    } else if (c.op === 'remove') {
      const existing = objectsById.get(c.id);
      diff.removed.push(existing ? `${existing.name || existing.id}` : String(c.id));
    }
  }
  return diff;
}

function normalizeLabelObject(raw, idx) {
  let kind = String(raw?.kind || 'text').toLowerCase();
  if (kind === 'rect' || kind === 'rectangle' || kind === 'border') kind = 'box';
  let symbology = String(raw?.symbology || 'code128').toLowerCase();
  if (symbology === 'qr') symbology = 'qrcode';
  if (kind === 'qrcode') {
    kind = 'barcode';
    symbology = 'qrcode';
  }
  if (!['text', 'barcode', 'box', 'line', 'image'].includes(kind)) {
    kind = 'text';
  }
  const textAlign = ['left', 'center', 'right'].includes(raw?.textAlign) ? raw.textAlign : undefined;
  const autoSize =
    typeof raw?.autoSize === 'boolean'
      ? raw.autoSize
      : textAlign
        ? false
        : undefined;
  return {
    id: String(raw?.id || `ai-${Date.now()}-${idx}`),
    name: String(raw?.name || (kind === 'barcode' ? (symbology === 'qrcode' ? 'QR Code' : 'Barcode') : kind === 'box' ? 'Box' : 'Text')),
    kind,
    x: Number.isFinite(Number(raw?.x)) ? Number(raw.x) : 4,
    y: Number.isFinite(Number(raw?.y)) ? Number(raw.y) : 4,
    width: Number(raw?.width) > 0 ? Number(raw.width) : kind === 'barcode' ? 36 : 24,
    height: Number(raw?.height) > 0 ? Number(raw.height) : kind === 'barcode' ? 10 : 6,
    content: String(raw?.content ?? ''),
    fontSize: Number(raw?.fontSize) > 0 ? Math.max(1, Math.round(Number(raw.fontSize))) : 3,
    bold: Boolean(raw?.bold),
    ...(raw?.italic ? { italic: true } : {}),
    ...(raw?.underline ? { underline: true } : {}),
    ...(textAlign ? { textAlign } : {}),
    ...(autoSize !== undefined ? { autoSize } : {}),
    locked: Boolean(raw?.locked),
    symbology,
    ...(kind === 'barcode' ? { showHumanReadable: raw?.showHumanReadable === false ? false : true } : {}),
    ...(Number(raw?.hriFontSize) > 0 ? { hriFontSize: Number(raw.hriFontSize) } : {}),
    fontName: raw?.fontName ? String(raw.fontName) : 'Noto Sans',
    ...(raw?.dataBinding && typeof raw.dataBinding === 'object' ? { dataBinding: raw.dataBinding } : {}),
  };
}

function sanitizeCommands(rawCommands) {
  if (!Array.isArray(rawCommands)) return [];
  const out = [];
  rawCommands.forEach((c, idx) => {
    if (!c || typeof c !== 'object') return;
    if (c.op === 'resize' && Number(c.width) > 0 && Number(c.height) > 0) {
      out.push({ op: 'resize', width: Number(c.width), height: Number(c.height) });
    } else if (c.op === 'add' && c.object) {
      out.push({ op: 'add', object: normalizeLabelObject(c.object, idx) });
    } else if (c.op === 'update' && c.id && c.changes && typeof c.changes === 'object') {
      const nextChanges = { ...c.changes };
      if (nextChanges.fontSize !== undefined) {
        nextChanges.fontSize = Math.max(1, Math.round(Number(nextChanges.fontSize) || 3));
      }
      out.push({ op: 'update', id: String(c.id), changes: nextChanges });
    } else if (c.op === 'remove' && c.id) {
      out.push({ op: 'remove', id: String(c.id) });
    } else if (c.op === 'setTitle' && typeof c.title === 'string') {
      out.push({ op: 'setTitle', title: c.title });
    }
  });
  return out;
}

export function extractJsonFromLlmText(text) {
  const raw = String(text || '').trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('AI response was not valid JSON');
  }
}

export function buildOfflineDemoProposal(prompt, doc, selectedId) {
  const text = String(prompt || '').trim();
  const lower = text.toLowerCase();
  const commands = [];
  let message = '';

  const sizeMatch = text.match(/(\d{2,3})\s*[x×*]\s*(\d{2,3})/i);
  if (sizeMatch) {
    const w = Math.max(10, Math.min(300, Number(sizeMatch[1])));
    const h = Math.max(10, Math.min(300, Number(sizeMatch[2])));
    commands.push({ op: 'resize', width: w, height: h });
    message = `ปรับขนาดฉลากเป็น ${w} × ${h} mm (Demo Mode)`;
  } else if (lower.includes('ตรงกลาง') || lower.includes('center')) {
    const target =
      (doc.objects || []).find((o) => o.id === selectedId) ||
      (doc.objects || []).find((o) => o.kind === 'barcode' || o.kind === 'qrcode') ||
      (doc.objects || [])[0];
    if (target) {
      const nextX = Math.max(0, Number(((doc.width - target.width) / 2).toFixed(1)));
      commands.push({ op: 'update', id: target.id, changes: { x: nextX } });
      message = `จัดตำแหน่ง ${target.name} ให้อยู่กึ่งกลางแนวนอน (${nextX} mm) (Demo Mode)`;
    }
  } else if (lower.includes('lot')) {
    commands.push({
      op: 'add',
      object: normalizeLabelObject(
        {
          id: `lot-${Date.now()}`,
          name: 'Lot Number',
          kind: 'text',
          x: 4,
          y: Math.max(4, Number((doc.height - 9).toFixed(1))),
          width: 28,
          height: 5,
          content: 'LOT: 2026-A01',
          fontSize: 3,
          bold: true,
        },
        0,
      ),
    });
    message = 'เพิ่มข้อความ Lot Number บนฉลากแล้ว (Demo Mode)';
  } else if (lower.includes('ราคา') || lower.includes('price')) {
    const priceObj = (doc.objects || []).find((o) => /price|ราคา|฿|\$/i.test(`${o.name} ${o.content}`));
    if (priceObj) {
      const nextX = Math.max(2, Number((doc.width - priceObj.width - 3).toFixed(1)));
      commands.push({ op: 'update', id: priceObj.id, changes: { x: nextX, y: 3 } });
      message = `ย้าย ${priceObj.name} ไปมุมขวาบนแล้ว (Demo Mode)`;
    } else {
      commands.push({
        op: 'add',
        object: normalizeLabelObject(
          {
            id: `price-${Date.now()}`,
            name: 'Price',
            kind: 'text',
            x: Math.max(2, Number((doc.width - 20).toFixed(1))),
            y: 3,
            width: 18,
            height: 6,
            content: '฿199.00',
            fontSize: 4,
            bold: true,
          },
          0,
        ),
      });
      message = 'เพิ่มราคาที่มุมขวาบนแล้ว (Demo Mode)';
    }
  } else {
    commands.push({
      op: 'add',
      object: normalizeLabelObject(
        {
          id: `ai-text-${Date.now()}`,
          name: 'AI Note',
          kind: 'text',
          x: 4,
          y: Math.max(4, Number((doc.height - 8).toFixed(1))),
          width: Math.max(20, doc.width - 8),
          height: 5,
          content: text.slice(0, 48) || 'New Label Text',
          fontSize: 3,
          bold: false,
        },
        0,
      ),
    });
    message = 'สร้างข้อความตัวอย่างจากคำสั่งใน Demo Mode (ตั้งค่า AI จริงได้ที่ปุ่มเฟือง)';
  }

  const previewDoc = applyCommandsToDoc(doc, commands);
  const diff = buildProposalDiff(doc, commands, [
    'กำลังทำงานใน Demo Mode — ตั้งค่า API Key หรือ Ollama ที่ไอคอนเฟืองเพื่อใช้งาน AI จริง',
  ]);
  return {
    id: crypto.randomUUID(),
    baseRevision: Number(doc.revision || 0),
    message,
    commands,
    previewDoc,
    diff,
    source: 'offlinedemo',
  };
}

async function callGeminiNative(messages, options = {}) {
  const maxTokens = Number(options.maxTokens) || aiConfig.maxTokens || 900;
  const timeoutMs = Number(options.timeoutMs) || 30000;
  const modelId = String(aiConfig.model || 'gemini-3.5-flash-lite').replace(/^models\//, '');
  const nativeUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;

  const systemText = messages
    .filter((m) => m.role === 'system')
    .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)))
    .join('\n');

  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      if (Array.isArray(m.content)) {
        const parts = m.content.map((part) => {
          if (part?.type === 'image_url' && part.image_url?.url) {
            const url = String(part.image_url.url);
            const dataMatch = url.match(/^data:([^;]+);base64,(.+)$/);
            if (dataMatch) {
              return { inlineData: { mimeType: dataMatch[1], data: dataMatch[2] } };
            }
          }
          return { text: String(part?.text || '') };
        });
        return { role: m.role === 'assistant' ? 'model' : 'user', parts };
      }
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: String(m.content || '') }],
      };
    });

  const buildBody = () => ({
    ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
    contents,
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: maxTokens,
      ...(options.jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  });

  const postNative = async (body) => {
    const t0 = Date.now();
    console.log(`[ai] POST ${nativeUrl} (json=${Boolean(options.jsonMode)})`);
    let resp;
    try {
      resp = await fetch(nativeUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': aiConfig.apiKey,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      console.error(`[ai] fetch error after ${Date.now() - t0}ms:`, err?.name || err?.message || err);
      if (err && typeof err === 'object' && err.name === 'TimeoutError') {
        throw new Error(`AI ตอบกลับช้าเกิน ${Math.round(timeoutMs / 1000)} วินาที กรุณาลองใหม่อีกครั้ง`);
      }
      throw err;
    }
    const rawText = await resp.text();
    console.log(`[ai] response ${resp.status} in ${Date.now() - t0}ms (${rawText.length} bytes)`);
    return { ok: resp.ok, status: resp.status, rawText };
  };

  const res = await postNative(buildBody());

  if (!res.ok) {
    let detail = res.rawText;
    try {
      const parsed = JSON.parse(res.rawText);
      detail = parsed?.error?.message || parsed?.message || res.rawText;
    } catch {
      // keep rawText
    }
    throw new Error(`AI Provider error (${res.status}): ${detail}`);
  }

  const data = JSON.parse(res.rawText);
  const content = data?.candidates?.[0]?.content?.parts
    ?.map((p) => p?.text || '')
    .join('\n')
    .trim();
  if (!content) {
    throw new Error('AI Provider returned an empty response');
  }
  return content;
}

async function callConfiguredLlm(messages, options = {}) {
  if (isGeminiCliEndpoint(aiConfig.endpoint)) {
    return callGeminiCli(messages);
  }
  if (aiConfig.endpoint.includes('generativelanguage.googleapis.com')) {
    return callGeminiNative(messages, options);
  }
  const endpoint = aiConfig.endpoint;
  const headers = { 'Content-Type': 'application/json' };
  if (aiConfig.apiKey) {
    if (endpoint.includes('anthropic.com')) {
      headers['x-api-key'] = aiConfig.apiKey;
      headers['anthropic-version'] = '2023-06-01';
    } else {
      headers.Authorization = `Bearer ${aiConfig.apiKey}`;
    }
  }

  const maxTokens = Number(options.maxTokens) || aiConfig.maxTokens || 900;
  const timeoutMs = Number(options.timeoutMs) || 60000;
  const isAnthropic = endpoint.includes('anthropic.com');
  const body = isAnthropic
    ? {
        model: aiConfig.model,
        max_tokens: maxTokens,
        system: messages.find((m) => m.role === 'system')?.content || '',
        messages: messages.filter((m) => m.role !== 'system'),
      }
    : {
        model: aiConfig.model,
        temperature: 0.2,
        max_tokens: maxTokens,
        messages,
      };

  let resp;
  try {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err && typeof err === 'object' && err.name === 'TimeoutError') {
      throw new Error(`AI ตอบกลับช้าเกิน ${Math.round(timeoutMs / 1000)} วินาที กรุณาลองใหม่อีกครั้ง`);
    }
    throw err;
  }

  const rawText = await resp.text();
  if (!resp.ok) {
    let detail = rawText;
    try {
      const parsed = JSON.parse(rawText);
      detail = parsed?.error?.message || parsed?.message || rawText;
    } catch {
      // keep rawText
    }
    throw new Error(`AI Provider error (${resp.status}): ${detail}`);
  }

  const data = JSON.parse(rawText);
  const content = isAnthropic
    ? data?.content?.map((c) => c?.text || '').join('\n')
    : data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('AI Provider returned an empty response');
  }
  return content;
}

function tryImportLocalCredentials() {
  const envChecks = [
    {
      key: process.env.OPENAI_API_KEY,
      endpoint: 'https://api.openai.com/v1/chat/completions',
      model: 'gpt-4o-mini',
      source: 'OPENAI_API_KEY env',
    },
    {
      key: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
      endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      model: 'gemini-3.5-flash-lite',
      source: 'GEMINI_API_KEY env',
    },
  ];
  for (const item of envChecks) {
    if (item.key && String(item.key).trim()) {
      return {
        endpoint: item.endpoint,
        model: item.model,
        apiKey: String(item.key).trim(),
        authMode: 'env-import',
        source: item.source,
        accountEmail: null,
      };
    }
  }

  const candidates = [
    { file: path.join(os.homedir(), '.codex', 'auth.json'), label: 'Codex auth.json' },
    { file: path.join(os.homedir(), '.hermes', 'auth.json'), label: 'Hermes auth.json' },
  ];
  for (const c of candidates) {
    try {
      if (!fs.existsSync(c.file)) continue;
      const parsed = JSON.parse(fs.readFileSync(c.file, 'utf8'));
      const apiKey = parsed?.OPENAI_API_KEY || parsed?.apiKey || parsed?.token;
      if (apiKey && typeof apiKey === 'string') {
        return {
          endpoint: parsed?.endpoint || 'https://api.openai.com/v1/chat/completions',
          model: parsed?.model || 'gpt-4o-mini',
          apiKey,
          authMode: 'hermes-import',
          source: c.label,
          accountEmail: parsed?.email || null,
        };
      }
    } catch {
      // ignore unreadable file
    }
  }
  return null;
}

/**
 * Parse `lpstat -p -d` output into structured OS printer entries.
 * @param {string} stdout
 */
export function parseLpstatOutput(stdout) {
  let defaultName = null;
  const printers = [];
  const uriByName = new Map();
  let lastPrinter = null;

  for (const rawLine of String(stdout || '').split(/\r?\n/)) {
    const isIndented = /^\s+/.test(rawLine) && rawLine.trim().length > 0;
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('system default destination:')) {
      const name = line.slice('system default destination:'.length).trim();
      if (name) defaultName = name;
      lastPrinter = null;
      continue;
    }

    if (line.startsWith('device for ')) {
      const rest = line.slice('device for '.length);
      const colonIdx = rest.indexOf(':');
      if (colonIdx > 0) {
        const name = rest.slice(0, colonIdx).trim();
        const uri = rest.slice(colonIdx + 1).trim();
        if (name && uri) uriByName.set(name, uri);
      }
      lastPrinter = null;
      continue;
    }

    if (line.startsWith('printer ')) {
      const rest = line.slice('printer '.length);
      const match = rest.match(/^(\S+)\s*(.*)$/);
      if (!match) continue;
      const name = match[1];
      const detail = (match[2] || '').toLowerCase();
      let status = 'ready';
      if (detail.includes('now printing')) status = 'printing';
      else if (detail.includes('disabled')) status = 'disabled';
      else if (detail.includes('idle')) status = 'idle';
      lastPrinter = { name, status, detailText: detail };
      printers.push(lastPrinter);
      continue;
    }

    if (isIndented && lastPrinter) {
      lastPrinter.detailText = `${lastPrinter.detailText} ${line.toLowerCase()}`.trim();
    }
  }

  return printers.map((p) => {
    const detail = p.detailText || '';
    const hasOfflineHint =
      p.status === 'disabled' ||
      detail.includes('unable to locate') ||
      detail.includes('offline') ||
      detail.includes('unplugged') ||
      detail.includes('disconnected') ||
      detail.includes('not responding');
    return {
      name: p.name,
      status: hasOfflineHint ? 'offline' : p.status,
      online: !hasOfflineHint,
      statusReason: hasOfflineHint
        ? detail.includes('unable to locate')
          ? 'ไม่พบเครื่องพิมพ์ในเครือข่าย'
          : 'เครื่องพิมพ์ปิดอยู่หรือไม่พร้อมใช้งาน'
        : p.status === 'printing'
          ? 'กำลังพิมพ์'
          : 'พร้อมใช้งาน',
      uri: uriByName.get(p.name) || null,
      is_default: defaultName === p.name,
    };
  });
}

function checkTcpPort(host, port, timeoutMs = 700) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.on('connect', () => done(true));
    socket.on('error', () => done(false));
  });
}

async function discoverLiveDnssdNames() {
  try {
    const { stdout } = await execFileAsync('ippfind', ['-T', '1'], { timeout: 2500 });
    return String(stdout || '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((u) => {
        try {
          return decodeURIComponent(u).toLowerCase();
        } catch {
          return u.toLowerCase();
        }
      });
  } catch {
    return [];
  }
}

async function discoverOsPrinters() {
  if (process.platform === 'win32') {
    const { stdout } = await execFileAsync('powershell', [
      '-NoProfile',
      '-Command',
      'Get-Printer | Select-Object Name,PrinterStatus | ConvertTo-Json -Compress',
    ]);
    const parsed = JSON.parse(stdout || '[]');
    const items = Array.isArray(parsed) ? parsed : [parsed];
    return items
      .filter((p) => p && p.Name)
      .map((p) => {
        const rawStatus = String(p.PrinterStatus || 'ready').toLowerCase();
        const isOnline = !rawStatus.includes('offline') && !rawStatus.includes('error');
        return {
          name: String(p.Name),
          status: isOnline ? 'online' : 'offline',
          online: isOnline,
          statusReason: isOnline ? 'พร้อมใช้งาน' : 'เครื่องพิมพ์ออฟไลน์',
          is_default: false,
        };
      });
  }

  const { stdout } = await execFileAsync('lpstat', ['-p', '-d', '-v']);
  const parsed = parseLpstatOutput(stdout);
  const hasDnssd = parsed.some((p) => p.online && p.uri && p.uri.startsWith('dnssd://'));
  const liveDnssd = hasDnssd ? await discoverLiveDnssdNames() : [];

  return Promise.all(
    parsed.map(async (p) => {
      if (!p.online) {
        return {
          name: p.name,
          status: 'offline',
          online: false,
          statusReason: p.statusReason,
          is_default: p.is_default,
        };
      }
      const uri = String(p.uri || '');
      if (uri.startsWith('dnssd://')) {
        let decodedService = '';
        try {
          const withoutScheme = uri.slice('dnssd://'.length);
          const hostPart = withoutScheme.split('/')[0].split('._')[0];
          decodedService = decodeURIComponent(hostPart).toLowerCase();
        } catch {
          decodedService = '';
        }
        const matched =
          decodedService.length > 0 &&
          liveDnssd.some((entry) => entry.includes(decodedService));
        return {
          name: p.name,
          status: matched ? 'online' : 'offline',
          online: matched,
          statusReason: matched ? 'ออนไลน์ (เครือข่าย)' : 'ออฟไลน์ (ไม่พบในเครือข่าย)',
          is_default: p.is_default,
        };
      }
      if (/^(socket|ipp|ipps|lpd):\/\//i.test(uri)) {
        try {
          const u = new URL(uri);
          const port =
            Number(u.port) ||
            (uri.startsWith('socket://') ? 9100 : uri.startsWith('ipps://') ? 443 : uri.startsWith('lpd://') ? 515 : 631);
          const reachable = await checkTcpPort(u.hostname, port, 700);
          return {
            name: p.name,
            status: reachable ? 'online' : 'offline',
            online: reachable,
            statusReason: reachable ? `ออนไลน์ (${u.hostname})` : `ออฟไลน์ (${u.hostname} ไม่ตอบสนอง)`,
            is_default: p.is_default,
          };
        } catch {
          // fallback
        }
      }
      return {
        name: p.name,
        status: 'online',
        online: true,
        statusReason: p.statusReason || 'พร้อมใช้งาน',
        is_default: p.is_default,
      };
    }),
  );
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(body);
}

async function normalizeReferenceImage(imageData, mimeType = '', fileName = '') {
  const raw = String(imageData || '').trim();
  const match = raw.match(/^data:([^;]+);base64,(.+)$/);
  const detectedMime = (match ? match[1] : mimeType || 'image/png').toLowerCase();
  const base64Body = match ? match[2] : raw;
  const isHeic =
    detectedMime.includes('heic') ||
    detectedMime.includes('heif') ||
    detectedMime === 'application/octet-stream' ||
    /\.(heic|heif)$/i.test(fileName);
  const isLarge = base64Body.length > 1_600_000;

  if (!isHeic && !isLarge) {
    return {
      imageData: match ? raw : `data:${detectedMime};base64,${base64Body}`,
      mimeType: detectedMime,
    };
  }

  if (process.platform !== 'darwin') {
    if (isHeic) {
      throw new Error('ไฟล์ .heic/.heif รองรับการแปลงอัตโนมัติบน macOS เท่านั้น กรุณาแปลงเป็น PNG หรือ JPG ก่อนใช้งาน');
    }
    return {
      imageData: match ? raw : `data:${detectedMime};base64,${base64Body}`,
      mimeType: detectedMime,
    };
  }

  const ext = isHeic ? '.heic' : detectedMime.includes('png') ? '.png' : '.jpg';
  const id = crypto.randomUUID();
  const inPath = path.join(os.tmpdir(), `activelabel-in-${id}${ext}`);
  const outPath = path.join(os.tmpdir(), `activelabel-out-${id}.jpg`);
  try {
    fs.writeFileSync(inPath, Buffer.from(base64Body, 'base64'));
    await execFileAsync(
      'sips',
      ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', '-Z', '1600', inPath, '--out', outPath],
      { timeout: 15000 },
    );
    const outBuf = fs.readFileSync(outPath);
    return {
      imageData: `data:image/jpeg;base64,${outBuf.toString('base64')}`,
      mimeType: 'image/jpeg',
    };
  } catch (err) {
    if (isHeic) {
      throw new Error(`ไม่สามารถแปลงไฟล์ HEIC เป็น JPEG ได้: ${err?.message || err}`);
    }
    return {
      imageData: match ? raw : `data:${detectedMime};base64,${base64Body}`,
      mimeType: detectedMime,
    };
  } finally {
    try { fs.unlinkSync(inPath); } catch { /* ignore */ }
    try { fs.unlinkSync(outPath); } catch { /* ignore */ }
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

async function sendTcp9100(host, port, rawData) {
  const buf = Buffer.isBuffer(rawData) ? rawData : Buffer.from(rawData, 'utf8');
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port }, () => {
      socket.write(buf, () => {
        socket.end();
        resolve(buf.length);
      });
    });
    socket.setTimeout(5000, () => {
      socket.destroy(new Error(`TCP ${host}:${port} timed out`));
    });
    socket.on('error', reject);
  });
}

async function sendOsRaw(printerName, rawData) {
  const buf = Buffer.isBuffer(rawData) ? rawData : Buffer.from(rawData, 'utf8');
  return new Promise((resolve, reject) => {
    const child = execFile('lp', ['-d', printerName, '-o', 'raw'], (err) => {
      if (err) reject(err);
      else resolve(buf.length);
    });
    child.stdin?.write(buf);
    child.stdin?.end();
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.end();
    return;
  }

  try {
    if (req.method === 'GET' && req.url === '/api/health') {
      sendJson(res, 200, { ok: true, service: 'activelabel-printer-bridge' });
      return;
    }

    if (req.method === 'GET' && req.url === '/api/workspace') {
      sendJson(res, 200, loadWorkspaceState());
      return;
    }

    if (req.method === 'POST' && req.url === '/api/workspace') {
      const payload = await readJsonBody(req);
      const current = loadWorkspaceState();
      const versionsByDocId = { ...(current.versionsByDocId || {}) };
      if (payload.versionsForDoc && payload.versionsForDoc.docId && Array.isArray(payload.versionsForDoc.versions)) {
        const docId = String(payload.versionsForDoc.docId);
        versionsByDocId[docId] = payload.versionsForDoc.versions.slice(0, 30);
      } else if (payload.versionEntry && payload.versionEntry.docId) {
        const docId = String(payload.versionEntry.docId);
        const existingList = Array.isArray(versionsByDocId[docId]) ? versionsByDocId[docId] : [];
        const deduped = existingList.filter((v) => v.id !== payload.versionEntry.id);
        versionsByDocId[docId] = [payload.versionEntry, ...deduped].slice(0, 30);
      }
      const next = {
        activeDoc: payload.activeDoc !== undefined ? payload.activeDoc : current.activeDoc,
        recentJobs: Array.isArray(payload.recentJobs) ? payload.recentJobs : current.recentJobs,
        versionsByDocId,
      };
      saveWorkspaceState(next);
      sendJson(res, 200, next);
      return;
    }

    if (req.method === 'GET' && req.url === '/api/ai/status') {
      sendJson(res, 200, getAiStatusPayload());
      return;
    }

    if (req.method === 'POST' && req.url === '/api/ai/models') {
      const payload = await readJsonBody(req);
      const endpoint = normalizeChatEndpoint(payload.endpoint);
      const apiKey = String(payload.apiKey || aiConfig.apiKey || '').trim();
      if (!endpoint || !/^https?:\/\//i.test(endpoint)) {
        sendJson(res, 400, { error: 'กรุณาระบุ Endpoint URL ที่ถูกต้อง' });
        return;
      }
      if (!isLocalHttpEndpoint(endpoint) && !apiKey) {
        sendJson(res, 400, { error: 'กรุณากรอก API Key ก่อนดึงรายชื่อ Model' });
        return;
      }
      const modelsUrl = endpoint.replace(/\/chat\/completions$/i, '/models');
      const headers = {};
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const resp = await fetch(modelsUrl, { headers });
      const rawText = await resp.text();
      if (!resp.ok) {
        sendJson(res, 400, { error: `ไม่สามารถดึงรายชื่อ Model ได้ (${resp.status})` });
        return;
      }
      const parsed = JSON.parse(rawText);
      const list = Array.isArray(parsed?.data)
        ? parsed.data
            .map((m) => String(m?.id || '').replace(/^models\//, ''))
            .filter(Boolean)
        : [];
      sendJson(res, 200, { models: list });
      return;
    }

    if (req.method === 'POST' && req.url === '/api/ai/config') {
      const payload = await readJsonBody(req);
      if (!payload || Object.keys(payload).length === 0) {
        aiConfig = {
          configured: false,
          endpoint: '',
          model: '',
          apiKey: '',
          maxTokens: 1600,
          authMode: 'none',
          accountEmail: null,
          source: null,
          verified: false,
          latencyMs: null,
          maskedKey: null,
        };
        savePersistedAiConfig(null);
        sendJson(res, 200, getAiStatusPayload());
        return;
      }

      const endpoint = normalizeChatEndpoint(payload.endpoint);
      const model = String(payload.model || '').trim() || 'gemini-3.5-flash-lite';
      const apiKey = String(payload.apiKey || '').trim();

      if (isGeminiCliEndpoint(endpoint)) {
        ensureGeminiOAuthPersonalSetting();
        if (!hasGeminiOAuthCreds()) {
          sendJson(res, 400, {
            error: 'ยังไม่ได้ล็อกอินบัญชี Google กรุณากดปุ่มสีฟ้า "Login with Google (Gemini)" ด้านบนเพื่อล็อกอินก่อนครับ',
          });
          return;
        }
        aiConfig = {
          configured: true,
          endpoint: 'gemini-cli://local',
          model,
          apiKey: '',
          maxTokens: Number(payload.maxTokens) || 1600,
          authMode: 'gemini-cli',
          accountEmail: null,
          source: 'Gemini CLI (Google Account)',
        };
        sendJson(res, 200, getAiStatusPayload());
        return;
      }

      if (!endpoint || !/^https?:\/\//i.test(endpoint)) {
        sendJson(res, 400, { error: 'กรุณาระบุ Endpoint URL ที่ถูกต้อง (http:// หรือ https://)' });
        return;
      }
      if (!model) {
        sendJson(res, 400, { error: 'กรุณาระบุชื่อ Model เช่น gpt-4o-mini หรือ gemini-2.5-flash' });
        return;
      }
      if (!isLocalHttpEndpoint(endpoint) && !apiKey) {
        sendJson(res, 400, { error: 'กรุณาระบุ API Key สำหรับ Endpoint ภายนอก' });
        return;
      }

      const prevConfig = { ...aiConfig };
      aiConfig = {
        configured: true,
        endpoint,
        model,
        apiKey,
        maxTokens: Number(payload.maxTokens) || 1600,
        authMode: isLocalHttpEndpoint(endpoint) && !apiKey ? 'local-llm' : 'api-key',
        accountEmail: null,
        source: isLocalHttpEndpoint(endpoint) ? 'Local LLM' : 'API Key',
        verified: false,
        latencyMs: null,
        maskedKey: maskSecretKey(apiKey),
      };

      const startedAt = Date.now();
      try {
        await callConfiguredLlm(
          [{ role: 'user', content: 'OK' }],
          { maxTokens: 16, timeoutMs: 12000 },
        );
        aiConfig.verified = true;
        aiConfig.latencyMs = Date.now() - startedAt;
        savePersistedAiConfig(aiConfig);
        sendJson(res, 200, getAiStatusPayload());
      } catch (verifyErr) {
        const rawMsg = verifyErr instanceof Error ? verifyErr.message : String(verifyErr);
        // If chat completion timed out, still verify API key quickly via /models
        if (rawMsg.includes('ช้าเกิน') && !endpoint.includes('anthropic.com')) {
          try {
            const modelsUrl = endpoint.replace(/\/chat\/completions$/i, '/models');
            const mResp = await fetch(modelsUrl, {
              headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
              signal: AbortSignal.timeout(8000),
            });
            if (mResp.ok) {
              aiConfig.verified = true;
              aiConfig.latencyMs = Date.now() - startedAt;
              savePersistedAiConfig(aiConfig);
              sendJson(res, 200, getAiStatusPayload());
              return;
            }
          } catch {
            // fall through to error
          }
        }
        aiConfig = prevConfig;
        let friendly = rawMsg;
        if (rawMsg.includes('401') || rawMsg.includes('403') || rawMsg.toLowerCase().includes('api key')) {
          friendly = 'API Key ไม่ถูกต้องหรือไม่มีสิทธิ์ใช้งาน กรุณาตรวจสอบ Key อีกครั้ง';
        } else if (rawMsg.includes('ECONNREFUSED') || rawMsg.includes('fetch failed')) {
          friendly = isLocalHttpEndpoint(endpoint)
            ? `ไม่สามารถเชื่อมต่อ Local AI ที่ ${endpoint} (กรุณาเปิด Ollama ก่อน)`
            : `ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ AI ได้ (${rawMsg})`;
        }
        sendJson(res, 400, { error: friendly });
      }
      return;
    }

    if (req.method === 'POST' && req.url === '/api/ai/auth/import-local') {
      const imported = tryImportLocalCredentials();
      if (!imported) {
        sendJson(res, 404, {
          error: 'ไม่พบ OPENAI_API_KEY / GEMINI_API_KEY หรือไฟล์ auth ของ Hermes/Codex ในเครื่อง กรุณากรอก API Key หรือใช้ Ollama แทน',
        });
        return;
      }
      aiConfig = {
        configured: true,
        endpoint: imported.endpoint,
        model: imported.model,
        apiKey: imported.apiKey,
        maxTokens: 1600,
        authMode: imported.authMode,
        accountEmail: imported.accountEmail,
        source: imported.source,
      };
      sendJson(res, 200, getAiStatusPayload());
      return;
    }

    if (req.method === 'POST' && req.url === '/api/ai/auth/logout') {
      aiConfig = {
        configured: false,
        endpoint: '',
        model: '',
        apiKey: '',
        authMode: 'none',
        accountEmail: null,
        source: null,
        verified: false,
        latencyMs: null,
        maskedKey: null,
      };
      savePersistedAiConfig(null);
      sendJson(res, 200, getAiStatusPayload());
      return;
    }

    if (req.method === 'POST' && req.url === '/api/ai/auth/gemini/start') {
      ensureGeminiOAuthPersonalSetting();
      if (hasGeminiOAuthCreds()) {
        setGeminiCliConfigured();
        geminiAuthSession = {
          inProgress: false,
          completed: true,
          error: null,
          authUrl: null,
          child: null,
        };
        sendJson(res, 200, {
          completed: true,
          authUrl: null,
          status: getAiStatusPayload(),
        });
        return;
      }

      if (geminiAuthSession.child) {
        try {
          geminiAuthSession.child.kill();
        } catch {
          // ignore
        }
      }

      const bin = findGeminiCliBinary();
      geminiAuthSession = {
        inProgress: true,
        completed: false,
        error: null,
        authUrl: null,
        child: null,
      };

      const child = spawn(bin, ['-p', 'Reply with OK', '--output-format', 'json'], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      geminiAuthSession.child = child;
      let sentConfirm = false;

      const captureUrl = (chunk) => {
        const text = String(chunk || '');
        if (!sentConfirm && /Do you want to continue\?|\[Y\/n\]/i.test(text)) {
          sentConfirm = true;
          try {
            child.stdin.write('y\n');
          } catch {
            // ignore
          }
        }
        const match = text.match(/https:\/\/accounts\.google\.com\/[^\s"'<>]+/);
        if (match && !geminiAuthSession.authUrl) {
          geminiAuthSession.authUrl = match[0];
        }
      };
      let lastStderr = '';
      child.stdout.on('data', captureUrl);
      child.stderr.on('data', (chunk) => {
        captureUrl(chunk);
        lastStderr = (lastStderr + String(chunk || '')).slice(-800);
      });

      child.on('error', (err) => {
        if (geminiAuthSession.child !== child) return;
        geminiAuthSession.inProgress = false;
        geminiAuthSession.completed = true;
        geminiAuthSession.error =
          err && err.code === 'ENOENT'
            ? 'ยังไม่ได้ติดตั้ง Gemini CLI ในเครื่อง กรุณารัน npm install -g @google/gemini-cli'
            : String(err.message || err);
        geminiAuthSession.child = null;
      });

      child.on('close', (code) => {
        if (geminiAuthSession.child !== child) return;
        geminiAuthSession.inProgress = false;
        geminiAuthSession.completed = true;
        geminiAuthSession.child = null;
        if (hasGeminiOAuthCreds() || code === 0) {
          setGeminiCliConfigured();
          geminiAuthSession.error = null;
        } else if (!geminiAuthSession.error) {
          geminiAuthSession.error = lastStderr
            ? `การล็อกอิน Google ไม่สำเร็จ: ${lastStderr.trim()}`
            : `การล็อกอิน Google ไม่สำเร็จ (exit code ${code})`;
        }
      });

      await new Promise((r) => setTimeout(r, 1200));
      if (hasGeminiOAuthCreds()) {
        setGeminiCliConfigured();
        geminiAuthSession.inProgress = false;
        geminiAuthSession.completed = true;
      }

      sendJson(res, 200, {
        completed: geminiAuthSession.completed && !geminiAuthSession.error,
        authUrl: geminiAuthSession.authUrl,
        error: geminiAuthSession.error,
        status: getAiStatusPayload(),
      });
      return;
    }

    if (req.method === 'GET' && req.url === '/api/ai/auth/gemini/poll') {
      if (hasGeminiOAuthCreds() && !geminiAuthSession.completed) {
        setGeminiCliConfigured();
        geminiAuthSession.inProgress = false;
        geminiAuthSession.completed = true;
        geminiAuthSession.error = null;
      }
      sendJson(res, 200, {
        completed: geminiAuthSession.completed,
        authUrl: geminiAuthSession.authUrl,
        error: geminiAuthSession.error,
        status: getAiStatusPayload(),
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/api/ai/auth/openai/start') {
      sendJson(res, 400, {
        error: 'ChatGPT OAuth ยังไม่รองรับในโหมด Local Bridge กรุณาเลือก OpenAI API, Google Gemini API หรือ Ollama (Local) แล้วใส่ API Key แทนครับ',
      });
      return;
    }

    if (req.method === 'GET' && req.url === '/api/ai/auth/openai/poll') {
      sendJson(res, 200, {
        completed: true,
        error: 'ChatGPT OAuth ไม่พร้อมใช้งานในโหมด Local Bridge',
        status: getAiStatusPayload(),
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/api/ai/propose') {
      const payload = await readJsonBody(req);
      const prompt = String(payload.prompt || '').trim();
      const doc = payload.document || { revision: 0, width: 50, height: 30, objects: [] };
      const selectedId = payload.selectedId || null;

      if (!prompt) {
        sendJson(res, 400, { error: 'Prompt is required' });
        return;
      }

      if (!aiConfig.configured) {
        sendJson(res, 400, {
          error: 'ยังไม่ได้เชื่อมต่อ AI กรุณาไปที่ Settings & Privacy เพื่อเชื่อมต่อผู้ให้บริการ AI จริงก่อนใช้งานครับ',
        });
        return;
      }

      const now = new Date();
      const pad2 = (n) => String(n).padStart(2, '0');
      const yyyy = String(now.getFullYear());
      const yy = yyyy.slice(-2);
      const mm = pad2(now.getMonth() + 1);
      const dd = pad2(now.getDate());
      const currentDateInfo = {
        isoDate: `${yyyy}-${mm}-${dd}`,
        compactYYYYMMDD: `${yyyy}${mm}${dd}`,
        compactYYMMDD: `${yy}${mm}${dd}`,
        thaiDisplay: `${dd}/${mm}/${yyyy}`,
      };

      const systemPrompt = [
        'You are an assistant for activeLABEL Studio, a millimeter-based thermal label designer.',
        'Respond ONLY with a valid JSON object matching this schema:',
        '{ "message": "short Thai or English reply", "commands": [ ... ] }',
        'If the user is just greeting or asking a general question without editing the label, return "commands": [] and a friendly Thai reply in "message".',
        `Today's date context: ${JSON.stringify(currentDateInfo)}.`,
        'Important rules for Lot / Batch / MFG / EXP / Date fields:',
        '- NEVER invent old hardcoded dates (like 240501). Use today\'s date from currentDateInfo (e.g. LOT: ' + currentDateInfo.compactYYYYMMDD + ' or ' + currentDateInfo.compactYYMMDD + '-01) or attach dataBinding: { "sourceType": "datetime", "dateFormat": "YYYYMMDD", "prefix": "LOT: " }.',
        'Allowed commands:',
        '- { "op": "resize", "width": number_mm, "height": number_mm }',
        '- { "op": "setTitle", "title": string }',
        '- { "op": "add", "object": { "id": string, "name": string, "kind": "text"|"barcode"|"qrcode"|"rect"|"line", "x": mm, "y": mm, "width": mm, "height": mm, "content": string, "fontSize": integer_mm_min_1, "bold": boolean, "symbology": "code128"|"ean13"|"qr"|"datamatrix", "dataBinding"?: { "sourceType": "datetime"|"serialize", "dateFormat"?: "YYYYMMDD"|"DD/MM/YYYY"|"YYYY-MM-DD", "prefix"?: string, "suffix"?: string } } }',
        '- { "op": "update", "id": existing_object_id, "changes": { ...partial_fields } }',
        '- { "op": "remove", "id": existing_object_id }',
        'All coordinates and sizes are in millimeters (mm) within the label bounds.',
      ].join('\n');

      const userPrompt = JSON.stringify({
        prompt,
        selectedId,
        currentDate: currentDateInfo,
        document: {
          title: doc.title,
          width: doc.width,
          height: doc.height,
          objects: (doc.objects || []).map((o) => ({
            id: o.id,
            name: o.name,
            kind: o.kind,
            x: o.x,
            y: o.y,
            width: o.width,
            height: o.height,
            content: o.content,
            fontSize: o.fontSize,
            bold: o.bold,
            symbology: o.symbology,
          })),
        },
      });

      const llmText = await callConfiguredLlm(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        { jsonMode: true },
      );
      const parsed = extractJsonFromLlmText(llmText);
      const commands = sanitizeCommands(parsed.commands);
      const previewDoc = applyCommandsToDoc(doc, commands);
      const diff = buildProposalDiff(doc, commands);

      sendJson(res, 200, {
        id: crypto.randomUUID(),
        baseRevision: Number(doc.revision || 0),
        message: String(parsed.message || 'สร้างข้อเสนอแก้ไขฉลากจาก AI แล้ว'),
        commands,
        previewDoc,
        diff,
        source: 'model',
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/api/ai/prepare-image') {
      const payload = await readJsonBody(req);
      const prepared = await normalizeReferenceImage(
        String(payload.imageData || ''),
        String(payload.mimeType || ''),
        String(payload.fileName || ''),
      );
      sendJson(res, 200, prepared);
      return;
    }

    if (req.method === 'POST' && req.url === '/api/ai/reference') {
      const payload = await readJsonBody(req);
      const doc = payload.document || { revision: 0, width: 50, height: 30, objects: [] };
      const widthMm = Math.max(10, Number(payload.widthMm) || 50);
      const heightMm = Math.max(10, Number(payload.heightMm) || 30);
      const notes = payload.notes ? String(payload.notes) : '';

      if (!aiConfig.configured) {
        sendJson(res, 400, {
          error: 'ยังไม่ได้เชื่อมต่อ AI กรุณาไปที่ Settings & Privacy เพื่อเชื่อมต่อผู้ให้บริการ AI จริงก่อนวิเคราะห์รูปภาพครับ',
        });
        return;
      }

      const prepared = await normalizeReferenceImage(
        String(payload.imageData || ''),
        String(payload.mimeType || ''),
        String(payload.fileName || ''),
      );

      const existingIds = (doc.objects || []).map((o) => o.id).filter(Boolean);
      const systemPrompt = [
        'You are an expert assistant for activeLABEL Studio, a millimeter-based thermal label designer.',
        'Analyze the attached label reference image with extreme precision and generate activeLABEL Studio commands to recreate its exact layout, proportions, barcode, typography, bold/regular weights, and boxes/lines.',
        `Target label size: ${widthMm} mm × ${heightMm} mm.`,
        'Respond ONLY with a valid JSON object matching this schema:',
        '{ "message": "short Thai or English summary of the recreated label", "commands": [ ... ] }',
        'Allowed commands:',
        '- { "op": "resize", "width": number_mm, "height": number_mm }',
        '- { "op": "setTitle", "title": string }',
        '- { "op": "remove", "id": existing_object_id }',
        '- { "op": "add", "object": { "id": string, "name": string, "kind": "text"|"barcode"|"box"|"line", "x": mm, "y": mm, "width": mm, "height": mm, "content": string, "fontSize": integer_mm_min_1, "bold": boolean, "textAlign"?: "left"|"center"|"right", "autoSize"?: boolean, "symbology"?: "code128"|"ean13"|"qrcode"|"datamatrix", "showHumanReadable"?: boolean, "fontName"?: string } }',
        'Critical fidelity rules:',
        '1. Repeated labels in photo: If the photo shows a sheet or roll with multiple identical copies of the same label, recreate ONE single label unit cleanly scaled to fill the target widthMm × heightMm (unless the user explicitly asks for a multi-copy grid in Notes).',
        '2. Clear old objects first: If existing object IDs are provided, emit { "op": "remove", "id": ... } for each existing ID, then { "op": "resize", "width": widthMm, "height": heightMm }, then add the new objects.',
        '3. Barcode + custom text formatting: Look closely at the text under any barcode. If the text has mixed bold/regular parts (for example, "T50126" regular followed by "1185797" bold), extra symbols/boxes (like [S] or stacked digits), or specific alignment, set "showHumanReadable": false on the barcode object and create separate "text" (and "box") objects directly below the barcode at the exact x/y positions with accurate "bold": true vs "bold": false!',
        '4. If the barcode has simple uniform human-readable text directly below it, set "showHumanReadable": true (or omit it).',
        '5. Boxes / framed letters / badges (e.g. a square border around "S"): use { "kind": "box", "x": ..., "y": ..., "width": ..., "height": ... } plus a { "kind": "text", "textAlign": "center", "autoSize": false, ... } centered inside the box.',
        '6. QR codes: use kind: "barcode", symbology: "qrcode". Divider lines: use kind: "line".',
        '7. All coordinates (x, y) and sizes (width, height) are in millimeters (mm) within 0..widthMm and 0..heightMm. fontSize must be an integer >= 1 (in mm).',
      ].join('\n');

      const llmText = await callConfiguredLlm(
        [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: [
                  `Recreate this label (${widthMm}x${heightMm} mm).`,
                  existingIds.length > 0 ? `Existing object IDs to remove before recreating: ${JSON.stringify(existingIds)}.` : '',
                  notes ? `Notes: ${notes}` : '',
                ]
                  .filter(Boolean)
                  .join(' '),
              },
              {
                type: 'image_url',
                image_url: { url: prepared.imageData },
              },
            ],
          },
        ],
        { jsonMode: true, maxTokens: 2048, timeoutMs: 45000 },
      );
      const parsed = extractJsonFromLlmText(llmText);
      const commands = sanitizeCommands(parsed.commands);
      if (!commands.some((c) => c.op === 'resize')) {
        commands.unshift({ op: 'resize', width: widthMm, height: heightMm });
      }
      sendJson(res, 200, {
        id: crypto.randomUUID(),
        baseRevision: Number(doc.revision || 0),
        message: String(parsed.message || `วิเคราะห์รูปตัวอย่างและสร้างฉลาก ${widthMm} × ${heightMm} mm แล้ว`),
        commands,
        previewDoc: applyCommandsToDoc(doc, commands),
        diff: buildProposalDiff(doc, commands),
        source: 'model',
      });
      return;
    }

    if (req.method === 'GET' && req.url === '/api/printers') {
      const printers = await discoverOsPrinters();
      sendJson(res, 200, printers);
      return;
    }

    if (req.method === 'POST' && req.url === '/api/datasource/sqlite') {
      const payload = await readJsonBody(req);
      const dbPath = String(payload.dbPath || '').trim();
      const query = String(payload.query || '').trim();
      if (!dbPath || !query) {
        sendJson(res, 400, { error: 'Both dbPath and SQL query are required' });
        return;
      }
      if (!/^(select|with|pragma)\b/i.test(query)) {
        sendJson(res, 400, { error: 'Only read-only SELECT / PRAGMA / WITH queries are permitted' });
        return;
      }
      const { stdout } = await execFileAsync('sqlite3', ['-readonly', '-json', dbPath, query]);
      const parsed = JSON.parse(stdout || '[]');
      const items = Array.isArray(parsed) ? parsed : [];
      const colSet = new Set();
      const rows = items.map((item) => {
        const rec = {};
        for (const [k, v] of Object.entries(item || {})) {
          colSet.add(k);
          rec[k] = v === null || v === undefined ? '' : String(v);
        }
        return rec;
      });
      sendJson(res, 200, { columns: Array.from(colSet), rows });
      return;
    }

    if (req.method === 'POST' && req.url === '/api/datasource/http') {
      const payload = await readJsonBody(req);
      const url = String(payload.url || '').trim();
      if (!/^https?:\/\//i.test(url)) {
        sendJson(res, 400, { error: 'Valid http:// or https:// URL required' });
        return;
      }
      const resp = await fetch(url);
      if (!resp.ok) {
        sendJson(res, resp.status, { error: `Upstream HTTP ${resp.status}` });
        return;
      }
      const body = await resp.text();
      sendJson(res, 200, { body });
      return;
    }

    if (req.method === 'POST' && req.url === '/api/print/native') {
      const payload = await readJsonBody(req);
      const { buffer, commandPreview, stats } = buildThermalJob(payload);
      let bytesSent = buffer.length;

      if (payload.transport === 'lan') {
        if (!payload.host) {
          sendJson(res, 400, { error: 'Missing LAN printer IP address' });
          return;
        }
        bytesSent = await sendTcp9100(payload.host, Number(payload.port || 9100), buffer);
      } else if (payload.transport === 'os_raw' && payload.printerName) {
        bytesSent = await sendOsRaw(payload.printerName, buffer);
      }

      sendJson(res, 200, {
        ok: true,
        language: payload.language || 'zpl',
        mode: payload.mode || 'bitmap',
        transport: payload.transport || 'preview',
        bytesSent,
        commandPreview,
        stats,
      });
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
});

if (import.meta.url === `file://${process.argv[1]}`) {
  server.listen(PORT, HOST, () => {
    console.log(`activeLABEL printer bridge listening on http://${HOST}:${PORT}`);
  });
}
