export type Effort = 'S' | 'M' | 'L' | 'XL';
export type DepKind = 'hard' | 'soft';
export type Status = 'open' | 'bezig' | 'klaar';
export type Doer = 'zelf' | 'vakman';

/** Dit project wacht op project `id`. hard = moet eerst, soft = liever eerst. */
export interface Dep {
  id: string;
  kind: DepKind;
}

export interface Step {
  id: string;
  title: string;
  done: boolean;
}

export interface Quote {
  id: string;
  party: string;
  amount: number;
}

/** Eén uitwerking van een project, om ideeën te vergelijken voordat je kiest. */
export interface Variant {
  id: string;
  title: string;
  /** verkleinde foto's als data-URL */
  photos: string[];
  pros: string[];
  cons: string[];
  notes: string;
  costMin?: number;
  costMax?: number;
  /** eigen inschatting; leeg = zoals bij het project */
  effort?: Effort;
  impact?: number;
  createdAt: number;
}

export interface Project {
  id: string;
  title: string;
  /** Lucide-icoonnaam; leeg = automatisch op basis van titel en ruimte */
  icon?: string;
  room: string;
  status: Status;
  deps: Dep[];
  effort?: Effort;
  /** 1 t/m 5 */
  impact?: number;
  costMin?: number;
  costMax?: number;
  quotes: Quote[];
  actualCost?: number;
  doer?: Doer;
  steps: Step[];
  notes: string;
  variants: Variant[];
  chosenVariantId?: string;
  /** experimenteel: dit project is een alternatief voor project `alternativeOf` (je doet het een óf het ander) */
  alternativeOf?: string;
  /** experimenteel, alleen op het eerste project van een keuzepunt: welk alternatief je kiest */
  altChosenId?: string;
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  completedAt?: number;
  /** wanneer elk veld voor het laatst is gewijzigd; nodig om samen te voegen */
  fieldTimes?: Record<string, number>;
  /** naam van wie het laatst iets aanpaste of het afrondde (bij samen gebruiken) */
  updatedBy?: string;
  completedBy?: string;
}

export interface UnlockNotice {
  fromTitle: string;
  ids: string[];
  at: number;
}

export interface Idea {
  id: string;
  text: string;
  createdAt: number;
}

export interface AppData {
  version: 1;
  projects: Record<string, Project>;
  goalId?: string;
  rooms: string[];
  lastUnlock?: UnlockNotice;
  ideas: Idea[];
  /** verwijderde projecten en ideeën (id → tijdstip), zodat ze niet terugkomen na samenvoegen */
  tombstones?: Record<string, number>;
  /** wanneer het doel voor het laatst is gewijzigd */
  goalAt?: number;
}

/** afgevallen = experimenteel: niet gekozen bij een keuzepunt, of hoort bij een tak die afviel */
export type ProjectState = 'klaar' | 'bezig' | 'beschikbaar' | 'op_slot' | 'afgevallen';
