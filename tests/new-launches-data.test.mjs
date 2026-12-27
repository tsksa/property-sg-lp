import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  EXPECTED_2026_PROJECTS,
  validateNewLaunchData,
} from '../scripts/check-new-launches.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'new-launches', 'projects.json'), 'utf8'),
);
const NOW = new Date('2026-07-30T12:00:00Z');
const clone = () => structuredClone(DATA);
const validate = (data) => validateNewLaunchData(data, { now: NOW });

test('the verified new-launch dataset passes its contract', () => {
  assert.deepEqual(validate(clone()), []);
});

test('project timing rejects invalid months, quarters, halves and e-application deadlines', () => {
  for (const launchWindow of ['2027-00', '2027-13', '2027-Q5', '2027-H3', '2027-03-01', ['2027-03']]) {
    const data = clone();
    data.projects.find(p => p.slug === 'chencharu-close').launchWindow = launchWindow;
    assert.ok(validate(data).some(error => error.includes('chencharu-close.launchWindow')), String(launchWindow));
  }
  for (const applicationDeadline of ['2026-12-10', '2027-01-16', '2027-01-17', '2026-12-32', ['2026-12-27']]) {
    const data = clone();
    data.projects.find(p => p.slug === 'woodlands-drive-17-ec').applicationDeadline = applicationDeadline;
    assert.ok(validate(data).some(error => error.includes('woodlands-drive-17-ec.applicationDeadline')), String(applicationDeadline));
  }
});

test('a reported sales position must reconcile the totals, dated sources and project status', () => {
  for (const mutate of [
    p => { p.salesPosition = null; },
    p => { p.salesPosition.sold = -1; },
    p => { p.salesPosition.sold = 1.5; },
    p => { p.salesPosition.launched = 555; },
    p => { p.salesPosition.launched = 573; },
    p => { p.salesPosition.launched = 0; },
    p => { p.salesPosition.sold = p.unitCount; },
    p => { p.status = 'sold-out'; },
    p => { p.status = 'upcoming'; },
    p => { p.salesPosition.sourceId = 'missing'; },
    p => { p.salesPosition.ballotSourceId = 'missing'; },
    p => { p.salesPosition.ballotSourceId = '99co-nov-2026-sales'; },
    p => { p.provenance.status = []; },
    (p, s) => { s.reportMonth = '2026-02'; },
    (p, s) => { s.reportMonth = '2026-12'; },
    (p, s) => { s.reportMonth = '2026-11-30'; },
    (p, s) => { s.checkedAt = '2026-12-28'; },
  ]) {
    const data = clone();
    const p = data.projects.find(row => row.slug === 'rivelle-tampines');
    mutate(p, data.sources[p.salesPosition.sourceId]);
    assert.ok(validate(data).some(error => error.includes('rivelle-tampines.salesPosition')), String(mutate));
  }
});

test('launch weekend sales need a dated developer report, an average and plausible counts', () => {
  const data = clone();
  const project = data.projects.find(({ slug }) => slug === 'dunearn-house');
  const sales = project.launchWeekend;
  const source = data.sources[sales.sourceId];
  const rejects = (field) => assert.ok(validate(data).some(error => error.includes('dunearn-house.launchWeekend.' + field)), field);
  for (const changes of [
    { publishedAt: '2026-07-24' }, { publishedAt: '2026-09-31' }, { publishedAt: '2027-01-01' },
    { category: 'portal-corroboration' }, { publishedAt: undefined },
  ]) {
    data.sources[sales.sourceId] = { ...source, ...changes };
    rejects('sourceId');
  }
  data.sources[sales.sourceId] = source;
  for (const [field, value] of [
    ['sourceId', 'unknown'], ['units', 0], ['units', project.unitCount + 1], ['units', 0.5],
    ['averagePsf', 0], ['averagePsf', '3140'], ['note', ' '],
  ]) {
    project.launchWeekend = { ...sales, [field]: value };
    rejects(field);
  }
  project.launchWeekend = null;
  rejects('sourceId');
});

test('historical developer sales require a completed month, a source and plausible counts', () => {
  const data = clone();
  const project = data.projects.find(({ slug }) => slug === 'lucerne-grand');
  const sales = project.developerSales;
  const source = data.sources[sales.sourceId];
  for (const reportMonth of ['2026-14', '2026-11-05', source.checkedAt.slice(0, 7), '2090-01']) {
    assert.ok(validate({ ...data, sources: { ...data.sources, [sales.sourceId]: { ...source, reportMonth } } })
      .some(error => error.includes('lucerne-grand.developerSales.sourceId')), reportMonth);
  }
  for (const [field, value] of [
    ['sourceId', 'missing'], ['contextSourceId', sales.sourceId], ['contextSourceId', 'missing'],
    ['units', 0], ['units', project.unitCount + 1], ['units', 1.5], ['medianPsf', -1],
    ['medianPsf', '2431'], ['note', ' '],
  ]) {
    project.developerSales = { ...sales, [field]: value };
    assert.ok(validate(data).some(error => error.includes('lucerne-grand.developerSales.' + field)), field);
  }
  project.developerSales = null;
  assert.ok(validate(data).some(error => error.includes('lucerne-grand.developerSales.sourceId')));
});

test('project fact reviews require dated sources, an address and completion wording', () => {
  const data = clone();
  const review = data.projects.find(({ slug }) => slug === 'vela-bay').factsReview;
  review.checkedAt = '2026-02-30';
  review.address = '';
  review.expectedTop = '';
  review.expectedVacantPossession = '2030-12-32';
  review.sources = [{ sourceId: 'missing-source', note: '' }];
  const errors = validate(data);
  for (const field of ['checkedAt', 'address', 'expectedTop', 'expectedVacantPossession', 'sources']) {
    assert.ok(errors.some((error) => error.includes(`vela-bay.factsReview.${field}`)));
  }
});

test('a notice of vacant possession needs a real date and cannot replace the expected handover', () => {
  const data = clone();
  const review = data.projects.find(({ slug }) => slug === 'pinery-residences').factsReview;
  assert.equal(review.noticeOfVacantPossession, '2031-10-09');
  review.noticeOfVacantPossession = '2031-09-31';
  assert.ok(validate(data).some(error => error.includes('pinery-residences.factsReview.noticeOfVacantPossession')));
  review.noticeOfVacantPossession = '2031-10-09';
  review.expectedVacantPossession = '2031-10-09';
  assert.ok(validate(data).some(error => error.includes('pinery-residences.factsReview must distinguish')));
});

test('developer completion milestones require a quarter, real possession date and checked source', () => {
  const data = clone();
  const completion = data.projects.find(({ slug }) => slug === 'lucerne-grand').completion;
  completion.indicativeTop = '2030-Q5';
  completion.expectedVacantPossession = '2031-02-30';
  completion.asOf = 'not-a-date';
  completion.sourceId = 'edgeprop-lucerne-grand-launch';
  const errors = validate(data);
  for (const field of ['indicativeTop', 'expectedVacantPossession', 'asOf', 'sourceId']) {
    assert.ok(errors.some((error) => error.includes(`lucerne-grand.completion.${field}`)));
  }
});

test('all 24 approved 2026 projects appear exactly once', () => {
  const names = DATA.projects
    .filter((project) => project.inventoryYear === 2026)
    .map((project) => project.name)
    .sort();

  assert.deepEqual(names, [...EXPECTED_2026_PROJECTS].sort());
});

test('missing required fields identify the project and field', () => {
  const data = clone();
  delete data.projects[0].developer;

  assert.ok(
    validate(data).some(
      (error) =>
        error.includes('coastal-cabana.developer') &&
        error.includes('required'),
    ),
  );
});

test('duplicate slugs are rejected', () => {
  const data = clone();
  data.projects[1].slug = data.projects[0].slug;
  data.projects[1].canonicalUrl = data.projects[0].canonicalUrl;

  assert.ok(
    validate(data).some((error) => error.includes('slug is duplicated')),
  );
});

test('invalid dates and statuses are rejected', () => {
  const data = clone();
  data.projects[0].verifiedAt = '2026-02-30';
  data.projects[1].status = 'registration-open';

  const errors = validate(data);
  assert.ok(errors.some((error) => error.includes('verifiedAt')));
  assert.ok(errors.some((error) => error.includes('status is invalid')));
});

test('pre-launch availability must carry a dated source reference', () => {
  const data = clone();
  const chuan = data.projects.find(({ slug }) => slug === 'chuan-grove');
  chuan.availabilityStatus.sourceId = 'missing-source';

  assert.ok(
    validate(data).some(
      (error) =>
        error.includes('chuan-grove.availabilityStatus.sourceId') &&
        error.includes('reference a source'),
    ),
  );
});

test('layout status must carry dated source references', () => {
  const data = clone();
  const thomson = data.projects.find(({ slug }) => slug === 'thomson-reserve');
  // Thomson Reserve's layout question was answered at launch (JOE-482); keep
  // the validator covered with a pending-layout fixture.
  thomson.layoutStatus = { topic: 'dual-key', state: 'not-confirmed', asOf: '2026-08-25', sourceIds: ['missing-source'] };

  assert.ok(
    validate(data).some(
      (error) =>
        error.includes('thomson-reserve.layoutStatus.sourceIds') &&
        error.includes('reference sources'),
    ),
  );
});

test('placeholder content is rejected', () => {
  const data = clone();
  data.projects[0].developer = 'From $—';

  assert.ok(
    validate(data).some((error) => error.includes('placeholder content')),
  );
});

test('dynamic values older than seven days are rejected', () => {
  const data = clone();
  // Set the value too. Mutating only asOf coupled this test to whatever the live
  // fixture happened to hold, so it broke the moment stale figures were nulled out —
  // the validator reported the null/asOf mismatch instead of the staleness it means
  // to exercise.
  data.projects[0].averagePsf = { value: 1794, asOf: '2026-07-20' };

  assert.ok(
    validate(data).some(
      (error) =>
        error.includes('coastal-cabana.averagePsf') &&
        error.includes('10 days old'),
    ),
  );
});

test('dynamic nulls cannot retain an as-of date', () => {
  const data = clone();
  data.projects[0].priceFrom.asOf = '2026-07-30';

  assert.ok(
    validate(data).some(
      (error) =>
        error.includes('coastal-cabana.priceFrom.asOf') &&
        error.includes('must be null'),
    ),
  );
});

test('legacy projects require verified remaining-inventory evidence', () => {
  const data = clone();
  const faber = data.projects.find(
    (project) => project.slug === 'faber-residence',
  );
  faber.legacyInventoryEvidence = null;

  assert.ok(
    validate(data).some(
      (error) =>
        error.includes('faber-residence.legacyInventoryEvidence') &&
        error.includes('verify remaining inventory'),
    ),
  );
});

test('all five JOE-186 projects have an explicit evidence-backed classification', () => {
  const expected = new Map([
    ['the-serra-residences', 'retained'],
    ['faber-residence', 'retained'],
    ['zyon-grand', 'retained'],
    ['w-residences-marina-view', 'retained'],
    ['ct-gold-macpherson', 'excluded'],
  ]);

  for (const [slug, disposition] of expected) {
    const review = DATA.legacyReview.find((candidate) => candidate.slug === slug);
    assert.ok(review, `${slug}: review missing`);
    assert.equal(review.disposition, disposition, `${slug}: wrong disposition`);
    assert.ok(review.reason.length > 40, `${slug}: evidence summary is too thin`);
    assert.ok(review.sourceIds.every((sourceId) => DATA.sources[sourceId]), `${slug}: source missing`);
  }
});

test('retained legacy active projects carry current developer-inventory evidence', () => {
  for (const slug of ['faber-residence', 'zyon-grand', 'w-residences-marina-view']) {
    const project = DATA.projects.find((candidate) => candidate.slug === slug);
    assert.equal(project?.status, 'selling', `${slug}: should remain active`);
    assert.equal(project?.legacyInventoryEvidence?.remainingInventoryVerified, true);
    assert.equal(project?.legacyInventoryEvidence?.checkedAt, '2026-08-03');
  }
});

test('the renamed Bassein Road project has one canonical dataset record', () => {
  assert.ok(DATA.projects.some((project) => project.slug === 'the-serra-residences'));
  assert.ok(!DATA.projects.some((project) => project.slug === 'former-pastoral-view'));
  const alias = DATA.legacyReview.find((review) => review.slug === 'former-pastoral-view');
  assert.equal(alias?.disposition, 'superseded');
  assert.equal(alias?.replacementSlug, 'the-serra-residences');
});

test('every provenance reference must resolve to a source record', () => {
  const data = clone();
  data.projects[0].provenance.facts = ['missing-source'];

  assert.ok(
    validate(data).some(
      (error) =>
        error.includes('provenance.facts') &&
        error.includes('missing-source'),
    ),
  );
});
