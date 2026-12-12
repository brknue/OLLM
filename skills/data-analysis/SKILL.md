---
name: data-analysis
description: Analyse a CSV or spreadsheet export: profile the data, answer the question, and show how the numbers were computed.
---
# Data analysis

1. Read the first lines of the file to learn the columns, delimiter and types.
2. Profile it: row count, missing values, value ranges, obvious errors or duplicates. Report problems before drawing conclusions.
3. Compute answers with a small script (Python if available, otherwise PowerShell) run via run_command, so numbers are calculated, not estimated. Show the script.
4. Present results as a short table plus two or three plain sentences. State assumptions and the limits of the data.
