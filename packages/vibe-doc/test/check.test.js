'use strict';

// `check` is the CI gate. Through engine 0.8.0 it could never pass once a doc
// was generated: it handed git a date where git expects a revision, git failed,
// and every doc was reported stale.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { makeProject, removeProject, runVibeDoc, vibeDoc, readState } = require('./helpers');

const IDENTITY = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false'];

function git(dir, args, env = {}) {
  return execFileSync('git', [...IDENTITY, ...args], {
    cwd: dir,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function emptyCommits(dir, count, env) {
  for (let i = 0; i < count; i++) git(dir, ['commit', '-q', '--allow-empty', '-m', `c${i}`], env);
}

function fillAll(dir, docTypes) {
  for (const docType of docTypes) {
    const file = path.join(dir, 'docs', 'generated', `${docType}.md`);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/<!-- NEEDS INPUT[\s\S]*?-->/g, 'Filled.'));
  }
}

describe('check on a web project', () => {
  const OLD = { GIT_AUTHOR_DATE: '2020-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z' };
  let dir;
  let shallow;
  let required;

  before(() => {
    dir = makeProject({
      'package.json': JSON.stringify({ name: 'acme', version: '1.0.0', dependencies: { express: '^4.0.0' } }),
      'src/index.js': "require('express')();\n",
    });
    git(dir, ['init', '-q']);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'init'], OLD);
    // History from before the docs existed must never make them stale.
    emptyCommits(dir, 24, OLD);
    vibeDoc(dir, ['scan', '.']);
    required = readState(dir).gapReport.gaps.filter((g) => g.tier === 'required').map((g) => g.docType);
    assert.ok(required.length > 0, 'the fixture needs at least one required doc');
  });

  after(() => {
    removeProject(dir);
    if (shallow) removeProject(shallow);
  });

  test('fails and lists the docs that were never generated', () => {
    const result = runVibeDoc(dir, ['check', '.']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, new RegExp(`Missing \\(${required.length}\\)`));
  });

  test('fails on scaffolds nobody filled, and does not call them stale', () => {
    for (const docType of required) vibeDoc(dir, ['generate', docType, '.', '--format', 'md']);
    const result = runVibeDoc(dir, ['check', '.']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, new RegExp(`Unfilled[^\\n]*\\(${required.length}\\)`));
    assert.doesNotMatch(result.stdout, /Stale/);
  });

  test('passes once the docs are filled in', () => {
    fillAll(dir, required);
    const result = runVibeDoc(dir, ['check', '.']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /present, filled in and current/);
    assert.doesNotMatch(result.stderr, /Failed to check staleness/);
  });

  test('fails when the threshold of later commits is reached, and not before', () => {
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'docs']);
    emptyCommits(dir, 18);
    assert.equal(runVibeDoc(dir, ['check', '.']).status, 0, '19 commits are under the default of 20');
    emptyCommits(dir, 1);
    const result = runVibeDoc(dir, ['check', '.']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Stale - 20 or more commits/);
    assert.equal(runVibeDoc(dir, ['check', '.', '--threshold', '50']).status, 0);
  });

  test('in a shallow clone it fails with the fix, since the count proves nothing', () => {
    shallow = `${dir}-9`;
    fs.rmSync(shallow, { recursive: true, force: true });
    git(path.dirname(dir), ['clone', '-q', '--depth', '1', pathToFileURL(dir).href, shallow]);
    const result = runVibeDoc(shallow, ['check', '.']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /shallow clone/);
    assert.match(result.stderr, /fetch-depth: 0/);
  });
});
