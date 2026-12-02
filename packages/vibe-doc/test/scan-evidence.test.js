'use strict';

// A scaffold nobody has filled is not documentation. Generating scaffolds and
// re-scanning must not raise coverage; filling one must.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeProject, removeProject, vibeDoc, readGenerated, readState } = require('./helpers');

function gapFor(state, docType) {
  const gap = state.gapReport.gaps.find((g) => g.docType === docType);
  assert.ok(gap, `the gap report has no entry for ${docType}`);
  return gap;
}

/** Replace every NEEDS INPUT comment with prose, the way a user fills a scaffold. */
function fillScaffold(dir, docType) {
  const file = path.join(dir, 'docs', 'generated', `${docType}.md`);
  const filled = fs
    .readFileSync(file, 'utf8')
    .replace(/<!-- NEEDS INPUT:[\s\S]*?-->/g, 'Written by a person who knows the project.');
  assert.ok(!filled.includes('NEEDS INPUT'), 'the fixture fill left a marker behind');
  fs.writeFileSync(file, filled, 'utf8');
}

describe('a plugin repo with no README, install guide, changelog, threat model or runbook', () => {
  const SCAFFOLDED = ['readme', 'install-guide', 'changelog-contributing', 'threat-model', 'runbook'];
  let dir;
  let baseline;
  let afterScaffolds;
  let afterFill;

  before(() => {
    dir = makeProject({
      '.claude-plugin/plugin.json': JSON.stringify({ name: 'foo', version: '0.1.0', description: 'A plugin' }),
      'commands/foo.md': '---\ndescription: foo\n---\n\nDo foo.\n',
      'skills/foo/SKILL.md': '---\nname: foo\ndescription: foo\n---\n\nDo foo.\n',
      LICENSE: 'MIT\n',
    });

    vibeDoc(dir, ['scan']);
    baseline = readState(dir);

    // The generate SKILL's own line: both formats, nothing filled in.
    for (const docType of SCAFFOLDED) {
      vibeDoc(dir, ['generate', docType, '--format', 'both']);
      assert.match(readGenerated(dir, docType), /NEEDS INPUT/, `${docType} scaffold has markers to fill`);
    }
    vibeDoc(dir, ['scan']);
    afterScaffolds = readState(dir);

    fillScaffold(dir, 'install-guide');
    vibeDoc(dir, ['scan']);
    afterFill = readState(dir);
  });

  after(() => removeProject(dir));

  test('the scaffolded docs start out missing', () => {
    for (const docType of SCAFFOLDED) {
      assert.equal(gapFor(baseline, docType).found, 0, `${docType} has evidence before anything was generated`);
    }
  });

  test('generating scaffolds and re-scanning does not raise coverage', () => {
    assert.deepEqual(
      {
        coveragePercent: afterScaffolds.gapReport.summary.coveragePercent,
        docsCovered: afterScaffolds.gapReport.summary.docsCovered,
        docsPartial: afterScaffolds.gapReport.summary.docsPartial,
        docsMissing: afterScaffolds.gapReport.summary.docsMissing,
      },
      {
        coveragePercent: baseline.gapReport.summary.coveragePercent,
        docsCovered: baseline.gapReport.summary.docsCovered,
        docsPartial: baseline.gapReport.summary.docsPartial,
        docsMissing: baseline.gapReport.summary.docsMissing,
      }
    );
    for (const docType of SCAFFOLDED) {
      assert.equal(gapFor(afterScaffolds, docType).found, 0, `an unfilled ${docType} scaffold counts as evidence`);
    }
  });

  test('the gap report says each one exists as an unfilled scaffold', () => {
    for (const docType of SCAFFOLDED) {
      const { rationale } = gapFor(afterScaffolds, docType);
      assert.match(rationale, /unfilled scaffold/i, `${docType}: ${rationale}`);
      assert.ok(rationale.includes(`docs/generated/${docType}.md`), `${docType}: ${rationale}`);
    }
    assert.doesNotMatch(gapFor(afterScaffolds, 'adr').rationale, /scaffold/i, 'adr was never generated');

    const report = vibeDoc(dir, ['report']).stdout;
    assert.match(report, /Unfilled scaffold/, 'the report command shows it');
  });

  test('filling one scaffold raises coverage, and only that doc counts', () => {
    assert.ok(
      afterFill.gapReport.summary.coveragePercent > baseline.gapReport.summary.coveragePercent,
      `coverage ${baseline.gapReport.summary.coveragePercent}% -> ${afterFill.gapReport.summary.coveragePercent}%`
    );
    const installGuide = gapFor(afterFill, 'install-guide');
    assert.ok(installGuide.found > 0, 'the filled install guide is evidence');
    assert.equal(installGuide.missing, 0);
    assert.doesNotMatch(installGuide.rationale, /scaffold/i);

    for (const docType of SCAFFOLDED.filter((d) => d !== 'install-guide')) {
      assert.equal(gapFor(afterFill, docType).found, 0, `${docType} is still an unfilled scaffold`);
    }
  });
});
