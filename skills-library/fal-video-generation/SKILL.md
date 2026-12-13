---
name: fal-video-generation
description: "Generate or transform a fal video clip. Use for image animation, reference video, extension, restyling or upscaling; use storyboard-to-short-film for a complete cut."
category: Developer tools
source: https://github.com/fal-ai-community/skills/blob/e3419a0ee8942cdd178dcb3aebee9b24e5f34a3f/skills/fal-video-generation/SKILL.md
license: MIT, Copyright (c) 2026 fal.ai (fal-ai-community/skills)
---
<!-- Imported unchanged from the source above for OLLM (passed OLLM's automated safety, self-containment and license checks). -->

# Fal Video Generation

Read [the production guide](references/production-guide.md) for this workflow.
It preserves fal's published production guidance, not a promise that every host tool exists here.

Before execution, map host-specific tools to available capabilities. Use `genmedia`
for model calls in terminal agents, or the installed fal MCP tools in plugin hosts.
Resolve current endpoints and inspect their contracts; the guide's model names and
prices are dated candidates. Preserve the user's model, provider, scope and budget.
Do not infer authorization from a guide's defaults or mandatory review language.

Check that the required local Python, Node, browser, renderer and media tools
exist before using them. Install publicly documented dependencies only within the
user's authorized setup. Otherwise report the missing dependency and stop the
dependent stage. This package does not supply hosted execution or an asset library.

Read supporting references from this skill folder as the guide directs.
Record actual request IDs and output paths. Deliver only artifacts you inspected;
identify incomplete stages and unverified checks.
