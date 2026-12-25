---
domain: billing
---

# Billing domain

A billing source records what customers pay for and when: a billing provider, its reporting tool, or its AI agent.

## Records

- The subscriptions, each with its plan, its price, its billing interval, its start, and its cancellation.
- The invoices, the payments, the failed payments and their retries, the refunds, and the disputes.
- The trials that the provider runs, and the coupons and discounts.
- The customer record of each paying account, with the country and the currency of its payments.

## Does not record

- What a customer or a user does in the product: logins, feature use, the activation event, and the records that they create.
- An account that never started a trial or a payment with the provider, such as a free account.
- The users of an account, unless the plan bills per seat, and then only the seats paid for.
- Why a customer cancelled, unless the provider collects a reason at cancellation.

## Definitions to ask for

- **Customer**: A customer can hold several subscriptions. Ask whether a figure counts customers or subscriptions, and under which category a split counts a customer with several.
- **Active**: whether a subscription in a trial, past due, or paused counts as active.
- **Recurring revenue**: whether it includes tax, discounts, and one-time charges, and how it normalizes an annual plan to a month.
- **Churn**: whether it counts a cancellation when the customer requests it or when the paid period ends, and whether a failed payment counts before its retries end.
- **Currency**: each currency in which the source bills, as a figure of its own.

## Population

A billing source records only the accounts that entered payment. A finding that cites it supports a claim about paying customers, not about every account or every user.
