import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '@exit-pass/shared';
import {
  DEFAULT_DISCIPLINE_GRACE_WINDOW_MS,
  evaluateDisciplineSwitch,
} from './profile-repository.ts';

test('evaluateDisciplineSwitch grants free first selection and 24h 0-attempt mistake grace', () => {
  const t0 = new Date('2026-12-14T10:00:00.000Z');
  const first = evaluateDisciplineSwitch({
    role: 'LEARNER',
    currentDisciplineId: null,
    nextDisciplineId: 'disc-a',
    disciplineSelectedAt: null,
    disciplineSwitchesUsed: 0,
    attemptsInCurrentDiscipline: 0,
    now: t0,
  });
  assert.equal(first.kind, 'FIRST_SELECTION');
  assert.equal(first.disciplineSwitchesUsed, 0);
  assert.equal(first.disciplineSelectedAt?.toISOString(), t0.toISOString());

  // 2 hours later with 0 attempts in disc-a -> free typo fix without incrementing switches
  const tGrace = new Date(t0.getTime() + 2 * 60 * 60 * 1000);
  const graceFix = evaluateDisciplineSwitch({
    role: 'LEARNER',
    currentDisciplineId: 'disc-a',
    nextDisciplineId: 'disc-b',
    disciplineSelectedAt: t0,
    disciplineSwitchesUsed: 0,
    attemptsInCurrentDiscipline: 0,
    now: tGrace,
  });
  assert.equal(graceFix.kind, 'GRACE_FIX');
  assert.equal(graceFix.disciplineSwitchesUsed, 0);
  assert.equal(graceFix.disciplineSelectedAt?.toISOString(), t0.toISOString());
});

test('evaluateDisciplineSwitch consumes 1 lifetime switch after attempt or 24h and blocks second switch', () => {
  const t0 = new Date('2026-12-14T10:00:00.000Z');
  const t1 = new Date(t0.getTime() + 60 * 60 * 1000);

  // Even inside 24h, if learner already started an attempt in disc-a, switch consumes their 1 switch
  const consumed = evaluateDisciplineSwitch({
    role: 'LEARNER',
    currentDisciplineId: 'disc-a',
    nextDisciplineId: 'disc-b',
    disciplineSelectedAt: t0,
    disciplineSwitchesUsed: 0,
    attemptsInCurrentDiscipline: 1,
    now: t1,
  });
  assert.equal(consumed.kind, 'SWITCH_CONSUMED');
  assert.equal(consumed.disciplineSwitchesUsed, 1);

  // Subsequent switch after using the 1 allowed switch -> 403 DISCIPLINE_LOCKED
  assert.throws(
    () =>
      evaluateDisciplineSwitch({
        role: 'LEARNER',
        currentDisciplineId: 'disc-b',
        nextDisciplineId: 'disc-c',
        disciplineSelectedAt: t1,
        disciplineSwitchesUsed: 1,
        attemptsInCurrentDiscipline: 0,
        now: new Date(t1.getTime() + DEFAULT_DISCIPLINE_GRACE_WINDOW_MS + 1000),
      }),
    (err: unknown) =>
      err instanceof AppError &&
      err.code === 'FORBIDDEN' &&
      err.details?.['reason'] === 'DISCIPLINE_LOCKED',
  );
});

test('evaluateDisciplineSwitch allows SUPER_ADMIN to switch unlimited times for demos', () => {
  const res = evaluateDisciplineSwitch({
    role: 'SUPER_ADMIN',
    currentDisciplineId: 'disc-a',
    nextDisciplineId: 'disc-z',
    disciplineSelectedAt: new Date('2026-01-01T00:00:00Z'),
    disciplineSwitchesUsed: 1,
    attemptsInCurrentDiscipline: 50,
    now: new Date('2026-12-14T10:00:00Z'),
  });
  assert.equal(res.kind, 'ADMIN_FREE');
});
