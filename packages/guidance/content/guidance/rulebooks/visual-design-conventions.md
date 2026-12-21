---
slug: visual-design-conventions
description: 'Visual design of interfaces: marks for the exception, explained where they are drawn, colour as an encoding channel with fixed severities, padding inside bounded containers, proximity, alignment, SVG icons, the use of the width of a wide screen, group headings set apart from their labels, an appearance that follows each element''s role, buttons as wide as their labels, tags with a modest corner radius, matching controls side by side, product identity, the build information that an app shows, and the browser check of a visible change. Consult before writing an artifact page, a prototype, or a mockup, before writing CSS or a UI component, before building an app''s interface, and before finishing or reviewing a change to a visible component.'
delivery: [skill]
version: '7'
---

# Visual design conventions

A reader sees a page's structure through its marks, its spacing, and its alignment before reading its text. These conventions state the principles that hold whatever the style; a taste, such as one colour scheme over another, does not belong here. They apply to a prototype or a mockup exactly as they apply to a released interface, and {rulebook:accessibility-conventions} sets the floors beneath them.

When a project names its own design system, that system takes precedence where the two conflict.

## Marks

A mark, such as bold, italics, a colour, a highlight, or a badge, is for the exception, and the common state is unmarked. A mark that covers most of a text distinguishes nothing, and the reader can no longer find what it was meant to set apart. The glanceable-state rule of {rulebook:accessibility-conventions} names the states that a list marks. Example: ❌ Every term in a paragraph is bold. ✅ Only the term that the paragraph defines is bold.

Every mark that encodes something is explained where it is drawn, by a label or a legend entry that states what it means. A value drawn as a graphic, such as a meter or a bar, is also shown as text. Example: ❌ A meter shows its fill and a threshold tick, and neither is labelled. ✅ The meter reads "72% of quota", and the tick is labelled "Limit 80%".

## Colour as encoding

Colour is an encoding channel: Use it to tell kinds and states apart, rather than leaving weight and style to do all the work. Pair each colour with a second cue, as the glanceable-state rule of {rulebook:accessibility-conventions} requires. Example: ❌ Errors, warnings, and notes differ only in weight and italics. ✅ Each has a colour and an icon of its own.

Severity has fixed meanings: danger for an action that failed, warning for a condition to meet before acting, and information for a neutral or self-chosen outcome, such as a cancellation. Example: ❌ A failed upload is shown in the warning style. ✅ It is shown in the danger style, and a missing required field before upload in the warning style.

## Spacing

Text never touches the edge of a container that has a visible boundary, such as a border or a fill: Padding separates the text from every edge. A container without a visible boundary does not have an edge that the text could touch. Example: ❌ A badge's label runs into its border. ✅ The label has padding on every side.

Proximity states what belongs together: The space between groups exceeds the space within one. Fields that a choice reveals are contained in that choice, indented under it or inside its container, never rendered as its siblings. The placement rule of {rulebook:accessibility-conventions} places a control beside what it governs. Example: ❌ Choosing a radio option reveals two fields at the radios' indent, below the last option. ✅ The fields appear indented under the option that reveals them.

## Alignment

Every block aligns with an edge or an axis of another block on the page. A block does not float in the vertical middle of a region that it does not fill: It starts where the region's content starts, and an empty state sits where the content that it replaces would begin. A dialog centred in the viewport over the page is not such a block. Example: ❌ An empty-list message floats in the middle of a tall panel, aligned with nothing. ✅ The message starts at the top of the panel, on the list's left edge.

Within a block, text and elements are start-aligned, so that each one shares an edge with its neighbours: Everything aligns with something. A column of numbers aligns on its end edge instead, so that digits of the same place value line up. Centring is the rare exception, and it is permitted only for a dialog centred in the viewport, as above, a short single-line label inside a button or a tag, and an icon in a square control. Centred multi-line text never qualifies: Each of its lines starts at a different place, and the reader's eye has to find each start. Example: ❌ A dialog centres its heading and its three-line body, and each line starts at a different place. ✅ The heading and the body start on the dialog's left edge.

An icon control draws an SVG icon, centred on both axes of the control, never a text character, whose glyph metrics set it off centre. Example: ❌ A close button draws "×" and sits low in its square. ✅ It draws an SVG cross, centred in the square.

## Width

A surface that a person scans and operates, such as a queue, a table, a list of records, or a dashboard, uses the available width of a wide screen: It widens its columns, shows more of them, or places panes side by side. It does not cap the page at a fixed width and make the reader scroll for content that the screen could show at once. A cap on line length governs running text, such as a paragraph or a description, and applies to that text's block, not to the page. Example: ❌ A review queue is capped at 1,120px on a 2560px screen, the rest of the screen is empty, and the reader scrolls to reach the tenth item. ✅ The queue fills the width, and only each item's description keeps a line-length cap.

## Hierarchy

A group's heading differs visibly from the labels that it groups, by size, weight, or both. Example: ❌ A fieldset's legend has the typography of its field labels. ✅ The legend is larger and bolder than the labels beneath it.

## Roles

The element follows semantics, and the appearance follows the role:

- **Link.** An `<a>` navigates, and a text link looks like a link: a colour that sets it apart from the text around it, with a cue beyond colour, such as an underline.
- **Navigation item.** An item of a navigation bar or a menu looks like navigation: It sits in the navigation region, and the item for the current view is marked.
- **Button.** A `<button>` acts, and it looks like a button, as the interaction-state rules of {rulebook:accessibility-conventions} state. It is as wide as its label and its padding, not stretched to the width of its container, except where the platform's convention calls for full width, such as the primary action of a single-column sheet on a narrow mobile viewport. A stretched button reads as a banner rather than as one action, and a row of them hides which one is primary. Example: ❌ "Save" spans the full width of a 900px settings panel. ✅ "Save" is as wide as its label, at the start of the panel's last row.
- **Tag.** A value that tags or classifies an item, such as a status or a category, looks like a tag: a compact shape with a fill or a border, set apart from the body text. It takes a modest corner radius, such as 4px, not a pill's rounded ends, which widen every tag without adding any information and fit fewer tags in a row. Example: ❌ Each category chip has fully rounded ends, and a row of five wraps to two lines. ✅ Each chip has a 4px radius, and the five fit on one line.
- **Selected state.** The on state of a toggle, a radio, a segmented control's option, or a selected item is set apart from the view's primary action: It takes a quieter treatment, such as a stronger border, a heavier weight, or a check icon, alone or with a tint, and never the fill that marks the primary action. A selection drawn like the primary action reads as a call to action and draws the eye away from that action. The on-state rule of {rulebook:accessibility-conventions} sets the cue that does not rely on colour and its contrast. Example: ❌ The chosen option of a segmented control has the primary button's solid dark fill. ✅ It has a stronger border and bold text, and only the primary button is filled.

Example: ❌ "View details" and "Delete" are both blue underlined text. ✅ "View details" is a link to the detail view, and "Delete" is a button.

Controls that stand side by side share size, shape, and type, and a component that hosts a control in a slot, such as a dialog's footer, styles that control. Example: ❌ A consumer's button in a dialog's footer is smaller than the dialog's own buttons. ✅ The dialog sizes every button in its footer alike.

## Identity

The product's name and a link to its home view are visible on every view. A product does not ship a template's placeholder identity, such as the template's favicon.

An app that a build produces shows which build it is running, from its first deployed iteration, a prototype or an MVP included. An About view opens from a Help button in the app's header, which is shown at every screen size, and shows at least the version, the short commit, linked to the commit when the repository is known, the build time, and the environment. The button follows the named model, per {rulebook:accessibility-conventions}, of the Help button in the top navigation of products such as Jira and Confluence, and of the "?" menu of many web apps, which holds the version and the release notes. Without that view, neither the developer nor a user can tell which build a device runs, such as a web app saved to a phone's Home Screen during a period of rapid releases, so nobody can assess the risk of the next change to it. A page without a build, such as a single-file artifact page or a mockup, does not have a build to report. Example: ❌ The About view is in the settings on a desktop and in a hamburger menu on a phone. ✅ A "?" button at the right end of the header opens it at every width.

The Help button behaves the same way at every width. The device-forms rule of {rulebook:accessibility-conventions} applies to what the button opens, not to the button: Content that does not apply to a device, such as keyboard shortcuts on a phone, is left out of what the button opens, rather than changing what the button does. Example: ❌ On a phone, the Help button opens a separate help page instead of the popover. ✅ It opens the same popover, without the keyboard-shortcuts section.

The content decides the container that the Help button opens. Content that is glanced at and dismissed, about one screen without navigation inside it, opens in a popover. Content that is read beside the work or navigated, such as articles or browsable release notes, opens in a side drawer. Example: ❌ A popover holds a scrolling list of release notes with links between them. ✅ A popover shows the build and a "Release notes" link, which opens the notes in a side drawer.

A view for a signed-out person, such as a sign-in page, shows the build label, the version and the short commit, because a person who cannot sign in cannot reach the Help button of the signed-in views. Example: ❌ A user who cannot sign in after an update cannot tell which build rejected them. ✅ The sign-in page's footer reads "v2.4.1 · a1b2c3d".

[`@williamthorsen/build-info`](https://github.com/williamthorsen/node-monorepo-tools/tree/main/packages/build-info#readme) collects the report at build time, and [`@williamthorsen/build-info-react`](https://github.com/williamthorsen/node-monorepo-tools/tree/main/packages/build-info-react#readme) renders it in a DOM app; that package's README states what a React Native app renders instead. An implementation can start from them, and the rule above remains the contract whether or not it uses them.

## Checking in a browser

Check every change to a visible component in a browser before reporting it finished or reviewed, alongside the check in {rulebook:accessibility-conventions}. On each new or changed view, confirm each of these:

- The text in each bordered or filled container has padding on every side.
- The space between groups exceeds the space within one, and fields that a choice reveals sit inside that choice.
- Each block aligns with another block, and each block that does not fill its region starts where the region's content starts.
- Text and the elements within each block are start-aligned, a column of numbers is end-aligned, and centred text appears only in a button's or a tag's single-line label.
- Each icon control draws a centred SVG icon.
- On a wide screen, each surface that is scanned and operated uses the available width, and a line-length cap applies only to running text.
- Each group's heading differs visibly from the labels that it groups.
- Marks fall on exceptions only, each is explained where it is drawn, and each value drawn as a graphic is also shown as text.
- Each severity style matches its meaning.
- Each link, navigation item, button, and tag looks like its role, each button is as wide as its label unless the platform calls for full width, each tag has a modest radius rather than a pill's ends, each selected or on state is set apart from the primary action without taking its fill, and controls side by side share size, shape, and type.
- The product's name and home link are visible, and the favicon is the product's own.
- In an app that a build produces, the header's Help button is visible at every width and opens the About view, which shows the version, the commit, the build time, and the environment, and each signed-out view shows the build label.

A reading of the diff does not replace this check: Padding and alignment show only once the page renders. When a browser is not available, report that the check did not run and name the views that it would have covered. Never report it as passed.
