---
slug: accessibility-conventions
description: 'Accessibility of interfaces: the aim beyond the floors, usability before style, contrast and size floors for text, the placement, model, and states of interactive controls, forms that appear only on their action, the best form for each device through conditional behaviour, the explanation of an action''s consequence and cost at the control, fields that offer their valid values and validate before the action, the elapsed time of a long action, modes and tools outside the product, the states for which a reader scans a list, and the browser check of a visible change. Consult before writing an artifact page, a prototype, or a mockup, before designing or placing a control that opens a region or toggles a setting, before designing or reviewing a list, a table, or another surface of repeated items, before defining or changing colour tokens, before writing CSS or a UI component, and before finishing or reviewing a change to a visible component.'
delivery: [skill]
version: '10'
---

# Accessibility conventions

The rules below are floors. Aim beyond them, for an interface with which its users work confidently and that they enjoy using, and reach it by following a good established model, as the named-model rule states.

Make an interface usable before making it look refined, and when a style choice conflicts with readability or usability, choose usability whatever the aesthetic: "Subtle" and "refined" never justify small or faint text. These conventions apply to a prototype or a mockup exactly as they apply to a released interface.

The standard is WCAG 2.2 AA. This rulebook restates only the values that an agent checks while authoring and the rules that WCAG does not set; for everything else, follow WCAG.

## Text legibility

- **Contrast.** Every text colour meets SC 1.4.3 against each surface on which it is set, in each theme that the page defines: 4.5:1, or 3:1 for large text (at least 24px, or at least 18.7px bold).
- **Size.** Body text is at least 14px, and secondary text (captions, counts, states, hints) at least 12px. WCAG does not set either floor.
- **Tiers.** Use two text colours, primary and secondary. Add a third only if it meets the same contrast floor.

Check contrast whenever colour tokens are defined or changed. Compute the WCAG contrast ratio of each text token against each surface token on which it is used, in each theme, compositing any translucent colour or `opacity` over its surface first. Report every failing pair with its ratio, and fix it before presenting the page.

## Designing controls

- **Named model.** Before designing an affordance, name the established model that the feature most resembles, such as a browser's developer tools, an editor's side panel, or a panel that the product already has, and follow it. Depart from the model only for a reason, and record the reason wherever the design is recorded. Example: An activity drawer follows the editor side-panel model.
- **Placement.** A control sits beside what it governs. A control that opens or closes a region sits at that region's edge or in a persistent toolbar, never in an unrelated group of actions. An affordance that affects what a page renders, such as a search, filters, sorting, or a view or column choice, appears above the content that it affects, in visual order and in reading order. That content includes a summary of it, such as a result count. Reading order is DOM order, so a style that draws the controls above content that precedes them in the DOM, such as `order` or a reversed flex direction, does not meet the rule. The proximity rule of the visual-design conventions places the fields that a choice reveals. Example: ❌ An "Activity" button among the page header's actions opens a drawer on the right. ✅ The toggle sits at the right end of the toolbar, on the drawer's side. Example: ❌ "158 of 1,988 movies" sits beside the page heading, above the search field and the filters that change it. ✅ The count sits below the filters, at the top of the list.
- **Device forms.** Give each device its best form, and degrade the desktop or the touch form to suit the other only when a conditional cannot avoid the compromise. Which device is primary varies by product, so neither form is the default to which the other yields. When the devices need different things, such as a verb, an explanation, or a layout density, branch on the `pointer` and `hover` media features and on responsive breakpoints, rather than on a device guessed on the server, which risks a hydration mismatch. Example: ❌ "Pick a star to give a salute", chosen because "Click" is wrong on a phone. ✅ "Click to give a salute" under `pointer: fine`, and "Tap to give a salute" under `pointer: coarse`.
- **Consequence at the control.** An action whose consequence is not evident from its label, especially one that publishes, deletes, charges, or hands work to a later step, explains that consequence where the control is, and not only in external documentation. The consequence is not evident when a user who has not read the documentation could not say what the action changes, what it costs, who sees the result, or whether it can be undone. A cost that stays when the action fails or is cancelled is part of the consequence. An action that can collide with an existing name, such as an import or a save, offers a way to keep both, and overwriting is never the only path. The explanation of an action that cannot be undone is visible at rest on every device: a helper line beside the control, or, for an action repeated on every row of a list, one line where the list starts. The explanation of an action that can be undone may instead take each device's best form, per the device-forms rule: a tooltip that opens on hover and on keyboard focus where the device hovers (`hover: hover`), and a toggletip or a helper line at rest where it does not (`hover: none`). A toggletip is a button beside the control that shows the explanation on click, Enter, and tap, and hides it on Escape. A tooltip that opens on hover alone never carries the explanation, because a keyboard user cannot open it, and content that appears on hover or focus meets SC 1.4.13. The control names its explanation through `aria-describedby`. Render every explanation in a product through one shared component, so that every control explains itself the same way. Example: ❌ Each row of a review queue shows Publish and Reject, and nothing more. ✅ One line above the queue states that Publish shows the item to every reader of the site and cannot be undone.
- **Disclosure.** A form appears only after the user presses the action that opens it, such as "Suggest a change" or "Add token": At rest, the view shows the action and not the form's fields. A form that is the view's purpose, such as a sign-in page or a search field, is the exception and shows at rest. When the form opens in place, its action follows the toggle rule of "Interaction states". Example: ❌ An extension's page shows a full "Suggest a change" form below its description. ✅ It shows a "Suggest a change" button, and the form opens under it when the button is pressed.
- **Input.** A field whose valid values can be listed offers them, as a select or a combobox, rather than taking free text. A field reports an invalid value at the field, before the action that uses the value runs. Example: ❌ A free-text model id, rejected only after the form is submitted. ✅ A combobox of the available models, which marks an unknown id as it is typed. A choice among more options than a row shows at a glance is a multi-select menu or a combobox, not a row of chips; a row of chips suits a small set. Example: ❌ A filter bar of twenty-two chips that wraps to three lines. ✅ A multi-select menu that lists the twenty-two values and shows the chosen ones on its button.
- **Progress.** An action that runs for more than about 10 seconds, the limit past which a user's attention leaves the task, shows its elapsed time while it runs, and its outcome states how long it took. Example: ❌ A conversion shows a spinner for an unknown time. ✅ It shows "Converting… 0:42", then "Converted in 1:05".
- **Modes outside the product.** A mode or a tool that is not part of the product, such as simulation, debugging, or test data, is shown and controlled in one affordance apart from the product's interface, and a notice is visible on every view while it is on. Example: ❌ A test mode's settings sit among the fields of a product form. ✅ A developer panel holds the test mode, and a banner on every view states that it is on.

## Glanceable state

A state for which a reader scans a list, a table, or another surface of repeated items, such as expired, failing, selected, in progress, or due soon, is visible without reading each item. Mark it by one or more of these means:

- **Colour with a second cue.** A colour paired with a cue that does not rely on colour, such as an icon, a badge, or a weight, per SC 1.4.1.
- **Symbol.** An icon or a badge beside each item in the state.
- **Grouping.** A section or a divider that sets the items in the state apart from the rest.
- **Order.** A sort that brings the items in the state to the top.

Text alone does not meet the rule, even in a column of its own: The reader still reads each cell to find the items in the state. A restraint on colour, such as a decision to keep a page calm, governs decoration and never such a state, and a design decision or a prototype verdict that hides one is a defect. Example: ❌ An expiry column that reads "Expired 1 day ago" and "In 200 days" in one style. ✅ Each expired token shows a red badge with a warning icon, and the expired tokens sort first.

## Interaction states

Every element that responds to a click or a key shows that it does:

- **Pointer.** The cursor is a pointer over it.
- **Hover.** Its appearance changes while the pointer is over it.
- **Focus.** A visible indicator marks it while it has keyboard focus, per SC 2.4.7, and the indicator meets the 3:1 non-text contrast of SC 1.4.11 against its surface.

A button outside a toolbar also looks like a button at rest: It has a border or a fill that meets the 3:1 contrast of SC 1.4.11 against its surface. Only a button inside a toolbar may be borderless text.

A disabled element, whether disabled by the native attribute or by `aria-disabled`, shows neither the hover state nor the pointer. It takes the conventional disabled treatment: Its fill and its text lose emphasis, and its shape and border style stay as they are. Example: ❌ A disabled button gains a dashed border. ✅ A disabled button keeps its border, with a faded fill and text.

A control that toggles also shows its on state at rest, by a cue that does not rely on colour alone (SC 1.4.1) and that meets the 3:1 contrast of SC 1.4.11. It exposes the state as `aria-expanded` when it shows or hides a region, and as `aria-pressed` when it switches a setting. Its label names what it governs and stays the same in both states. Example: ❌ "Show activity", which becomes "Hide activity". ✅ "Activity", with `aria-expanded` and a pressed style while the drawer is open.

Put the states in a base style or a shared component rather than setting them at each call site. Do not rely on a framework's or a reset's defaults: Some remove the pointer from a button.

## Checking in a browser

Check every change to a visible component in a browser before reporting it finished or reviewed. Open the page, then hover over and tab through each new or changed interactive element, and confirm the three states above, or their absence on a disabled element. Confirm that each new or changed affordance that affects what the page renders comes before the content that it affects, a result count included, both on screen and in the DOM. Toggle each control that toggles, and confirm its on state and its off state. Confirm that each action whose consequence is not evident has its explanation, visible at rest when the action cannot be undone, and otherwise reachable by keyboard and under touch emulation. With a mouse and again under touch emulation, confirm the form that each `pointer` or `hover` query selects. Confirm that each button outside a toolbar has its border or fill at rest, and scan each new or changed list to confirm that its scanned states are visible without reading each item. Confirm that each form other than the view's purpose is absent at rest and appears when its action is pressed. Enter an invalid value in each new or changed field, confirm that the field reports it before the action runs, and check its helper text and its error against the closing check of the UI copy conventions. Confirm that each long action shows its elapsed time, and that the notice of each mode outside the product shows on every view while the mode is on. A test that renders HTML, or a reading of the diff, does not replace this check: Neither shows what the element looks like under the pointer or with focus.

When a browser is not available, report that the check did not run and name the elements that it would have covered. Never report it as passed.
