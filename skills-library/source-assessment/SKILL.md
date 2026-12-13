---
name: source-assessment
description: "Use when rating how reliable a source is and how credible a piece of information is, with the NATO Admiralty Scale (reliability A-F, credibility 1-6), for example 'is this reliable?' or 'rate this source'."
category: OSINT and investigations
source: https://github.com/Liberty91LTD/cti-skills/blob/eef29d09b60b9abb8fb2097a7e53852b0e92e86b/skills/source-assessment/SKILL.md
license: MIT, Copyright (c) 2026 Liberty91 Ltd (Liberty91LTD/cti-skills)
---
<!-- Adapted for OLLM from the source above (core guidance kept; tool, script and orchestration sections removed). -->

Tag every piece of collected information with a two-character Admiralty code, for example B2. Rate the source and the information separately.

Source reliability (track record and access):
- A Completely reliable: direct access to what it reports, no history of retractions on this kind of claim.
- B Usually reliable: established source with indirect access (sample analysis, partner data), good history.
- C Fairly reliable: access not disclosed, or mixes own findings with aggregation; mixed accuracy.
- D Not usually reliable: no originating source found, anonymous tips, wrong before.
- E Unreliable: documented history of inaccurate or fabricated claims.
- F Cannot be judged: new or unknown source, automated feed with no accuracy history, an actor's own claims.

Information credibility (the claim itself):
- 1 Confirmed: corroborated by two or more independent sources, consistent with evidence.
- 2 Probably true: not confirmed but logical and consistent.
- 3 Possibly true: plausible, single source, not specifically corroborated.
- 4 Doubtful: possible but not logical, or contradicts some known information.
- 5 Improbable: contradicted by established information; possibly disinformation.
- 6 Cannot be judged: no basis to evaluate.

Examples: A1 an official advisory confirmed by forensic analysis; B2 an established research team's report consistent with other data; C3 a blog post with partial analysis; D4 an anonymous channel's claim with no detail; F6 a new automated feed.

How to apply:
1. Rate each item when you collect it.
2. Weight evidence by rating in analysis: A1 outweighs D4.
3. Show the rating next to each source in reports.
4. Re-rate and note it when new corroborating or contradicting information arrives.

Common mistakes:
- Confusing source reliability with information credibility (a reliable source can relay a wrong claim).
- Rating every vendor or outlet A1.
- Treating five outlets repeating one report as five sources: trace to the original; independence matters.
- Leaving the rating out because it seems obvious.
- Rating an organisation once and forever: rate per item.
