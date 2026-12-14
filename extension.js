'use strict';
const vscode = require('vscode');
const path = require('path');
const { sync } = require('./sync');

let timer;
let running = false;
let output;

function settings() {
  const c = vscode.workspace.getConfiguration('modelSync');
  return {
    providers: c.get('providers', ['9router', 'magpie']),
    intervalMinutes: c.get('intervalMinutes', 60),
    filePath: c.get('filePath', ''),
    exclude: c.get('exclude', []),
    defaults: c.get('defaults', {}),
  };
}

function configFile(context) {
  const s = settings();
  if (s.filePath) return s.filePath;
  // globalStorageUri = <User>/globalStorage/<extension id>
  return path.join(context.globalStorageUri.fsPath, '..', '..', 'chatLanguageModels.json');
}

async function runSync(context, { silent }) {
  if (running) return;
  running = true;
  try {
    const s = settings();
    const r = await sync({ file: configFile(context), providers: s.providers, exclude: s.exclude, defaults: s.defaults });
    const lines = r.results.map((p) => p.ok
      ? `${p.name}: ${p.total} models (+${p.added.length} −${p.removed.length} ~${p.updated.length})`
      : `${p.name}: failed: ${p.error}`);
    output.appendLine(`[${new Date().toLocaleString()}] ${r.written ? 'written' : 'no changes'}: ${r.file}`);
    for (const p of r.results) {
      output.appendLine('  ' + (p.ok ? `${p.name}: ${p.total} models` : `${p.name}: ${p.error}`));
      if (p.ok && p.added.length) output.appendLine(`    added: ${p.added.join(', ')}`);
      if (p.ok && p.removed.length) output.appendLine(`    removed: ${p.removed.join(', ')}`);
    }
    const failed = r.results.some((p) => !p.ok);
    if (r.written) {
      const pick = await vscode.window.showInformationMessage(`Model Sync: ${lines.join('; ')}`, 'Reload Window', 'Details');
      if (pick === 'Reload Window') vscode.commands.executeCommand('workbench.action.reloadWindow');
      if (pick === 'Details') output.show();
    } else if (failed) {
      if (!silent) vscode.window.showWarningMessage(`Model Sync: ${lines.join('; ')}`, 'Details').then((p) => p && output.show());
    } else if (!silent) {
      vscode.window.showInformationMessage(`Model Sync: up to date (${lines.join('; ')})`);
    }
  } catch (e) {
    output.appendLine(`error: ${e.stack || e}`);
    if (!silent) vscode.window.showErrorMessage(`Model Sync failed: ${e.message || e}`);
  } finally {
    running = false;
  }
}

function schedule(context) {
  clearInterval(timer);
  const m = settings().intervalMinutes;
  if (m > 0) timer = setInterval(() => runSync(context, { silent: true }), m * 60 * 1000);
}

function activate(context) {
  output = vscode.window.createOutputChannel('Model Sync');
  context.subscriptions.push(
    output,
    vscode.commands.registerCommand('modelSync.sync', () => runSync(context, { silent: false })),
    vscode.commands.registerCommand('modelSync.openFile', () => vscode.window.showTextDocument(vscode.Uri.file(configFile(context)))),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('modelSync.intervalMinutes')) schedule(context); }),
    { dispose: () => clearInterval(timer) },
  );
  schedule(context);
  runSync(context, { silent: true });
}

function deactivate() {
  clearInterval(timer);
}

module.exports = { activate, deactivate };
