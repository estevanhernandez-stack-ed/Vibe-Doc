/**
 * Tier Assigner Module
 * Assesses gaps based on breadcrumb searches and requirement analysis
 */

import * as fs from 'fs';
import { ArtifactInventory } from '../state/schema';
import { logger } from '../utils/logger';
import { DocRequirement, Tier } from './matrix';
import { getBreadcrumbs, Breadcrumb } from './breadcrumbs';

export interface Gap {
  docType: string;
  tier: Tier;
  category: string;
  artifactsScanned: number;
  found: number;
  missing: number;
  rationale: string;
}

/**
 * Assess documentation gaps based on artifact inventory
 */
export function assessGaps(
  requirements: DocRequirement[],
  inventory: ArtifactInventory,
  breadcrumbs: Map<string, Breadcrumb>
): Gap[] {
  const gaps: Gap[] = [];
  const allArtifactText = buildArtifactSearchSpace(inventory);
  const artifactsScanned =
    inventory.categories.sourceCode.count +
    inventory.categories.documentation.count +
    inventory.categories.configuration.count;
  const unfilledScaffolds = findUnfilledScaffolds(inventory);

  for (const req of requirements) {
    const breadcrumb = breadcrumbs.get(req.docType);
    if (!breadcrumb) {
      logger.warn('No breadcrumbs for doc type', { docType: req.docType });
      continue;
    }

    const { found, missing } = searchForDocumentationEvidence(breadcrumb, inventory, unfilledScaffolds);

    const gap: Gap = {
      docType: req.docType,
      tier: req.tier,
      category: req.category,
      artifactsScanned,
      found,
      missing,
      rationale: buildGapRationale(
        req.tier,
        found,
        missing,
        breadcrumb,
        hasUnfilledScaffold(unfilledScaffolds, req.docType)
      ),
    };

    gaps.push(gap);
  }

  return gaps;
}

const GENERATED_DIR = '/docs/generated/';
export const NEEDS_INPUT_MARKER = /<!--\s*NEEDS INPUT/;

/**
 * Key for a generated doc: its path with forward slashes, lower case, and no
 * extension, so `runbook.md` and the `runbook.docx` written beside it share one.
 */
function scaffoldKey(filePath: string): string {
  return filePath.replace(/\\/g, '/').toLowerCase().replace(/\.[^./]+$/, '');
}

/**
 * Scaffolds nobody has filled: a Markdown file under docs/generated/ that
 * still carries a NEEDS INPUT marker. Returns their keys.
 *
 * This is the only file content the gap analyzer reads, and it reads it only
 * for files under docs/generated/. A file that cannot be read is treated as
 * before (it counts if its path matches).
 */
function findUnfilledScaffolds(inventory: ArtifactInventory): Set<string> {
  const unfilled = new Set<string>();

  for (const file of inventory.categories.documentation.files) {
    const normalized = file.replace(/\\/g, '/').toLowerCase();
    if (!normalized.includes(GENERATED_DIR) || !normalized.endsWith('.md')) continue;

    try {
      if (NEEDS_INPUT_MARKER.test(fs.readFileSync(file, 'utf-8'))) {
        unfilled.add(scaffoldKey(file));
      }
    } catch (error) {
      logger.debug('Could not read generated doc', { file, error: String(error) });
    }
  }

  return unfilled;
}

/**
 * Is there an unfilled scaffold for this doc type (docs/generated/<docType>.md)?
 */
function hasUnfilledScaffold(unfilledScaffolds: Set<string>, docType: string): boolean {
  const suffix = `${GENERATED_DIR}${docType}`.toLowerCase();
  for (const key of unfilledScaffolds) {
    if (key.endsWith(suffix)) return true;
  }
  return false;
}

/**
 * Search for evidence of a documentation type in artifacts
 *
 * An unfilled scaffold (in either format) is not evidence for any doc type.
 */
function searchForDocumentationEvidence(
  breadcrumb: Breadcrumb,
  inventory: ArtifactInventory,
  unfilledScaffolds: Set<string>
): { found: number; missing: number } {
  let found = 0;
  let missing = 0;
  const isEvidence = (f: string) => !unfilledScaffolds.has(scaffoldKey(f));

  // Search in documentation files
  const docFiles = inventory.categories.documentation.files.filter(isEvidence);
  const docMatches = docFiles.filter((f) =>
    breadcrumb.keywords.some((kw) => f.toLowerCase().includes(kw))
  ).length;

  // Search in source code files
  const sourceFiles = inventory.categories.sourceCode.files.filter(isEvidence);
  const codeMatches = sourceFiles.filter((f) =>
    breadcrumb.filePatterns.some((pattern) => matchPattern(f, pattern))
  ).length;

  // Search in config files
  const configFiles = inventory.categories.configuration.files.filter(isEvidence);
  const configMatches = configFiles.filter((f) =>
    breadcrumb.filePatterns.some((pattern) => matchPattern(f, pattern))
  ).length;

  // Calculate total found vs missing
  found = docMatches + codeMatches + configMatches;
  const expectedSections = breadcrumb.requiredSections.length;
  missing = Math.max(0, expectedSections - found);

  logger.debug('Documentation evidence search', {
    docType: breadcrumb.docType,
    found,
    missing,
    docMatches,
    codeMatches,
    configMatches,
  });

  return { found, missing };
}

/**
 * Simple glob pattern matcher
 * Normalizes Windows backslashes to forward slashes so glob patterns
 * that reference path segments (e.g., "** /docs/adr/**") work cross-platform.
 */
function matchPattern(filePath: string, pattern: string): boolean {
  const regex = patternToRegex(pattern);
  const normalized = filePath.replace(/\\/g, '/').toLowerCase();
  return regex.test(normalized);
}

/**
 * Convert glob pattern to regex
 *
 * Uses a placeholder for `**` to prevent the subsequent `*` → `[^/]*`
 * replacement from clobbering the `*` inside `.*`. A naive two-pass
 * replacement silently produced `.[^/]*` for every `**` pattern,
 * which broke glob matching for every doc type.
 */
function patternToRegex(pattern: string): RegExp {
  // Escape regex-special characters first
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');

  // Use a placeholder token that can't appear in a normal path
  const DOUBLE_STAR = '\u0000DOUBLESTAR\u0000';

  const globRegex = escaped
    .replace(/\*\*/g, DOUBLE_STAR)
    .replace(/\*/g, '[^/]*')
    .replace(new RegExp(DOUBLE_STAR, 'g'), '.*')
    .replace(/\?/g, '.');

  return new RegExp(`^${globRegex}$`, 'i');
}

/**
 * Build a rationale for the gap
 */
function buildGapRationale(
  tier: Tier,
  found: number,
  missing: number,
  breadcrumb?: Breadcrumb,
  unfilledScaffold: boolean = false
): string {
  const tierLabel = tier.charAt(0).toUpperCase() + tier.slice(1);

  if (unfilledScaffold && breadcrumb) {
    const scaffold =
      `Unfilled scaffold at docs/generated/${breadcrumb.docType}.md ` +
      `(NEEDS INPUT markers remain), not counted as documentation.`;
    if (found === 0) {
      return `${tierLabel}: ${scaffold}`;
    }
    return `${buildGapRationale(tier, found, missing, breadcrumb)} ${scaffold}`;
  }

  if (found === 0) {
    if (breadcrumb && breadcrumb.filePatterns.length > 0) {
      const examples = breadcrumb.filePatterns.slice(0, 3).join(', ');
      return `${tierLabel}: No evidence found. Expected dedicated file at: ${examples}.`;
    }
    return `${tierLabel}: No evidence found in codebase.`;
  }

  if (missing === 0) {
    return `${tierLabel}: All expected sections found.`;
  }

  const missingPercent = Math.round((missing / (found + missing)) * 100);
  return `${tierLabel}: Found ${found} sections, missing ${missing} (${missingPercent}% incomplete).`;
}

/**
 * Build a searchable text space from all artifacts
 */
function buildArtifactSearchSpace(inventory: ArtifactInventory): string {
  const allFiles = [
    ...inventory.categories.sourceCode.files,
    ...inventory.categories.documentation.files,
    ...inventory.categories.configuration.files,
  ];

  return allFiles.join('\n').toLowerCase();
}

export { getBreadcrumbs } from './breadcrumbs';
