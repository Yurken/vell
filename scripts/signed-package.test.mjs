import assert from 'node:assert/strict'
import test from 'node:test'
import { signingPlan } from './signed-package.mjs'

test('a manual build cannot silently fall back to unsigned or ad hoc', () => {
  for (const os of ['darwin', 'win32', 'linux']) assert.throws(() => signingPlan(os, {}))
  assert.throws(() => signingPlan('darwin', { APPLE_SIGNING_IDENTITY: '-' }))
  const identity = 'Developer ID Application: Example (A123456789)'
  const plan = signingPlan('darwin', { APPLE_SIGNING_IDENTITY: identity })
  assert.equal(plan.bundle.macOS.signingIdentity, identity)
})
test('Windows signing requires a dedicated certificate and a timestamp URL without credentials', () => {
  const VELL_WINDOWS_CERTIFICATE = 'ab'.repeat(20)
  for (const url of [
    'not-a-url',
    'http://stamp.example',
    'https://secret@stamp.example',
    'https://stamp.example/?secret=1',
  ]) {
    assert.throws(() => signingPlan('win32', { VELL_WINDOWS_CERTIFICATE, VELL_TIMESTAMP_URL: url }))
  }
  const plan = signingPlan('win32', {
    VELL_WINDOWS_CERTIFICATE,
    VELL_TIMESTAMP_URL: 'https://stamp.example/tsp',
  })
  assert.equal(plan.bundle.windows.certificateThumbprint, VELL_WINDOWS_CERTIFICATE.toUpperCase())
  assert.equal(plan.bundle.windows.tsp, true)
  assert.equal(plan.format, 'nsis')
})
