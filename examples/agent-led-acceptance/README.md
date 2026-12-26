# Check agent-led acceptance in VS Code

Use a disposable workspace with the [RoomLedger procedure and QA skill](https://github.com/AgenticFlowX/afx/tree/1da6568900b10b26ed2c28d1d606756e910ac0d0/examples/agent-led-acceptance). The linked revision identifies the test inputs. Check the extension's bundled version separately.

1. Review the fixture and skill contents before granting workspace trust. Try standard skill discovery first.
2. In AFX Settings → Skills, refresh and check the source of `afx-agent-led-acceptance`. Verify that the selected runtime can read the skill and its supporting files. Resolve duplicate sources before testing.
3. If you need a custom directory, place reviewed skill folders under `team-skills` in the fixture. Merge the path from [settings.example.json](settings.example.json) with existing workspace settings. Resolve it on the extension host, especially in WSL.
4. Start a fresh chat. Check that the command appears once. Run the linked Save and Cancel scenario using a host with browser controls. Record the runtime, reopened value and cleanup. A command listing alone only proves discovery.
5. Refresh after an update and compare sources. Test a missing folder by moving the disposable directory aside, then restore it. Check for a fallback copy. Remove only the settings and data added for the fixture.

Keep personal paths and reports private. Leave credentials, trust decisions and Human sign-off to the user.
