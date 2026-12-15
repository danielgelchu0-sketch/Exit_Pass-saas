import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  searchAndRankDisciplines,
  scoreDisciplineMatch,
  type SearchableDiscipline,
} from './discipline-search.ts';

const SAMPLE: readonly SearchableDiscipline[] = [
  { id: '1', code: 'CS_SE', name: 'Computer Science and Software Engineering' },
  { id: '2', code: 'CIVIL_ENG', name: 'Civil Engineering' },
  { id: '3', code: 'ECE', name: 'Electrical and Computer Engineering' },
  { id: '4', code: 'COTM', name: 'Construction Technology and Management' },
  { id: '5', code: 'ACCT_FIN', name: 'Accounting and Finance' },
  { id: '6', code: 'PHARM', name: 'Pharmacy' },
  { id: '7', code: 'NURS_PH', name: 'Nursing and Public Health' },
  { id: '8', code: 'LAW_LLB', name: 'Law (LL.B)' },
  { id: '9', code: 'ENV_ENG_BIO', name: 'Biomedical Engineering' },
];

test('searchAndRankDisciplines returns alphabetical list when query is blank', () => {
  const ranked = searchAndRankDisciplines(SAMPLE, '   ');
  assert.equal(ranked.length, SAMPLE.length);
  assert.equal(ranked[0]?.name, 'Accounting and Finance');
  assert.equal(ranked[ranked.length - 1]?.name, 'Pharmacy');
});

test('searchAndRankDisciplines ranks exact and word-prefix matches ahead of mid-string matches', () => {
  const computerMatches = searchAndRankDisciplines(SAMPLE, 'computer');
  assert.equal(computerMatches[0]?.code, 'CS_SE');
  assert.equal(computerMatches[1]?.code, 'ECE');
  assert.equal(computerMatches.length, 2);

  const lawMatches = searchAndRankDisciplines(SAMPLE, 'law');
  assert.equal(lawMatches[0]?.code, 'LAW_LLB');
});

test('searchAndRankDisciplines supports acronym, multi-word, and fuzzy subsequence matching', () => {
  const cotmMatches = searchAndRankDisciplines(SAMPLE, 'cotm');
  assert.equal(cotmMatches[0]?.code, 'COTM');

  const multiWord = searchAndRankDisciplines(SAMPLE, 'civil eng');
  assert.equal(multiWord[0]?.code, 'CIVIL_ENG');

  const fuzzyPharm = searchAndRankDisciplines(SAMPLE, 'phrm');
  assert.equal(fuzzyPharm[0]?.code, 'PHARM');

  assert.ok(scoreDisciplineMatch(SAMPLE[0] as SearchableDiscipline, 'CS_SE') >= 850);
  assert.deepEqual(searchAndRankDisciplines(SAMPLE, 'zzzznotfound'), []);
});
