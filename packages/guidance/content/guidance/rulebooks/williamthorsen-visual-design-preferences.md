---
slug: williamthorsen-visual-design-preferences
description: 'Visual taste for pages and interfaces: a quiet colour scheme over a monochrome one, with one distinctive accent colour, regular type weights with medium as the ceiling, and the packages that report a build''s identity. Consult before choosing a colour scheme or styling a page, a prototype, or a UI component, and before building the view that shows which build an app runs.'
delivery: [hook, skill]
version: '4'
---

# William Thorsen's visual-design preferences

Taste that applies on top of {rulebook:visual-design-conventions}, which states the principles that hold whatever the taste. A preference here never relaxes one of those principles.

## Colour scheme

Prefer a quiet colour scheme to a monochrome one: muted hues on neutral surfaces, each hue encoding a kind or a state. A monochrome scheme leaves weight and style to do all the encoding, which the colour-as-encoding rule of {rulebook:visual-design-conventions} rules out, and a loud scheme spends the reader's attention on decoration.

A quiet scheme still has one distinctive accent colour, saturated enough to identify the product, kept for the primary action and the product's identity: Muted is the treatment of the other hues, not of the accent. Because the accent marks the primary action, it never fills a selected state, per the selected-state rule of {rulebook:visual-design-conventions}. Example: ❌ Grey surfaces, a grey-blue primary button, and grey-blue links, none of which a reader would recognize as the product's. ✅ Grey surfaces and muted state hues, with one teal accent on the primary button and the product's name.

## Type weight

Set content in a regular weight, and use a medium weight as the usual ceiling. Show emphasis or an active state through colour, a border, or a link's underline rather than through a heavier weight, and do not set every heading in a heavy display face. Heavy weights everywhere make the page read as shouting and leave weight unable to mark the exception, per the Marks rule of {rulebook:visual-design-conventions}. Example: ❌ Headings, labels, and the active tab are all bold, and the page title is set in a black display face. ✅ Labels are regular, headings are medium, and the active tab takes the accent colour and an underline.

## Build identity

To show which build an app runs, per the Identity rule of {rulebook:visual-design-conventions}, start from [`@williamthorsen/build-info`](https://www.npmjs.com/package/@williamthorsen/build-info), which collects the build's identity at build time, and [`@williamthorsen/build-info-react`](https://www.npmjs.com/package/@williamthorsen/build-info-react), which renders it. The rule remains the contract whether or not an app uses them.
