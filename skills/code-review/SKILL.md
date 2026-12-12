---
name: code-review
description: Review code for bugs, security problems and unclear parts, ranked by severity.
---
# Code review

1. Read the files involved with read_file (and search_files for callers) before judging.
2. Look for, in this order: wrong results and crashes; security problems (injection, path traversal, secrets in code, unsafe deserialisation); data loss; race conditions; resource leaks; missing error handling at trust boundaries; performance traps; unclear names.
3. For every finding give: file and line, what goes wrong, a concrete input or situation that triggers it, and the smallest fix.
4. Rank findings most severe first. Say plainly when you found nothing serious. Do not pad the list with style nitpicks.
5. Never change files during a review unless the user asks you to apply the fixes.
