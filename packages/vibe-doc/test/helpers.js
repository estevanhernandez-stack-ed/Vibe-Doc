'use strict';

// Shared helpers for the engine tests. Every test drives the built CLI
// (dist/index.js) against a synthetic project in a temp directory, which is
// the code path a user gets from the SKILLs' npx lines.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const CLI = path.resolve(__dirname, '..', 'dist', 'index.js');

let seq = 0;

/**
 * Write a synthetic project and return its directory.
 * The directory name uses digits only after a fixed prefix: the engine still
 * matches keywords against the whole absolute path, so a random suffix could
 * change what a scan reports.
 */
function makeProject(files) {
  const dir = path.join(os.tmpdir(), `vd-fx-${process.pid}-${++seq}`);
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  return dir;
}

function removeProject(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

/** Run the built CLI from inside the project and return the raw result. */
function runVibeDoc(dir, args) {
  const env = { ...process.env, NO_UPDATE_NOTIFIER: '1' };
  delete env.API_BASE_URL;
  delete env.NODE_ENV;
  delete env.VIBE_DOC_VERBOSE;
  return spawnSync(process.execPath, [CLI, ...args], { cwd: dir, env, encoding: 'utf8' });
}

/** Run the built CLI from inside the project and require exit 0. */
function vibeDoc(dir, args) {
  const result = runVibeDoc(dir, args);
  assert.equal(
    result.status,
    0,
    `vibe-doc ${args.join(' ')} exited ${result.status}\n${result.stdout}\n${result.stderr}`
  );
  return result;
}

function readGenerated(dir, docType) {
  return fs.readFileSync(path.join(dir, 'docs', 'generated', `${docType}.md`), 'utf8');
}

/** The state file a scan or generate leaves in the project. */
function readState(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, '.vibe-doc', 'state.json'), 'utf8'));
}

/** Split a generated doc into its `## ` sections: { heading: body }. */
function sections(markdown) {
  const out = {};
  let current = null;
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^## (.+)$/.exec(line);
    if (heading) {
      current = heading[1].trim();
      out[current] = '';
    } else if (current !== null) {
      out[current] += `${line}\n`;
    }
  }
  return out;
}

const MARKER = /<!-- NEEDS INPUT:[\s\S]*?-->/;

/** The section's NEEDS INPUT comment, or null when the section has none. */
function markerOf(sectionBody) {
  const found = MARKER.exec(sectionBody || '');
  return found ? found[0] : null;
}

/** What the section says outside HTML comments. */
function visibleText(sectionBody) {
  return (sectionBody || '').replace(/<!--[\s\S]*?-->/g, '').trim();
}

module.exports = {
  makeProject,
  removeProject,
  runVibeDoc,
  vibeDoc,
  readGenerated,
  readState,
  sections,
  markerOf,
  visibleText,
};
