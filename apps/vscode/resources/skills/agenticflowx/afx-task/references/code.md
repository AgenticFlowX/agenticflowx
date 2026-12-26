# code {id}

**Purpose:** The shared implementation engine. Load the context appropriate to the task artifact and write code with `@see` traceability.

**Absorbed from:** `afx-dev code`

**Implementation:**

1. **Resolve the task artifact**
   - **Standard SDD:** `tasks.md` containing the selected `### N.N` task group.
   - **Dash:** `<feature>.md` with `type: DASH` containing the selected `### N.N` task group.
   - **Sprint:** `<feature>.md` with `type: SPRINT`, all three approvals `Approved`, and the selected `#### N.N` task group.
   - When `AFX_BLUEPRINT_CONTEXT_JSON` is present, load `blueprint-policy.md` and validate its roots, IDs, revision and policy before coding.
   - Reject any other single-document type rather than guessing.

2. **Load Context**
   - Confirm the owning checkout and active writers. On worktree creation or resumption, use the optional `afx-git-workflow` registration procedure only for an explicitly configured, trusted tracker. If configured but unavailable, report the gap and continue without editing the workspace. Core works without the Dev pack.
   - Before expensive checks, inspect host load, free disk and active jobs. Reuse current evidence where allowed. Respect known daily and weekly limits. Unknown usage stays unknown.
   - **Standard SDD:** read the selected task group, its mapped requirements/design anchors, and only the relevant sections of `spec.md` and `design.md`.
   - **Dash:** read frontmatter, Purpose, the selected task group and criteria, file scope, dependencies, and Work Sessions. Do not require or invent `spec.md`/`design.md`.
   - **Sprint:** read its Spec, Design, selected task group and Work Sessions from the same approved document.
   - Read existing source code to understand current patterns and architecture.

3. **Implement**
   - Write source code fulfilling the task requirements
   - Follow existing code patterns and architecture in the project
   - Run build/test/lint as needed

**`code all <name>` variant:** Resolve the feature's `tasks.md`, collect task-group IDs with at least one unchecked completion criterion in document order, and run the same `code {id}` implementation flow for each task one at a time. Stop after the first failed build/test/verification gate and report the next remaining task instead of continuing blindly.

## Code Drift Guardrail (MANDATORY)

During implementation, if you discover that the requested logic fundamentally conflicts with the codebase, introduces severe edge cases unaccounted for in `design.md`, or requires >5 lines of unmapped complex logic:

1. **STOP CODING.** Do not hack around the design or unilaterally invent new architecture.
2. **Proactive Capture:** Log the drift in `journal.md` detailing the discrepancy, the impact, and your recommended architectural course correction.
3. **Escalate:** Stop execution and prompt the user: _"I've hit a logic conflict with the design. See `journal.md` for my analysis. We need to update the design via `/afx-design` or `/afx-spec` before I can continue coding this task."_
4. **Resume:** Once the user updates the source of truth, resume the `/afx-task code {id}` command.

5. **Apply traceability policy**:

   In normal in-repository mode, add `@see` annotations as below. In Blueprint external mode, do not edit the code checkout merely to add trace markers; append the source repository/path/symbol-or-range → artifact path/anchor association to the Blueprint trace store under the declared artifact root instead. A repository instruction that mandates inline annotations is a blocking policy conflict until explicitly resolved.

   **Inline-mode `@see` annotations** (class and function level):

   ```typescript
   /**
    * User authentication service
    *
    * @see docs/specs/user-auth/design.md [DES-API]
    * @see docs/specs/user-auth/tasks.md [2.1]
    */
   export class AuthService {
     /**
      * @see docs/specs/user-auth/spec.md [FR-1]
      * @see docs/specs/user-auth/design.md [DES-SEC]
      */
     async login(credentials: LoginInput): Promise<AuthResult> {
       // implementation
     }
   }
   ```

   **Annotation Rules:**
   - Annotate exported classes, interfaces, and functions that fulfill spec requirements
   - Use Node ID syntax: `@see path/to/file.md [NODE-ID]`
   - Line-level annotations ONLY for non-obvious requirement implementations
   - **NEVER** dump blanket `@see` at the top of the file
   - **NEVER** annotate every line — that creates noise

6. **Verify before recording work**
   - Trace the changed path and run required checks. For interaction criteria, operate the authorised target and read back its state. Use the QA pack if available. Report untested targets explicitly.
   - For independent acceptance, hand an authorised fresh operator the revision, criteria, safe fixture, allowed actions, cleanup and evidence destination. Withhold your verdict. If unavailable, mark independent review pending.
   - Consolidate findings once. Correct reproducible defects and rerun affected checks plus mandatory gates. Record the remaining risk and next owner.

7. **Update the resolved task artifact**:
   - Mark the task criteria `[x]` only after implementation and its stated checks pass.
   - Append a `Coded` row with the files you modified in the artifact’s existing Work Sessions section:

     ```markdown
     | 2026-03-31 | {id} | Coded | auth.service.ts, auth.action.ts | [x] | [] |
     ```

   - Update `updated_at`.
   - For standard SDD, annotate against `tasks.md [N.N]` plus relevant FR/DES nodes.
   - For Dash or Sprint, trace against `docs/specs/<feature>/<feature>.md [N.N]`; do not invent FR/DES nodes. In Blueprint external mode, this association belongs in the external trace store.
