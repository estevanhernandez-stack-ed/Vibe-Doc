'use strict';

// The plugin's skills run the engine from npm. A bare `npx <package>` keeps
// whatever version is already in the npx cache, so a fixed engine would not
// reach anyone who ran an older one. Every command an agent or a pipeline runs
// therefore names the exact version this package ships as.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PLUGIN = path.resolve(__dirname, '..');
const REPO = path.resolve(PLUGIN, '..', '..');
const read = (file) => fs.readFileSync(file, 'utf8');
const pkg = JSON.parse(read(path.join(PLUGIN, 'package.json')));

function markdown(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return markdown(full);
    return entry.name.endsWith('.md') ? [full] : [];
  });
}

test('plugin.json and package.json carry the same version', () => {
  assert.equal(JSON.parse(read(path.join(PLUGIN, '.claude-plugin', 'plugin.json'))).version, pkg.version);
});

test('every engine command in the skills, the commands and the action names this version', () => {
  const files = [
    ...markdown(path.join(PLUGIN, 'skills')),
    ...markdown(path.join(PLUGIN, 'commands')),
    path.join(REPO, 'action', 'action.yml'),
    path.join(REPO, 'action', 'README.md'),
  ];
  const wrong = [];
  let seen = 0;
  for (const file of files) {
    for (const match of read(file).matchAll(/(?:npx|npm install -g) (@?[\w-]+\/[\w-]+)(@[\w.-]+)?/g)) {
      seen += 1;
      if (match[1] !== pkg.name || match[2] !== `@${pkg.version}`) {
        wrong.push(`${path.relative(REPO, file)}: ${match[0]}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
  assert.ok(seen >= 25, `expected the skills to run the engine in many places, saw ${seen}`);
});
