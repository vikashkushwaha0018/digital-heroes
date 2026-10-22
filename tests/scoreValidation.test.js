import assert from 'node:assert/strict'
import test from 'node:test'
import { isValidScoreDate, validateScoreInput } from '../src/utils/scoreValidation.js'

test('accepts Stableford boundary scores and valid dates', () => {
  assert.equal(validateScoreInput({ score: '1', scoreDate: '2026-10-22' }), '')
  assert.equal(validateScoreInput({ score: '45', scoreDate: '2024-02-29' }), '')
})

test('rejects scores outside the Stableford range', () => {
  for (const score of ['0', '-1', '46', '100']) {
    assert.match(validateScoreInput({ score, scoreDate: '2026-10-22' }), /whole-number/)
  }
})

test('rejects decimals, text, and missing scores', () => {
  for (const score of ['1.5', 'abc', '', null, undefined]) {
    assert.match(validateScoreInput({ score, scoreDate: '2026-10-22' }), /whole-number/)
  }
})

test('accepts only real ISO calendar dates without timezone conversion', () => {
  assert.equal(isValidScoreDate('2024-02-29'), true)
  assert.equal(isValidScoreDate('2026-02-29'), false)
  assert.equal(isValidScoreDate('2026-13-01'), false)
  assert.equal(isValidScoreDate('22-10-2026'), false)
  assert.match(validateScoreInput({ score: '20', scoreDate: '' }), /valid golf round date/)
})
