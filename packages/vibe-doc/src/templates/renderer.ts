/**
 * Template Renderer Module
 * Renders templates with extracted and user-provided data
 */

import { logger } from '../utils/logger';

/**
 * Data provided to the renderer
 */
export interface RenderData {
  extracted: Record<string, string>;
  user: Record<string, string>;
  /**
   * Observations that are not answers (file names seen, a manifest field),
   * keyed by section name. Each is written inside the section's NEEDS INPUT
   * comment, and that comment is always kept.
   */
  hints?: Record<string, string>;
  metadata: {
    docType: string;
    generatedAt: string;
    classification: string;
    sourceArtifacts: number;
  };
}

/**
 * Confidence level for a section's data
 */
type ConfidenceLevel = 'high' | 'medium' | 'low';

interface SectionConfidence {
  section: string;
  confidence: ConfidenceLevel;
  source: 'extracted' | 'user' | 'empty';
}

/**
 * Render a template by replacing tokens with data
 * - {{extracted.<section-name>}} - auto-extracted data
 * - {{user.<section-name>}} - user-provided data
 * Marks empty sections with guidance comments
 * Tags confidence levels per section
 */
export function renderTemplate(template: string, data: RenderData): string {
  let rendered = template;
  const confidenceLevels: SectionConfidence[] = [];

  // Extract all token patterns
  // Supports both kebab-case (existing convention: service-overview) and
  // camelCase (new plugin-oriented templates: installSteps).
  const tokenPattern = /\{\{(extracted|user)\.([a-zA-Z0-9\-]+)\}\}/g;
  const tokens = new Map<string, string>();

  let match;
  while ((match = tokenPattern.exec(template)) !== null) {
    const [fullToken, scope, sectionName] = match;
    tokens.set(fullToken, sectionName);
  }

  // Replace tokens and track confidence
  for (const [token, sectionName] of tokens.entries()) {
    const [, scope] = token.match(/\{\{(extracted|user)/) || [];
    const source = scope as 'extracted' | 'user';
    
    const extractedValue = data.extracted[sectionName]?.trim() || '';
    const userValue = data.user[sectionName]?.trim() || '';
    
    // Prefer user-provided data over extracted
    let replacement: string;
    let confidence: ConfidenceLevel;
    let dataSource: 'extracted' | 'user' | 'empty';

    if (scope === 'user') {
      if (userValue) {
        replacement = userValue;
        confidence = 'high';
        dataSource = 'user';
      } else {
        replacement = '';
        confidence = 'low';
        dataSource = 'empty';
      }
    } else {
      // extracted scope
      if (extractedValue) {
        replacement = extractedValue;
        confidence = 'high';
        dataSource = 'extracted';
      } else {
        replacement = '';
        confidence = 'low';
        dataSource = 'empty';
      }
    }

    rendered = rendered.replace(token, replacement);
    confidenceLevels.push({ section: sectionName, confidence, source: dataSource });

    logger.debug('Rendered token', {
      sectionName,
      scope,
      confidence,
      hasData: !!replacement,
    });
  }

  // Mark empty sections with guidance comments
  const hintedMarkers = findHintedMarkers(template, data);
  const guidancePattern = /<!-- NEEDS INPUT: ([^-]*) -->/g;
  let guidanceIndex = 0;
  rendered = rendered.replace(guidancePattern, (match, guidance) => {
    if (hintedMarkers.has(match)) {
      // A section with a hint still needs input: always keep its comment.
      guidanceIndex++;
      return match;
    }
    if (guidanceIndex < confidenceLevels.length) {
      const { confidence } = confidenceLevels[guidanceIndex];
      if (confidence === 'low') {
        // Keep the guidance comment for empty sections
        guidanceIndex++;
        return match;
      }
    }
    guidanceIndex++;
    // Remove guidance comments for sections with data
    return '';
  });

  // Write each hint inside its section's guidance comment
  for (const [marker, markerWithHint] of hintedMarkers) {
    rendered = rendered.split(marker).join(markerWithHint);
  }

  // Add confidence metadata as a comment at the top
  const confidenceSummary = generateConfidenceSummary(confidenceLevels);
  rendered = addMetadataComment(rendered, data.metadata, confidenceSummary);

  return rendered;
}

/**
 * Pair each hint with the NEEDS INPUT comment of its own section: the first
 * such comment after the section's token, with no heading in between.
 * Returns the comment as it appears in the template mapped to the same
 * comment with the hint appended. A section the user answered gets no hint.
 */
function findHintedMarkers(template: string, data: RenderData): Map<string, string> {
  const hinted = new Map<string, string>();

  for (const [section, hint] of Object.entries(data.hints ?? {})) {
    if (!hint || !hint.trim() || data.user[section]?.trim()) continue;

    const tokenStarts = [`{{extracted.${section}}}`, `{{user.${section}}}`]
      .map((token) => template.indexOf(token))
      .filter((index) => index >= 0);
    if (tokenStarts.length === 0) continue;
    const tokenStart = Math.min(...tokenStarts);

    const markerStart = template.indexOf('<!-- NEEDS INPUT:', tokenStart);
    const markerEnd = markerStart < 0 ? -1 : template.indexOf('-->', markerStart);
    if (markerEnd < 0) continue;
    if (/^#{1,6} /m.test(template.slice(tokenStart, markerStart))) continue;

    const marker = template.slice(markerStart, markerEnd + 3);
    const safeHint = hint.trim().replace(/-->/g, '--&gt;');
    hinted.set(marker, `${marker.slice(0, -3).trimEnd()} Observed: ${safeHint} -->`);
  }

  return hinted;
}

/**
 * Generate a summary of confidence levels per section
 */
function generateConfidenceSummary(levels: SectionConfidence[]): Record<string, ConfidenceLevel> {
  const summary: Record<string, ConfidenceLevel> = {};
  for (const { section, confidence } of levels) {
    summary[section] = confidence;
  }
  return summary;
}

/**
 * Add metadata comment to the rendered template
 */
function addMetadataComment(
  template: string,
  metadata: RenderData['metadata'],
  confidenceSummary: Record<string, ConfidenceLevel>,
): string {
  const frontmatterMatch = template.match(/^---\n([\s\S]*?)\n---/);
  if (!frontmatterMatch) {
    logger.warn('No frontmatter found in template');
    return template;
  }

  const frontmatterEnd = frontmatterMatch[0].length;
  const confidenceComment = generateConfidenceComment(metadata, confidenceSummary);

  return (
    template.slice(0, frontmatterEnd) +
    '\n' +
    confidenceComment +
    '\n' +
    template.slice(frontmatterEnd)
  );
}

/**
 * Generate a markdown comment with metadata and confidence levels
 */
function generateConfidenceComment(
  metadata: RenderData['metadata'],
  confidenceSummary: Record<string, ConfidenceLevel>,
): string {
  const highConfidence = Object.entries(confidenceSummary)
    .filter(([, level]) => level === 'high')
    .map(([section]) => section);

  const lowConfidence = Object.entries(confidenceSummary)
    .filter(([, level]) => level === 'low')
    .map(([section]) => section);

  const lines = [
    '<!--',
    `Generated: ${metadata.generatedAt}`,
    `Classification: ${metadata.classification}`,
    `Source artifacts: ${metadata.sourceArtifacts}`,
    `High confidence sections: ${highConfidence.length} - ${highConfidence.join(', ') || 'none'}`,
    `Needs input: ${lowConfidence.length} - ${lowConfidence.join(', ') || 'none'}`,
    '-->',
  ];

  return lines.join('\n');
}
