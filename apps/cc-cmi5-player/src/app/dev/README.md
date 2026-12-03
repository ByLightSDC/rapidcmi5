# Configure the offline scenario in the lesson player

Start the development player with `npx nx serve cc-cmi5-player --port=4201`.
Open the [lesson with the harness enabled](http://localhost:4201/course/blocks/name/au/index.html?fixture=team-graders).
For another port or public path, append `?fixture=team-graders` to the player's
`index.html` URL. This opens the staged AU in the player's offline test session.

1. Open **Autograders** in the lesson toolbar.
2. Expand **Test Harness**, select a check, and click **Emit pass** or **Emit fail**.
3. Switch slides or reopen the drawer to inspect the same results. A later failure preserves a completed check, as it does in the player. **Reset fixture** restores the configured starting results.

## Preview console effects

Open a ready console on the scenario slide. Its loading animation runs for 1.5 seconds and fades to black. With the preview open, choose an unfinished check in **Autograders → Test Harness** and click **Emit pass** or **Emit fail**. A thin highlight briefly appears along the top edge of the frontmost matching preview. Choose another unfinished check or reset the fixture to replay it.

## Preview module completion

In **Test Harness → Module completion**, choose **Preview complete** for an ungraded result or **Preview pass** for a sample 90% grade. Both open the player’s unit result dialog with the current module title and play the completion medal. Choose **Keep reviewing** to replay either result. The preview only sets the dialog state. Saved progress and LMS reporting continue to reflect actual learner activity.

## Edit the scenario

Edit [scenarioFixture.config.ts](./scenarioFixture.config.ts), save, and reload the lesson. The same configuration feeds the normal individual and team scenario views. The scenario UUID selects the lesson scenario that receives these resources.

| Field | What appears in the player |
| --- | --- |
| `name`, `status`, `message` | Scenario header and status indicator |
| `vms`, `containers` | Each entry creates a named resource row. Set its `icon`, `status`, or status `message`. VMs also accept `powerState`. |
| `consoles` on a resource | Each entry creates a button on that resource. Set its `name`, `protocol`, and optional `status`. Click a ready console on the scenario slide to open the Guacamole window with a black display. You can drag, resize, maximize, and close it offline. An empty array creates a resource without console buttons. |
| `graders` | Add or rename checks, set `enabled: false` to omit one, or use an empty list to hide the harness. Use `question` for the prompt and `completed: true` to start passed. The array order sets the displayed task order. |

Console protocols are `rdp`, `vnc`, `ssh`, `telnet`, `hypervisor`, and `kubernetes`. The default fixture includes a Windows Analyst RDP console, a Log collector SSH console, and the 20 checks documented in the Table 1 lesson.
