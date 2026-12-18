import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  extractHostnameWithPath,
  normalizeUrl,
  safeParseUrl,
  devToolsHttpEndpoint,
  validateChromeWsUrl,
  validateUrl,
} from '@/utils/url.js';

void describe('URL utility contracts', () => {
  void it('normalizes mixed-case protocols without duplicating prefix', () => {
    const result = normalizeUrl('HTTPS://Example.com/Path?x=1');
    assert.equal(result, 'https://Example.com/Path?x=1');

    const fileUrl = normalizeUrl('FILE:///Users/Test/index.html');
    assert.equal(fileUrl, 'file:///Users/Test/index.html');
  });

  void it('accepts data URLs but not javascript: URLs as a start page', () => {
    assert.equal(validateUrl('javascript:alert(1)').valid, false);

    const dataResult = validateUrl('data:text/plain,hello');
    assert.equal(dataResult.valid, true);
  });

  void it('rejects unsupported schemes and hostnames without letters or digits', () => {
    assert.equal(validateUrl('ftp://example.com').valid, false);
    assert.equal(validateUrl('ws://example.com').valid, false);
    assert.equal(validateUrl('-').valid, false);
    assert.equal(validateUrl('localhost:3000').valid, true);
    assert.equal(validateUrl('HTTPS://example.com').valid, true);
  });

  void it('rejects malformed protocols before normalization', () => {
    const result = validateUrl('ht!tp://example.com');
    assert.equal(result.valid, false);
    if (!result.valid) {
      assert.match(result.error, /invalid characters/i);
    }
  });

  void it('includes port information when extracting hostname with path', () => {
    const parsed = extractHostnameWithPath('http://localhost:9222/devtools/page/123');
    assert.equal(parsed, 'localhost:9222/devtools/page/123');
  });

  void it('safeParseUrl returns null for invalid inputs and adds protocol when missing', () => {
    const parsed = safeParseUrl('example.com/path');
    assert(parsed);
    assert.equal(parsed?.protocol, 'http:');
    assert.equal(parsed?.hostname, 'example.com');

    const invalid = safeParseUrl('::::');
    assert.equal(invalid, null);
  });

  void it('always adds protocol when missing', () => {
    const inputs = ['localhost:3000', 'example.com', 'foo.bar/baz'];
    for (const input of inputs) {
      const normalized = normalizeUrl(input);
      assert.match(normalized, /^http:\/\//);
    }
  });
});

void describe('validateChromeWsUrl', () => {
  void it('accepts a well-formed ws:// URL', () => {
    const result = validateChromeWsUrl('ws://127.0.0.1:9222/devtools/browser/abc-123');
    assert.equal(result.valid, true);
  });

  void it('accepts a wss:// URL', () => {
    const result = validateChromeWsUrl('wss://remote.host:9999/devtools/browser/xyz');
    assert.equal(result.valid, true);
  });

  void it('rejects empty input', () => {
    const result = validateChromeWsUrl('   ');
    assert.equal(result.valid, false);
    if (!result.valid) {
      assert.match(result.error, /cannot be empty/i);
    }
  });

  void it('rejects non-URL garbage', () => {
    const result = validateChromeWsUrl('not a url');
    assert.equal(result.valid, false);
    if (!result.valid) {
      assert.match(result.error, /not a valid url/i);
    }
  });

  void it('accepts the HTTP DevTools endpoint (resolved at start)', () => {
    assert.equal(validateChromeWsUrl('9222').valid, true);
    assert.equal(validateChromeWsUrl('localhost:9222').valid, true);
    assert.equal(validateChromeWsUrl('http://127.0.0.1:9333/json').valid, true);
  });

  void it('rejects other schemes with a hint for the port form', () => {
    const result = validateChromeWsUrl('ftp://127.0.0.1/x');
    assert.equal(result.valid, false);
    if (!result.valid) {
      assert.match(result.error, /ws:\/\/ or wss:\/\//);
      assert.match(result.suggestion ?? '', /--chrome-ws-url 127\.0\.0\.1:9222/);
    }
  });

  void it('requires a browser or page path', () => {
    assert.equal(validateChromeWsUrl('ws://127.0.0.1:9222').valid, false);
    assert.equal(validateChromeWsUrl('ws://127.0.0.1:9222/devtools/page/ABC').valid, true);
  });

  void it('accepts hosted browser routes only for explicit TLS attach', () => {
    for (const value of ['wss://host/connection/browser?token=fixture', 'wss://host/?id=one']) {
      assert.equal(validateChromeWsUrl(value, 'attach').valid, true);
      assert.equal(validateChromeWsUrl(value).valid, false);
    }
    for (const value of [
      'ws://host/connection/browser',
      'wss:host/connection/browser',
      'wss://host/devtools/page/',
      'wss://host/devtools/browser',
      'wss://host/connection#fragment',
    ]) {
      assert.equal(validateChromeWsUrl(value, 'attach').valid, false, value);
    }
  });

  void it('rejects ports out of range (#321)', () => {
    for (const value of ['99999', '0', '127.0.0.1:99999', 'localhost:0']) {
      const result = validateChromeWsUrl(value);
      assert.equal(result.valid, false, value);
      if (!result.valid) assert.match(result.error, /port \d+ is out of range \(1-65535\)/, value);
    }
  });

  void it('rejects host: without a port (#321)', () => {
    const result = validateChromeWsUrl('localhost:');
    assert.equal(result.valid, false);
    if (!result.valid) assert.match(result.error, /missing the port: 'localhost:'/);
  });

  void it('accepts the edge ports 1 and 65535', () => {
    assert.equal(validateChromeWsUrl('1').valid, true);
    assert.equal(validateChromeWsUrl('localhost:65535').valid, true);
  });
});

void describe('devToolsHttpEndpoint', () => {
  void it('turns a port, host:port or http URL into the endpoint origin', () => {
    assert.equal(devToolsHttpEndpoint('9222'), 'http://127.0.0.1:9222');
    assert.equal(devToolsHttpEndpoint('localhost:9333'), 'http://localhost:9333');
    assert.equal(devToolsHttpEndpoint('http://10.0.0.5:9222/json/version'), 'http://10.0.0.5:9222');
  });

  void it('accepts explicit http(s) URLs on default ports', () => {
    assert.equal(
      devToolsHttpEndpoint('https://devtools.example.com'),
      'https://devtools.example.com'
    );
    assert.equal(devToolsHttpEndpoint('http://[::1]:9222/'), 'http://[::1]:9222');
  });

  void it('leaves WebSocket URLs, portless hosts and host:port with a path alone', () => {
    assert.equal(devToolsHttpEndpoint('ws://127.0.0.1:9222/devtools/browser/x'), null);
    assert.equal(devToolsHttpEndpoint('localhost'), null);
    assert.equal(devToolsHttpEndpoint('localhost:9222/devtools/browser/x'), null);
  });

  void it('returns null for ports out of range', () => {
    assert.equal(devToolsHttpEndpoint('99999'), null);
    assert.equal(devToolsHttpEndpoint('0'), null);
    assert.equal(devToolsHttpEndpoint('localhost:0'), null);
  });
});
