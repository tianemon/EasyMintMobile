import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const screen = readFileSync(new URL('../src/screens/MiBoScreen.tsx', import.meta.url), 'utf8');
function fixture(source, globals) {
  const jsx = (type, props) => ({ type, ...props });
  const code = ts.transpileModule(source, { compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  }}).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: () => ({ jsx, jsxs: jsx }), ...globals });
  return exports;
}

test('first-use controls guide an unpaired phone to the computer first, then to MiBo', () => {
  const body = screen.slice(screen.indexOf("if (mibo.phase === 'unpaired')"), screen.indexOf('// Temporary feedback'));
  const { render } = fixture('export function render(hasPc, pcConnected) {' + body + '}', {
    View:'view', Header:'header', Text:'text', ScrollView:'scroll', Button:'button',
    mibo:{ phase:'unpaired' }, commonStyles:{}, styles:{}, insets:{ top:0 }, bottomInset:0, space:{ s4:16 },
    onOpenSettings:null, onScan:() => 'scan', onProjects:() => 'projects',
  });
  const controls = (...args) => render(...args).children[1].children.filter(x => x.type === 'button');
  assert.equal(controls(false,false)[0].onPress(), 'scan');
  assert.equal(controls(false,false)[1].onPress(), 'projects');
  assert.equal(controls(true,false)[0].onPress(), 'projects');
  assert.equal(controls(true,true)[0].label, '扫 MiBo 码');
  assert.equal(controls(true,true)[0].onPress(), 'scan');
});

test('scan preserves previous page, reveals code from settings, and lands on the actual QR destination', async () => {
  const body = app.slice(app.indexOf('const handleScan ='), app.indexOf('const openSessionMenu ='));
  const state = {};
  const scanReturnPage = { current:'chat' };
  const { handleScan } = fixture('export ' + body, {
    useCallback: f => f, scanReturnPage, client:{}, connection:'connected', credential:{port:79},
    parsePairingUri: kind => ({ kind, port:kind === 'mibo' ? 79 : 80 }), loadSelfName:async () => 'fixture',
    pairMiBoFromPc:async () => {}, mibo:{reload:async () => {}},
    pairWithPc:async (_,__,show) => { show('123456'); assert.equal(state.code,'123456'); assert.equal(state.busy,false); },
    saveDevice:async () => ({ devices:[], activePcId:'fixture' }), setDevices(){}, setActivePcId(){},
    setPairCode: c => state.code=c, setTab:t => state.tab=t, setPage:p => state.page=p,
    setSettingsSection:s => state.settings=s, setBusy:b => state.busy=b, setBusyHint(){}, fail:e => {throw e;},
  });
  await handleScan('mibo');
  assert.equal(state.tab,'mibo');
  assert.equal(state.page,'chat');
  assert.equal(scanReturnPage.current,null);
  state.settings='general';
  await handleScan('project');
  assert.equal(state.settings,null);
  assert.equal(state.page,'home');
  assert.equal(state.tab,'project');
  assert.equal(state.code,'');
  assert.match(app,/<RetainedTabScenes active=\{loading \|\| pairCode \? null : tab\}/);
  assert.match(app,/pairCode \|\| page === 'home'/);
  assert.match(app,/showsSettings = settingsSection !== null && !busy && !pairCode/);
});

test('cancelling the scanner returns to the original page without consuming the settings overlay', () => {
  const start = app.indexOf('const goBack = useCallback');
  const body = app.slice(start, app.indexOf('  }, [', start));
  const scanReturnPage = { current:'sessions' };
  let restored;
  const { goBack } = fixture('export ' + body + '});', {
    useCallback: f => f, scanReturnPage, settingsOpen:false, settingsSection:'mibo',
    page:'scanner', pairCode:'', setPage:p => restored=p,
  });
  assert.equal(goBack(),true);
  assert.equal(restored,'sessions');
  assert.equal(scanReturnPage.current,null);
});
