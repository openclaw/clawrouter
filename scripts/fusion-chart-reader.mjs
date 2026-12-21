const readerInstruction = 'Answer the question about the original chart. When an extracted table is supplied, use it as a reading aid. Check labels, units and values against the image. The table may contain transcription errors.';
const extractionInstruction = 'Transcribe the chart as a plain text table. Include the title, row and column labels, legend, units and visible values. Mark unreadable cells as unknown. Return the table alone.';
const scoutInstruction = 'Locate the evidence needed to answer the question in the original figure. Identify the relevant panels by title, label or position and the specific series, legend, axes and units to inspect. Describe only what is visible, mark uncertainty, and leave the final answer to the reader.';

function nonblank(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`Provide nonempty ${name}.`);
  return value;
}

function imagePart(imageUrl) {
  return { type: 'image_url', image_url: { url: nonblank(imageUrl, 'image URL') } };
}

export function chartQuestionRequest({ model, imageUrl, question, table, panelNotes }) {
  const content = [];
  if (table !== undefined) {
    content.push({ type: 'text', text: 'Machine-extracted chart table:\n' + nonblank(table, 'table') });
  }
  let instruction = readerInstruction;
  if (panelNotes !== undefined) {
    content.push({ type: 'text', text: 'Suggested panel evidence:\n' + nonblank(panelNotes, 'panel notes') });
    instruction += ' Use the panel notes to locate relevant details and verify them against the original image.';
  }
  content.push(imagePart(imageUrl), { type: 'text', text: nonblank(question, 'question') });
  return {
    model: nonblank(model, 'answer model'),
    messages: [{ role: 'system', content: instruction }, { role: 'user', content }],
  };
}

export function chartTableRequest({ model, imageUrl }) {
  return {
    model: nonblank(model, 'extractor model'),
    messages: [
      { role: 'system', content: extractionInstruction },
      { role: 'user', content: [imagePart(imageUrl)] },
    ],
  };
}

export function chartPanelRequest({ model, imageUrl, question }) {
  return {
    model: nonblank(model, 'scout model'),
    messages: [
      { role: 'system', content: scoutInstruction },
      { role: 'user', content: [imagePart(imageUrl), { type: 'text', text: nonblank(question, 'question') }] },
    ],
  };
}

function evidenceText(response, stage, name) {
  const choice = response?.choices?.[0];
  if (choice?.finish_reason !== 'stop' || choice.message?.refusal || choice.message?.tool_calls?.length) {
    throw new Error(`${stage} did not finish with a text answer.`);
  }
  return nonblank(choice.message?.content, name);
}

/** Fit on jointly scored examples. Model order sets the fallback and breaks ties. */
export function fitChartFieldProfile(models, examples, { allowPartialCredit = false } = {}) {
  if (typeof allowPartialCredit !== 'boolean') throw new TypeError('allowPartialCredit must be boolean.');
  if (!Array.isArray(models) || !models.length || new Set(models).size !== models.length) {
    throw new TypeError('Provide distinct answer models in preference order.');
  }
  for (const model of models) nonblank(model, 'answer model');
  const fields = new Map();
  for (const { field, scores } of examples) {
    nonblank(field, 'chart field');
    const counts = fields.get(field) ?? models.map(() => 0);
    for (const [i, model] of models.entries()) {
      const score = scores?.[model];
      const valid = [0, 1, false, true].includes(score) || (allowPartialCredit && Number.isFinite(score) && score >= 0 && score <= 1);
      if (!Object.hasOwn(scores ?? {}, model) || !valid) {
        const expected = allowPartialCredit ? 'score between zero and one' : 'binary score';
        throw new TypeError(`Each calibration example needs a ${expected} for every answer model.`);
      }
      counts[i] += Number(score);
    }
    fields.set(field, counts);
  }
  const modelByField = Object.fromEntries(Array.from(fields, ([field, counts]) => {
    const best = Math.max(...counts);
    const tolerance = allowPartialCredit ? 8 * Number.EPSILON * best : 0;
    return [field, models[counts.findIndex(value => best - value <= tolerance)]];
  }));
  return { model: models[0], modelByField };
}

/** One reader per source image. complete accepts a non-streaming Chat Completions request. */
export function createChartReader({ model, modelByField = {}, imageUrl, complete, table, extractTable, extractorModel, scoutModel }) {
  nonblank(model, 'answer model');
  nonblank(imageUrl, 'image URL');
  if (typeof complete !== 'function') throw new TypeError('Provide a chat completion function.');
  if (!modelByField || ![Object.prototype, null].includes(Object.getPrototypeOf(modelByField))) {
    throw new TypeError('Provide chart field models as a plain object.');
  }
  const fieldModels = new Map(Object.entries(modelByField));
  for (const [field, answerModel] of fieldModels) {
    nonblank(field, 'chart field');
    nonblank(answerModel, 'answer model');
  }
  if ([table, extractTable, extractorModel].filter(x => x !== undefined).length > 1) {
    throw new TypeError('Choose one table source.');
  }
  if (table !== undefined) nonblank(table, 'table');
  if (extractTable !== undefined && typeof extractTable !== 'function') throw new TypeError('Provide a table extractor function.');
  if (extractorModel !== undefined) nonblank(extractorModel, 'extractor model');
  if (scoutModel !== undefined) nonblank(scoutModel, 'scout model');

  async function extract() {
    if (extractTable) return nonblank(await extractTable(imageUrl), 'extracted table');
    const response = await complete(chartTableRequest({ model: extractorModel, imageUrl }));
    return evidenceText(response, 'Chart table extraction', 'extracted table');
  }

  let extraction;
  return async function ask(question, options) {
    nonblank(question, 'question');
    const answerModel = fieldModels.get(options?.field) ?? model;
    let evidence = table;
    if (extractTable || extractorModel !== undefined) {
      extraction ??= extract().catch(error => {
        extraction = undefined;
        throw error;
      });
      evidence = await extraction;
    }
    let panelNotes;
    if (scoutModel !== undefined) {
      const response = await complete(chartPanelRequest({ model: scoutModel, imageUrl, question }));
      panelNotes = evidenceText(response, 'Chart panel scout', 'panel notes');
    }
    return complete(chartQuestionRequest({ model: answerModel, imageUrl, question, table: evidence, panelNotes }));
  };
}
