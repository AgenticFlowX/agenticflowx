# complete {id}

**Purpose:** Mark task as done.

**Implementation:**

1. Resolve the selected task in standard tasks, Dash or Sprint as in `verify.md`. Preserve its headings and lifecycle fields.
2. Verify every completion criterion beneath the selected `### N.N` task-group heading is marked `[x]` (normally done by `code` after its checks pass)
3. If any criterion remains unchecked, stop and list it. Do not mark completion evidence without implementing and verifying that criterion.
4. Confirm current evidence for Gate 1 and every required Agent check, including interaction, review or CI where required. Stop on missing, stale, blocked or failing results. If the same completion is already recorded, report it without edits. Otherwise append one row to the artifact's Work Sessions table and leave Human pending.

   ```markdown
   | 2026-03-31 | {id} | Completed | auth.service.ts, auth.action.ts | [x] | [] |
   ```

5. Update the artifact's `updated_at` only after a change.
6. Report Agent completion separately from outstanding Human sign-off. Never set Human or change stored lifecycle status.
