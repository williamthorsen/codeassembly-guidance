/** Scans the texts that a run's agents wrote, and the excerpts that its findings quote, for personal data. */
import { CommandError } from '../assess-security/command-error.ts';
import { findClasses, PERSONAL_DATA_CLASSES } from '../assess-security/personal-data.ts';
import { type Finding, isThemeEvidence } from './finding-schemas.ts';

/** A text with the place that a refusal names for it. */
export interface NamedText {
  where: string;
  text: string;
}

/**
 * Lists the texts of a finding that an agent wrote, and each excerpt that it quotes. The metric's window is left out,
 * because the schema holds it to dates.
 */
export function listFindingTexts(finding: Finding): NamedText[] {
  return [
    { where: `${finding.id} claim`, text: finding.claim },
    { where: `${finding.id} meaning`, text: finding.meaning },
    { where: `${finding.id} metric.name`, text: finding.metric.name },
    { where: `${finding.id} metric.value`, text: finding.metric.value },
    { where: `${finding.id} impact.question`, text: finding.impact.question },
    { where: `${finding.id} nextStep`, text: finding.nextStep },
    ...finding.testsConsidered.map((test, index) => ({
      where: `${finding.id} testsConsidered[${index}].result`,
      text: test.result,
    })),
    ...finding.evidence
      .filter((item) => isThemeEvidence(item))
      .flatMap((item) =>
        item.excerpts.map((excerpt) => ({
          where: `${finding.id} excerpt of ${excerpt.conversation} for ${item.source} ${item.theme}`,
          text: excerpt.text,
        })),
      ),
  ];
}

/**
 * Refuses, with `personal-data`, the first text that matches a personal-data class, naming its place and the class,
 * never the match. The classes cannot find a person's name, which only the excerpt review of stage 5 finds.
 */
export function requireNoPersonalData(texts: readonly NamedText[]): void {
  for (const { where, text } of texts) {
    const matched = text.split('\n').flatMap((line) => findClasses(line, PERSONAL_DATA_CLASSES))[0];
    if (matched !== undefined) {
      throw new CommandError('personal-data', `${where} matches the personal-data class ${matched}`);
    }
  }
}
