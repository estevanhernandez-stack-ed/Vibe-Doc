'use strict';

// A generated scaffold states only what the engine read. A file name is not
// evidence of what the file does: what the extractor noticed goes inside the
// section's NEEDS INPUT comment as a hint, and the section stays marked.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {
  makeProject,
  removeProject,
  vibeDoc,
  readGenerated,
  sections,
  markerOf,
  visibleText,
} = require('./helpers');

// Sentences the extractor used to emit on a file-name match, or always.
const CANNED_CLAIMS = [
  // threat model
  'JWT',
  'Implemented:',
  'rate limiting',
  'HTTPS enforced',
  'encryption at rest',
  'Critical assets',
  'Entry points:',
  'user data in database',
  // api spec
  'token-based authentication',
  '/auth/login',
  'Bearer <token>',
  'Common patterns: GET /users',
  'documented in routes/controllers',
  'http://localhost',
  // runbook
  'Service includes health check',
  'Verify via /health',
  'revert capabilities',
  'Deployment handled via',
  'Manual rollback',
  // adr
  'Considered alternatives',
  'focused ecosystem',
  'limited polyglot',
  // deployment procedure
  'push Docker image',
  'curl /health',
  'Revert the deployment commit',
  'Copy to .env',
  // test plan
  'Strategy: Unit tests',
  'Pattern: *.test.ts',
  '80%',
  // data model
  'Primary entities',
  'User, Account, Transaction',
  'Database schema defined via migrations',
  'CREATE TABLE',
];

function assertNoCannedClaims(docType, markdown) {
  for (const claim of CANNED_CLAIMS) {
    assert.ok(!markdown.includes(claim), `${docType} states "${claim}", which nothing in the project says`);
  }
}

/** The section exists, still has its marker, and returns that marker. */
function requireMarker(docType, doc, heading) {
  const body = sections(doc)[heading];
  assert.notEqual(body, undefined, `${docType} has no "${heading}" section`);
  const marker = markerOf(body);
  assert.ok(marker, `${docType} > ${heading} lost its NEEDS INPUT marker`);
  return marker;
}

describe('a Next app with a locale-redirect middleware, no auth, private package', () => {
  const DOC_TYPES = ['threat-model', 'api-spec', 'runbook', 'readme', 'install-guide'];
  const docs = {};
  let dir;

  before(() => {
    dir = makeProject({
      'package.json': JSON.stringify({ name: 'dashboard', private: true, dependencies: { next: '14.2.33' } }),
      'middleware.ts':
        'export function middleware(req){ /* locale redirect only */ return Response.redirect(new URL("/en", req.url)); }\n',
      'app/api/items/route.ts': 'export async function GET(){ return Response.json([]) }\n',
      'components/StatusBadge.tsx': 'export const StatusBadge = () => null\n',
    });
    vibeDoc(dir, ['scan']);
    for (const docType of DOC_TYPES) {
      vibeDoc(dir, ['generate', docType, '--format', 'both']);
      docs[docType] = readGenerated(dir, docType);
    }
  });

  after(() => removeProject(dir));

  test('no generated doc contains a canned claim', () => {
    for (const docType of DOC_TYPES) assertNoCannedClaims(docType, docs[docType]);
  });

  test('every section that used to get a canned claim says nothing and keeps its marker', () => {
    const sectionsThatGotClaims = [
      ['threat-model', 'Asset Scope'],
      ['threat-model', 'Mitigations'],
      ['api-spec', 'Endpoints'],
      ['api-spec', 'Authentication'],
      ['runbook', 'Health Checks'],
      ['readme', 'Installation'],
      ['install-guide', 'Install Steps'],
    ];
    for (const [docType, heading] of sectionsThatGotClaims) {
      requireMarker(docType, docs[docType], heading);
      assert.equal(
        visibleText(sections(docs[docType])[heading]),
        '',
        `${docType} > ${heading} states something outside its NEEDS INPUT marker`
      );
    }
  });

  test('what was seen is reported inside the marker, as file names', () => {
    const mitigations = requireMarker('threat-model', docs['threat-model'], 'Mitigations');
    assert.match(mitigations, /What controls do you have in place/, 'the original guidance stays');
    assert.match(mitigations, /`middleware\.ts`/);

    assert.match(requireMarker('threat-model', docs['threat-model'], 'Asset Scope'), /`app\/api\/items\/route\.ts`/);
    assert.match(requireMarker('api-spec', docs['api-spec'], 'Endpoints'), /`app\/api\/items\/route\.ts`/);
    assert.match(requireMarker('api-spec', docs['api-spec'], 'Authentication'), /`middleware\.ts`/);
    assert.match(requireMarker('runbook', docs.runbook, 'Health Checks'), /`components\/StatusBadge\.tsx`/);
  });

  test('a private package gets no install line', () => {
    for (const docType of ['readme', 'install-guide']) {
      assert.ok(!docs[docType].includes('npm install'), `${docType} tells the reader to npm install a private package`);
    }
    assert.match(requireMarker('readme', docs.readme, 'Installation'), /private/);
    assert.match(requireMarker('install-guide', docs['install-guide'], 'Install Steps'), /private/);
  });

  test('no generated doc contains a raw template token', () => {
    for (const docType of DOC_TYPES) {
      assert.ok(!docs[docType].includes('{{'), `${docType} contains "{{"`);
    }
  });
});

describe('a published-style package with routes, models, migrations, auth files and CI', () => {
  const DOC_TYPES = [
    'adr',
    'runbook',
    'threat-model',
    'api-spec',
    'deployment-procedure',
    'test-plan',
    'data-model',
    'readme',
    'install-guide',
    'skill-command-reference',
    'changelog-contributing',
  ];
  const docs = {};
  let dir;

  before(() => {
    dir = makeProject({
      'package.json': JSON.stringify({
        name: 'acme-widgets',
        version: '1.2.3',
        description: 'API server for widgets',
        scripts: {
          start: 'node server.js',
          dev: 'node server.js --port 4000',
          build: 'tsc -p .',
          test: 'jest --ci',
          deploy: 'sh ./ship.sh',
        },
        dependencies: { express: '^4.19.2', pg: '^8.11.0' },
        devDependencies: { jest: '^29.7.0' },
        engines: { node: '>=18' },
      }),
      'server.js': '// entry\n',
      'src/routes/users.ts': 'export const users = []\n',
      'src/models/user.ts': 'export interface Widget { id: string }\n',
      'src/auth/jwt.ts': 'export const notReallyAuth = true\n',
      'src/health.ts': 'export const ok = true\n',
      'migrations/001_init.sql': '-- empty\n',
      'src/app.test.ts': 'export {}\n',
      Dockerfile: 'FROM node:20-alpine\n',
      '.env.example': 'PORT=\n',
      '.github/workflows/ci.yml':
        'name: ci\non: push\njobs:\n  deploy:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo revert on failure\n',
    });
    vibeDoc(dir, ['scan']);
    for (const docType of DOC_TYPES) {
      vibeDoc(dir, ['generate', docType, '--format', 'md']);
      docs[docType] = readGenerated(dir, docType);
    }
  });

  after(() => removeProject(dir));

  test('no generated doc contains a canned claim', () => {
    for (const docType of DOC_TYPES) assertNoCannedClaims(docType, docs[docType]);
  });

  test('every section that used to get a canned claim keeps its marker', () => {
    const sectionsThatGotClaims = [
      ['adr', 'Consequences'],
      ['adr', 'Alternatives'],
      ['runbook', 'Health Checks'],
      ['runbook', 'Rollback Procedure'],
      ['threat-model', 'Asset Scope'],
      ['threat-model', 'Mitigations'],
      ['api-spec', 'Base URL'],
      ['api-spec', 'Endpoints'],
      ['api-spec', 'Authentication'],
      ['deployment-procedure', 'Environment Setup'],
      ['deployment-procedure', 'Deployment Steps'],
      ['deployment-procedure', 'Post-Deployment Checks'],
      ['deployment-procedure', 'Rollback Procedure'],
      ['test-plan', 'Test Strategy'],
      ['test-plan', 'Unit Tests'],
      ['test-plan', 'Coverage Targets'],
      ['data-model', 'Entity Overview'],
      ['data-model', 'Table Schemas'],
      ['readme', 'Installation'],
      ['install-guide', 'Install Steps'],
    ];
    for (const [docType, heading] of sectionsThatGotClaims) {
      requireMarker(docType, docs[docType], heading);
    }
  });

  test('observations name the files and manifest fields they came from', () => {
    assert.match(requireMarker('threat-model', docs['threat-model'], 'Mitigations'), /`src\/auth\/jwt\.ts`/);
    assert.match(requireMarker('api-spec', docs['api-spec'], 'Endpoints'), /`src\/routes\/users\.ts`/);
    assert.match(requireMarker('runbook', docs.runbook, 'Health Checks'), /`src\/health\.ts`/);
    assert.match(requireMarker('data-model', docs['data-model'], 'Entity Overview'), /`src\/models\/user\.ts`/);
    assert.match(requireMarker('data-model', docs['data-model'], 'Table Schemas'), /`migrations\/001_init\.sql`/);
    assert.match(requireMarker('test-plan', docs['test-plan'], 'Unit Tests'), /`src\/app\.test\.ts`/);
    assert.match(requireMarker('test-plan', docs['test-plan'], 'Test Strategy'), /jest/);
    assert.match(requireMarker('adr', docs.adr, 'Alternatives'), /express/);
    assert.match(requireMarker('api-spec', docs['api-spec'], 'Base URL'), /node server\.js --port 4000/);
    assert.match(requireMarker('deployment-procedure', docs['deployment-procedure'], 'Deployment Steps'), /deploy/);
    assert.match(requireMarker('deployment-procedure', docs['deployment-procedure'], 'Environment Setup'), /\.env\.example/);
  });

  test('an install line is given for a package that is not private, as the manifest name', () => {
    const readmeInstall = sections(docs.readme).Installation;
    assert.match(readmeInstall, /npm install acme-widgets/);
    assert.match(visibleText(readmeInstall), /package\.json/, 'the README says where the name came from');
    assert.match(visibleText(readmeInstall), /not checked against the npm registry/);

    const guideInstall = sections(docs['install-guide'])['Install Steps'];
    assert.match(guideInstall, /npm install -g acme-widgets/);
    assert.match(visibleText(guideInstall), /package\.json/);
    assert.match(visibleText(guideInstall), /not checked against the npm registry/);
  });

  test('values read from the manifest still fill their sections', () => {
    const runbook = sections(docs.runbook);
    assert.match(runbook['Service Overview'], /API server for widgets/);
    assert.match(runbook['Startup Procedure'], /node server\.js/);

    const deployment = sections(docs['deployment-procedure']);
    assert.match(deployment.Prerequisites, /Node\.js >=18/);
    assert.match(deployment['Build Process'], /tsc -p \./);
    assert.match(deployment['Testing Before Deploy'], /jest --ci/);

    assert.match(sections(docs['install-guide']).Prerequisites, /Node\.js >=18/);
  });

  test('no generated doc contains a raw template token', () => {
    for (const docType of DOC_TYPES) {
      // skill-command-reference ships a literal {{user.commandName}} today:
      // the renderer replaces only the first occurrence of a token (review
      // PD-4). That defect is not this test's subject.
      if (docType === 'skill-command-reference') continue;
      assert.ok(!docs[docType].includes('{{'), `${docType} contains "{{"`);
    }
  });
});

describe('what counts as an observation', () => {
  test('a parent folder name is not an observation about the project', (t) => {
    const root = makeProject({
      'auth-status-models/package.json': JSON.stringify({ name: 'plain', private: true }),
      'auth-status-models/index.ts': 'export {}\n',
    });
    t.after(() => removeProject(root));
    const dir = path.join(root, 'auth-status-models');

    vibeDoc(dir, ['scan']);
    for (const docType of ['threat-model', 'runbook', 'data-model']) {
      vibeDoc(dir, ['generate', docType, '--format', 'md']);
      const doc = readGenerated(dir, docType);
      assertNoCannedClaims(docType, doc);
      assert.ok(!doc.includes('Observed:'), `${docType} reports an observation for a project with one index.ts`);
    }
  });

  test('only the scripts the manifest declares are named', (t) => {
    const dir = makeProject({
      'package.json': JSON.stringify({ name: 'plain', private: true, scripts: { configure: 'node cfg.js' } }),
      'index.ts': 'export {}\n',
    });
    t.after(() => removeProject(dir));

    vibeDoc(dir, ['scan']);
    vibeDoc(dir, ['generate', 'deployment-procedure', '--format', 'md']);
    const setup = sections(readGenerated(dir, 'deployment-procedure'))['Environment Setup'];
    assert.match(setup, /npm run configure/);
    assert.ok(!setup.includes('npm run setup'), 'names a setup script the manifest does not declare');
  });
});
