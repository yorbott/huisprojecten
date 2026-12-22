import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeData } from '../src/merge';
import { derive, goalInfo, timeSlots } from '../src/logic';
import { sampleData } from '../src/sample';
import {
  addIdea, addStep, createProject, emptyData, getData, moveStep, readBackup, removeIdea, removeStep, renameStep, replaceAll, setBudget, updateIdea, updateProject,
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
  assert.equal(Object.keys(readBackup(JSON.stringify(sampleData()))!.projects).length, Object.keys(sampleData().projects).length);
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
