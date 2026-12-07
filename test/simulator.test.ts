import test from 'node:test';
import assert from 'node:assert';
import { isDeviceActive, simulateDevice, testModeEnabled } from '../simulator.js';
import type { DeviceState, TestDevice } from '../simulator.js';

const device: TestDevice = {
    IMEI: '300000000000009',
    Name: 'Simulated',
    DeviceType: 'inReach Mini',
    StartLat: -41.29,
    StartLon: 174.78,
    MovementPattern: 'stationary',
    Speed: 5,
    EmergencyMode: false,
    MessageInterval: 10
};

function freshState(now: Date): DeviceState {
    return {
        currentLat: device.StartLat,
        currentLon: device.StartLon,
        lastUpdate: now.toISOString(),
        stepCount: 0,
        wasEmergency: false
    };
}

test('test mode is only enabled by the ENABLE_TEST_MODE build setting', () => {
    const saved = process.env.ENABLE_TEST_MODE;
    try {
        delete process.env.ENABLE_TEST_MODE;
        assert.equal(testModeEnabled(), false);
        process.env.ENABLE_TEST_MODE = 'false';
        assert.equal(testModeEnabled(), false);
        process.env.ENABLE_TEST_MODE = 'true';
        assert.equal(testModeEnabled(), true);
    } finally {
        if (saved === undefined) delete process.env.ENABLE_TEST_MODE;
        else process.env.ENABLE_TEST_MODE = saved;
    }
});

test('a device reports once per MessageInterval minutes', () => {
    assert.equal(isDeviceActive(device, new Date('2026-12-07T04:10:00Z')), true);
    assert.equal(isDeviceActive(device, new Date('2026-12-07T04:11:00Z')), false);
    assert.equal(isDeviceActive({ ...device, MessageInterval: 1 }, new Date('2026-12-07T04:11:00Z')), true);
});

test('a stationary device stays put and has no heading', () => {
    const now = new Date('2026-12-07T04:10:00Z');
    const state = freshState(now);
    const sim = simulateDevice(device, state, now, () => 0.5);

    assert.equal(sim.imei, device.IMEI);
    assert.equal(sim.displayName, 'Simulated');
    assert.equal(sim.speed, 0);
    assert.equal(sim.emergency, false);
    assert.equal(sim.latitude, device.StartLat);
    assert.equal(sim.time, now);
});

test('a linear path device moves with the elapsed time', () => {
    const start = new Date('2026-12-07T04:00:00Z');
    const state = freshState(start);
    const sim = simulateDevice({ ...device, MovementPattern: 'linear_path' }, state, new Date('2026-12-07T04:10:00Z'));

    assert.ok(sim.latitude > device.StartLat);
    assert.ok(sim.longitude > device.StartLon);
    assert.equal(sim.speed, 5);
    assert.equal(sim.course, 45);
});

test('EmergencyMode cycles between SOS and normal every 5 minutes', () => {
    const emergency = { ...device, EmergencyMode: true };
    // minutes since epoch / 5 is odd => SOS
    const sosTime = new Date(5 * 60000 * 1001);
    const normalTime = new Date(5 * 60000 * 1002);

    const sos = simulateDevice(emergency, freshState(sosTime), sosTime, () => 0.5);
    assert.equal(sos.emergency, true);
    assert.equal(sos.text, 'EMERGENCY - HELP NEEDED');

    const normal = simulateDevice(emergency, freshState(normalTime), normalTime, () => 0.5);
    assert.equal(normal.emergency, false);
    assert.equal(normal.text, '');
});
