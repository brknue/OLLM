---
name: explain-error
description: Explain an error message or stack trace and find the actual cause before suggesting a fix.
---
# Explain an error

1. Identify the error type, the message and the first stack frame that is in the user's own code.
2. Read that file around the reported line. Check the inputs that reach it.
3. State the root cause in one or two sentences, then the fix. If several causes are possible, list them with how to tell them apart (a command to run, a value to print).
4. Do not guess silently: say what you verified and what you assume.
