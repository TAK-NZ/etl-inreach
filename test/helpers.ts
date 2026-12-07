import type { Device } from '../device.js';

export function makeDevice(overrides: Partial<Device> = {}): Device {
    return {
        imei: '300000000000001',
        messageId: '100000001',
        name: 'Test Operator',
        displayName: 'Test Operator',
        deviceType: 'inReach Messenger',
        incidentId: '',
        deviceIdentifier: '',
        latitude: -41.28646,
        longitude: 174.776236,
        altitude: 100,
        speed: 15.3,
        course: 202.5,
        validFix: 'True',
        emergency: false,
        text: '',
        note: '',
        event: 'Tracking interval received.',
        timeText: '12/7/2026 4:00:00 AM',
        time: new Date('2026-12-07T04:00:00Z'),
        elevationText: '100.00 m from MSL',
        velocityText: '15.3 km/h',
        courseText: '202.50 ° True',
        ...overrides
    };
}

/**
 * Build a MapShare style KML document with one point placemark per entry
 */
export function makeKml(placemarks: Array<{
    when?: string;
    coordinates?: string;
    data?: Record<string, string>;
}>): string {
    const items = placemarks.map((pm) => {
        const data = Object.entries(pm.data ?? {})
            .map(([name, value]) => `<Data name="${name}"><value>${value}</value></Data>`)
            .join('');
        return `<Placemark>
            <name>x</name>
            ${pm.when ? `<TimeStamp><when>${pm.when}</when></TimeStamp>` : ''}
            <ExtendedData>${data}</ExtendedData>
            ${pm.coordinates ? `<Point><coordinates>${pm.coordinates}</coordinates></Point>` : ''}
        </Placemark>`;
    }).join('\n');

    return `<?xml version="1.0" encoding="utf-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Folder>${items}</Folder></Document></kml>`;
}
