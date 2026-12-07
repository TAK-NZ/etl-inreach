import xml2js from 'xml2js';
import type { Device, Share } from './device.js';

const GARMIN_BASE = 'https://share.garmin.com';

/**
 * Reduce a MapShare URL or `share.garmin.com/<id>` string to the bare Share ID
 */
export function normalizeShareId(shareId: string): string {
    const trimmed = shareId.trim();

    if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
        return new URL(trimmed).pathname.replace(/^\/|\/$/g, '');
    } else if (trimmed.startsWith('share.garmin.com')) {
        return trimmed.replace('share.garmin.com/', '').replace(/\/$/, '');
    }

    return trimmed.replace(/^\/|\/$/g, '');
}

/**
 * Fetch the MapShare KML feed for a share, covering the last 30 minutes.
 * Network and HTTP errors are retried with a short backoff. A zero byte
 * response is an error: it is what Garmin returns for a share that does not
 * exist or has MapShare switched off, whereas a quiet device still returns a
 * KML document.
 */
export async function fetchKml(
    share: Share,
    opts: { retryDelayMs?: number } = {}
): Promise<string> {
    const retryDelayMs = opts.retryDelayMs ?? 1000;
    const url = new URL(`/Feed/Share/${share.ShareId}`, GARMIN_BASE);

    const d1 = new Date();
    d1.setMinutes(d1.getMinutes() - 30);
    url.searchParams.append('d1', d1.toISOString());

    const headers = new Headers();
    if (share.Password) {
        headers.append('Authorization', 'Basic ' + Buffer.from(':' + share.Password).toString('base64'));
    }

    let body: string | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const res = await fetch(url, { headers });
            if (!res.ok) {
                throw new Error(`HTTP ${res.status}: ${res.statusText}`);
            }
            body = await res.text();
            break;
        } catch (error) {
            if (attempt === 2) throw error;
            console.log(`Attempt ${attempt + 1} failed for ${share.ShareId}, retrying...`);
            await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)));
        }
    }

    if (body === undefined) throw new Error('No response body received');
    if (!body.trim()) {
        throw new Error('Empty response from Garmin - the share ID may be invalid, or MapShare is switched off for this account');
    }

    return body;
}

/**
 * Parse a MapShare KML document into one Device per IMEI, keeping the newest
 * position of each. Placemarks without a point (the track line) are ignored,
 * as are points with no valid position, timestamp or IMEI.
 *
 * @param body KML document text
 * @param label Share identifier used in log lines
 */
export async function parseKml(body: string, label: string): Promise<Device[]> {
    if (!body.trim()) throw new Error('Empty response from Garmin');

    let xml;
    try {
        xml = await xml2js.parseStringPromise(body);
    } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        throw new Error(`XML Parse Error: ${msg}`, { cause: error });
    }

    const kmlRoot = xml.kml || Object.values(xml)[0];
    if (!kmlRoot || !kmlRoot.Document) throw new Error('XML Parse Error: Document not found');

    const folder = kmlRoot.Document[0]?.Folder?.[0];
    if (!folder || !folder.Placemark) return [];

    const placemarks = folder.Placemark;
    console.log(`ok - ${label} has ${placemarks.length} locations`);

    const devices: Map<string, Device> = new Map();

    for (const placemark of placemarks) {
        if (!placemark.Point || !placemark.Point[0]) continue;

        const coordsStr = placemark.Point[0].coordinates?.[0];
        if (!coordsStr || typeof coordsStr !== 'string') {
            console.warn(`Missing coordinates for ${label}`);
            continue;
        }

        const coords = coordsStr.split(',').map((ele: string) => {
            const val = parseFloat(ele.trim());
            return isNaN(val) ? null : val;
        }).filter((val: number | null): val is number => val !== null);

        if (coords.length < 2 || coords[1] < -90 || coords[1] > 90 || coords[0] < -180 || coords[0] > 180) {
            console.warn(`Invalid coordinates for ${label}: ${coordsStr}`);
            continue;
        }

        const extended: Record<string, string> = {};
        if (placemark.ExtendedData && placemark.ExtendedData[0] && placemark.ExtendedData[0].Data) {
            for (const ext of placemark.ExtendedData[0].Data) {
                extended[ext.$.name] = ext.value && ext.value[0] ? String(ext.value[0]) : '';
            }
        }

        const when = placemark.TimeStamp?.[0]?.when?.[0];
        if (!when) {
            console.warn(`Missing timestamp for ${label}`);
            continue;
        }

        const time = new Date(when);
        if (isNaN(time.getTime())) {
            console.warn(`Invalid timestamp for ${label}: ${when}`);
            continue;
        }

        const imei = extended['IMEI'];
        if (!imei) {
            console.warn(`Missing IMEI for ${label}`);
            continue;
        }

        const speed = parseFloat(extended['Velocity'] ?? '');
        const course = parseFloat(extended['Course'] ?? '');

        const device: Device = {
            imei,
            messageId: extended['Id'] ?? '',
            name: extended['Name'] ?? '',
            displayName: extended['Map Display Name'] ?? '',
            deviceType: extended['Device Type'] ?? '',
            incidentId: extended['Incident Id'] ?? '',
            deviceIdentifier: extended['Device Identifier'] ?? '',
            latitude: coords[1],
            longitude: coords[0],
            speed: isNaN(speed) ? 0 : speed,
            validFix: extended['Valid GPS Fix'] ?? '',
            emergency: extended['In Emergency'] === 'True',
            text: extended['Text'] ?? '',
            note: extended['Note'] ?? '',
            event: extended['Event'] ?? '',
            timeText: extended['Time UTC'] ?? '',
            time,
            elevationText: extended['Elevation'] ?? '',
            velocityText: extended['Velocity'] ?? '',
            courseText: extended['Course'] ?? ''
        };

        if (coords.length > 2) device.altitude = coords[2];
        if (!isNaN(course)) device.course = course;

        const existing = devices.get(imei);
        if (!existing || time > existing.time) {
            devices.set(imei, device);
        }
    }

    console.log(`ok - ${label} processed ${devices.size} locations`);
    return Array.from(devices.values());
}
