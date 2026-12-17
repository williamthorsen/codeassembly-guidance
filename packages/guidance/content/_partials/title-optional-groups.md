A `[...]` group renders verbatim when every token directly inside it resolves non-empty. When one is empty, the whole group drops, literals included.

A group containing both `{scope}` and `{type}` therefore drops the type along with an absent scope, and a `*` scope is absent by the time the renderer decides whether to keep the group. When the type should stay in the title of a change without a scope, nest the scope in a group of its own, as the piped-scope convention does.

`{breaking}` never decides a group. A non-breaking change would otherwise drop the very prefix that contains the marker.

Groups nest, and a nested group is kept or dropped on its own. Under `[[{scope}|]{type}: ]{title}`, a change that does not name a scope keeps its type prefix and renders `feat: Add foo`, while a change naming neither scope nor type renders the bare title.

Write `\[` and `\]` for a literal bracket, and `\\` for a literal backslash.

**The renderer does not run a whitespace pass.** Output is exactly what the template describes, so each group contains its own separators: Write `[{ticket_ref} ]{title}`, not `[{ticket_ref}] {title}`.
