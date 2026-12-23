# Coding support conversations

A customer-insights run codes a support source's prepared conversations into themes by thematic analysis with a fixed codebook. A drafter derives the codebook from a pilot subset of the conversations, and a first coder applies it to every conversation of the sample. The drafter then revises the codebook from the customer conversations that the first pass left without a theme, and the coders apply the revised codebook: the first coder to every conversation again, and a second coder independently to a shared subset, which measures how reliably the codebook can be applied. The helper selects the subsets, checks every coding, collects the conversations without a theme, counts the conversations per theme, and computes the agreement.

The conversations are redacted: A placeholder such as `«name»` or `«email»` stands where the redaction removed an item. They remain the personal data of a product's customers. Read only the files that the dispatch names, and never write an item of personal data, such as a name that the redaction missed, in an output or a reply.

## Customer conversations

Every coding first states whether the conversation is a customer conversation: one in which a customer of the product, or someone acting for one, writes to its support about the product or the account. Spam, phishing, marketing, newsletters, automated notices from other services, and mail that is not about the product are not customer conversations, and they do not take a theme. The theme file counts each theme against the customer conversations, so this judgment decides every count's base.

A customer conversation that shows none of the codebook's themes, such as a thank-you or a message without content, gets an empty list. It is not the same as a conversation that is not a customer conversation: The first tells the drafter what the codebook misses.

## Theme kinds

Each theme has one kind:

- **`problem`**: something that failed or blocked the customer, such as an invoice with a wrong total or an export that times out.
- **`task`**: something that the customer was trying to do, such as exporting a report or adding a seat.
- **`request`**: a change that the customer asks for, such as a feature, an integration, or a different price.

A question of the form "is there a way to…" or "can I…" is a `request` when a `staff` or `automated` reply shows that the product cannot do it, and a `task` otherwise, including when neither kind of reply answers it.

One conversation can show a theme of each kind: A customer who cannot export a report (`problem`) while preparing a board report (`task`) and asks for a scheduled export (`request`).

## The codebook

The codebook's schema is `schema --kind codebook`. Each theme has:

- an `id` of the form `T01`, numbered from `T01` without gaps;
- a `name` of a few words, which no other theme shares;
- a `kind`;
- an `area`: the ID of the feature area of `inputs.md` that the theme concerns, or `null` for a theme that does not concern any listed area, such as a request for a feature that does not exist. Never choose the nearest area for a theme that does not concern it;
- a `definition`: one sentence that states when the theme applies;
- `includes` and `excludes`: the cases at the theme's boundary that it covers, and the nearby cases that it does not, each naming the theme that covers them when one does.

Draft a theme only for something that at least two of the conversations read show. Keep themes specific enough that a count of one tells a reader what to fix or build: "Invoice errors", not "Billing". Keep them distinct enough that two coders who read the definitions choose the same theme: When two themes overlap, merge them or move the overlap into one theme's `excludes`. A codebook of 8 to 20 themes covers most samples.

## When a theme applies

A theme applies to a conversation when a customer's own message shows it. A staff or automated message gives context, such as which feature a customer refers to, but it never shows a theme by itself: A staff member's guess at the cause is not the customer's problem.

Apply every theme that a customer's messages show, each once. A conversation that shows none of the codebook's themes, such as a thank-you or a message without content, gets an empty list: That is a valid coding, and the theme file counts it. Never stretch a theme's definition to fit a conversation, and never propose a theme that the codebook does not contain.

## Choosing an excerpt

Each applied theme has one excerpt: the span of one customer's message that best shows the theme.

- Copy it verbatim from one customer message, including its punctuation and any placeholder such as `«name»`. Whitespace may differ, because the check compares each run of whitespace as one space. Never join text from two messages, shorten it with an ellipsis, or correct its spelling.
- Keep its length within the bounds that `check-codings` reports as `excerptLength`, in characters: long enough to show the theme without the rest of the conversation, and short enough to quote.
- Never choose a span that contains a person's name, whoever the person is: The redaction misses many names, such as those of the customer's own clients, and the check cannot find them. A `«name»` placeholder is not a name. Never choose a span that contains an email, a phone number, a payment card, or an IP address either. When the only span that shows the theme contains one, choose another span or leave the theme out of that conversation.

`check-codings` refuses an excerpt that breaks one of these rules, and names each refusal by conversation, theme, and reason.

## Revising the codebook

After the first pass, `collect-unthemed` writes the customer conversations that the first coder coded without a theme. The drafter reads them with the current codebook and writes its next version: It keeps each theme's ID, revises a definition, an inclusion, or an exclusion that the conversations show to be too narrow, and adds a theme for each new group that at least two of them show. A conversation that still fits none stays without a theme. Each coder then codes every batch of its own again against the new version, which `check-codings` requires.
