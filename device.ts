/**
 * One inReach device position as reported by a data source (the Garmin MapShare
 * KML feed, or the test mode simulator). Values keep the strings Garmin uses
 * ("True" / "False", empty string for no value) where they are passed through
 * to CoT metadata unchanged.
 */
export interface Device {
    /** Device IMEI - the stable key used for the CoT ID and alert state */
    imei: string;
    /** Garmin message Id of this position */
    messageId: string;
    /** KML `Name` */
    name: string;
    /** KML `Map Display Name` - the name shown on the Garmin map */
    displayName: string;
    deviceType: string;
    incidentId: string;
    deviceIdentifier: string;
    latitude: number;
    longitude: number;
    /** Altitude in meters, when the feed provided one */
    altitude?: number;
    /** Speed in km/h */
    speed: number;
    /** True course in degrees. Undefined when Garmin has no valid heading */
    course?: number;
    /** KML `Valid GPS Fix` - "True" or "False" */
    validFix: string;
    /** True while the device is in an SOS state */
    emergency: boolean;
    text: string;
    note: string;
    event: string;
    /** KML `Time UTC` as sent by Garmin, for the remarks */
    timeText: string;
    /** Time of the position */
    time: Date;
    /** Raw elevation / velocity / course strings, for the remarks */
    elevationText: string;
    velocityText: string;
    courseText: string;
}

export interface Share {
    ShareId: string;
    CallSign?: string;
    Password?: string;
    CoTType?: string;
    IconsetPath?: string;
}
