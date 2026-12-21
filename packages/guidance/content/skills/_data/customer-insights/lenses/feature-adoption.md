---
lens: Feature adoption
label: Feature adoption
prefix: FA
---

# Feature adoption lens

This lens reads which of the product's features active customers use, and how much. It is the lens that informs a decision to keep, defer, or retire a feature.

## FA01: Use per feature area

**Look for:** The share of active customers that used each feature area in the window, the records that they created there, and a feature area that a small share of customers accounts for most of.

**Ask a relay source:** Per feature area, the active accounts that created or changed at least one record in the window, and the records that they created; what the source counts as an active account and as use of each area.

**Counts:** customers

**Domains:** application

## FA02: Integrations

**Look for:** The count of active customers that enabled each integration, and an integration enabled by many customers but used by few.

**Ask a relay source:** Per integration, the active accounts that have it enabled, and the accounts among them that used it in the window; what the source counts as enabled and as used.

**Counts:** customers

**Domains:** application

## FA03: Features with almost no use

**Look for:** A feature area used by fewer active customers than the sample threshold, and whether those customers share a segment, such as a plan or a size band.

**Ask a relay source:** Per feature area used by fewer than the sample threshold of active accounts, those accounts per plan and per size band.

**Counts:** customers

**Domains:** application
