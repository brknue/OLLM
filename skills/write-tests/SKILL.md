---
name: write-tests
description: Add focused automated tests for a function or module using the project's existing test framework.
---
# Write tests

1. Find the existing test setup (package.json scripts, pytest.ini, test folders) and follow its conventions. Do not add a new framework if one exists.
2. Cover: normal use, edge cases (empty, very large, unicode, boundaries), invalid input, and failure paths.
3. One behaviour per test, with a name that says what it checks.
4. Run the tests with run_command. If a test fails, decide whether the test or the code is wrong; report real bugs instead of weakening the test.
