export type Effort = 'S' | 'M' | 'L' | 'XL';
export type DepKind = 'hard' | 'soft';
export type Status = 'open' | 'bezig' | 'klaar';
export type Doer = 'zelf' | 'vakman';

/** Dit project wacht op project `id`. hard = moet eerst, soft = liever eerst. */
export interface Dep {
  id: string;
  kind: DepKind;
}

/**
 * Lijstjes (stappen, offertes, varianten, foto's) worden per stuk samengevoegd.
 * `at` = wanneer dit stuk voor het laatst veranderde.
 */
export interface Step {
  id: string;
  title: string;
  done: boolean;
  at?: number;
}

export interface Quote {
  id: string;
  party: string;
  amount: number;
  /** telefoonnummer of e-mail */
  contact?: string;
  /** geldig tot (yyyy-mm-dd) */
  validUntil?: string;
  note?: string;
  /** foto van de offerte (data-URL of pad op GitHub) */
  photo?: string;
  at?: number;
}

/** Eén keer onderhoud gedaan. */
export interface LogEntry {
  id: string;
  /** wanneer het gedaan is */
  doneAt: number;
  cost?: number;
  by?: string;
  /** voor het samenvoegen */
  at?: number;
}

/** Foto van het project zelf: hoe het was, tijdens het werk en hoe het werd. */
export interface ProjectPhoto {
  id: string;
  src: string;
  phase: 'voor' | 'tijdens' | 'na';
  createdAt: number;
  at?: number;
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
  at?: number;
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
  /** de offerte waarvoor jullie kozen */
  chosenQuoteId?: string;
  actualCost?: number;
  doer?: Doer;
  /** wie het oppakt: een naam, of 'Samen' */
  who?: string;
  photos?: ProjectPhoto[];
  /** terugkerend onderhoud: komt na zoveel maanden vanzelf terug */
  repeatMonths?: number;
  /** wanneer het onderhoud weer aan de beurt is (na afronden) */
  dueAt?: number;
  /** elke keer dat het onderhoud gedaan is */
  log?: LogEntry[];
  /** verwijderde stappen, offertes, varianten en foto's (id → tijdstip), voor het samenvoegen */
  removed?: Record<string, number>;
  steps: Step[];
  notes: string;
  variants: Variant[];
  chosenVariantId?: string;
  /** dit project is een alternatief voor project `alternativeOf` (je doet het een óf het ander) */
  alternativeOf?: string;
  /** alleen op het eerste project van een keuzepunt: welk alternatief je kiest */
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
  /** wanneer de tekst voor het laatst veranderde, voor het samenvoegen */
  at?: number;
}

export interface AppData {
  version: 1;
  projects: Record<string, Project>;
  goalId?: string;
  rooms: string[];
  /** wanneer de lijst met eigen ruimtes voor het laatst veranderde */
  roomsAt?: number;
  lastUnlock?: UnlockNotice;
  ideas: Idea[];
  /** verwijderde projecten en ideeën (id → tijdstip), zodat ze niet terugkomen na samenvoegen */
  tombstones?: Record<string, number>;
  /** wanneer het doel voor het laatst is gewijzigd */
  goalAt?: number;
  /** budget per jaar (jaartal → bedrag) */
  budgets?: Record<string, number>;
  budgetsAt?: number;
}

/** afgevallen = niet gekozen bij een keuzepunt, of hoort bij een tak die afviel */
export type ProjectState = 'klaar' | 'bezig' | 'beschikbaar' | 'op_slot' | 'afgevallen';
