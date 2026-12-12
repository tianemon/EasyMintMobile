import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAccountUsage, formatUsageRow } from '../src/session/account-usage.ts';

test('shows the actual balance, including zero, and differentiates used and remaining', () => {
 const response = parseAccountUsage({ok:true, updatedAt:123, rows:[
  {label:'balance',unit:'money',value:'0',currency:'CNY'},
  {label:'weekly',unit:'usedPercent',value:'95'},
  {label:'quota',unit:'remainingPercent',value:'5'},
 ]});
 assert.equal(response.ok, true);
 assert.deepEqual(response.rows.map(formatUsageRow), ['0 CNY','已用 95%','剩余 5%']);
});

test('rejects any echoed credentials or unparseable response instead of displaying a fake balance', () => {
 assert.deepEqual(parseAccountUsage({ok:true, updatedAt:1, rows:[{label:'balance',unit:'money',value:'not-a-number'}], token:'private'}), {ok:false,reason:'invalid'});
 assert.deepEqual(parseAccountUsage({ok:false,reason:'unsupported'}), {ok:false,reason:'unsupported'});
});
