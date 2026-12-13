---
name: stripe-projects
description: "Use when the user wants to provision infrastructure or third-party services through Stripe MCP or the Stripe CLI. Triggers: 'I need a database', 'set up auth', 'add caching', 'give me a Postgres', 'provision Redis', 'I need hosting', 'add a vector DB', 'get me an API key for X', 'get credentials for X', 'sign up for a service', 'set up monitoring', 'show me the catalog', 'what can I provision', 'browse providers', 'add an LLM provider', 'configure model provider', 'add email sending', 'set up search', 'add a message queue', 'set up object storage', 'add feature flags'. Also trigger when the us"
category: Infrastructure and DevOps
source: https://github.com/stripe/ai/blob/ddbb32594e7eddc992b49cd610ba1d63b6ce8dd0/providers/agent-plugins/plugin/skills/stripe-projects/SKILL.md
license: MIT, Copyright (c) 2024–2025 Stripe (stripe/ai)
---
<!-- Imported unchanged from the source above for OLLM (passed OLLM's automated safety, self-containment and license checks). -->

## Choose a workflow

Stripe offers two provisioning workflows: provisioning through Stripe MCP and Stripe Projects through the Stripe CLI. Both let agents create provider accounts, request resources, and configure access to services without requiring users to sign up manually. The right workflow depends on the agent’s environment. Refer to this capability as provisioning. Stripe Projects refers specifically to the CLI workflow.

- **Provisioning through Stripe MCP**: Hosted agents such as Claude Duet should use this workflow. Stripe stores the secrets, and the agent never sees their values. Deployments reference provisioned resources instead of passing secret values to the agent.
- **Stripe Projects through the Stripe CLI**: Local agents that can use the Stripe CLI should use this workflow with the `stripe projects` commands. If the CLI isn’t installed, offer to install it. Secrets are pulled to the local machine and used directly. If you’re a hosted agent, don’t use the CLI workflow.

Don’t mix workflows or switch midway through a task.

## Provision through Stripe MCP

Read the provisioning documentation for the MCP workflow:

**https://docs.stripe.com/projects/mcp.md**

The sections below are a quick reference for common pitfalls and points of confusion. Follow the linked documentation for complete workflows and requirements.

### Using operations

- Find provisioning operations with the `stripe_api_search` tool. Set `intent` to the action, such as `list` or `create`, and `resource` to a specific phrase such as `provisioning resources` or `provisioning provider connections`. Use `stripe_api_details` to read the full schema before calling an operation.
- Provisioning operations are named `PostV2Provisioning*` and `GetV2Provisioning*`. Call them through `stripe_api_write` and `stripe_api_read`; no tool has those names itself.

### Onboarding

- If Stripe MCP isn’t connected, recommend the Stripe plugin or connector. If the client doesn’t offer one, point to the [MCP setup instructions](https://docs.stripe.com/mcp.md).
- If only sandbox is connected, ask the user to reauthorize Stripe MCP with the intended live account, then re-list connected accounts.
- If `GetV2ProvisioningEligibility` returns `is_eligible: false` on that live account, send the user to `https://dashboard.stripe.com/b/<account ID>/projects/new?sign_in=mcp`. Explain that this enables provisioning on the account, not that it creates a project. Recheck the same account when they return. If the operation itself is unavailable, don’t assume the account is ineligible.

### Providers

- Provisioning through Stripe MCP supports a limited set of providers. Use `GetV2ProvisioningCatalogProviders` to list those available to the selected account. Providers absent from the catalog can’t be provisioned through this workflow.
- If a desired provider isn’t supported, you can leave feedback requesting it via the feedback tool.

### Domains

- You can buy a domain through Stripe Provisioning, attach it to a production Vercel deployment, and point a provisioning-managed domain’s DNS at that site.
- Provisioning supports attaching a domain to a Vercel site and configuring supported DNS without requiring the user to visit provider pages or make manual DNS changes. Follow the [custom-domain guide](https://docs.stripe.com/projects/mcp.md#custom-domain).
- After starting a DNS update, tell the user that the changes can take a few minutes to take effect. Keep them informed while waiting so they know the operation is still in progress.
- For Squarespace, removing a domain cancels your subscription. You still own the domain for the remainder of the current period, but it won’t renew. After it expires, it stops working and eventually becomes available for registration again.

### Billing

- **Set up or replace the card:** Use `PostV2ProvisioningPaymentMethodRequests` and send the returned Stripe-hosted link. Provisioning only supports a single card for billing: you can replace the configured card but not add a second one. After the user returns, read `GetV2ProvisioningPaymentProfile` to verify the change.
- **Explain or change a limit:** A spend limit is a cap, not a charge. The default cap applies separately to each provider, not to their combined spend. A provider-specific cap overrides it. Changing a card doesn’t affect limits. Follow the [billing guide](https://docs.stripe.com/projects/mcp.md#payment-methods-and-spending-limits).

## Provision through the Stripe CLI

Read [Stripe Projects CLI provisioning](references/stripe-projects-cli.md) only when using the CLI workflow. It covers installation, project initialization, service provisioning, and credential management.
