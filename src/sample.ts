import type { AppData, Effort, Project, Status } from './types';

let n = 0;
function p(
  id: string,
  title: string,
  room: string,
  status: Status,
  effort: Effort,
  impact: number,
  cost: [number, number] | undefined,
  deps: [string, 'hard' | 'soft'][] = [],
  extra: Partial<Project> = {},
): Project {
  const now = Date.now() - (100 - n++) * 3600_000;
  return {
    id,
    title,
    room,
    status,
    effort,
    impact,
    costMin: cost?.[0],
    costMax: cost?.[1],
    deps: deps.map(([d, kind]) => ({ id: d, kind })),
    quotes: [],
    steps: [],
    notes: '',
    variants: [],
    createdAt: now,
    updatedAt: now,
    ...(status === 'klaar' ? { completedAt: now } : {}),
    ...extra,
  };
}

export function sampleData(): AppData {
  const list: Project[] = [
    p('s-leiding', 'Leidingwerk badkamer', 'Badkamer', 'klaar', 'L', 4, [900, 1400], [], { actualCost: 1150, doer: 'vakman' }),
    p('s-ventilatie', 'Badkamer ventilatie', 'Badkamer', 'open', 'S', 3, [150, 300], [['s-leiding', 'hard']]),
    p('s-tegels', 'Badkamer betegelen', 'Badkamer', 'open', 'L', 5, [1800, 2600], [['s-leiding', 'hard'], ['s-ventilatie', 'soft']], {
      doer: 'vakman',
      quotes: [
        { id: 'q1', party: 'Tegelzetter De Vries', amount: 2150 },
        { id: 'q2', party: 'Badkamerstudio Noord', amount: 2480 },
      ],
      steps: [
        { id: 'st1', title: 'Tegels uitkiezen', done: true },
        { id: 'st2', title: 'Offertes opvragen', done: true },
        { id: 'st3', title: 'Tegelzetter kiezen', done: false },
        { id: 'st4', title: 'Oude tegels verwijderen', done: false },
        { id: 'st5', title: 'Betegelen en voegen', done: false },
      ],
    }),
    p('s-douche', 'Inloopdouche plaatsen', 'Badkamer', 'open', 'L', 5, [600, 1300], [['s-tegels', 'hard']], {
      variants: [
        { id: 'v1', title: 'Glazen wand met zwarte kraan', photos: [], pros: ['Ruimtelijk en licht', 'Makkelijk schoon te houden'], cons: ['Glas laat kalkvlekken zien'], notes: 'Wand van 120 cm, regendouche erbij.', costMin: 900, costMax: 1300, createdAt: Date.now() },
        { id: 'v2', title: 'Gemetselde muur met nis', photos: [], pros: ['Geen glas om te poetsen', 'Handige nis voor shampoo'], cons: ['Duurder', 'Voelt kleiner'], notes: '', costMin: 1400, costMax: 2000, createdAt: Date.now() },
      ],
    }),
    p('s-meubel', 'Badkamermeubel ophangen', 'Badkamer', 'open', 'S', 3, [80, 150], [['s-tegels', 'hard']]),
    p('s-zolder-iso', 'Zolder isoleren', 'Zolder', 'bezig', 'L', 5, [1200, 2000], [], {
      doer: 'zelf',
      steps: [
        { id: 'z1', title: 'Isolatieplaten bestellen', done: true },
        { id: 'z2', title: 'Dakbeschot schoonmaken', done: true },
        { id: 'z3', title: 'Dampremmende folie', done: true },
        { id: 'z4', title: 'Platen plaatsen', done: false },
        { id: 'z5', title: 'Afwerken met gipsplaat', done: false },
      ],
    }),
    p('s-zolder-vloer', 'Zoldervloer leggen', 'Zolder', 'open', 'M', 4, [700, 1200], [['s-zolder-iso', 'hard']]),
    p('s-zolder-kamer', 'Zolderslaapkamer inrichten', 'Zolder', 'open', 'M', 4, [1000, 1500], [['s-zolder-vloer', 'hard']]),
    p('s-keuken', 'Keuken vernieuwen', 'Keuken', 'open', 'L', 4, undefined, [], {
      variants: [
        { id: 'k1', title: 'Keuken wrappen', photos: [], pros: ['Snel klaar, in een weekend', 'Weinig rommel'], cons: ['Indeling blijft hetzelfde'], notes: '', effort: 'M', impact: 3, costMin: 800, costMax: 1500, createdAt: Date.now() },
        { id: 'k2', title: 'Keuken vervangen', photos: [], pros: ['Nieuwe indeling met kookeiland', 'Nieuwe apparatuur'], cons: ['Weken zonder keuken', 'Flinke investering'], notes: '', effort: 'XL', impact: 5, costMin: 9000, costMax: 15000, createdAt: Date.now() },
      ],
    }),
    // experimenteel keuzepunt: vloerverwarming óf nieuwe radiatoren
    p('s-vloerverw', 'Vloerverwarming woonkamer', 'Woonkamer', 'open', 'XL', 5, [4000, 6500], [], { doer: 'vakman' }),
    p('s-radiator', 'Radiatoren vervangen', 'Woonkamer', 'open', 'M', 3, [900, 1600], [], { doer: 'vakman', alternativeOf: 's-vloerverw' }),
    p('s-vloer', 'Nieuwe vloer woonkamer', 'Woonkamer', 'open', 'L', 4, [2500, 4000], [['s-vloerverw', 'hard']]),
    p('s-schilder-wk', 'Woonkamer schilderen', 'Woonkamer', 'open', 'M', 3, [200, 350], [['s-vloerverw', 'hard'], ['s-radiator', 'hard']], { doer: 'zelf' }),
    p('s-glas', 'HR++ glas woonkamer', 'Woonkamer', 'open', 'S', 5, [900, 1400], [], { doer: 'vakman' }),
    p('s-warmtepomp', 'Hybride warmtepomp', 'Heel het huis', 'open', 'XL', 5, [3500, 6000], [['s-glas', 'soft']], { doer: 'vakman' }),
    p('s-gang', 'Gang en trap schilderen', 'Gang en trap', 'open', 'M', 3, [150, 250], [], { doer: 'zelf' }),
    p('s-schuur', 'Schuur opruimen', 'Tuin', 'open', 'S', 2, undefined, [], { doer: 'zelf' }),
    p('s-plinten', 'Plinten woonkamer vervangen', 'Woonkamer', 'klaar', 'S', 2, [80, 120], [], { actualCost: 95, doer: 'zelf' }),
    p('s-lampen', 'Buitenlampen vervangen', 'Tuin', 'klaar', 'S', 3, [100, 200], [], { actualCost: 140, doer: 'zelf' }),
  ];
  const projects: Record<string, Project> = {};
  for (const x of list) projects[x.id] = x;
  const now = Date.now();
  return {
    version: 1,
    projects,
    goalId: 's-douche',
    rooms: [],
    ideas: [
      { id: 'i1', text: 'Kookeiland in de keuken', createdAt: now - 3 * 86400_000 },
      { id: 'i2', text: 'Slimme thermostaatkranen', createdAt: now - 4 * 86400_000 },
      { id: 'i3', text: 'Overkapping achter in de tuin', createdAt: now - 8 * 86400_000 },
    ],
  };
}
