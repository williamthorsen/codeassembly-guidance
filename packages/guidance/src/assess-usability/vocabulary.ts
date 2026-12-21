import type { Report } from './schema.ts';

/**
 * The effects, kinds, and reach of every usability report. Each definition is the one that the `usability-assessor`
 * subagent applies, word for word, so that a report defines its terms as its lenses used them.
 */
export const STANDARD_VOCABULARY: Report['vocabulary'] = {
  effects: [
    { id: 'blocks', label: 'Blocks', definition: 'The user cannot complete the use case.' },
    { id: 'slows', label: 'Slows', definition: 'The user completes it with extra steps, retries, or a workaround.' },
    {
      id: 'confuses',
      label: 'Confuses',
      definition: 'The user completes it unsure of what happened or of what to do next.',
    },
    {
      id: 'polish',
      label: 'Polish',
      definition: 'The user completes it unhindered, but the product looks unfinished.',
    },
  ],
  kinds: [
    { id: 'bug', label: 'Bug', definition: 'Something fails or errors.' },
    { id: 'flaw', label: 'Flaw', definition: 'It works, but it blocks, slows, or misleads the user.' },
    {
      id: 'gap',
      label: 'Gap',
      definition:
        'The product implies something that it does not provide, such as a data-quality flag for a field that the form lacks, an action offered on a page where it cannot complete, or a flag that help lists and the command rejects.',
    },
  ],
  reach: 'The number of use cases in whose flow the finding was reported.',
};
