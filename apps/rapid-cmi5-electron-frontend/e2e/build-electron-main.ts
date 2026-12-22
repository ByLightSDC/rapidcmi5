import { execFileSync } from 'node:child_process';
import { workspaceRoot } from '@nx/devkit';

// The specs launch the built main process from dist, so it has to be built
// before the first case starts. A webServer entry cannot ensure that, because
// Playwright waits only for a webServer that has a url or an output to match.
export default function buildElectronMain(): void {
  execFileSync('npx', ['nx', 'build', 'rapid-cmi5-electron'], {
    cwd: workspaceRoot,
    stdio: 'inherit',
  });
}
