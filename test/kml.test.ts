import test from 'node:test';
import assert from 'node:assert';
import { readFile } from 'node:fs/promises';
import { fetchKml, normalizeShareId, parseKml } from '../kml.js';
import { makeKml } from './helpers.js';

const fixture = await readFile(new URL('./fixtures/feed.kml', import.meta.url), 'utf-8');

test('normalizeShareId accepts ids, urls and share.garmin.com paths', () => {
    assert.equal(normalizeShareId('abc'), 'abc');
    assert.equal(normalizeShareId('https://share.garmin.com/abc'), 'abc');
    assert.equal(normalizeShareId('https://share.garmin.com/abc/'), 'abc');
    assert.equal(normalizeShareId('share.garmin.com/abc'), 'abc');
    assert.equal(normalizeShareId(' abc/ '), 'abc');
});

test('parseKml reads a real MapShare export and ignores the track line', async () => {
    const devices = await parseKml(fixture, 'fixture');

    assert.equal(devices.length, 1);
    const [device] = devices;
    assert.equal(device.imei, '300000000000001');
    assert.equal(device.name, 'Test Operator');
    assert.equal(device.displayName, 'Test Operator');
    assert.equal(device.deviceType, 'inReach Messenger');
    assert.equal(device.latitude, -41.28646);
    assert.equal(device.longitude, 174.776236);
    assert.equal(device.altitude, 874.15);
    assert.equal(device.speed, 15.3);
    assert.equal(device.course, 202.5);
    assert.equal(device.emergency, false);
    assert.equal(device.event, 'Tracking turned off from device.');
    assert.equal(device.time.toISOString(), '2026-03-21T20:14:45.000Z');
});

test('parseKml returns one device per IMEI with several devices and keeps the newest position', async () => {
    const kml = makeKml([
        { when: '2026-12-07T04:00:00Z', coordinates: '174.1,-41.1,10', data: { IMEI: '300000000000001', 'Map Display Name': 'One', Velocity: '0.0 km/h', Course: '0.00 ° True' } },
        { when: '2026-12-07T04:10:00Z', coordinates: '174.2,-41.2,10', data: { IMEI: '300000000000001', 'Map Display Name': 'One', Velocity: '5.0 km/h', Course: '90.00 ° True' } },
        { when: '2026-12-07T04:05:00Z', coordinates: '175.0,-40.0,20', data: { IMEI: '300000000000002', 'Map Display Name': 'Two', 'In Emergency': 'True', Text: 'help', Note: 'a note' } }
    ]);

    const devices = await parseKml(kml, 'multi');
    assert.equal(devices.length, 2);

    const one = devices.find((d) => d.imei === '300000000000001');
    const two = devices.find((d) => d.imei === '300000000000002');
    assert.ok(one && two);
    assert.equal(one.longitude, 174.2);
    assert.equal(one.speed, 5);
    assert.equal(two.emergency, true);
    assert.equal(two.text, 'help');
    assert.equal(two.note, 'a note');
    assert.equal(two.course, undefined);
});

test('parseKml skips placemarks without a valid position, time or IMEI', async () => {
    const good = { when: '2026-12-07T04:00:00Z', coordinates: '174.1,-41.1,10', data: { IMEI: '300000000000001' } };
    const kml = makeKml([
        good,
        { ...good, coordinates: '174.1,-91.0,10', data: { IMEI: '300000000000002' } },
        { ...good, coordinates: 'nonsense', data: { IMEI: '300000000000003' } },
        { ...good, when: 'not a date', data: { IMEI: '300000000000004' } },
        { ...good, when: undefined, data: { IMEI: '300000000000005' } },
        { ...good, data: {} }
    ]);

    const devices = await parseKml(kml, 'bad');
    assert.deepEqual(devices.map((d) => d.imei), ['300000000000001']);
});

test('parseKml returns no devices for a document without placemarks', async () => {
    const kml = '<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Folder></Folder></Document></kml>';
    assert.deepEqual(await parseKml(kml, 'quiet'), []);
});

test('parseKml rejects an empty body and malformed XML', async () => {
    await assert.rejects(parseKml('  ', 'empty'), /Empty response/);
    await assert.rejects(parseKml('<kml><Document>', 'broken'), /XML Parse Error/);
});

test('fetchKml requests the share with a 30 minute window and the MapShare password', async (t) => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('<kml/>', { status: 200 }));

    const body = await fetchKml({ ShareId: 'abc', Password: 'secret' });
    assert.equal(body, '<kml/>');

    const [url, init] = fetchMock.mock.calls[0].arguments as [URL, { headers: Headers }];
    assert.equal(url.pathname, '/Feed/Share/abc');
    const d1 = new Date(url.searchParams.get('d1') ?? '').getTime();
    assert.ok(Math.abs(Date.now() - d1 - 30 * 60 * 1000) < 5000);
    assert.equal(init.headers.get('Authorization'), 'Basic ' + Buffer.from(':secret').toString('base64'));
});

test('fetchKml treats an empty 200 response as an error', async (t) => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 200 }));

    await assert.rejects(fetchKml({ ShareId: 'abc' }, { retryDelayMs: 0 }), /Empty response from Garmin/);
    // A deterministic answer is not retried
    assert.equal(fetchMock.mock.callCount(), 1);
});

test('fetchKml retries HTTP errors and then fails', async (t) => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('nope', { status: 503, statusText: 'Service Unavailable' }));

    await assert.rejects(fetchKml({ ShareId: 'abc' }, { retryDelayMs: 0 }), /HTTP 503/);
    assert.equal(fetchMock.mock.callCount(), 3);
});

test('fetchKml recovers when a retry succeeds', async (t) => {
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async () => {
        calls++;
        return calls < 2 ? new Response('', { status: 500, statusText: 'err' }) : new Response('<kml/>', { status: 200 });
    });

    assert.equal(await fetchKml({ ShareId: 'abc' }, { retryDelayMs: 0 }), '<kml/>');
    assert.equal(calls, 2);
});
