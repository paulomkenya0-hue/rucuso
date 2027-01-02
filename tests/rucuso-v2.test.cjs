const {test}=require('node:test');const assert=require('node:assert/strict');
const {isActive,expiresAt}=require('../js/rucuso-v2.js');
test('notice starts in Tanzania time',()=>{assert.equal(isActive(Date.parse('2027-01-01T20:59:59Z')),false);assert.equal(isActive(Date.parse('2027-01-01T21:00:00Z')),true)});
test('notice expires exactly at Jan 5 midnight EAT',()=>{assert.equal(expiresAt,Date.parse('2027-01-04T21:00:00Z'));assert.equal(isActive(expiresAt-1),true);assert.equal(isActive(expiresAt),false);assert.equal(isActive(expiresAt+86400000),false)});
