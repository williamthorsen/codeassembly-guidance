---
domain: support
---

# Support domain

A support source records what customers write to the people who help them: a support inbox, its export, or its AI agent.

## Records

- The conversations, each with its start date and its messages, and for each message whether a customer, a staff member, or an automation wrote it.
- What a customer reports, tries to do, or asks for, in the customer's own words.
- Mail that is not from a customer about the product, such as spam, phishing, and automated notices, which the inbox receives beside the customer conversations.

## Does not record

- A customer who did not contact support: A problem that nobody wrote about does not appear.
- What a customer or a user does in the product, other than what a message says about it.
- What a customer pays, the plan, and whether the customer later cancelled.
- Which account or how many users a conversation concerns, unless the source links its contacts to accounts.

## Definitions to ask for

- **Conversation**: whether a reopened conversation counts once, and whether the source counts a conversation that only an automation answered.
- **Customer conversation**: what the source leaves out as spam or automated mail. For a coded export, [the coding guide](../coding.md#customer-conversations) defines it, and the theme file reports the conversations that are not customer conversations apart.
- **Theme**: how the source groups conversations, such as by tag or by topic, and who assigned the groups. For a coded export, the run's codebook defines each theme.

## Population

A support source records only the customers who contacted support. A finding that cites it supports a claim about the conversations that those customers started, not about every customer or every user: A problem's share of the conversations is not the share of the customers who have the problem.

A count from a support source counts conversations, of which one customer may have several. A count from a coded export is a count in a sample of the window's conversations, and its base is the customer conversations of the sample, not the sample's size.
