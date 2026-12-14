'use strict';
// Core sync logic: no VS Code dependency, so it also runs from the command line:
//   node sync.js [--dry-run] [--file <path>] [provider ...]
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_FILE = path.join(os.homedir(), 'Library', 'Application Support', 'Code', 'User', 'chatLanguageModels.json');
const DEFAULTS = { toolCalling: true, vision: false, contextWindow: 128000, maxOutputTokens: 16384 };

function modelsUrl(chatUrl) {
  return chatUrl.replace(/\/chat\/completions\/?$/, '') + '/models';
}

async function fetchRemote(group, timeoutMs) {
  const tpl = group.models && group.models[0];
  if (!tpl || !tpl.url) throw new Error(`${group.name}: no existing model to take url/headers from`);
  const res = await fetch(modelsUrl(tpl.url), {
    headers: { Accept: 'application/json', ...(tpl.requestHeaders || {}) },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${group.name}: GET /models HTTP ${res.status}`);
  const body = await res.json();
  const list = Array.isArray(body) ? body : body.data;
  if (!Array.isArray(list) || list.length === 0) throw new Error(`${group.name}: /models returned no models`);
  return list;
}

function pick(...vals) {
  return vals.find((v) => v !== undefined && v !== null);
}

function buildModels(group, remote, { exclude = [], defaults = {} } = {}) {
  const tpl = group.models[0];
  const local = new Map(group.models.map((m) => [m.id, m]));
  const excludeRe = exclude.map((p) => new RegExp(p));
  const d = { ...DEFAULTS, ...defaults };
  const out = [];
  const seen = new Set();
  for (const r of remote) {
    if (!r || typeof r.id !== 'string' || seen.has(r.id)) continue;
    if (excludeRe.some((re) => re.test(r.id))) continue;
    seen.add(r.id);
    const cur = local.get(r.id) || {};
    const cap = r.capabilities || {};
    out.push({
      ...cur,
      id: r.id,
      name: cur.name || r.id,
      url: tpl.url,
      toolCalling: pick(cap.tools, cur.toolCalling, d.toolCalling),
      vision: pick(cap.vision, cur.vision, d.vision),
      contextWindow: pick(r.context_length, cap.contextWindow, cur.contextWindow, d.contextWindow),
      maxOutputTokens: pick(r.max_completion_tokens, cap.maxOutput, cur.maxOutputTokens, d.maxOutputTokens),
      ...(tpl.requestHeaders ? { requestHeaders: tpl.requestHeaders } : {}),
    });
  }
  const added = out.filter((m) => !local.has(m.id)).map((m) => m.id);
  const removed = [...local.keys()].filter((id) => !seen.has(id));
  const updated = out.filter((m) => local.has(m.id) && JSON.stringify(m) !== JSON.stringify(local.get(m.id))).map((m) => m.id);
  return { models: out, added, removed, updated };
}

/**
 * Sync the named provider groups. Each group keeps its url/headers (taken from its first model);
 * the model list is replaced by the endpoint's /models. A provider that fails is left untouched.
 */
async function sync({ file = DEFAULT_FILE, providers, exclude, defaults, timeoutMs = 15000, dryRun = false } = {}) {
  const text = fs.readFileSync(file, 'utf8');
  const config = JSON.parse(text);
  if (!Array.isArray(config)) throw new Error(`${file}: expected a JSON array`);
  const results = [];
  for (const group of config) {
    if (providers && providers.length && !providers.includes(group.name)) continue;
    if (!Array.isArray(group.models)) continue;
    try {
      const remote = await fetchRemote(group, timeoutMs);
      const r = buildModels(group, remote, { exclude, defaults });
      group.models = r.models;
      results.push({ name: group.name, ok: true, total: r.models.length, added: r.added, removed: r.removed, updated: r.updated });
    } catch (e) {
      results.push({ name: group.name, ok: false, error: e.message || String(e) });
    }
  }
  const next = JSON.stringify(config, null, 2) + '\n';
  const changed = next !== text;
  if (changed && !dryRun) {
    const mode = fs.statSync(file).mode & 0o777;
    fs.writeFileSync(file + '.model-sync.bak', text, { mode });
    const tmp = file + '.model-sync.tmp';
    fs.writeFileSync(tmp, next, { mode });
    fs.renameSync(tmp, file);
  }
  return { file, changed, written: changed && !dryRun, results };
}

module.exports = { sync, buildModels, modelsUrl, DEFAULT_FILE };

if (require.main === module) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const fi = args.indexOf('--file');
  const file = fi >= 0 ? args[fi + 1] : DEFAULT_FILE;
  const providers = args.filter((a, i) => !a.startsWith('--') && !(fi >= 0 && i === fi + 1));
  sync({ file, providers, dryRun })
    .then((r) => {
      for (const p of r.results) {
        if (!p.ok) console.log(`✗ ${p.name}: ${p.error}`);
        else console.log(`✓ ${p.name}: ${p.total} models, +${p.added.length} -${p.removed.length} ~${p.updated.length}` +
          (p.added.length ? `\n    added: ${p.added.join(', ')}` : '') +
          (p.removed.length ? `\n    removed: ${p.removed.join(', ')}` : ''));
      }
      console.log(r.written ? `written: ${r.file} (backup .model-sync.bak)` : r.changed ? 'dry run: not written' : 'no changes');
    })
    .catch((e) => { console.error(e.message || e); process.exit(1); });
}
