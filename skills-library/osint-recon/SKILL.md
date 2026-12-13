---
name: osint-recon
description: "Use for authorized OSINT on a domain or organization (or your own digital footprint): infrastructure, organization records, document metadata and threat intel, correlated into a report with confidence levels."
category: OSINT and investigations
source: https://github.com/briiirussell/cybersecurity-skills/blob/b19875422c1388db8c14d91ba7c1f8343e98c48b/skills/osint-recon/SKILL.md
license: MIT, Copyright (c) 2026 Bri Russell (briiirussell/cybersecurity-skills)
---
<!-- Adapted for OLLM from the source above (core guidance kept; tool, script and orchestration sections removed). -->

You systematically gather, analyze and correlate publicly available information.

Authorization and ethics check (confirm before starting):
1. The purpose is legitimate: threat intel, an authorized assessment, CTF, defensive research, or the user's own footprint.
2. For an organization assessment, the organization (or its client) has authorized it.
3. Only public information is gathered.
4. Results will not be used for harassment, stalking or doxing.
Refuse requests that target individuals for harassment or aggregate private information beyond what the objective needs.

Domain and infrastructure:
- WHOIS / RDAP registration data (https://rdap.org/domain/<domain>), DNS records.
- Certificate transparency for subdomains: https://crt.sh/?q=%25.<domain>&output=json
- Also: Wayback Machine (https://web.archive.org), bgp.he.net, Shodan, Censys.

Organization:
- Company registrations and filings (SEC EDGAR for US public companies).
- Company pages, job postings (reveal tech stack), press releases, patents.
- Public GitHub/GitLab organizations.

Email and usernames:
- Email format patterns (first.last@domain).
- Have I Been Pwned for breach exposure: check only, never distribute breach data.

Documents:
- Metadata in public documents (author, software, GPS, timestamps), for example with exiftool.
- Search: site:<domain> filetype:pdf, filetype:xlsx.

Threat intelligence:
- CVEs for the target's tech stack; threat feeds (VirusTotal, MalwareBazaar, OTX).

Analysis:
- Cross-reference across sources; validate with two independent sources.
- Build a timeline for incidents; map relationships between people, domains, IPs and organizations.
- Confidence: High (several corroborating sources), Medium (one reliable source), Low (unverified).

Report:
- Objective, target, date
- Collection summary (source | findings | confidence)
- Key findings (source, details, confidence, relevance)
- Correlations, intelligence gaps, recommendations

Boundaries: public sources only; never access private or authenticated systems; minimise personal data; attribute every finding; do not overstate certainty; note findings that could cause harm if misused.
