import type { Static } from '@sinclair/typebox';
import { Type } from '@sinclair/typebox';
import { Feature } from '@tak-ps/etl';
import type { Device, Share } from './device.js';

export type InputFeature = Static<typeof Feature.InputFeature>;

/** Entries of the alert state that are not in emergency are dropped after this long without being seen */
export const STATE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export const ICONSET_UUID = 'de450cbf-2ffc-47fb-bd2b-ba2db89b035e';

export const EphemeralSchema = Type.Object({
    deviceStates: Type.Record(Type.String(), Type.Object({
        currentLat: Type.Number(),
        currentLon: Type.Number(),
        lastUpdate: Type.String({ format: 'date-time' }),
        currentAngle: Type.Optional(Type.Number()),
        stepCount: Type.Number({ default: 0 }),
        wasEmergency: Type.Optional(Type.Boolean({ default: false })),
        lastSeen: Type.Optional(Type.String({ format: 'date-time' })),
        callsign: Type.Optional(Type.String())
    }))
});

export type Ephemeral = Static<typeof EphemeralSchema>;

/**
 * Icon reference of a device, or undefined for no icon (inReach has no default icon).
 * The icon picker of CloudTAK stores `<iconset uid>/<folder>/<name>`, which is used as it is (the CoT
 * code turns `uid:path` into the same form and adds `.png`). A path without an iconset uid, such as
 * `Lifelines/communications_infrastructure-gray-halo.png`, is taken from `ICONSET_UUID`.
 */
export function iconFor(iconsetPath: string | undefined): string | undefined {
    const path = iconsetPath?.trim();
    if (!path) return undefined;
    if (path.includes(':') || path.startsWith('COT_MAPPING_') || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i.test(path)) return path;
    return `${ICONSET_UUID}:${path}`;
}
/**
 * Callsign for a device. A configured CallSign always wins (it applies to every
 * device of the share, so leave it blank for multi-device Professional
 * accounts), otherwise the name shown on the Garmin map is used.
 */
export function callsignFor(device: Device, share: Share): string {
    return share.CallSign
        || device.displayName
        || device.name
        || `inReach ${device.imei.slice(-4)}`;
}

export function toFeature(device: Device, share: Share): InputFeature {
    const id = `inreach-${device.imei}`;
    const callsign = callsignFor(device, share);

    const remarks = [
        `Time: ${device.timeText || 'Unknown'}`,
        `Name: ${device.name || 'Unknown'}`,
        `Map Display Name: ${device.displayName || 'Unknown'}`,
        `Device: ${device.deviceType || 'Unknown'}`,
        `Elevation: ${device.elevationText || 'Unknown'}`,
        `Velocity: ${device.velocityText || 'Unknown'}`,
        `Course: ${device.courseText || 'Unknown'}`,
        `Event: ${device.event || 'Unknown'}`,
        `GPS Fix: ${device.validFix || 'Unknown'}`,
        `Emergency: ${device.emergency ? 'True' : 'False'}`,
        device.text ? `Message: ${device.text}` : null,
        device.note ? `Note: ${device.note}` : null,
        device.incidentId ? `Incident: ${device.incidentId}` : null
    ].filter(Boolean).join('\n');

    const coordinates = device.altitude === undefined
        ? [device.longitude, device.latitude]
        : [device.longitude, device.latitude, device.altitude];

    const feat: InputFeature = {
        id,
        type: 'Feature',
        properties: {
            type: share.CoTType || 'a-f-G',
            // km/h => m/s
            speed: device.speed * 0.277778,
            callsign,
            time: device.time.toISOString(),
            start: device.time.toISOString(),
            stale: new Date(device.time.getTime() + 15 * 60 * 1000).toISOString(),
            remarks,
            links: [{
                uid: id,
                relation: 'r-u',
                mime: 'text/html',
                url: `https://share.garmin.com/${share.ShareId}`,
                remarks: 'Garmin Portal'
            }],
            metadata: {
                inreachId: device.messageId,
                inreachName: device.name,
                inreachDeviceType: device.deviceType,
                inreachIMEI: device.imei,
                inreachIncidentId: device.incidentId,
                inreachValidFix: device.validFix,
                inreachText: device.text,
                inreachEvent: device.event,
                inreachEmergency: device.emergency ? 'True' : 'False',
                inreachDeviceId: device.deviceIdentifier,
                inreachReceive: device.time.toISOString()
            }
        },
        geometry: {
            type: 'Point',
            coordinates
        }
    };

    // Garmin marks the heading as invalid while the device is not moving
    if (device.speed > 0 && device.course !== undefined) {
        feat.properties.course = device.course;
    }

    const icon = iconFor(share.IconsetPath);
    if (icon) (feat.properties as Record<string, unknown>).icon = icon;

    return feat;
}

export function createEmergencyAlert(deviceFeature: InputFeature, alertType: 'b-a-o-tbl' | 'b-a-o-can'): InputFeature {
    const alertId = `${deviceFeature.id}-9-1-1`;
    const isCancel = alertType === 'b-a-o-can';

    return {
        id: alertId,
        type: 'Feature',
        properties: {
            type: alertType,
            callsign: `${deviceFeature.properties.callsign}-Alert`,
            time: deviceFeature.properties.time,
            start: deviceFeature.properties.time,
            remarks: isCancel ? 'Emergency cancelled' : `Emergency alert from ${deviceFeature.properties.callsign}`,
            links: [{
                uid: String(deviceFeature.id),
                relation: 'p-p',
                type: deviceFeature.properties.type
            }],
            metadata: {
                emergency: {
                    type: isCancel ? 'Cancel Alert' : '911 Alert',
                    cancel: isCancel ? 'true' : undefined
                },
                contact: {
                    callsign: `${deviceFeature.properties.callsign}-Alert`
                }
            }
        },
        geometry: deviceFeature.geometry
    };
}

/**
 * Compare the devices in this run against the saved state, and add an
 * emergency alert (b-a-o-tbl) when a device enters SOS or a cancel alert
 * (b-a-o-can) when it leaves it. A device that was in SOS and has not been seen
 * for `timeoutHours` is cancelled. Entries not in emergency and not seen for
 * STATE_RETENTION_MS are removed from the state.
 *
 * Mutates `ephemeral`. The alerts are appended to `features`.
 */
export function processAlerts(
    features: InputFeature[],
    ephemeral: Ephemeral,
    timeoutHours: number,
    now: Date = new Date()
): void {
    const alertFeatures: InputFeature[] = [];
    const timeoutMs = timeoutHours * 60 * 60 * 1000;

    // Track which devices we've seen in this update
    const seenDevices = new Set<string>();

    for (const feature of features) {
        const imei = feature.properties.metadata?.inreachIMEI;
        if (!imei) continue;
        const deviceKey = String(imei);

        seenDevices.add(deviceKey);
        const isCurrentlyEmergency = feature.properties.metadata?.inreachEmergency === 'True';
        const wasEmergency = ephemeral.deviceStates[deviceKey]?.wasEmergency || false;

        // Separate emergency alert CoT events
        if (!wasEmergency && isCurrentlyEmergency) {
            console.log(`ALERT: Emergency started for ${feature.properties.callsign}`);
            alertFeatures.push(createEmergencyAlert(feature, 'b-a-o-tbl'));
        } else if (wasEmergency && !isCurrentlyEmergency) {
            console.log(`CANCEL: Emergency ended for ${feature.properties.callsign}`);
            alertFeatures.push(createEmergencyAlert(feature, 'b-a-o-can'));
        }

        const coords = feature.geometry.coordinates as number[];
        const state = ephemeral.deviceStates[deviceKey];
        if (!state) {
            ephemeral.deviceStates[deviceKey] = {
                currentLat: coords[1],
                currentLon: coords[0],
                lastUpdate: feature.properties.time ?? now.toISOString(),
                stepCount: 0,
                wasEmergency: false,
                lastSeen: now.toISOString(),
                callsign: feature.properties.callsign
            };
        } else {
            state.lastSeen = now.toISOString();
            state.callsign = feature.properties.callsign;
        }

        // Emergency state is updated after the alert decision above
        ephemeral.deviceStates[deviceKey].wasEmergency = isCurrentlyEmergency;
    }

    // Auto-cancel emergencies of devices that went offline
    for (const [deviceKey, state] of Object.entries(ephemeral.deviceStates)) {
        if (!state.wasEmergency || seenDevices.has(deviceKey)) continue;

        const lastSeen = new Date(state.lastSeen || state.lastUpdate);
        const timeSinceLastSeen = now.getTime() - lastSeen.getTime();

        if (timeSinceLastSeen > timeoutMs) {
            console.log(`TIMEOUT: Auto-canceling emergency for offline device ${state.callsign || deviceKey} (${Math.round(timeSinceLastSeen / 3600000)}h offline)`);

            // Synthetic feature for the timeout cancel
            const cancelFeature: InputFeature = {
                id: `inreach-${deviceKey}`,
                type: 'Feature',
                properties: {
                    type: 'a-f-G',
                    callsign: state.callsign || `Device ${deviceKey}`,
                    time: now.toISOString(),
                    start: now.toISOString(),
                    remarks: 'Emergency timeout - device offline',
                    metadata: { inreachIMEI: deviceKey }
                },
                geometry: {
                    type: 'Point',
                    coordinates: [state.currentLon, state.currentLat, 0]
                }
            };

            alertFeatures.push(createEmergencyAlert(cancelFeature, 'b-a-o-can'));
            state.wasEmergency = false;
        }
    }

    // Forget devices that are not in an emergency and have not reported for a long time
    for (const [deviceKey, state] of Object.entries(ephemeral.deviceStates)) {
        if (state.wasEmergency || seenDevices.has(deviceKey)) continue;

        const lastSeen = new Date(state.lastSeen || state.lastUpdate);
        if (now.getTime() - lastSeen.getTime() > STATE_RETENTION_MS) {
            delete ephemeral.deviceStates[deviceKey];
        }
    }

    features.push(...alertFeatures);
}
