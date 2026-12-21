---
domain: application
---

# Application domain

An application source records what the product itself stores: the product's database, a dump of it, or a person who can query it.

## Records

- The accounts and the users, with when each was created, and the memberships that link a user to an account.
- The records that the users create and change in each feature area, with when each was created, and often when it was last changed.
- The settings of each account, such as the integrations that it enabled and its plan, when the product stores the plan.
- The login and activity events, when the product stores them.

## Does not record

- What a customer paid, refunded, or disputed, unless the product copies it from its billing provider.
- The history of a field: A database records its current value, so a past plan, a past setting, or a renamed record is absent unless the product keeps an event or audit table.
- A deleted record that the product removed rather than marked as deleted, so a population read from it leaves out the accounts and the users who left, which the survivorship test weighs.
- Why a user did something, or what a user did outside the product.

## Definitions to ask for

- **Active**: which event or record makes an account or a user active in a window, such as a login, a created record, or a paid plan.
- **Use of a feature area**: which tables record that use, and whether a change to a record counts as well as its creation.
- **Test and internal accounts**: how the product marks them, so that a figure can exclude them.
- **Deletion**: whether a deleted record is removed or marked, and by which field.

## Population

An application source records every account and every user that the product stores, free or paying. A dump is a snapshot as of the time that it was taken: Its figures describe that moment, and a window that ends after it is incomplete.
