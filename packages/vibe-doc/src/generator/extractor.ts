/**
 * Artifact Data Extractor
 * Maps scan inventory data to template section tokens
 * Extracts rich context from project artifacts to pre-populate templates
 *
 * Rule: a value states only what was read (a manifest field, text copied from
 * a file). A file name, or a word found in a workflow file, is not evidence of
 * what the project does. Those observations go to `hints`: the renderer writes
 * each one inside its section's NEEDS INPUT comment and keeps the section
 * marked as needing input.
 */

import * as fs from 'fs';
import * as path from 'path';
import { VibedocState } from '../state/schema';
import { logger } from '../utils/logger';

interface PackageJson {
  name?: string;
  private?: boolean;
  description?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  engines?: Record<string, string>;
  main?: string;
  entry?: string;
}

/**
 * Try to read and parse package.json
 */
function readPackageJson(projectPath: string): PackageJson | null {
  try {
    const pkgPath = path.join(projectPath, 'package.json');
    if (!fs.existsSync(pkgPath)) return null;
    const content = fs.readFileSync(pkgPath, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    logger.debug('Failed to read package.json', { error });
    return null;
  }
}

/**
 * Try to read CLAUDE.md for context
 */
function readClaudeMd(projectPath: string): string {
  try {
    // Search in common locations
    const locations = [
      path.join(projectPath, 'CLAUDE.md'),
      path.join(projectPath, 'docs', 'CLAUDE.md'),
      path.join(projectPath, '.claude', 'CLAUDE.md'),
    ];

    for (const loc of locations) {
      if (fs.existsSync(loc)) {
        return fs.readFileSync(loc, 'utf-8');
      }
    }
  } catch (error) {
    logger.debug('Failed to read CLAUDE.md', { error });
  }
  return '';
}

/**
 * Try to read Dockerfile for deployment info
 */
function readDockerfile(projectPath: string): string {
  try {
    const dockerPath = path.join(projectPath, 'Dockerfile');
    if (!fs.existsSync(dockerPath)) return '';
    return fs.readFileSync(dockerPath, 'utf-8');
  } catch (error) {
    logger.debug('Failed to read Dockerfile', { error });
    return '';
  }
}

/**
 * Try to read GitHub Actions workflow for CI/CD
 */
function readWorkflow(projectPath: string): string {
  try {
    const workflowDir = path.join(projectPath, '.github', 'workflows');
    if (!fs.existsSync(workflowDir)) return '';
    
    const files = fs.readdirSync(workflowDir);
    const yamlFiles = files.filter(f => f.endsWith('.yml') || f.endsWith('.yaml'));
    
    if (yamlFiles.length === 0) return '';
    
    // Read first workflow file
    const workflowPath = path.join(workflowDir, yamlFiles[0]);
    return fs.readFileSync(workflowPath, 'utf-8');
  } catch (error) {
    logger.debug('Failed to read workflow', { error });
    return '';
  }
}

/**
 * Paths relative to the project root, with forward slashes.
 * A path outside the root is returned unchanged.
 */
function relativePaths(projectPath: string, files: string[]): string[] {
  return files.map((f) => {
    const rel = path.relative(projectPath, f);
    return rel.startsWith('..') || path.isAbsolute(rel) ? f : rel.replace(/\\/g, '/');
  });
}

/**
 * Source files whose project-relative path matches a name pattern.
 * Names only: no file content is read, so the result is an observation.
 */
function sourceFilesNamedLike(state: VibedocState, projectPath: string, pattern: RegExp): string[] {
  return relativePaths(projectPath, state.artifactInventory.categories.sourceCode.files).filter((f) =>
    pattern.test(f.toLowerCase())
  );
}

/**
 * List files for a hint: up to five names, then a count of the rest.
 */
function listFiles(files: string[]): string {
  const shown = files.slice(0, 5).map((f) => `\`${f}\``).join(', ');
  return files.length > 5 ? `${shown} and ${files.length - 5} more` : shown;
}

/**
 * Hint for a file-name match: says what the names contain and that nothing
 * was read.
 */
function fileNameHint(files: string[], words: string): string {
  return `file paths containing ${words}: ${listFiles(files)} (names only, contents not read).`;
}

/**
 * Install section for npm-style manifests. A private package gets no install
 * line. Otherwise the line is given as the manifest's package name, which was
 * not checked against the npm registry.
 */
function describeInstall(
  pkg: PackageJson | null,
  command: string,
  section: string,
  extracted: Record<string, string>,
  hints: Record<string, string>
): void {
  if (!pkg?.name) return;
  if (pkg.private) {
    hints[section] = `package.json marks \`${pkg.name}\` as private, so no install command is given.`;
    return;
  }
  extracted[section] =
    `\`package.json\` declares the package name \`${pkg.name}\`. ` +
    `That name was not checked against the npm registry. If the package is published under it:\n\n` +
    `\`\`\`bash\n${command} ${pkg.name}\n\`\`\``;
  hints[section] =
    `package.json declares the name \`${pkg.name}\` and does not mark it private; ` +
    `whether it is published was not checked.`;
}

/**
 * Extract Runbook sections
 */
function extractRunbook(
  projectPath: string,
  state: VibedocState,
  hints: Record<string, string>
): Record<string, string> {
  const pkg = readPackageJson(projectPath);
  const claude = readClaudeMd(projectPath);
  const dockerfile = readDockerfile(projectPath);
  const workflow = readWorkflow(projectPath);

  const result: Record<string, string> = {};

  // service-overview: from package.json description and CLAUDE.md
  if (pkg?.description) {
    result['service-overview'] = pkg.description;
  } else if (claude) {
    const lines = claude.split('\n').slice(0, 5).join(' ');
    result['service-overview'] = lines.trim();
  }

  // startup-procedure: from package.json scripts
  if (pkg?.scripts) {
    const scripts = [];
    if (pkg.scripts.start) scripts.push(`npm start: ${pkg.scripts.start}`);
    if (pkg.scripts.dev) scripts.push(`npm dev: ${pkg.scripts.dev}`);
    if (pkg.scripts['server:start']) scripts.push(`npm server:start: ${pkg.scripts['server:start']}`);
    
    if (scripts.length > 0) {
      result['startup-procedure'] = scripts.join('\n\n');
    }
  }

  // health-checks: file names only, so a hint and never a claim
  const healthFiles = sourceFilesNamedLike(state, projectPath, /health|liveness|readiness|ping|status/);
  if (healthFiles.length > 0) {
    hints['health-checks'] = fileNameHint(healthFiles, 'health, liveness, readiness, ping or status');
  }

  // common-issues: from git patterns (fix/hotfix commits are rare, but we note this)
  if (state.artifactInventory.gitStats.totalCommits > 10) {
    result['common-issues'] = 
      `Based on ${state.artifactInventory.gitStats.totalCommits} commits, check git log for frequent fixes: ` +
      `git log --oneline | grep -E "^(fix|hotfix):" | head -10`;
  }

  // rollback-procedure: none of these signals is a procedure, so hints only
  const rollbackSeen: string[] = [];
  if (workflow && workflow.includes('revert')) {
    rollbackSeen.push('a workflow file under `.github/workflows` contains the word "revert"');
  }
  if (dockerfile) {
    rollbackSeen.push('a `Dockerfile` exists at the project root');
  }
  if (pkg?.scripts?.deploy) {
    rollbackSeen.push(`package.json declares a \`deploy\` script: \`${pkg.scripts.deploy}\``);
  }
  if (rollbackSeen.length > 0) {
    hints['rollback-procedure'] = `${rollbackSeen.join('; ')}.`;
  }

  // escalation-path: from CLAUDE.md team context
  if (claude && claude.includes('on-call')) {
    const onCallMatch = claude.match(/on[- ]call[:\s]+([^\n]+)/i);
    if (onCallMatch) {
      result['escalation-path'] = onCallMatch[1];
    }
  }

  return result;
}

/**
 * Extract ADR sections
 */
function extractADR(
  projectPath: string,
  state: VibedocState,
  hints: Record<string, string>
): Record<string, string> {
  const claude = readClaudeMd(projectPath);
  const result: Record<string, string> = {};

  // context: from CLAUDE.md or architecture notes
  if (claude) {
    const contextMatch = claude.match(/^#+\s+(?:Architecture|Context|Background)([\s\S]*?)(?=^#+|$)/m);
    if (contextMatch) {
      result['context'] = contextMatch[1].trim().slice(0, 500);
    } else {
      result['context'] = claude.slice(0, 300);
    }
  }

  // decision: from architecture docs or CLAUDE.md
  if (claude && claude.includes('decision')) {
    const decisionMatch = claude.match(/(?:decision|chose|selected)[:\s]+([^\n]+)/i);
    if (decisionMatch) {
      result['decision'] = decisionMatch[1];
    }
  }

  // consequences: the detected stack is an observation, not a consequence
  const languages = state.artifactInventory.gitStats.mainLanguages;
  if (languages.length > 0) {
    hints['consequences'] = `languages detected from package manifests: ${languages.join(', ')}.`;
  }

  // alternatives: declared dependencies say what was chosen, not what was weighed
  const pkg = readPackageJson(projectPath);
  const dependencies = Object.entries(pkg?.dependencies ?? {}).slice(0, 3);
  if (dependencies.length > 0) {
    hints['alternatives'] =
      `package.json declares these dependencies (first ${dependencies.length}): ` +
      `${dependencies.map(([name, version]) => `\`${name}@${version}\``).join(', ')}.`;
  }

  return result;
}

/**
 * Extract Deployment Procedure sections
 */
function extractDeploymentProcedure(
  projectPath: string,
  state: VibedocState,
  hints: Record<string, string>
): Record<string, string> {
  const pkg = readPackageJson(projectPath);
  const dockerfile = readDockerfile(projectPath);
  const workflow = readWorkflow(projectPath);
  const result: Record<string, string> = {};

  // prerequisites: from package.json engines and Dockerfile
  const prereqs = [];
  if (pkg?.engines?.node) {
    prereqs.push(`Node.js ${pkg.engines.node}`);
  }
  if (pkg?.engines?.npm) {
    prereqs.push(`npm ${pkg.engines.npm}`);
  }
  if (dockerfile && dockerfile.includes('FROM')) {
    const fromMatch = dockerfile.match(/FROM\s+([^\n]+)/);
    if (fromMatch) {
      prereqs.push(`Docker base: ${fromMatch[1]}`);
    }
  }
  
  if (prereqs.length > 0) {
    result['prerequisites'] = prereqs.join('\n');
  }

  // build-process: from package.json scripts
  if (pkg?.scripts) {
    const buildScripts = [];
    if (pkg.scripts.build) buildScripts.push(`1. npm run build: ${pkg.scripts.build}`);
    if (pkg.scripts.compile) buildScripts.push(`1. npm run compile: ${pkg.scripts.compile}`);
    if (pkg.scripts['install']) buildScripts.push(`2. npm install dependencies`);
    if (pkg.scripts.test) buildScripts.push(`3. npm test: ${pkg.scripts.test}`);
    
    if (buildScripts.length > 0) {
      result['build-process'] = buildScripts.join('\n');
    }
  }

  // environment-setup: a file that exists (unread) is a hint; declared scripts
  // are stated as what the manifest declares
  if (fs.existsSync(path.join(projectPath, '.env.example'))) {
    hints['environment-setup'] = 'a `.env.example` file exists at the project root (contents not read).';
  } else if (pkg?.scripts?.setup || pkg?.scripts?.configure) {
    const scripts = pkg.scripts;
    const declared = ['setup', 'configure'].filter((name) => scripts[name]);
    result['environment-setup'] = declared
      .map((name) => `package.json declares a \`${name}\` script. Run: npm run ${name}`)
      .join('\n\n');
  }

  // testing-before-deploy: from test scripts
  if (pkg?.scripts?.test || pkg?.scripts?.['test:ci']) {
    const testCmd = pkg.scripts['test:ci'] || pkg.scripts.test;
    result['testing-before-deploy'] = `Run: ${testCmd}`;
  }

  // deployment-steps: a word in a workflow file is a hint, not the steps
  if (workflow) {
    if (workflow.includes('deploy')) {
      hints['deployment-steps'] = 'a workflow file under `.github/workflows` contains the word "deploy".';
    }
  }

  // post-deployment-checks: file names only, so a hint and never a claim
  const checkFiles = sourceFilesNamedLike(state, projectPath, /health|status|ping/);
  if (checkFiles.length > 0) {
    hints['post-deployment-checks'] = fileNameHint(checkFiles, 'health, status or ping');
  }

  // rollback-procedure: a declared script is stated; a word in a workflow file is a hint
  if (pkg?.scripts?.rollback) {
    result['rollback-procedure'] = `Run: npm run rollback`;
  } else if (workflow && workflow.includes('revert')) {
    hints['rollback-procedure'] = 'a workflow file under `.github/workflows` contains the word "revert".';
  }

  return result;
}

/**
 * Extract API Spec sections
 */
function extractAPISpec(
  projectPath: string,
  state: VibedocState,
  hints: Record<string, string>
): Record<string, string> {
  const pkg = readPackageJson(projectPath);
  const result: Record<string, string> = {};

  // base-url: no host or port is ever read, so the manifest fields that
  // prompted the old guess are reported as a hint
  if (pkg?.description && /api|server/i.test(pkg.description)) {
    hints['base-url'] = pkg.scripts?.dev
      ? `the package.json description mentions an API or a server, and it declares a \`dev\` script: \`${pkg.scripts.dev}\`.`
      : 'the package.json description mentions an API or a server; no host or port was read.';
  } else if (process.env.API_BASE_URL) {
    result['base-url'] = process.env.API_BASE_URL;
  }

  // endpoints: file names only, so a hint and never a claim
  const routeFiles = sourceFilesNamedLike(state, projectPath, /routes?|controllers?|handlers?/);
  if (routeFiles.length > 0) {
    hints['endpoints'] = fileNameHint(routeFiles, 'route, controller or handler');
  }

  // authentication: file names only, so a hint and never a claim
  const authFiles = sourceFilesNamedLike(state, projectPath, /auth|middleware|jwt|passport/);
  if (authFiles.length > 0) {
    hints['authentication'] = fileNameHint(authFiles, 'auth, middleware, jwt or passport');
  }

  return result;
}

/**
 * Extract Test Plan sections
 */
function extractTestPlan(
  projectPath: string,
  state: VibedocState,
  hints: Record<string, string>
): Record<string, string> {
  const pkg = readPackageJson(projectPath);
  const result: Record<string, string> = {};

  // test-strategy: a declared framework is not a strategy, so a hint
  const testFramework = ['jest', 'vitest', 'mocha', 'playwright'].find((name) => pkg?.devDependencies?.[name]);
  if (testFramework) {
    hints['test-strategy'] =
      `package.json devDependencies declare \`${testFramework}@${pkg?.devDependencies?.[testFramework]}\`.`;
  }

  // unit-tests: file names only, so a hint and never a claim
  const testFiles = relativePaths(projectPath, state.artifactInventory.categories.tests.files);
  if (testFiles.length > 0) {
    hints['unit-tests'] =
      `${testFiles.length} file(s) named like tests (*.test.* or *.spec.*): ${listFiles(testFiles)} ` +
      `(names only, contents not read).`;
  }

  // coverage-targets: only a threshold the manifest declares
  const declaredLines = (pkg as any)?.jest?.coverageThreshold?.global?.lines;
  if (typeof declaredLines === 'number') {
    result['coverage-targets'] =
      `package.json declares a Jest coverage threshold of ${declaredLines}% lines ` +
      `(\`jest.coverageThreshold.global.lines\`).`;
  }

  return result;
}

/**
 * Extract Data Model sections
 */
function extractDataModel(
  projectPath: string,
  state: VibedocState,
  hints: Record<string, string>
): Record<string, string> {
  const result: Record<string, string> = {};

  // entity-overview: file names only, so a hint and never a claim
  const modelFiles = sourceFilesNamedLike(state, projectPath, /models?|schema|entities?/);
  if (modelFiles.length > 0) {
    hints['entity-overview'] = fileNameHint(modelFiles, 'model, schema, entity or entities');
  }

  // table-schemas: file names only, so a hint and never a claim
  const migrationFiles = sourceFilesNamedLike(state, projectPath, /migrations?|sql|schema/);
  if (migrationFiles.length > 0) {
    hints['table-schemas'] = fileNameHint(migrationFiles, 'migration, sql or schema');
  }

  return result;
}

/**
 * Extract Threat Model sections
 */
function extractThreatModel(
  projectPath: string,
  state: VibedocState,
  hints: Record<string, string>
): Record<string, string> {
  const claude = readClaudeMd(projectPath);
  const result: Record<string, string> = {};

  // asset-scope: file names only, so a hint and never a claim
  const apiFiles = sourceFilesNamedLike(state, projectPath, /routes?|controllers?|endpoints?/);
  const dataFiles = sourceFilesNamedLike(state, projectPath, /database|db|sql|model|schema/);
  const assetsSeen: string[] = [];
  if (apiFiles.length > 0) {
    assetsSeen.push(fileNameHint(apiFiles, 'route, controller or endpoint'));
  }
  if (dataFiles.length > 0) {
    assetsSeen.push(fileNameHint(dataFiles, 'database, db, sql, model or schema'));
  }
  if (assetsSeen.length > 0) {
    hints['asset-scope'] = assetsSeen.join(' Also ');
  }

  // mitigations: a file named like auth or middleware says nothing about the
  // controls in place, so a hint and never a claim
  const authFiles = sourceFilesNamedLike(state, projectPath, /auth|middleware|jwt|passport|validate/);
  if (authFiles.length > 0) {
    hints['mitigations'] = fileNameHint(authFiles, 'auth, middleware, jwt, passport or validate');
  }

  return result;
}

/**
 * Extract data for README template.
 * Pulls project name and description from package.json when available.
 */
function extractReadme(
  projectPath: string,
  _state: VibedocState,
  hints: Record<string, string>
): Record<string, string> {
  const pkg = readPackageJson(projectPath);
  const extracted: Record<string, string> = {};
  if (pkg?.name) {
    extracted.projectName = pkg.name;
  }
  if (pkg?.description) {
    extracted.tagline = pkg.description;
    extracted.overview = pkg.description;
  }
  // An install command only for a package the manifest does not mark private
  describeInstall(pkg, 'npm install', 'installation', extracted, hints);
  return extracted;
}

/**
 * Extract data for Install Guide template.
 * Uses package.json engines field for Node version prerequisites.
 */
function extractInstallGuide(
  projectPath: string,
  _state: VibedocState,
  hints: Record<string, string>
): Record<string, string> {
  const pkg = readPackageJson(projectPath);
  const extracted: Record<string, string> = {};
  const prereqParts: string[] = [];

  if (pkg?.engines?.node) {
    prereqParts.push(`- Node.js ${pkg.engines.node}`);
  }
  if (pkg?.engines && Object.keys(pkg.engines).length > 0) {
    for (const [engine, version] of Object.entries(pkg.engines)) {
      if (engine !== 'node') {
        prereqParts.push(`- ${engine} ${version}`);
      }
    }
  }
  if (prereqParts.length > 0) {
    extracted.prerequisites = prereqParts.join('\n');
  }
  describeInstall(pkg, 'npm install -g', 'installSteps', extracted, hints);
  return extracted;
}

/**
 * Extract data for Skill/Command Reference template.
 * Lists SKILL.md files and commands/*.md files from the documentation inventory.
 */
function extractSkillCommandReference(
  _projectPath: string,
  state: VibedocState
): Record<string, string> {
  const extracted: Record<string, string> = {};
  const docFiles = state.artifactInventory?.categories?.documentation?.files ?? [];

  const normalizedDocs = docFiles.map((f) => f.replace(/\\/g, '/'));
  const skillFiles = normalizedDocs.filter((f) => /\/skills\/[^/]+\/SKILL\.md$/i.test(f));
  const commandFiles = normalizedDocs.filter((f) => /\/commands\/[^/]+\.md$/i.test(f));

  if (skillFiles.length > 0) {
    const skillNames = skillFiles.map((f) => {
      const match = f.match(/\/skills\/([^/]+)\//);
      return match ? `- \`${match[1]}\`` : null;
    }).filter(Boolean);
    extracted.skillList = skillNames.join('\n');
  }

  if (commandFiles.length > 0) {
    const commandNames = commandFiles.map((f) => {
      const name = path.basename(f, '.md');
      return `- \`/${name}\``;
    });
    extracted.commandList = commandNames.join('\n');
  }

  return extracted;
}

/**
 * Extract data for Changelog/Contributing template.
 * Minimal — the template is mostly user-filled.
 */
function extractChangelogContributing(
  _projectPath: string,
  _state: VibedocState
): Record<string, string> {
  return {};
}

/**
 * Main extraction function - maps doc type to specific extractor
 *
 * Returns the values read for each section. Observations that are not
 * answers (see the rule at the top of this file) are written to `hints`,
 * keyed by section name, for the renderer to place in NEEDS INPUT comments.
 */
export function extractDataForDocType(
  docType: string,
  state: VibedocState,
  projectPath: string = process.cwd(),
  hints: Record<string, string> = {}
): Record<string, string> {
  logger.info('Extracting data for doc type', { docType });

  try {
    let extracted: Record<string, string> = {};

    switch (docType) {
      case 'runbook':
        extracted = extractRunbook(projectPath, state, hints);
        break;
      case 'adr':
        extracted = extractADR(projectPath, state, hints);
        break;
      case 'deployment-procedure':
        extracted = extractDeploymentProcedure(projectPath, state, hints);
        break;
      case 'api-spec':
        extracted = extractAPISpec(projectPath, state, hints);
        break;
      case 'test-plan':
        extracted = extractTestPlan(projectPath, state, hints);
        break;
      case 'data-model':
        extracted = extractDataModel(projectPath, state, hints);
        break;
      case 'threat-model':
        extracted = extractThreatModel(projectPath, state, hints);
        break;
      case 'readme':
        extracted = extractReadme(projectPath, state, hints);
        break;
      case 'install-guide':
        extracted = extractInstallGuide(projectPath, state, hints);
        break;
      case 'skill-command-reference':
        extracted = extractSkillCommandReference(projectPath, state);
        break;
      case 'changelog-contributing':
        extracted = extractChangelogContributing(projectPath, state);
        break;
      default:
        logger.warn('Unknown doc type for extraction', { docType });
        extracted = {};
    }

    logger.debug('Data extraction complete', {
      docType,
      sectionsExtracted: Object.keys(extracted).length,
    });

    return extracted;
  } catch (error) {
    logger.error('Extraction failed', { docType, error });
    return {};
  }
}
