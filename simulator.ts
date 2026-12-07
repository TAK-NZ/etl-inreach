import type { Device } from './device.js';
import type { Ephemeral } from './cot.js';

export interface TestDevice {
    IMEI: string;
    Name: string;
    DeviceType: string;
    StartLat: number;
    StartLon: number;
    MovementPattern: string;
    Speed: number;
    EmergencyMode: boolean;
    MessageInterval: number;
    CoTType?: string;
    IconsetPath?: string;
}

export type DeviceState = Ephemeral['deviceStates'][string];

/**
 * Whether test mode is available in this build. The Docker image sets the
 * ENABLE_TEST_MODE build argument (copied to the environment) for Demo and
 * Test builds and leaves it unset for production.
 */
export function testModeEnabled(): boolean {
    return process.env.ENABLE_TEST_MODE === 'true';
}

/**
 * Whether a simulated device reports in the given minute
 */
export function isDeviceActive(device: TestDevice, now: Date): boolean {
    const minutesSinceEpoch = Math.floor(now.getTime() / 60000);
    return minutesSinceEpoch % device.MessageInterval === 0;
}

/**
 * Move a simulated device along its movement pattern and report its new position.
 * Updates `state` in place.
 *
 * A device with EmergencyMode set cycles between normal and SOS every 5 minutes
 * so the alert and cancel lifecycle can be exercised without a real device.
 */
export function simulateDevice(
    device: TestDevice,
    state: DeviceState,
    now: Date = new Date(),
    random: () => number = Math.random
): Device {
    let lat = state.currentLat;
    let lon = state.currentLon;
    let velocity = 0;
    let course = 0;

    const lastUpdate = new Date(state.lastUpdate);
    const minutesElapsed = (now.getTime() - lastUpdate.getTime()) / 60000;
    const distanceKm = (device.Speed * minutesElapsed) / 60;
    const distanceDeg = distanceKm / 111;

    switch (device.MovementPattern) {
        case 'random_walk': {
            if (minutesElapsed > 0) {
                const angle = random() * 2 * Math.PI;
                lat += Math.sin(angle) * distanceDeg;
                lon += Math.cos(angle) * distanceDeg;
                course = (angle * 180 / Math.PI) % 360;
            }
            velocity = device.Speed;
            break;
        }
        case 'circular': {
            const radius = 0.001;
            state.currentAngle = (state.currentAngle || 0) + (minutesElapsed * 0.1);
            lat = device.StartLat + Math.sin(state.currentAngle) * radius;
            lon = device.StartLon + Math.cos(state.currentAngle) * radius;
            velocity = device.Speed;
            course = (state.currentAngle * 180 / Math.PI + 90) % 360;
            break;
        }
        case 'linear_path': {
            state.stepCount += minutesElapsed;
            lat = device.StartLat + state.stepCount * 0.0001;
            lon = device.StartLon + state.stepCount * 0.0001;
            velocity = device.Speed;
            course = 45;
            break;
        }
        default: {
            lat += (random() - 0.5) * 0.00001;
            lon += (random() - 0.5) * 0.00001;
        }
    }

    state.currentLat = lat;
    state.currentLon = lon;
    state.lastUpdate = now.toISOString();

    const elevation = 100 + random() * 50;

    let emergency = device.EmergencyMode;
    if (device.EmergencyMode) {
        const minutesSinceEpoch = Math.floor(now.getTime() / 60000);
        emergency = Math.floor(minutesSinceEpoch / 5) % 2 === 1;
    }

    return {
        imei: device.IMEI,
        messageId: String(Math.floor(random() * 999999999)),
        name: device.Name,
        displayName: device.Name,
        deviceType: device.DeviceType,
        incidentId: '',
        deviceIdentifier: '',
        latitude: lat,
        longitude: lon,
        altitude: elevation,
        speed: velocity,
        course,
        validFix: 'True',
        emergency,
        text: emergency ? 'EMERGENCY - HELP NEEDED' : '',
        note: '',
        event: emergency ? 'SOS activated' : 'Tracking interval received.',
        timeText: now.toISOString(),
        time: now,
        elevationText: `${elevation.toFixed(2)} m from MSL`,
        velocityText: `${velocity.toFixed(1)} km/h`,
        courseText: `${course.toFixed(2)} ° True`
    };
}
