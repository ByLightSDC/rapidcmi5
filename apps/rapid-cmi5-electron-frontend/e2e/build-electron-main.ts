import { execFileSync } from 'node:child_process';
import { workspaceRoot } from '@nx/devkit';

// The specs launch the built main process from dist, so it has to be built
// before the first case starts. A webServer entry cannot ensure that, because
// Playwright waits only for a webServer that has a url or an output to match.
// Nx runs through Node itself, because the npx shim on Windows is a command
// script that cannot start without a shell.
export default function buildElectronMain(): void {
  execFileSync(
    process.execPath,
    [require.resolve('nx/bin/nx.js'), 'build', 'rapid-cmi5-electron'],
    {
      cwd: workspaceRoot,
      stdio: 'inherit',
    },
  );
}
