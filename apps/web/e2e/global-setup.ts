import { execFileSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const composeFile = path.join(workspace, 'compose.validation.yaml');

export default async function globalSetup() {
  execFileSync('docker', ['compose', '-f', composeFile, 'up', '-d', '--build', '--wait'], {
    cwd: workspace,
    stdio: 'inherit',
  });
  const logs = execFileSync('docker', ['compose', '-f', composeFile, 'logs', '--no-color', 'app'], {
    cwd: workspace,
    encoding: 'utf8',
  });
  const match = logs.match(/🔑\s+([A-F0-9]{8})/);
  if (!match) throw new Error('Bootstrap code was not found in validation app logs');
  process.env.E2E_BOOTSTRAP_CODE = match[1];

  return async () => {
    execFileSync('docker', ['compose', '-f', composeFile, 'down', '-v'], {
      cwd: workspace,
      stdio: 'inherit',
    });
  };
}
