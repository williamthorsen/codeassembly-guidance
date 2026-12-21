---
lens: Retention and churn
label: Retention and churn
prefix: RC
---

# Retention and churn lens

This lens reads which customers stay, which leave, and when. It separates a customer who cancels from one whose payment fails, and a customer who leaves from a user who stops using a team account that keeps paying.

## RC01: Cohort retention

**Look for:** The share of each start cohort that is still paying after each period, and a cohort or a period at which the curve drops or flattens.

**Ask a relay source:** Paying accounts per start month, and how many of each are still paying after 1, 3, 6, and 12 months; what the source counts as a start and as a cancellation.

**Counts:** customers

**Domains:** application, billing

## RC02: Voluntary and involuntary churn

**Look for:** The split between customers who cancel and customers lost to a failed payment, and a change in either across the window.

**Ask a relay source:** Cancellations per month, split by cancellation and failed payment; how many failed payments were recovered, and within what period.

**Counts:** customers

**Domains:** billing

## RC03: Recorded reasons and usage before churn

**Look for:** The reasons that a source records at cancellation, and a usage pattern, such as fewer active users, that precedes a cancellation.

**Ask a relay source:** Cancellations per recorded reason; for accounts that cancelled, the active users per account in the months before cancellation, against accounts that stayed.

**Counts:** customers

**Domains:** application, billing, support
