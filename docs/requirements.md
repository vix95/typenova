# Requirements of the owner

What the owner has decided about the look and the behaviour of TypeNova. Every test run, audit and release checks this list item by item. Numbers are never changed or reused. States: `new`, `planned` (a plan waits for approval), `done` (built and checked, with its commit), `replaced by R-<nr>`.

| Nr | Area | Date | Requirement | How to check | State |
|----|------|------|-------------|--------------|-------|
| R-1 | Chat | 2026-12-28 | A "Chat" page with any model (cloud or local), chosen in the side panel before "Code". The right panel of the assistant stays as it is. | `e2e/chat.e2e.mjs`, the side panel shows Chat before Code | done (0.5.226, 367c901) |
| R-2 | Code | 2026-12-28 | The agent works in one of two ways, chosen by the person: "Coder" (a typical coding agent) and "My team" (the person's own team of agents). | Choice on the Code page, kept in the session, e2e of both | done (0.5.228) |
| R-3 | Code | 2026-12-28 | The coding agent reads PDF files, pictures and screenshots, with every provider (Claude, cloud services, local models). | e2e: a PDF and a picture read with Claude and with a local service | done (0.5.227, eaee4f6) |
| R-4 | Code | 2026-12-28 | The coding agent can take screenshots itself. | e2e: the screenshot tool asks, takes the picture and hands it to the model | done (0.5.227, eaee4f6) |
| R-5 | My team | 2026-12-28 | "My team" has its own menu, a configurator in which the person creates teams of agents and sets each one up: role, instructions, model, context, effort, parameters. | e2e of the configurator, a team kept after a restart | done (0.5.228) |
| R-6 | My team | 2026-12-28 | The person defines the flow of a team: what each member does and in what order (e.g. one comes up with ideas, a second writes the code, a third checks it). | e2e: a flow of three members runs in its order, a check can send the work back | done (0.5.228) |
| R-7 | My team | 2026-12-28 | A team works with official models over their APIs and with local models, also mixed in one team. | e2e: members on Claude and on a local service in one run | done (0.5.228) |
| R-8 | My team | 2026-12-28 | Members read, search, change files and run commands, with the same questions for permission as the main agent. | e2e: a member's change waits for the person's permission | done (0.5.228) |
| R-9 | My team | 2026-12-28 | A default model of the members is set in the session, and the definition of a member can override it. | e2e: a member without a model uses the default, one with a model uses its own | done (0.5.228) |
| R-10 | My team | 2026-12-28 | A full view of the work ("like Jarvis"): a quick summary, the flow and how far it is, a look inside every member and the logs. | Screenshots in three looks, e2e of the summary, the flow, a member's transcript and the log | done (0.5.228) |
