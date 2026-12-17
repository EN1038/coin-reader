import assert from 'node:assert/strict';
import { isPasswordSetupHash } from '../src/lib/passwordSetupHash';

assert.equal(
  isPasswordSetupHash('#access_token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9&type=recovery&expires_in=3600'),
  true,
);
assert.equal(isPasswordSetupHash('#type=invite&access_token=abc'), true);
assert.equal(isPasswordSetupHash('#access_token=abc'), true);
assert.equal(isPasswordSetupHash('#type=signup&token_hash=x'), false);
assert.equal(isPasswordSetupHash(''), false);
assert.equal(isPasswordSetupHash('#error=access_denied'), false);

console.log('password setup hash tests passed');
