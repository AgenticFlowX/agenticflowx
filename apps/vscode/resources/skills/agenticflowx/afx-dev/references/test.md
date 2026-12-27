## 4. test

Generate or run tests based on spec requirements.

### Usage

```bash
/afx-dev test [scope]
```

### Context

- **Scope**: $ARGUMENTS

### UI journeys

For authorised interactive work, inspect the rendered view before acting and after meaningful changes. Compare required icons and copy to the source. Check narrow controls, focus, feedback and recovery. Report actual behaviour separately from visual and usability observations. Use the optional `/afx-ui-acceptance` skill if present. For generation-only requests, include those expectations in the plan without launching a browser.

### Process

1. **Identify Requirements**: Read `spec.md` and `design.md` for the scope.

2. **Check Coverage**: Compare existing tests vs requirements.

3. **Generate/Run**:
   - Use the project's configured test command. For Nx projects, run the installed local CLI: `./node_modules/.bin/nx test [scope]` (do not download a test runner implicitly).
   - Create new tests for missing scenarios.

4. **Link**: Ensure test descriptions reference spec scenarios if possible.

### Test Generation Rules

1. **Spec-Driven**: Tests should cover scenarios from `spec.md` acceptance criteria.
2. **Layer Coverage**: Unit tests for repository/service, integration for actions.
3. **Mock Boundaries**: Mock at repository layer for service tests, mock at service for action tests.

### Output

````markdown
## Test Report: {scope}

### Coverage Analysis

| Requirement        | Test Exists | Status  |
| ------------------ | ----------- | ------- |
| FR-1: Create claim | Yes         | Passing |
| FR-2: Upload photo | No          | Missing |

### Tests Run

```bash
./node_modules/.bin/nx test {package}
```

Results: {X} passed, {Y} failed, {Z} skipped

### Tests Generated

- `{test-file}.test.ts` - {description}

### Recommendations

1. Add test for {missing scenario}
2. Fix failing test: {test name}

### Traceability

- [ ] Session Log updated
- [ ] Proven completion criteria marked (if task-based)
- [ ] Discovered Issues documented (See [Bidirectional Traceability](#bidirectional-traceability-mandatory))

Next: /afx-check path {feature-path} # Verify after tests pass

```

Or if tests fail:

```

Next: /afx-dev debug # Investigate test failures
````
