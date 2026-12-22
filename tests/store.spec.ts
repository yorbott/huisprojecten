import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeData } from '../src/merge';
import { budgetInfo, derive, expectedCost, goalInfo, nextInWords, openChoice, timeSlots, waitingFor, waitingText } from '../src/logic';
import { parseEuro } from '../src/ui';
import { sampleData } from '../src/sample';
import {
  addIdea, addQuote, addStep, applyRemote, chooseQuote, completeProject, createProject, emptyData, getData, moveStep, readBackup, redoNow, removeIdea, removeQuote, removeStep,
  renameRoom, renameStep, replaceAll, reviveDue, setBudget, setClockOffset, setCompletionCost, startProject, toggleStep, updateIdea, updateProject,
} from '../src/store';
import type { AppData } from '../src/types';

const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const copy = (d: AppData) => structuredClone(d);
const fresh = () => { replaceAll(emptyData()); };
const project = (title = 'Klus') => createProject({ title, room: 'Tuin', deps: [], costMin: 100, costMax: 200 });

test('een veld dat je niet wijzigt, overschrijft de wijziging van de ander niet', async () => {
  fresh();
  const id = project();
  const other = copy(getData());
  await wait();
  const now = Date.now();
  Object.assign(other.projects[id], { costMax: 999, updatedAt: now });
  other.projects[id].fieldTimes!.costMax = now;
  await wait();
  updateProject(id, { title: 'Nieuwe naam', costMin: 100, costMax: 200, deps: [], room: 'Tuin' });
  const m = mergeData(getData(), other).projects[id];
  assert.equal(m.costMax, 999);
  assert.equal(m.title, 'Nieuwe naam');
});

test('opslaan zonder wijziging verandert niets', () => {
  fresh();
  const id = project();
  addStep(id, 'Een');
  const before = getData();
  updateProject(id, { title: 'Klus', deps: [], steps: before.projects[id].steps.map((s) => ({ ...s })) });
  assert.equal(getData(), before);
});

test('een veld leegmaken komt ook bij de ander aan', async () => {
  fresh();
  const id = project();
  const other = copy(getData());
  await wait();
  updateProject(id, { costMax: undefined });
  assert.equal(mergeData(other, getData()).projects[id].costMax, undefined);
});

test('stappen hernoemen, verplaatsen, verwijderen en herstellen', async () => {
  fresh();
  const id = project();
  for (const t of ['A', 'B', 'C']) addStep(id, t);
  const names = () => getData().projects[id].steps.map((s) => s.title).join('');
  const [a, b] = getData().projects[id].steps;
  moveStep(id, a.id, 2);
  assert.equal(names(), 'BCA');
  renameStep(id, b.id, ' X ');
  renameStep(id, b.id, '  ');
  assert.equal(names(), 'XCA');
  const undo = removeStep(id, b.id);
  assert.equal(names(), 'CA');
  const other = copy(getData()); // de ander heeft het verwijderen al binnen
  await wait();
  undo();
  undo();
  assert.equal(names(), 'XCA');
  assert.equal(mergeData(getData(), other).projects[id].steps.map((s) => s.title).join(''), 'XCA');
  assert.equal(mergeData(other, getData()).projects[id].steps.map((s) => s.title).join(''), 'XCA');
});

test('de nieuwste tekst van een idee wint aan beide kanten', async () => {
  fresh();
  addIdea('Oud');
  const other = copy(getData());
  await wait();
  updateIdea(getData().ideas[0].id, 'Nieuw');
  assert.equal(mergeData(getData(), other).ideas[0].text, 'Nieuw');
  assert.equal(mergeData(other, getData()).ideas[0].text, 'Nieuw');
});

test('een verwijderd idee blijft weg, en komt na Herstel ook bij de ander terug', async () => {
  fresh();
  addIdea('Idee');
  const old = copy(getData());
  await wait();
  const undo = removeIdea(getData().ideas[0].id);
  assert.equal(mergeData(old, getData()).ideas.length, 0);
  const removed = copy(getData());
  await wait();
  undo();
  assert.equal(mergeData(getData(), removed).ideas.length, 1);
  assert.equal(mergeData(removed, getData()).ideas.length, 1);
});

test('voorbeeldhuis laden of alles wissen is ongedaan te maken', async () => {
  for (const next of [sampleData(), emptyData()]) {
    fresh();
    const id = project('Eigen project');
    addIdea('Eigen idee');
    setBudget(2026, 5000);
    await wait();
    const undo = replaceAll(next);
    assert.equal(getData().projects[id], undefined);
    const other = mergeData(copy(getData()), undefined);
    await wait();
    const later = createProject({ title: 'Intussen', room: '', deps: [] });
    undo();
    for (const d of [getData(), mergeData(getData(), other), mergeData(other, getData())]) {
      assert.deepEqual(Object.keys(d.projects).sort(), [id, later].sort());
      assert.deepEqual(d.ideas.map((i) => i.text), ['Eigen idee']);
      assert.equal(d.budgets?.[2026], 5000);
    }
  }
});

test('een onleesbare back-up wordt geweigerd', () => {
  assert.equal(readBackup('geen json'), undefined);
  assert.equal(readBackup('{"version":2,"projects":{}}'), undefined);
  assert.equal(readBackup('{"version":1}'), undefined);
  assert.equal(Object.keys(readBackup(JSON.stringify(sampleData()))!.data.projects).length, Object.keys(sampleData().projects).length);
});

test('doel en benodigde tijd', () => {
  const data = sampleData();
  const info = goalInfo(data, derive(data))!;
  assert.equal(info.goal.id, 's-douche');
  assert.equal(info.nextId, 's-ventilatie');
  assert.equal(info.left, 3);
  assert.equal(goalInfo({ ...data, goalId: undefined }, derive({ ...data, goalId: undefined })), undefined);
  assert.deepEqual(timeSlots(data.projects['s-glas']), ['middag']);
  assert.deepEqual(timeSlots(data.projects['s-keuken']), ['weekend', 'langer']); // hangt af van de variant
  assert.deepEqual(timeSlots({ ...data.projects['s-glas'], effort: undefined }), []);
});

test('een keuze die de ander nooit zag, overleeft een latere wijziging van die ander', async () => {
  fresh();
  const id = project();
  addQuote(id, 'Bouwbedrijf', 500);
  const other = copy(getData());
  await wait();
  chooseQuote(id, getData().projects[id].quotes[0].id);
  const mine = copy(getData());
  await wait();
  applyRemote(other);
  updateProject(id, { title: 'Andere naam' });
  const theirs = copy(getData());
  for (const m of [mergeData(mine, theirs), mergeData(theirs, mine)]) {
    assert.equal(m.projects[id].chosenQuoteId, mine.projects[id].chosenQuoteId);
    assert.equal(m.projects[id].title, 'Andere naam');
  }
});

const DAY = 86_400_000;
const recurring = (extra = {}) => createProject({ title: 'Rookmelders', room: '', deps: [], repeatMonths: 6, ...extra });

test('onderhoud dat de ander al deed, springt niet terug naar open', async () => {
  fresh();
  const id = recurring();
  addStep(id, 'Testen');
  toggleStep(id, getData().projects[id].steps[0].id);
  completeProject(id);
  // een halfjaar geleden gedaan, twee dagen geleden weer aan de beurt
  const d = copy(getData());
  const p = d.projects[id];
  p.dueAt = Date.now() - 2 * DAY;
  p.completedAt = p.updatedAt = p.createdAt = Date.now() - 180 * DAY;
  p.log![0].doneAt = p.completedAt;
  for (const k of Object.keys(p.fieldTimes!)) p.fieldTimes![k] = p.completedAt;
  p.steps[0].at = p.completedAt;
  const stale = copy(d);
  // de een ziet dat het aan de beurt is en doet het
  applyRemote(d);
  reviveDue();
  assert.equal(getData().projects[id].status, 'open');
  assert.equal(getData().projects[id].steps[0].done, false);
  toggleStep(id, getData().projects[id].steps[0].id);
  completeProject(id);
  const done = copy(getData());
  await wait();
  // de ander opent later de app, met oude gegevens
  applyRemote(stale);
  reviveDue();
  for (const m of [mergeData(getData(), done), mergeData(done, getData())]) {
    assert.equal(m.projects[id].status, 'klaar');
    assert.equal(m.projects[id].steps[0].done, true);
    assert.equal(m.projects[id].log?.length, 2);
  }
});

test('onderhoud kan ook eerder, ook als de klok van de telefoon voorloopt', () => {
  fresh();
  setClockOffset(-60_000);
  const id = recurring();
  completeProject(id);
  redoNow(id);
  setClockOffset(0);
  assert.equal(getData().projects[id].status, 'open');
});

test('budget: kosten van onderhoud tellen mee, en bij bezig telt wat al betaald is', () => {
  fresh();
  const year = new Date().getFullYear();
  setBudget(year, 5000);
  const id = recurring();
  completeProject(id);
  setCompletionCost(id, 120);
  const busy = createProject({ title: 'Zolder', room: '', deps: [], costMin: 500, costMax: 800 });
  startProject(busy);
  const info = () => budgetInfo(getData(), derive(getData()), year);
  assert.equal(info().spent, 120);
  assert.deepEqual(info().unknownIds, []);
  assert.deepEqual(expectedCost(getData().projects[busy]), { min: 500, max: 800 });
  updateProject(busy, { actualCost: 600 });
  assert.deepEqual(expectedCost(getData().projects[busy]), { min: 600, max: 800 });
  updateProject(busy, { actualCost: 2000 });
  assert.equal(info().left, 5000 - 120 - 2000);
});

test('bij een keuzepunt telt één alternatief, in kosten, stappen en tekst', () => {
  const data = { ...sampleData(), goalId: 's-schilder-wk' };
  const d = derive(data);
  assert.deepEqual(d.routeCost, { min: 1100, max: 6850 });
  assert.equal(goalInfo(data, d)!.left, 2);
  const text = (id: string) => waitingText(waitingFor(data.projects[id], data.projects, d), data.projects);
  assert.equal(text('s-schilder-wk'), 'Vloerverwarming woonkamer of Radiatoren vervangen (woonkamer)');
  assert.equal(text('s-douche'), 'Badkamer betegelen');
});

test('bedragen lezen', () => {
  for (const [text, n] of [['1500', 1500], ['1.500', 1500], ['€\u00a01.500', 1500], ['12.50', 13], ['12,40', 12], ['1.500,50', 1501], ['12.500', 12500], ['', undefined], ['abc', undefined]] as const) assert.equal(parseEuro(text), n, text);
});

test('een hernoemde ruimte komt niet terug onder de oude naam', async () => {
  fresh();
  const id = createProject({ title: 'Kast', room: 'Hobbykamer', deps: [] });
  const other = copy(getData());
  await wait();
  renameRoom('Hobbykamer', 'Atelier');
  for (const m of [mergeData(getData(), other), mergeData(other, getData())]) {
    assert.deepEqual(m.rooms, ['Atelier']);
    assert.equal(m.projects[id].room, 'Atelier');
  }
});

test('een gekozen offerte is na Herstel weer gekozen', () => {
  fresh();
  const id = project();
  addQuote(id, 'A', 100);
  addQuote(id, 'B', 200);
  const [a] = getData().projects[id].quotes;
  chooseQuote(id, a.id);
  const undo = removeQuote(id, a.id);
  assert.equal(getData().projects[id].chosenQuoteId, undefined);
  undo();
  assert.equal(getData().projects[id].chosenQuoteId, a.id);
  assert.deepEqual(getData().projects[id].quotes.map((q) => q.party), ['A', 'B']);
});

test('de volgende stap naar je doel is het beste advies, niet de eerste in het alfabet', () => {
  type P = AppData['projects'][string];
  const p = (id: string, title: string, extra: Partial<P> = {}): P => ({ id, title, room: 'Badkamer', status: 'open', deps: [], quotes: [], steps: [], notes: '', variants: [], createdAt: 1, updatedAt: 1, ...extra });
  const words = (...list: P[]) => {
    const ids = list.map((x) => x.id);
    const data: AppData = { version: 1, rooms: [], ideas: [], goalId: 'doel', projects: Object.fromEntries([...list, p('doel', 'Doel', { deps: ids.map((id) => ({ id, kind: 'hard' as const })) })].map((x) => [x.id, x])) };
    const d = derive(data);
    const next = goalInfo(data, d)!.nextId!;
    const w = nextInWords(next, data, d, 'Badkamer');
    return `${w.word}: ${w.name}${openChoice(next, d) ? ' (keuze)' : ''}`;
  };
  const verven = p('a', 'Verven', { effort: 'S', impact: 5 });
  const afvoer = p('b', 'Afvoer', { effort: 'XL', impact: 1 });
  assert.equal(words(afvoer, verven), 'Volgende: Verven');
  // 'liefst eerst' gaat voor, ook als het andere meer oplevert
  assert.equal(words(afvoer, { ...verven, deps: [{ id: 'b', kind: 'soft' }] }), 'Volgende: Afvoer');
  // waar je al mee bezig bent gaat altijd voor
  assert.equal(words({ ...afvoer, status: 'bezig' }, verven), 'Bezig: Afvoer');
  // nog kiezen tussen twee alternatieven
  assert.equal(words(verven, { ...afvoer, alternativeOf: 'a' }), 'Kies: Verven of Afvoer (keuze)');
});
