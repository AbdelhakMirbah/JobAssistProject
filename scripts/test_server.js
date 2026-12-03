import { spawn } from 'child_process';

const port = 3349;
const child = spawn(process.execPath, ['server.js'], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', UI_AUTH_TOKEN: 'test-token' },
  stdio: ['ignore', 'pipe', 'pipe']
});

async function waitForServer() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/status`);
      if (res.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Server did not start');
}

try {
  await waitForServer();

  const status = await fetch(`http://127.0.0.1:${port}/api/status`);
  if (!status.ok) throw new Error('Status endpoint failed');

  const unauth = await fetch(`http://127.0.0.1:${port}/api/config`);
  if (unauth.status !== 401) throw new Error(`Expected 401, got ${unauth.status}`);

  const auth = await fetch(`http://127.0.0.1:${port}/api/config`, {
    headers: { Authorization: 'Bearer test-token' }
  });
  if (!auth.ok) throw new Error('Authenticated config request failed');

  const invalid = await fetch(`http://127.0.0.1:${port}/api/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-token' },
    body: JSON.stringify({ AGENT_REACH_LINKEDIN_MODE: 'invalid' })
  });
  if (invalid.status !== 400) throw new Error(`Expected 400, got ${invalid.status}`);

  const invalidRun = await fetch(`http://127.0.0.1:${port}/api/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-token' },
    body: JSON.stringify({ maxJobs: 999, minScore: 60 })
  });
  if (invalidRun.status !== 400) throw new Error(`Expected run 400, got ${invalidRun.status}`);

  console.log('✅ Server API smoke tests passed');
} finally {
  child.kill('SIGTERM');
}
