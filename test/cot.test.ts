import test from 'node:test';
import assert from 'node:assert';
import { ICONSET_UUID, STATE_RETENTION_MS, callsignFor, iconFor, processAlerts, toFeature } from '../cot.js';
import type { Ephemeral, InputFeature } from '../cot.js';
import { makeDevice } from './helpers.js';

const share = { ShareId: 'abc' };

test('callsign: a configured CallSign wins, otherwise the Garmin display name, never the ShareId', () => {
    assert.equal(callsignFor(makeDevice(), { ShareId: 'abc', CallSign: 'Alpha' }), 'Alpha');
    assert.equal(callsignFor(makeDevice({ displayName: 'Map Name', name: 'Name' }), share), 'Map Name');
    assert.equal(callsignFor(makeDevice({ displayName: '', name: 'Name' }), share), 'Name');
    assert.equal(callsignFor(makeDevice({ displayName: '', name: '', imei: '300000000009876' }), share), 'inReach 9876');
});

test('toFeature builds the CoT point', () => {
    const feat = toFeature(makeDevice({ note: 'a note', text: 'hello', incidentId: 'INC-1' }), {
        ShareId: 'abc',
        CoTType: 'a-f-G-U-C',
        IconsetPath: 'Lifelines/x.png'
    });

    assert.equal(feat.id, 'inreach-300000000000001');
    assert.equal(feat.properties.type, 'a-f-G-U-C');
    assert.equal(feat.properties.callsign, 'Test Operator');
    assert.equal(feat.properties.time, '2026-12-07T04:00:00.000Z');
    assert.equal(feat.properties.stale, '2026-12-07T04:15:00.000Z');
    assert.ok(Math.abs((feat.properties.speed ?? 0) - 15.3 * 0.277778) < 1e-9);
    assert.equal(feat.properties.course, 202.5);
    assert.deepEqual(feat.geometry.coordinates, [174.776236, -41.28646, 100]);
    assert.match(String(feat.properties.icon), /:Lifelines\/x\.png$/);
    assert.match(String(feat.properties.remarks), /Message: hello/);
    assert.match(String(feat.properties.remarks), /Note: a note/);
    assert.match(String(feat.properties.remarks), /Incident: INC-1/);
    assert.equal(feat.properties.metadata?.inreachIMEI, '300000000000001');
    assert.equal(feat.properties.metadata?.inreachEmergency, 'False');
    assert.equal(feat.properties.links?.[0].url, 'https://share.garmin.com/abc');
});

test('toFeature omits message and note lines when empty and altitude when unknown', () => {
    const feat = toFeature(makeDevice({ altitude: undefined }), share);

    assert.doesNotMatch(String(feat.properties.remarks), /Message:|Note:|Incident:/);
    assert.deepEqual(feat.geometry.coordinates, [174.776236, -41.28646]);
});

test('toFeature omits course when the device is not moving or has no heading', () => {
    assert.equal(toFeature(makeDevice({ speed: 0, course: 0 }), share).properties.course, undefined);
    assert.equal(toFeature(makeDevice({ speed: 10, course: undefined }), share).properties.course, undefined);
    assert.equal(toFeature(makeDevice({ speed: 10, course: 0 }), share).properties.course, 0);
});

test('iconFor accepts what the icon picker stores and the path inside the Responder Icons iconset', () => {
    const uid = 'a8e5d27f-6a5c-4c4b-9d6b-1f2c3d4e5f60';
    assert.equal(ICONSET_UUID, 'de450cbf-2ffc-47fb-bd2b-ba2db89b035e');
    // Icon picker: <iconset uid>/<folder>/<name>
    assert.equal(iconFor(`${uid}/Operations/rescue`), `${uid}/Operations/rescue`);
    assert.equal(iconFor(`${uid}/Operations/rescue.png`), `${uid}/Operations/rescue.png`);
    assert.equal(iconFor(`${uid}:Operations/rescue.png`), `${uid}:Operations/rescue.png`);
    assert.equal(iconFor('COT_MAPPING_2525B/a-f/a-f-G'), 'COT_MAPPING_2525B/a-f/a-f-G');
    // A path without an iconset uid is taken from the Responder Icons iconset
    assert.equal(iconFor('Lifelines/communications_infrastructure-gray-halo.png'), `${ICONSET_UUID}:Lifelines/communications_infrastructure-gray-halo.png`);
    assert.equal(iconFor('  Lifelines/x  '), `${ICONSET_UUID}:Lifelines/x`);
    // A uid without a path is not the picker format
    assert.equal(iconFor(uid), `${ICONSET_UUID}:${uid}`);
    // inReach has no default icon: unset, or emptied with the trash button of the picker
    assert.equal(iconFor(undefined), undefined);
    assert.equal(iconFor(''), undefined);
    assert.equal(iconFor('   '), undefined);
});
test('toFeature keeps the icon of a value stored before the icon picker', () => {
    // Same CoT icon as before the icon picker: <Responder Icons uid>:<path inside the iconset>
    const feat = toFeature(makeDevice(), { ShareId: 'abc', IconsetPath: 'Lifelines/communications_infrastructure-gray-halo.png' });
    assert.equal(feat.properties.icon, 'de450cbf-2ffc-47fb-bd2b-ba2db89b035e:Lifelines/communications_infrastructure-gray-halo.png');
});
test('toFeature uses a picker value as it is and sets no icon without IconsetPath', () => {
    const picked = 'de450cbf-2ffc-47fb-bd2b-ba2db89b035e/Lifelines/communications_infrastructure-gray-halo';
    assert.equal(toFeature(makeDevice(), { ShareId: 'abc', IconsetPath: picked }).properties.icon, picked);
    for (const IconsetPath of [undefined, '', '  ']) {
        assert.equal('icon' in toFeature(makeDevice(), { ShareId: 'abc', IconsetPath }).properties, false);
    }
});
function ephemeral(states: Ephemeral['deviceStates'] = {}): Ephemeral {
    return { deviceStates: states };
}

function alertTypes(features: InputFeature[]): string[] {
    return features.map((f) => String(f.properties.type)).filter((t) => t.startsWith('b-a-o-'));
}

const now = new Date('2026-12-07T05:00:00Z');

test('an SOS raises one alert, and the cancel follows when the SOS ends', () => {
    const state = ephemeral();

    const sos = [toFeature(makeDevice({ emergency: true }), share)];
    processAlerts(sos, state, 6, now);
    assert.deepEqual(alertTypes(sos), ['b-a-o-tbl']);
    assert.equal(state.deviceStates['300000000000001'].wasEmergency, true);

    // Still in SOS on the next run: no second alert
    const again = [toFeature(makeDevice({ emergency: true }), share)];
    processAlerts(again, state, 6, now);
    assert.deepEqual(alertTypes(again), []);

    const cancelled = [toFeature(makeDevice({ emergency: false }), share)];
    processAlerts(cancelled, state, 6, now);
    assert.deepEqual(alertTypes(cancelled), ['b-a-o-can']);
    assert.equal(state.deviceStates['300000000000001'].wasEmergency, false);
});

test('alert features use the device callsign and ID', () => {
    const features = [toFeature(makeDevice({ emergency: true }), share)];
    processAlerts(features, ephemeral(), 6, now);

    const alert = features.find((f) => f.properties.type === 'b-a-o-tbl');
    assert.equal(alert?.id, 'inreach-300000000000001-9-1-1');
    assert.equal(alert?.properties.callsign, 'Test Operator-Alert');
});

test('an SOS that is no longer reported is cancelled after the timeout', () => {
    const state = ephemeral({
        '300000000000001': {
            currentLat: -41.2, currentLon: 174.7, lastUpdate: '2026-12-07T00:00:00.000Z', stepCount: 0,
            wasEmergency: true, lastSeen: '2026-12-07T00:00:00.000Z', callsign: 'Test Operator'
        }
    });

    // 5 hours offline with a 6 hour timeout: nothing yet
    const early: InputFeature[] = [];
    processAlerts(early, state, 6, now);
    assert.deepEqual(alertTypes(early), []);

    // 7 hours offline: cancelled
    const late: InputFeature[] = [];
    processAlerts(late, state, 6, new Date('2026-12-07T07:00:00Z'));
    assert.deepEqual(alertTypes(late), ['b-a-o-can']);
    assert.equal(late[0].properties.callsign, 'Test Operator-Alert');
    assert.equal(state.deviceStates['300000000000001'].wasEmergency, false);
});

test('devices not in an emergency are forgotten after a week, a pending SOS is not', () => {
    const old = new Date(now.getTime() - STATE_RETENTION_MS - 60000).toISOString();
    const base = { currentLat: 0, currentLon: 0, lastUpdate: old, stepCount: 0, lastSeen: old };
    const state = ephemeral({
        quiet: { ...base, wasEmergency: false },
        sos: { ...base, wasEmergency: true },
        recent: { ...base, wasEmergency: false, lastSeen: now.toISOString() }
    });

    // The SOS is far past the 6 hour timeout, so use a timeout longer than the test data
    processAlerts([], state, 24 * 365, now);

    assert.equal(state.deviceStates.quiet, undefined);
    assert.ok(state.deviceStates.sos);
    assert.ok(state.deviceStates.recent);
});

test('state is saved for devices seen in this run', () => {
    const state = ephemeral();
    processAlerts([toFeature(makeDevice(), share)], state, 6, now);

    const saved = state.deviceStates['300000000000001'];
    assert.equal(saved.callsign, 'Test Operator');
    assert.equal(saved.lastSeen, now.toISOString());
    assert.equal(saved.wasEmergency, false);
});
