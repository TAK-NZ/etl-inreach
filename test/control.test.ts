import test from 'node:test';
import assert from 'node:assert';
import type { TestContext } from 'node:test';
import { readFile } from 'node:fs/promises';

// task.ts calls Task.init() at module scope which requires an ETL environment,
// so these must be set before the dynamic import below
process.env.ETL_API = process.env.ETL_API || 'http://localhost:5001';
process.env.ETL_LAYER = process.env.ETL_LAYER || '1';
process.env.ETL_TOKEN = process.env.ETL_TOKEN || 'etl.test-token';

const { default: Task } = await import('../task.js');

const fixture = await readFile(new URL('./fixtures/feed.kml', import.meta.url), 'utf-8');

type Submitted = { schema?: string; features: Array<{ id?: string | number; properties: Record<string, unknown> }> };

/**
 * A task whose CloudTAK calls are replaced: layer environment in, submitted features out
 */
async function stubbedTask(t: TestContext, environment: Record<string, unknown>): Promise<{ task: InstanceType<typeof Task>; submitted: Submitted[] }> {
    const task = await Task.init();
    const submitted: Submitted[] = [];

    t.mock.method(task, 'env', async () => environment);
    t.mock.method(task, 'ephemeral', async () => ({ deviceStates: {} }));
    t.mock.method(task, 'setEphemeral', async () => undefined);
    t.mock.method(task, 'submit', async (fc: Submitted) => {
        submitted.push(fc);
        return {};
    });

    return { task, submitted };
}

test('a failing feed fails the run after the working feeds were submitted', async (t) => {
    t.mock.method(globalThis, 'fetch', async (url: URL) => {
        return url.pathname.endsWith('/good')
            ? new Response(fixture, { status: 200 })
            : new Response('', { status: 200 });
    });

    const { task, submitted } = await stubbedTask(t, {
        EMERGENCY_TIMEOUT_HOURS: 6,
        INREACH_MAP_SHARES: [{ ShareId: 'good' }, { ShareId: 'https://share.garmin.com/gone/', CallSign: 'Lost Operator' }]
    });

    await assert.rejects(task.control(), /1 of 2 MapShare feeds failed: Lost Operator: Empty response from Garmin/);

    assert.equal(submitted.length, 1);
    assert.equal(submitted[0].schema, 'default', 'the submission names the Output schema, so Field Mappings apply');
    assert.equal(submitted[0].features.length, 1);
    assert.equal(submitted[0].features[0].id, 'inreach-300000000000001');
    assert.equal(submitted[0].features[0].properties.callsign, 'Test Operator');
});

test('all feeds working does not fail the run', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response(fixture, { status: 200 }));

    const { task, submitted } = await stubbedTask(t, {
        EMERGENCY_TIMEOUT_HOURS: 6,
        INREACH_MAP_SHARES: [{ ShareId: 'good', CallSign: 'Alpha' }]
    });

    await task.control();

    assert.equal(submitted[0].features.length, 1);
    assert.equal(submitted[0].features[0].properties.callsign, 'Alpha');
});

test('TEST_MODE simulates devices only in images built with ENABLE_TEST_MODE', async (t) => {
    const saved = process.env.ENABLE_TEST_MODE;
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response(fixture, { status: 200 }));
    const environment = {
        EMERGENCY_TIMEOUT_HOURS: 6,
        INREACH_MAP_SHARES: [{ ShareId: 'good' }],
        TEST_MODE: true,
        TEST_DEVICES: [{
            IMEI: '300000000000009', Name: 'Simulated', DeviceType: 'inReach Mini',
            StartLat: -41.29, StartLon: 174.78, MovementPattern: 'stationary',
            Speed: 0, EmergencyMode: false, MessageInterval: 1
        }]
    };

    try {
        process.env.ENABLE_TEST_MODE = 'true';
        const demo = await stubbedTask(t, environment);
        await demo.task.control();

        assert.equal(fetchMock.mock.callCount(), 0);
        assert.equal(demo.submitted[0].features.length, 1);
        assert.equal(demo.submitted[0].features[0].properties.callsign, 'Simulated');
        assert.match(String(demo.submitted[0].features[0].properties.remarks), /Simulated Device/);
        assert.equal(demo.submitted[0].features[0].properties.links, undefined);

        // A production image ignores TEST_MODE and reads the real feeds
        delete process.env.ENABLE_TEST_MODE;
        const production = await stubbedTask(t, environment);
        await production.task.control();

        assert.equal(fetchMock.mock.callCount(), 1);
        assert.equal(production.submitted[0].features[0].properties.callsign, 'Test Operator');
    } finally {
        if (saved === undefined) delete process.env.ENABLE_TEST_MODE;
        else process.env.ENABLE_TEST_MODE = saved;
    }
});
