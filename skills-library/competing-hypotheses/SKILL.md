---
name: competing-hypotheses
description: "Use when evidence is ambiguous or several explanations are plausible (attribution, cause of an incident, who is behind something): Analysis of Competing Hypotheses with a consistency matrix that focuses on disproving."
category: OSINT and investigations
source: https://github.com/Liberty91LTD/cti-skills/blob/eef29d09b60b9abb8fb2097a7e53852b0e92e86b/skills/ach/SKILL.md
license: MIT, Copyright (c) 2026 Liberty91 Ltd (Liberty91LTD/cti-skills)
---
<!-- Adapted for OLLM from the source above (core guidance kept; tool, script and orchestration sections removed). -->

Analysis of Competing Hypotheses (ACH) evaluates all plausible explanations against all significant evidence, to reduce confirmation bias.

When to use: attribution questions, ambiguous situations, high-stakes assessments, disagreement between analysts.

Step 1: Hypotheses first, before reading evidence
- At least 3 hypotheses; include one that challenges your first instinct and, where fitting, "unknown actor" or "coincidence".
- Make them mutually exclusive where possible.
- Once evidence is read, hypotheses may be added (marked "added after evidence") but never removed or reworded. A hypothesis is only rejected through the matrix.

Step 2: List the evidence
- One row per claim: id (E01...), the claim in one sentence, its source, and its rating (see source-assessment). Absence of evidence goes in a note, not a row.

Step 3: Consistency matrix
- For each evidence row and hypothesis mark C (consistent), I (inconsistent) or NA (not applicable).
- Remove non-diagnostic rows: a row with the same mark for every hypothesis tells you nothing; list it separately.
- Weight the remaining rows: strong, well-sourced evidence 3; good 2; weak or single-source 1; unverified, disputed or from an adversary's own claims 0.

Template:
| id | Claim | Rating | Weight | H1 | H2 | H3 |
| E01 | ... | B2 | 2 | C | I | C |
| Weighted inconsistency | | | | 0 | 2 | 0 |

Step 4: Analyse by disproving
- For each hypothesis report the count of I cells and the weighted inconsistency score (sum of weights of its I cells).
- The hypothesis with the least weighted inconsistency is the most likely, not proven.
- One weak item never eliminates a hypothesis alone.
- Check sensitivity: which few items drive the result? If they are wrong, does the ranking change?

Step 5: Report
- The question, hypotheses, matrix, non-diagnostic evidence.
- Ranking with the reasons, the key items it rests on, and a confidence level (cap at Moderate when key evidence is weak or unverified).
- What new evidence would change the conclusion (indicators to watch).
