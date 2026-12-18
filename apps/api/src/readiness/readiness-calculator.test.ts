import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBlueprintReadiness,
  type BlueprintModuleMasteryInput,
} from './readiness-calculator.ts';

function makeModules(
  overrides?: Partial<Record<string, Partial<BlueprintModuleMasteryInput>>>,
): BlueprintModuleMasteryInput[] {
  const base: BlueprintModuleMasteryInput[] = [
    {
      blueprintModuleId: 'mod-1',
      code: 'MOD_1',
      title: 'Operating Systems',
      amharicTitle: null,
      weightPercent: 30,
      sortOrder: 1,
      answeredCount: 0,
      correctCount: 0,
      includesOffline: false,
    },
    {
      blueprintModuleId: 'mod-2',
      code: 'MOD_2',
      title: 'Databases',
      amharicTitle: null,
      weightPercent: 25,
      sortOrder: 2,
      answeredCount: 0,
      correctCount: 0,
      includesOffline: false,
    },
    {
      blueprintModuleId: 'mod-3',
      code: 'MOD_3',
      title: 'Networks',
      amharicTitle: null,
      weightPercent: 20,
      sortOrder: 3,
      answeredCount: 0,
      correctCount: 0,
      includesOffline: false,
    },
    {
      blueprintModuleId: 'mod-4',
      code: 'MOD_4',
      title: 'Algorithms',
      amharicTitle: null,
      weightPercent: 15,
      sortOrder: 4,
      answeredCount: 0,
      correctCount: 0,
      includesOffline: false,
    },
    {
      blueprintModuleId: 'mod-5',
      code: 'MOD_5',
      title: 'Software Engineering',
      amharicTitle: null,
      weightPercent: 10,
      sortOrder: 5,
      answeredCount: 0,
      correctCount: 0,
      includesOffline: false,
    },
  ];
  return base.map((m) => ({ ...m, ...overrides?.[m.code] }));
}

test('enforces minimum sample threshold before issuing ON_TRACK (0 mocks and < 30 items)', () => {
  // Student gets 100% on 29 blueprint-tagged questions across all modules, 0 completed mocks
  const result = computeBlueprintReadiness({
    modules: makeModules({
      MOD_1: { answeredCount: 6, correctCount: 6 },
      MOD_2: { answeredCount: 6, correctCount: 6 },
      MOD_3: { answeredCount: 6, correctCount: 6 },
      MOD_4: { answeredCount: 6, correctCount: 6 },
      MOD_5: { answeredCount: 5, correctCount: 5 },
    }),
    completedMocksCount: 0,
    passMarkPercent: 50,
  });

  assert.equal(result.totalAnsweredCount, 29);
  assert.equal(result.minimumSampleMet, false);
  assert.equal(result.band, 'NOT_YET');
  assert.ok(result.methodSummary.includes('Finish one mock exam'));
  assert.equal(result.methodSummary.includes('blueprint-tagged'), false);
  assert.equal(result.methodSummary.includes('qualitative'), false);
  assert.equal(Object.hasOwn(result, 'passProbability'), false);
  assert.equal(Object.hasOwn(result, 'probability'), false);
});

test('issues ON_TRACK once >= 30 tagged items or >= 1 completed mock meets threshold', () => {
  const viaItems = computeBlueprintReadiness({
    modules: makeModules({
      MOD_1: { answeredCount: 10, correctCount: 7 }, // 70%
      MOD_2: { answeredCount: 8, correctCount: 6 }, // 75%
      MOD_3: { answeredCount: 6, correctCount: 4 }, // 67%
      MOD_4: { answeredCount: 4, correctCount: 3 }, // 75%
      MOD_5: { answeredCount: 2, correctCount: 2 }, // 100%
    }),
    completedMocksCount: 0,
    passMarkPercent: 50,
  });
  assert.equal(viaItems.totalAnsweredCount, 30);
  assert.equal(viaItems.minimumSampleMet, true);
  assert.equal(viaItems.band, 'ON_TRACK');
  assert.deepEqual(viaItems.topWeakModules, []);

  const viaMock = computeBlueprintReadiness({
    modules: makeModules({
      MOD_1: { answeredCount: 3, correctCount: 2 }, // 67%
      MOD_2: { answeredCount: 2, correctCount: 2 }, // 100%
      MOD_3: { answeredCount: 2, correctCount: 2 }, // 100%
      MOD_4: { answeredCount: 2, correctCount: 2 }, // 100%
      MOD_5: { answeredCount: 1, correctCount: 1 }, // 100%
    }),
    completedMocksCount: 1,
    passMarkPercent: 50,
  });
  assert.equal(viaMock.totalAnsweredCount, 10);
  assert.equal(viaMock.minimumSampleMet, true);
  assert.equal(viaMock.band, 'ON_TRACK');
});

test('computes BORDERLINE and NOT_YET boundaries accurately against sitting passMarkPercent', () => {
  // 50% weighted score against 50% pass mark -> BORDERLINE (45..59)
  const borderline = computeBlueprintReadiness({
    modules: makeModules({
      MOD_1: { answeredCount: 10, correctCount: 5 }, // 50%
      MOD_2: { answeredCount: 10, correctCount: 5 }, // 50%
      MOD_3: { answeredCount: 10, correctCount: 5 }, // 50%
      MOD_4: { answeredCount: 10, correctCount: 5 }, // 50%
      MOD_5: { answeredCount: 10, correctCount: 5 }, // 50%
    }),
    completedMocksCount: 1,
    passMarkPercent: 50,
  });
  assert.equal(borderline.band, 'BORDERLINE');

  // 44% weighted score against 50% pass mark -> NOT_YET (< 45)
  const notYet = computeBlueprintReadiness({
    modules: makeModules({
      MOD_1: { answeredCount: 25, correctCount: 11 }, // 44%
      MOD_2: { answeredCount: 25, correctCount: 11 }, // 44%
      MOD_3: { answeredCount: 25, correctCount: 11 }, // 44%
      MOD_4: { answeredCount: 25, correctCount: 11 }, // 44%
      MOD_5: { answeredCount: 25, correctCount: 11 }, // 44%
    }),
    completedMocksCount: 1,
    passMarkPercent: 50,
  });
  assert.equal(notYet.band, 'NOT_YET');
});

test('ranks top 3 weak modules by weighted score gap below sitting passMarkPercent', () => {
  const result = computeBlueprintReadiness({
    modules: makeModules({
      MOD_1: { answeredCount: 10, correctCount: 3 }, // weight 30, acc 30% -> gap (50-30)*30/100 = 6.0
      MOD_2: { answeredCount: 10, correctCount: 2 }, // weight 25, acc 20% -> gap (50-20)*25/100 = 7.5
      MOD_3: { answeredCount: 10, correctCount: 4, includesOffline: true }, // weight 20, acc 40% -> gap (50-40)*20/100 = 2.0
      MOD_4: { answeredCount: 10, correctCount: 4 }, // weight 15, acc 40% -> gap (50-40)*15/100 = 1.5
      MOD_5: { answeredCount: 10, correctCount: 8 }, // weight 10, acc 80% -> above pass mark
    }),
    completedMocksCount: 1,
    passMarkPercent: 50,
  });

  assert.equal(result.includesOffline, true);
  assert.ok(result.methodSummary.includes('practice you completed offline'));
  assert.equal(result.topWeakModules.length, 3);
  assert.deepEqual(
    result.topWeakModules.map((m) => m.code),
    ['MOD_2', 'MOD_1', 'MOD_3'],
  );
  assert.deepEqual(
    result.topWeakModules.map((m) => m.weightedGapPoints),
    [7.5, 6, 2],
  );
});

test('handles zero answered items cleanly without NaN or numeric pass probability', () => {
  const result = computeBlueprintReadiness({
    modules: makeModules(),
    completedMocksCount: 0,
    passMarkPercent: 50,
  });

  assert.equal(result.band, 'NOT_YET');
  assert.equal(result.weightedScoreBand, 0);
  assert.equal(result.totalAnsweredCount, 0);
  assert.equal(result.includesOffline, false);
  assert.equal(result.topWeakModules.length, 3);
  assert.deepEqual(
    result.topWeakModules.map((m) => m.code),
    ['MOD_1', 'MOD_2', 'MOD_3'],
  );
});
