import type { Project } from './types';

/** Woorden in de titel → icoon. Eerste treffer wint, dus specifiek vóór algemeen. */
const RULES: [RegExp, string][] = [
  [/inloopdouche|douche/, 'ShowerHead'],
  [/ligbad|\bbad\b/, 'Bath'],
  [/toilet|\bwc\b/, 'Toilet'],
  [/warmtepomp/, 'Fan'],
  [/vloerverwarming|radiator|\bcv\b|ketel|verwarm/, 'Heater'],
  [/zonnepane|zonnepaneel|zonnecollector/, 'Sun'],
  [/thuisbatterij|accu/, 'BatteryCharging'],
  [/laadpaal/, 'PlugZap'],
  [/stopcontact/, 'Plug'],
  [/groepenkast|meterkast|elektr|stroom|bedrading/, 'Zap'],
  [/isol/, 'ThermometerSun'],
  [/ventil|afzuig|wtw/, 'AirVent'],
  [/airco|koeling/, 'Snowflake'],
  [/haard|kachel/, 'FlameKindling'],
  [/leiding|riool|afvoer|kraan|loodgiet|lekkage/, 'Droplets'],
  [/rookmelder/, 'AlarmSmoke'],
  [/camera|beveilig|alarm/, 'Cctv'],
  [/deurbel/, 'BellElectric'],
  [/slot\b|sloten/, 'Lock'],
  [/wifi|netwerk|internet|kabel/, 'Wifi'],
  [/tegel|betegel/, 'Grid3X3'],
  [/laminaat|parket|vloer|pvc|tapijt/, 'Layers'],
  [/behang/, 'Wallpaper'],
  [/verf|verven|schilder|sauzen|lak/, 'PaintRoller'],
  [/glas|raam|ramen|kozijn|ruit/, 'Grid2X2'],
  [/gordijn|rolluik|jaloezie|raamdecor|zonwering/, 'Blinds'],
  [/voordeur|deur/, 'DoorOpen'],
  [/trap|overloop|\bhal\b|gang/, 'Footprints'],
  [/keuken|aanrecht/, 'CookingPot'],
  [/koelkast|vriezer/, 'Refrigerator'],
  [/oven|magnetron/, 'Microwave'],
  [/wasmachine|droger|washok|bijkeuken/, 'WashingMachine'],
  [/inloopkast|kledingkast|garderobe/, 'Shirt'],
  [/boekenkast/, 'Library'],
  [/kast|berging|opslag/, 'Archive'],
  [/lamp|verlicht|licht/, 'LampCeiling'],
  [/slaapkamer|\bbed\b/, 'BedDouble'],
  [/kinderkamer|babykamer/, 'Baby'],
  [/werkplek|bureau|kantoor/, 'LampDesk'],
  [/woonkamer|\bbank\b|zithoek/, 'Sofa'],
  [/schuur|garage/, 'Warehouse'],
  [/dakgoot|regenton/, 'CloudRain'],
  [/schutting|\bhek\b|erfafscheiding/, 'Fence'],
  [/overkapping|veranda|pergola/, 'Tent'],
  [/terras|bestrating|oprit|metsel|muur/, 'BrickWall'],
  [/vijver|zwembad/, 'Waves'],
  [/boom|bomen/, 'TreeDeciduous'],
  [/gras|gazon|moestuin/, 'Sprout'],
  [/heg|struik/, 'Shrub'],
  [/tuin|bloem|plant/, 'Flower2'],
  [/fiets/, 'Bike'],
  [/carport|parkeer/, 'Car'],
  [/brievenbus/, 'Mailbox'],
  [/sloop|slopen|breken/, 'Hammer'],
  [/opruim|verhuis/, 'Box'],
  [/\bdak\b|dakpan|dakkapel/, 'House'],
];

const ROOM_ICON: Record<string, string> = {
  Badkamer: 'Bath',
  Keuken: 'CookingPot',
  Woonkamer: 'Sofa',
  Slaapkamer: 'BedDouble',
  Zolder: 'Archive',
  'Gang en trap': 'Footprints',
  Tuin: 'Flower2',
  'Heel het huis': 'House',
};

export function suggestIcon(title: string, room?: string): string {
  const t = title.toLowerCase();
  for (const [re, icon] of RULES) if (re.test(t)) return icon;
  return (room && ROOM_ICON[room]) || 'Hammer';
}

export function iconOf(p: Pick<Project, 'icon' | 'title' | 'room'>): string {
  return p.icon || suggestIcon(p.title, p.room);
}

/** iOS-systeemkleuren; elke ruimte krijgt vanzelf een vaste kleur. */
const ROOM_COLOR: Record<string, string> = {
  Badkamer: '#32ade6',
  Keuken: '#ff9500',
  Woonkamer: '#af52de',
  Slaapkamer: '#5856d6',
  Zolder: '#a2845e',
  'Gang en trap': '#8e8e93',
  Tuin: '#34c759',
  'Heel het huis': '#ff3b30',
};
const PALETTE = ['#007aff', '#ff2d55', '#00c7be', '#ff9500', '#5856d6', '#34c759', '#af52de', '#a2845e'];

export function roomColor(room?: string): string {
  if (!room) return '#0c6580'; // nog geen ruimte: de kleur van de app zelf
  if (ROOM_COLOR[room]) return ROOM_COLOR[room];
  let h = 0;
  for (const c of room) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
