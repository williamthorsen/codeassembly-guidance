---
lens: Segments
label: Segments
prefix: SG
---

# Segments lens

This lens reads how customers differ by account type, plan, and size, and how users relate to customers. It is the lens that checks whether a pattern seen in the whole population is also true within each segment.

## SG01: Account type and plan

**Look for:** The count of customers per account type and plan, and a segment whose share is growing or shrinking across the window.

**Ask a relay source:** Paying accounts per account type and plan at the start and the end of the window; how the source defines each account type.

**Counts:** customers

**Domains:** application, billing

## SG02: Account size

**Look for:** The distribution of customers by size, such as the number of seats or of the product's main records, beyond the average, and a size band that behaves differently from the rest.

**Ask a relay source:** Accounts per size band, with the band limits that the source uses; the median and the quartiles of size.

**Counts:** customers

**Domains:** application, billing

## SG03: Users per customer

**Look for:** The relation between seats paid for and users active, and customers that pay for seats that nobody uses.

**Ask a relay source:** Per account size band, the seats paid for and the users active in the last 30 days; what the source counts as an active user.

**Counts:** users

**Domains:** application, billing
