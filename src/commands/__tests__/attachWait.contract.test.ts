/** The approval hint belongs on stderr while a browser upgrade is pending (#868). */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { describe, it } from 'node:test';

import { type CommandResult, runCommand } from '@/__testutils__/commandRunner.js';

const hint = /Waiting .*remote debugging.*30s/g;

/**
 * Hold the upgrade like Chrome with its approval prompt open, then decline.
 *
 * @param args - Attach arguments before the endpoint
 * @param delay - Milliseconds before declining the connection
 * @returns Command output and whether a hint arrived before the response
 */
async function attach(
  args: string[],
  delay: number
): Promise<CommandResult & { earlyHint: boolean }> {
  const server = createServer();
  let declined = false;
  let earlyHint = false;
  server.on('upgrade', (_, socket) => {
    setTimeout(() => {
      declined = true;
      socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
    }, delay);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `ws://127.0.0.1:${address.port}/devtools/browser/fake`;
    const result = await runCommand('attach', [...args, '--chrome-ws-url', url], {
      onStderr: (text) => {
        if (!declined && text.match(hint)) earlyHint = true;
      },
    });
    assert.equal(result.exitCode, 82, result.stderr);
    return { ...result, earlyHint };
  } finally {
    server.close();
  }
}

void describe('attach approval progress', () => {
  for (const args of [[], ['0']]) {
    void it(`shows one hint while waiting to ${args.length ? 'attach' : 'list tabs'}`, async () => {
      const result = await attach(args, 2000);
      assert.equal(result.earlyHint, true, result.stderr);
      assert.equal(result.stderr.match(hint)?.length, 1);
      assert.doesNotMatch(result.stdout, hint);
    });
  }

  void it('stays silent on an immediate answer', async () => {
    const result = await attach(['0'], 0);
    assert.doesNotMatch(result.stderr, hint);
  });

  void it('keeps the hint out of quiet mode and JSON output', async () => {
    const quiet = await attach(['--quiet'], 1500);
    assert.doesNotMatch(quiet.stderr, hint);
    const json = await attach(['0', '--json'], 1500);
    assert.doesNotMatch(json.stderr, hint);
    assert.doesNotMatch(json.stdout, hint);
    assert.equal((JSON.parse(json.stdout) as { exitCode: number }).exitCode, 82);
  });
});
