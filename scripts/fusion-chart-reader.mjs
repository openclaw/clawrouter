const readerInstruction = 'Answer the question about the original chart. When an extracted table is supplied, use it as a reading aid. Check labels, units and values against the image. The table may contain transcription errors.';
const extractionInstruction = 'Transcribe the chart as a plain text table. Include the title, row and column labels, legend, units and visible values. Mark unreadable cells as unknown. Return the table alone.';

function nonblank(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`Provide nonempty ${name}.`);
  return value;
}

function imagePart(imageUrl) {
  return { type: 'image_url', image_url: { url: nonblank(imageUrl, 'image URL') } };
}

export function chartQuestionRequest({ model, imageUrl, question, table }) {
  const content = [];
  if (table !== undefined) {
    content.push({ type: 'text', text: 'Machine-extracted chart table:\n' + nonblank(table, 'table') });
  }
  content.push(imagePart(imageUrl), { type: 'text', text: nonblank(question, 'question') });
  return {
    model: nonblank(model, 'answer model'),
    messages: [{ role: 'system', content: readerInstruction }, { role: 'user', content }],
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

/** One reader per source image. complete accepts a non-streaming Chat Completions request. */
export function createChartReader({ model, imageUrl, complete, table, extractTable, extractorModel }) {
  nonblank(model, 'answer model');
  nonblank(imageUrl, 'image URL');
  if (typeof complete !== 'function') throw new TypeError('Provide a chat completion function.');
  if ([table, extractTable, extractorModel].filter(x => x !== undefined).length > 1) {
    throw new TypeError('Choose one table source.');
  }
  if (table !== undefined) nonblank(table, 'table');
  if (extractTable !== undefined && typeof extractTable !== 'function') throw new TypeError('Provide a table extractor function.');
  if (extractorModel !== undefined) nonblank(extractorModel, 'extractor model');

  async function extract() {
    if (extractTable) return nonblank(await extractTable(imageUrl), 'extracted table');
    const response = await complete(chartTableRequest({ model: extractorModel, imageUrl }));
    const choice = response?.choices?.[0];
    if (choice?.finish_reason !== 'stop' || choice.message?.refusal || choice.message?.tool_calls?.length) {
      throw new Error('Chart table extraction did not finish with a text answer.');
    }
    return nonblank(choice.message?.content, 'extracted table');
  }

  let extraction;
  return async function ask(question) {
    nonblank(question, 'question');
    let evidence = table;
    if (extractTable || extractorModel !== undefined) {
      extraction ??= extract().catch(error => {
        extraction = undefined;
        throw error;
      });
      evidence = await extraction;
    }
    return complete(chartQuestionRequest({ model, imageUrl, question, table: evidence }));
  };
}
