# Configure the offline scenario in the lesson player

Start the development player with `npx nx serve cc-cmi5-player --port=4201`.
Open the [lesson with the harness enabled](http://localhost:4201/course/blocks/name/au/index.html?fixture=team-graders).
For another port or public path, append `?fixture=team-graders` to the player's
`index.html` URL. This opens the staged AU in the player's offline test session.

1. Open **Autograders** in the lesson toolbar, or select the **AutoGraders** tab on the scenario slide.
2. Expand **Test Harness**, select a check, and click **Emit pass** or **Emit fail**.
3. Switch slides or reopen the drawer to inspect the same results. A later failure preserves a completed check, as it does in the player. **Reset fixture** restores the configured starting results.

## Edit the scenario

Edit [scenarioFixture.config.ts](./scenarioFixture.config.ts), save, and reload the lesson. The same configuration feeds the normal individual and team scenario views. The scenario UUID selects the lesson scenario that receives these resources.

| Field | What appears in the player |
| --- | --- |
| `name`, `status`, `message` | Scenario header and status indicator |
| `vms`, `containers` | Each entry creates a named resource row. Set its `icon`, `status`, or status `message`. VMs also accept `powerState`. |
| `consoles` on a resource | Each entry creates a button on that resource. Set its `name`, `protocol`, and optional `status`. Console clicks do nothing in fixture mode. An empty array creates a resource without console buttons. |
| `graders` | Add or rename checks, set `enabled: false` to omit one, or use an empty list to hide the harness. Use `question` for the prompt and `completed: true` to start passed. The array order sets the displayed task order. |

Console protocols are `rdp`, `vnc`, `ssh`, `telnet`, `hypervisor`, and `kubernetes`. The default fixture includes a Windows Analyst RDP console, a Log collector SSH console, and the 20 checks documented in the Table 1 lesson.
