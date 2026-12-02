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
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  completedAt?: number;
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
}

export type ProjectState = 'klaar' | 'bezig' | 'beschikbaar' | 'op_slot';
