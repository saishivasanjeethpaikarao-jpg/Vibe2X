/**
 * The sync test tone, bundled so both ends play the same file.
 *
 * A 20 ms 1 kHz burst with a hard onset, once every two seconds for twelve
 * seconds. Recorded on a third phone between the speakers, the distance
 * between those transients on the waveform is the real acoustic offset,
 * including the Bluetooth latency the app cannot measure about itself.
 */
const asset = require('../../assets/rooms/click.wav');

export const CLICK_ASSET: number = typeof asset === 'number' ? asset : 0;
