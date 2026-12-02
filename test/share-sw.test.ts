// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  collectShare,
  combineShare,
  makeStashMeta,
  MAX_SHARE_CHARS,
  MAX_SHARE_FILE_BYTES,
  MAX_SHARE_FILES,
  parseLaunch,
  readStashMeta,
  SHARE_STASH_MAX_AGE_MS,
} from '../src/lib/share.ts';
import { cacheName, classifyRequest, isOcrAsset, ocrCacheName, SHARE_ACTION, SHARE_CACHE, SHARE_META_KEY, shareFileKey, staleCaches } from '../src/lib/sw-logic.ts';

describe('share target: how the app was opened', () => {
  test('a normal start has nothing shared', () => {
    assert.deepEqual(parseLaunch(''), { kind: 'none' });
    assert.deepEqual(parseLaunch('?utm=1&x=y'), { kind: 'none' });
    assert.deepEqual(parseLaunch('?text=%20%20&title=&url='), { kind: 'none' });
  });

  test('reads title, text and url from the address', () => {
    const launch = parseLaunch('?title=Hello&text=Look%20at%20this&url=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1');
    assert.deepEqual(launch, { kind: 'query', fields: { title: 'Hello', text: 'Look at this', url: 'https://example.com/a?b=1' } });
  });

  test('decodes plus signs, non-Latin text and broken escapes without throwing', () => {
    const launch = parseLaunch('?text=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7+world+%E0%A4%A8%E0%A4%AE&url=%zz');
    assert.equal(launch.kind, 'query');
    if (launch.kind === 'query') {
      assert.equal(launch.fields.text, 'مرحبا world नम');
      assert.equal(launch.fields.url, '%zz');
    }
  });

  test('the service worker flag means "read the stored share"', () => {
    assert.deepEqual(parseLaunch('?share-target=1'), { kind: 'stash' });
    assert.deepEqual(parseLaunch('?share-target=error'), { kind: 'error' });
    assert.deepEqual(parseLaunch('?share-target=1&text=ignored'), { kind: 'stash' });
  });

  test('very long shared text is cut', () => {
    const launch = parseLaunch(`?text=${'a'.repeat(MAX_SHARE_CHARS + 500)}`);
    assert.equal(launch.kind === 'query' ? launch.fields.text.length : -1, MAX_SHARE_CHARS);
  });
});

describe('share target: joining the fields', () => {
  test('Android puts the link inside the text', () => {
    assert.equal(combineShare({ title: '', text: 'Check this https://example.com/a', url: '' }), 'Check this https://example.com/a');
  });

  test('a browser shares the page title and the link', () => {
    assert.equal(combineShare({ title: 'Lentil soup', text: '', url: 'https://example.com/soup' }), 'Lentil soup\nhttps://example.com/soup');
    assert.equal(combineShare({ title: 'Lentil soup', text: 'https://example.com/soup', url: '' }), 'Lentil soup\nhttps://example.com/soup');
  });

  test('a link repeated in two fields appears once', () => {
    assert.equal(combineShare({ title: 'https://example.com/a', text: 'Look https://example.com/a', url: 'https://example.com/a' }), 'Look https://example.com/a');
    assert.equal(combineShare({ title: 'https://example.com/a', text: '', url: 'https://example.com/a' }), 'https://example.com/a');
  });

  test('a title that is already in the text is not repeated', () => {
    assert.equal(combineShare({ title: 'Your parcel', text: 'Your parcel is waiting', url: '' }), 'Your parcel is waiting');
  });

  test('empty fields give empty text', () => {
    assert.equal(combineShare({ title: ' ', text: '\n', url: '' }), '');
  });
});

describe('share target: the posted form', () => {
  const picture = (size = 1000, type = 'image/png'): File => new File([new Uint8Array(size)], 'p.png', { type });

  test('collects text fields and pictures from a real FormData', () => {
    const form = new FormData();
    form.set('title', 'T');
    form.set('text', 'Hello https://example.com');
    form.set('url', '');
    form.append('image', picture());
    form.append('image', picture(2000, 'image/jpeg'));
    const share = collectShare(form.entries() as Iterable<[string, string | File]>);
    assert.deepEqual(share.fields, { title: 'T', text: 'Hello https://example.com', url: '' });
    assert.equal(share.files.length, 2);
    assert.equal(share.skipped, 0);
  });

  test('skips files that are not pictures, are empty or are too large', () => {
    const entries: [string, string | { type: string; size: number }][] = [
      ['image', { type: 'application/pdf', size: 10 }],
      ['image', { type: 'image/png', size: 0 }],
      ['image', { type: 'image/png', size: MAX_SHARE_FILE_BYTES + 1 }],
      ['image', { type: 'IMAGE/JPEG', size: 10 }],
    ];
    const share = collectShare(entries);
    assert.equal(share.files.length, 1);
    assert.equal(share.skipped, 3);
  });

  test('keeps at most a few pictures', () => {
    const entries: [string, { type: string; size: number }][] = Array.from({ length: MAX_SHARE_FILES + 3 }, () => ['image', { type: 'image/png', size: 5 }]);
    const share = collectShare(entries);
    assert.equal(share.files.length, MAX_SHARE_FILES);
    assert.equal(share.skipped, 3);
  });

  test('ignores unknown fields and keeps the first value of a repeated field', () => {
    const share = collectShare([['text', 'first'], ['text', 'second'], ['evil', 'x'], ['__proto__', 'y']]);
    assert.deepEqual(share.fields, { title: '', text: 'first', url: '' });
  });

  test('the stored record round-trips and is checked when read back', () => {
    const now = 1_800_000_000_000;
    const meta = makeStashMeta(collectShare([['text', 'hi'], ['image', { type: 'image/png', size: 5 }]]), now);
    assert.deepEqual(readStashMeta(JSON.parse(JSON.stringify(meta)), now + 1000), meta);
  });

  test('a stored share that is too old, from the future or malformed is refused', () => {
    const now = 1_800_000_000_000;
    const meta = makeStashMeta(collectShare([['text', 'hi']]), now);
    assert.equal(readStashMeta(meta, now + SHARE_STASH_MAX_AGE_MS + 1), null);
    assert.equal(readStashMeta(meta, now - 5 * 60_000), null);
    for (const bad of [null, 'x', 42, [], {}, { v: 2, at: now, fields: meta.fields }, { v: 1, at: 'now', fields: meta.fields }, { v: 1, at: now, fields: { title: 1, text: '', url: '' } }]) {
      assert.equal(readStashMeta(bad, now), null);
    }
    assert.equal(readStashMeta({ ...meta, files: 999 }, now)?.files, MAX_SHARE_FILES);
    assert.equal(readStashMeta({ ...meta, files: -3 }, now)?.files, 0);
  });
});

describe('service worker request policy', () => {
  const scope = 'https://app.example/guard/';

  test('requests to any other website are blocked', () => {
    assert.equal(classifyRequest('https://evil.example/x.js', scope, 'GET', 'no-cors'), 'block');
    assert.equal(classifyRequest('http://app.example/guard/app.js', scope, 'GET', 'cors'), 'block');
    assert.equal(classifyRequest('https://app.example:8443/guard/', scope, 'GET', 'navigate'), 'block');
    assert.equal(classifyRequest('not a url', scope, 'GET', 'cors'), 'block');
  });

  test('page loads are served from the offline copy', () => {
    assert.equal(classifyRequest('https://app.example/guard/', scope, 'GET', 'navigate'), 'navigate');
    assert.equal(classifyRequest('https://app.example/guard', scope, 'GET', 'navigate'), 'navigate');
    assert.equal(classifyRequest('https://app.example/guard/index.html', scope, 'GET', 'navigate'), 'navigate');
    assert.equal(classifyRequest('https://app.example/guard/?text=hello', scope, 'GET', 'navigate'), 'navigate');
    assert.equal(classifyRequest(`https://app.example/guard/${SHARE_ACTION}`, scope, 'GET', 'navigate'), 'navigate', 'a reload of the share address shows the app');
  });

  test('another file of the app that is opened directly is served as that file', () => {
    assert.equal(classifyRequest('https://app.example/guard/licenses.txt', scope, 'GET', 'navigate'), 'cache-first');
    assert.equal(classifyRequest('https://app.example/licenses.txt', 'https://app.example/', 'GET', 'navigate'), 'cache-first');
  });

  test('other files of the app are served cache-first', () => {
    assert.equal(classifyRequest('https://app.example/guard/app.js', scope, 'GET', 'cors'), 'cache-first');
    assert.equal(classifyRequest('https://app.example/guard/icons/icon-192.png', scope, 'get', 'no-cors'), 'cache-first');
  });

  test('only a POST to the share target is accepted; it is handled locally', () => {
    assert.equal(classifyRequest(`https://app.example/guard/${SHARE_ACTION}`, scope, 'POST', 'navigate'), 'share');
    assert.equal(classifyRequest(`https://app.example/guard/${SHARE_ACTION}?x=1`, scope, 'POST', 'navigate'), 'share');
    assert.equal(classifyRequest('https://app.example/guard/other', scope, 'POST', 'cors'), 'block');
    assert.equal(classifyRequest(`https://app.example/${SHARE_ACTION}`, scope, 'POST', 'navigate'), 'block');
    assert.equal(classifyRequest(`https://evil.example/guard/${SHARE_ACTION}`, scope, 'POST', 'navigate'), 'block');
  });

  test('works when the app is served from the top of a site', () => {
    assert.equal(classifyRequest(`https://app.example/${SHARE_ACTION}`, 'https://app.example/', 'POST', 'navigate'), 'share');
  });

  test('other methods are blocked', () => {
    for (const method of ['PUT', 'DELETE', 'PATCH', 'OPTIONS']) assert.equal(classifyRequest('https://app.example/guard/app.js', scope, method, 'cors'), 'block');
  });

  test('old app caches are deleted, the current one and the share stash are kept', () => {
    const current = cacheName('0.1.0-abc');
    const keys = [current, cacheName('0.0.9-old'), SHARE_CACHE, 'someone-elses-cache', 'safetycatch-photo-1', ocrCacheName(), 'safetycatch-scam-checker-ocr-0.0.1-old'];
    assert.deepEqual(staleCaches(keys, current), [cacheName('0.0.9-old'), 'safetycatch-scam-checker-ocr-0.0.1-old'], 'the text reader survives an app update; an older reader is removed');
    assert.ok(isOcrAsset('https://app.example/guard/ocr/lang/urd.traineddata.gz', 'https://app.example/guard/'));
    assert.ok(isOcrAsset('https://app.example/ocr/worker.js', 'https://app.example/'));
    assert.ok(!isOcrAsset('https://app.example/guard/app.js', 'https://app.example/guard/'));
    assert.ok(!isOcrAsset('https://app.example/ocr/worker.js', 'https://app.example/guard/'), 'outside the app folder');
    assert.ok(!isOcrAsset('https://evil.example/guard/ocr/worker.js', 'https://app.example/guard/'));
    assert.ok(!isOcrAsset('not a url', 'https://app.example/guard/'));
  });

  test('stash keys stay inside the stash folder', () => {
    assert.ok(SHARE_META_KEY.startsWith('__share__/'));
    assert.equal(shareFileKey(2), '__share__/file-2');
  });
});
