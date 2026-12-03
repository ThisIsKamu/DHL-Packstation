import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import plist from 'plist';

function render(token, outputs) {
  assert.equal(token.WFSerializationType, 'WFTextTokenString');
  const { string, attachmentsByRange } = token.Value;
  const text = string.split('');
  for (const [span, reference] of Object.entries(attachmentsByRange)) {
    const offset = Number(span.slice(1).split(',')[0]);
    assert.equal(text[offset], '\ufffc');
    const key = reference.OutputUUID ?? reference.VariableName;
    assert.ok(Object.hasOwn(outputs, key));
    text[offset] = outputs[key];
  }
  return text.join('');
}

for (const [name, placeholder, heading] of [
  ['Wie viele Fächer sind noch frei', 'SIRI_SCHLUESSEL_EINTRAGEN', 'Freie Fächer'],
  ['How many lockers are still free', 'ENTER_SIRI_TOKEN', 'Free compartments'],
]) {
  test('Siri shortcut contract: ' + name, () => {
    const file = new URL('../shortcuts/' + encodeURIComponent(name) + '.shortcut', import.meta.url);
    const workflow = plist.parse(readFileSync(file, 'utf8'));
    assert.equal(workflow.WFWorkflowName, name);
    const actions = workflow.WFWorkflowActions;
    const steps = kind => actions.filter(a => a.WFWorkflowActionIdentifier === 'is.workflow.actions.' + kind)
      .map(a => a.WFWorkflowActionParameters);
    const [base, token, overviewUrl] = steps('gettext');
    assert.equal(base.WFTextActionText, 'https://packstation.invalid');
    assert.equal(token.WFTextActionText, placeholder);
    const [ask] = steps('ask');
    const [choice] = steps('choosefromlist');
    const [repeat, repeatEnd] = steps('repeat.each');
    const [replace] = steps('text.replace');
    const [combine] = steps('text.combine');
    const [search, overview] = steps('downloadurl');
    const [options, stationcodes, code, result, empty] = steps('getvalueforkey');
    assert.deepEqual(steps('urlencode'), []);
    assert.deepEqual([repeat.WFControlFlowMode, repeatEnd.WFControlFlowMode], [0, 2]);
    assert.equal(repeat.GroupingIdentifier, repeatEnd.GroupingIdentifier);
    assert.equal(repeat.WFInput.Value.OutputUUID, choice.UUID);
    assert.equal(choice.WFInput.Value.OutputUUID, options.UUID);
    assert.equal(choice.WFChooseFromListActionSelectMultiple, true);
    assert.equal(choice.WFChooseFromListActionSelectAll, false);
    assert.deepEqual([options, stationcodes, result, empty].map(step =>
      [step.WFDictionaryKey, step.WFInput.Value.OutputUUID]), [
      ['optionen', search.UUID], ['stationscodes', search.UUID],
      ['ansage', overview.UUID], ['ansage', search.UUID],
    ]);
    assert.equal(replace.WFReplaceTextFind, '.');
    assert.equal(replace.WFReplaceTextReplace, '․');
    assert.equal(replace.WFReplaceTextRegularExpression, false);
    assert.equal(code.WFInput.Value.OutputUUID, stationcodes.UUID);
    assert.equal(render(code.WFDictionaryKey, { [replace.UUID]: 'Musterallee Nr․ 47' }), 'Musterallee Nr․ 47');
    assert.equal(combine.WFTextCustomSeparator, ',');
    assert.equal(combine.text.Value.OutputUUID, repeatEnd.UUID);
    const outputs = { [base.UUID]: base.WFTextActionText, [token.UUID]: placeholder, [ask.UUID]: 'Grünheim',
      [combine.UUID]: ['01234-007', '12345-112'].join(combine.WFTextCustomSeparator) };
    outputs[overviewUrl.UUID] = render(overviewUrl.WFTextActionText, outputs);
    for (const [request, expected] of [[search, { ort: 'Grünheim', ansicht: 'orte' }],
      [overview, { station: '01234-007,12345-112', ansicht: 'uebersicht' }]]) {
      const url = new URL(render(request.WFURL, outputs));
      assert.equal(url.origin + url.pathname, 'https://packstation.invalid/api/packstation');
      assert.deepEqual(Object.fromEntries(url.searchParams), expected);
      assert.equal(request.WFHTTPMethod, 'GET');
      const [header] = request.WFHTTPHeaders.Value.WFDictionaryFieldValueItems;
      assert.equal(render(header.WFKey, outputs), 'Authorization');
      assert.equal(render(header.WFValue, outputs), 'Bearer ' + placeholder);
    }
    const [answer] = steps('showresult');
    assert.equal(render(answer.Text, { [result.UUID]: 'Test' }), heading + '\nTest');
  });
}
