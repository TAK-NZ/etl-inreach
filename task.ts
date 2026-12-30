import type { Static, TSchema } from '@sinclair/typebox';
import { Type } from '@sinclair/typebox';
import ETL, { DataFlowType, SchemaType, handler as internal, local, InvocationType } from '@tak-ps/etl';
import type { Event } from '@tak-ps/etl';
import { Feature } from '@tak-ps/etl';
import type { Share } from './device.js';
import { fetchKml, normalizeShareId, parseKml } from './kml.js';
import { EphemeralSchema, processAlerts, toFeature } from './cot.js';
import type { InputFeature } from './cot.js';
import { isDeviceActive, simulateDevice, testModeEnabled } from './simulator.js';

export type { Share } from './device.js';

const Input = Type.Object({
    'INREACH_MAP_SHARES': Type.Array(Type.Object({
        ShareId: Type.String({ description: 'Garmin Inreach Share ID or URL' }),
        CallSign: Type.Optional(Type.String({ description: 'Human Readable Name of the Operator - Used as the callsign in TAK for every device of this share. Leave blank for shares with several devices (Professional accounts) to use the name shown on the Garmin map' })),
        Password: Type.Optional(Type.String({ description: 'Optional: Garmin Inreach MapShare Password' })),
        CoTType: Type.Optional(Type.String({ description: 'CoT type override', default: 'a-f-G' })),
        IconsetPath: Type.Optional(Type.String({ description: 'Custom icon, chosen with the icon picker. Leave blank for no icon', '@widget': 'icon' }))
    }, {
        description: 'Inreach Share IDs to pull data from',
        display: 'table',
    })),
    'EMERGENCY_TIMEOUT_HOURS': Type.Number({
        default: 6,
        description: 'Hours after which to auto-cancel emergency alerts for offline devices'
    }),
    'TEST_MODE': Type.Boolean({
        default: false,
        description: 'Enable test mode with simulated devices'
    }),
    'TEST_DEVICES': Type.Array(Type.Object({
        IMEI: Type.String({ description: 'Simulated device IMEI' }),
        Name: Type.String({ description: 'Device operator name' }),
        DeviceType: Type.String({
            description: 'Device model',
            default: 'inReach Mini',
            enum: ['inReach Mini', 'inReach Explorer', 'inReach SE+', 'inReach Messenger']
        }),
        StartLat: Type.Number({ description: 'Starting latitude' }),
        StartLon: Type.Number({ description: 'Starting longitude' }),
        MovementPattern: Type.String({
            description: 'Movement simulation pattern',
            default: 'stationary',
            enum: ['stationary', 'random_walk', 'circular', 'linear_path']
        }),
        Speed: Type.Number({
            description: 'Movement speed in km/h',
            default: 5
        }),
        EmergencyMode: Type.Boolean({
            description: 'Simulate emergency activation',
            default: false
        }),
        MessageInterval: Type.Number({
            description: 'Minutes between simulated messages',
            default: 10
        }),
        CoTType: Type.Optional(Type.String({ description: 'CoT type override', default: 'a-f-G' })),
        IconsetPath: Type.Optional(Type.String({ description: 'Custom icon, chosen with the icon picker. Leave blank for no icon', '@widget': 'icon' }))
    }), {
        default: [],
        description: 'Test devices configuration'
    })
})

// Production images are built without ENABLE_TEST_MODE, which hides the test settings
const ProductionInput = Type.Omit(Input, ['TEST_MODE', 'TEST_DEVICES']);

// The task publishes a single unnamed Output schema, which @tak-ps/etl exposes under this id.
// A submission that names it is styled by the layer's CloudTAK Field Mappings for it; one that
// does not is posted to the legacy /cot endpoint, which only applies the layer's legacy Styles
export const OUTPUT_SCHEMA_ID = 'default';

export default class Task extends ETL {
    static name = 'etl-inreach'
    static flow = [ DataFlowType.Incoming ];
    static invocation = [ InvocationType.Schedule ];

    async schema(
        type: SchemaType = SchemaType.Input,
        flow: DataFlowType = DataFlowType.Incoming
    ): Promise<TSchema> {
        if (flow !== DataFlowType.Incoming) return Type.Object({});

        if (type === SchemaType.Input) {
            return testModeEnabled() ? Input : ProductionInput;
        }

        return Type.Object({
            inreachId: Type.String(),
            inreachName: Type.String(),
            inreachDeviceType: Type.String(),
            inreachIMEI: Type.Optional(Type.String()),
            inreachIncidentId: Type.Optional(Type.String()),
            inreachValidFix: Type.Optional(Type.String()),
            inreachText: Type.Optional(Type.String()),
            inreachEvent: Type.Optional(Type.String()),
            inreachEmergency: Type.Optional(Type.String()),
            inreachDeviceId: Type.String(),
            inreachReceive: Type.String({ format: 'date-time' }),
        });
    }

    async control(): Promise<void> {
        const env = await this.env(Input);
        const timeoutHours = env.EMERGENCY_TIMEOUT_HOURS ?? 6;

        if (testModeEnabled() && env.TEST_MODE) {
            await this.controlTestMode(env.TEST_DEVICES ?? [], timeoutHours);
            return;
        }

        if (!env.INREACH_MAP_SHARES) throw new Error('No INREACH_MAP_SHARES Provided');
        if (!Array.isArray(env.INREACH_MAP_SHARES)) throw new Error('INREACH_MAP_SHARES must be an array');

        const errors: string[] = [];

        const results = await Promise.all(env.INREACH_MAP_SHARES.map(async (input): Promise<InputFeature[]> => {
            const share: Share = { ...input, ShareId: normalizeShareId(input.ShareId) };

            try {
                console.log(`ok - requesting https://share.garmin.com/${share.ShareId} ${share.CallSign ? `(${share.CallSign})` : ''}`);
                const body = await fetchKml(share);
                const devices = await parseKml(body, share.ShareId);
                return devices.map((device) => toFeature(device, share));
            } catch (err) {
                const msg = `${share.CallSign || share.ShareId}: ${err instanceof Error ? err.message : String(err)}`;
                console.error(`FEED: ${msg}`);
                errors.push(msg);
                return [];
            }
        }));

        const fc: Static<typeof Feature.InputFeatureCollection> = {
            type: 'FeatureCollection',
            features: results.flat()
        };

        const totalFeatures = fc.features.length;

        const ephemeral = await this.ephemeral(EphemeralSchema);
        if (!ephemeral.deviceStates) ephemeral.deviceStates = {};

        processAlerts(fc.features, ephemeral, timeoutHours);

        await this.setEphemeral(ephemeral);

        const emergencyCount = fc.features.filter((f) => f.properties.type === 'b-a-o-tbl').length;
        const cancelCount = fc.features.filter((f) => f.properties.type === 'b-a-o-can').length;
        console.log(`ok - submitting ${totalFeatures} total features with ${emergencyCount} emergency alerts and ${cancelCount} cancel alerts`);
        await this.submit({ ...fc, schema: OUTPUT_SCHEMA_ID });

        // Submit whatever succeeded first, then fail the run so the layer shows
        // the error and the feed failure is not silent
        if (errors.length > 0) {
            throw new Error(`${errors.length} of ${env.INREACH_MAP_SHARES.length} MapShare feeds failed: ${errors.join('; ')}`);
        }
    }

    /**
     * Simulated devices for development, training and demos. Only reachable in
     * images built with ENABLE_TEST_MODE=true.
     */
    private async controlTestMode(devices: Static<typeof Input>['TEST_DEVICES'], timeoutHours: number): Promise<void> {
        if (devices.length === 0) {
            console.log('TEST_MODE enabled but no TEST_DEVICES configured');
            await this.submit({ type: 'FeatureCollection', schema: OUTPUT_SCHEMA_ID, features: [] });
            return;
        }

        const ephemeral = await this.ephemeral(EphemeralSchema);
        if (!ephemeral.deviceStates) ephemeral.deviceStates = {};
        console.log(`TEST_MODE: Loaded ephemeral state for ${Object.keys(ephemeral.deviceStates).length} devices`);

        const now = new Date();
        const activeDevices = devices.filter((device) => isDeviceActive(device, now));

        if (activeDevices.length === 0) {
            return;
        }

        console.log(`TEST_MODE: Simulating ${activeDevices.length} of ${devices.length} devices`);
        const features: InputFeature[] = [];

        for (const device of activeDevices) {
            let state = ephemeral.deviceStates[device.IMEI];

            if (!state) {
                state = ephemeral.deviceStates[device.IMEI] = {
                    currentLat: device.StartLat,
                    currentLon: device.StartLon,
                    lastUpdate: now.toISOString(),
                    stepCount: 0,
                    wasEmergency: false
                };
                console.log(`TEST_MODE: Initialized new device ${device.Name} (${device.IMEI}) at ${device.StartLat.toFixed(6)}, ${device.StartLon.toFixed(6)}`);
            }

            const simulated = simulateDevice(device, state, now);
            console.log(`TEST_MODE: Device ${device.Name} moved to ${state.currentLat.toFixed(6)}, ${state.currentLon.toFixed(6)} (${device.MovementPattern})`);

            const feature = toFeature(simulated, {
                ShareId: device.IMEI,
                CallSign: device.Name,
                CoTType: device.CoTType,
                IconsetPath: device.IconsetPath
            });

            // There is no Garmin page for a simulated device
            delete feature.properties.links;
            feature.properties.remarks = `${feature.properties.remarks ?? ''}\n\nNote: Simulated Device`;
            features.push(feature);
        }

        processAlerts(features, ephemeral, timeoutHours, now);

        await this.setEphemeral(ephemeral);
        console.log(`TEST_MODE: Saved ephemeral state for ${Object.keys(ephemeral.deviceStates).length} devices`);

        const emergencyCount = features.filter((f) => f.properties.type === 'b-a-o-tbl').length;
        const cancelCount = features.filter((f) => f.properties.type === 'b-a-o-can').length;
        console.log(`TEST_MODE: Generated ${features.length} features with ${emergencyCount} emergency alerts and ${cancelCount} cancel alerts`);

        await this.submit({ type: 'FeatureCollection', schema: OUTPUT_SCHEMA_ID, features });
    }
}

await local(await Task.init(import.meta.url), import.meta.url);

export async function handler(event: Event = {}, context?: object) {
    return await internal(await Task.init(import.meta.url, {
        logging: {
            event: process.env.DEBUG ? true : false,
        }
    }), event, context);
}
