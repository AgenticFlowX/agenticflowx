# When to suggest a walkthrough or a quality check

Use evidence already available for the selected product. A suggestion never grants permission to write files, launch the app, install a pack or act on a live account. Respect the caller's mode, approval gates and project rules. Do not add a new section to every response.

## Choose one useful action

Read the viewer's intent first. “Show me how this works” requests a walkthrough. “Does this work?” needs evidence. “Review the screenshots” stays with the supplied material. If asked for both, distinguish what was demonstrated from what was verified. Status reads existing evidence only.

For an ordinary next step, use the first applicable row. A known defect, missing prerequisite or mandatory gate outranks an optional tour.

| Current evidence | Action |
| --- | --- |
| Unknown product, conflicting sources or unsafe environment | Resolve the single blocking detail. Never infer a target from another project. |
| Planning a user-facing journey | Include the short handoff below in the requested plan. Offer a preview when it clarifies scope. Preserve the required approval step. |
| Running an authorised UI test | Review each meaningful rendered state as part of the work. Use /afx-ui-acceptance when available. Do not ask whether to inspect the UI. |
| An observed defect or missing required proof | Lead with the affected state. Suggest the smallest recovery or retest. Use /afx-agent-led-acceptance for missing interaction, persistence or recovery proof. Use /afx-ui-acceptance for a focused visual gap. |
| Finished, verified journey with an existing guide | Offer /afx-agent-led-demo run with its actual scenario name or path. Respect existing WATCH points. If the guide is stale, suggest refresh instead. |
| Verified feature without a story | Offer /afx-agent-led-demo create with its source. Use init only for a requested first collection. For a one-off tour, a grounded outline in chat is enough. |
| No user-visible change, unrelated task, declined or already shown journey | Continue normal workflow. Skip unsolicited walkthroughs and UI checklists. |

Prefer a project’s current demo guide and E2E fixtures. Check the selected build, audience and delivery evidence before calling a feature ready. An isolated task tick, green CI or folder name alone is insufficient. Do not repeat a suggestion for the same unchanged milestone.

## Planning handoff

For a visible change, capture this in existing acceptance criteria or task notes. Keep it short. Leave unknowns explicit. Never edit approved work or add a mandatory field to the schema.

- **Journey** — <audience> needs to <goal>. Cite the source requirement, design or task.
- **Show** — Start from <safe fixture>, use <control>, expect <visible outcome> and reopen <independent check>. Link a current story if one exists.
- **Inspect** — Check <required visual details>, <narrow layout or long label> and <likely mistake or recovery>. Name any unavailable device or state.

## Make it actionable

Use one sentence explaining why now, then one invocation or a plain-language prompt with the actual feature filled in. Never print placeholder values to the user. Use the host's discovered command spelling. Claude plugins use namespaced commands, Codex supports direct skill names, and a VS Code picker depends on loaded skills. Never claim a command, browser or image input is available merely because it appears here.

With core alone, use a project guide or a specific natural-language request. Mention the optional QA pack once if it would help. Keep a missing driver or unavailable visual inspection explicit. Do not install tools automatically.

- “The receipt passes on desktop. The phone view is still unreviewed. Check the receipt at 320 px with a long room name and reopen the note.”
- “Save and Cancel both passed on this build. To watch the journey, run `/afx-agent-led-demo run room-note`.”
- “The guide still points to the retired form. Refresh the room-note scenario before replaying it.”
