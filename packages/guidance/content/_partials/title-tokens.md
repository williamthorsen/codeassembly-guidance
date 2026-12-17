| Token          | Resolves to                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| `{scope}`      | Change scope (workspace, package, module), one name or several joined by commas. `*` normalizes to empty.           |
| `{type}`       | Work type (`feat`, `fix`, `docs`, …). Renders as `feat!` when the template lacks `{breaking}` to render the marker. |
| `{breaking}`   | The breaking marker `!`; empty for a change that is not breaking.                                                   |
| `{title}`      | Bare title text. Required in every template that should produce a non-empty title.                                  |
| `{ticket_ref}` | Rendered ticket reference (`#466`, `MAC-147`, …); empty for a change without a ticket.                              |
| `{pr_number}`  | PR number; empty when not yet known. Only meaningful in `merge.title_format`.                                       |

A template that omits `{title}` produces a title without the bare title text: The renderer does not insert it implicitly. Any other `{...}` run is literal text, so a typo such as `{titel}` shows up in the rendered output rather than vanishing.
