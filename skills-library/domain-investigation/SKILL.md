---
name: domain-investigation
description: "Use when asked to investigate or characterize a suspicious domain or hostname: registration age, DNS, hosting, certificates, reputation and existing scans, with pivots to related infrastructure."
category: OSINT and investigations
source: https://github.com/Liberty91LTD/cti-skills/blob/eef29d09b60b9abb8fb2097a7e53852b0e92e86b/skills/domain-investigation/SKILL.md
license: MIT, Copyright (c) 2026 Liberty91 Ltd (Liberty91LTD/cti-skills)
---
<!-- Adapted for OLLM from the source above (core guidance kept; tool, script and orchestration sections removed). -->

You investigate a domain end to end and return a rated summary with pivot candidates. The original chains paid threat-intel APIs; this version uses free public sources that work with fetch_url, and names the keyed services as optional.

1. Validate and triage
- Confirm it is a domain (not an IP or full URL); strip the URL to its host.
- Rule out obvious false positives: very popular domains, the user's own infrastructure.

2. Collect
- Registration: RDAP https://rdap.org/domain/<domain> (registrar, creation date, status). Calculate age in days.
- DNS: https://dns.google/resolve?name=<domain>&type=A (also MX, NS, TXT).
- Certificates: https://crt.sh/?q=<domain>&output=json (first seen, sibling names on the same certs).
- Existing scans: urlscan.io search https://urlscan.io/api/v1/search/?q=domain:<domain> (search only; never submit private URLs).
- History: Wayback Machine https://web.archive.org/cdx/search/cdx?url=<domain>&limit=20
- Optional with the user's own keys: VirusTotal, Shodan, AlienVault OTX, Censys.

3. Consolidate
- Verdict: malicious / suspicious / clean / unknown, with the reasons.
- Registration (registrar, created, age), DNS (A, NS, MX), hosting (resolved IP, ASN, country), certificates, content (what scans show), community reports.

4. Prioritize pivots
1. Resolved IP (then look at other domains on it).
2. Certificate siblings (strong infrastructure link).
3. Newly registered look-alike domains (created under 30 days, similar pattern).
4. Passive DNS neighbours (weaker).

Special cases:
- Domains under 7 days old are common in phishing: flag even with a clean reputation, and look for siblings.
- Parked or sinkholed domains are not automatically malicious.
- Subdomains of CDNs (for example xyz.cloudfront.net): the hostname pattern and what it fronts matter, not the CDN.
- Ransomware leak-site mentions of an organization name are often name collisions; confirm the victim's website matches, and never present a leak-site claim as a confirmed breach.
- No hit does not mean clean.

Return: title, summary (2-3 sentences), verdict and confidence, the consolidated fields, top 3-5 pivots, source ratings, date, next steps.
