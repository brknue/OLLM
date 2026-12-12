---
name: commit-message
description: Write a clear git commit message from the staged or working-tree diff.
---
# Commit message

1. Run `git diff --staged` (or `git diff` if nothing is staged) with run_command in the repository folder.
2. Write a subject line in the imperative mood, at most 72 characters, describing the effect (not the files).
3. Add a short body only if the why is not obvious: what problem this solves and anything a reviewer must know.
4. Do not commit unless the user asks you to.
