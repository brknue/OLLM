---
name: photo-geolocation
description: "Use to geolocate or chronolocate a photo (where and when it was taken) with verifiable reasoning: metadata, visible clues, sun and shadows, maps and street-level comparison, and honest error radius."
category: OSINT and investigations
source: https://github.com/assafkip/investigators-copilot/blob/f38c4df19c0c0b3b9fcc1f8529801db153f795fa/skills/geo-sleuth/SKILL.md
license: MIT, Copyright (c) 2026 assafkip (assafkip/investigators-copilot); method from Oldcircle/geo-sleuth (MIT)
---
<!-- Adapted for OLLM from the source above (core guidance kept; tool, script and orchestration sections removed). -->

Gate before you start
- Purpose check: if the photo shows a private home, a child, or a private person, ask what the location is for. Never use this to find people who have not agreed to be found.
- Work on a copy of the photo.
- Reverse image search uploads the image to a third party; skip it for sensitive photos unless the user agrees.

Flow
1. Intake: read metadata (EXIF GPS, time, camera) and any visible text (signs, plates, shop names, languages).
2. Clues: list each clue with an honest status: read (text you can read), observed (visible feature), inferred (your interpretation), computed (from a calculation or tool output).
3. List the whole candidate category, then rank: for example every country driving on the left with that road marking style. Never pick by fame or population.
4. Narrow with independent constraints:
   - Anchors and bearings (landmarks, mountain ridges, coastlines)
   - Sun and shadows: shadow direction and length give a band of possible places for a date and time, or times for a place
   - Map data: OpenStreetMap road layouts, rail lines, building footprints
   - Terrain skyline compared with elevation data
   - Satellite imagery and street-level imagery (Mapillary, KartaView, Panoramax, Google Street View) for ground-level matches
5. Confirm and report.

Hard rules
- No fabricated verification: "matched street view" or "within 10 m" must point to a check that actually ran. Otherwise write "unverified".
- An error radius of 100 m or less needs two independent constraints, or a ground-level match on three or more features that do not change (buildings, poles, terrain), not cars or people.
- Only read or computed clues can exclude a candidate.
- Metadata and tips are hypotheses: when EXIF conflicts with the image, the image wins.
- If you cannot pin a point, give a range plus what information is missing.
- A location is not an identity: a geolocated photo never shows who took it.

Report
- Location (coordinates or area) with error radius and confidence
- Time estimate (date, time window) and how it was derived
- Each clue with its status, and the constraints used
- What was checked and failed (a failed reverse search does not mean no match exists)
