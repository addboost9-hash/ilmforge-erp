/**
 * Ask the school's AI for a JSON answer (suggesting exam questions): the
 * keys the school added in Settings → AI keys, then the server's own, the
 * first that answers (services/aiProvider.service.js).
 *
 *   askJSON({ schoolId, system, prompt, schema }) -> parsed object
 *
 * Throws an error with .status (503 when no key is set) and a message a
 * person can act on.
 */
const { askAI, status } = require('./aiProvider.service');

async function askJSON({ schoolId, system, prompt, schema }) {
  const out = await askAI(schoolId, { system, prompt, schema, toolName: 'answer', purposeEnv: 'AI_MODEL', temperature: 0.4 });
  return out.data || {};
}

/** Whether the school has any AI (async: the school's own keys count). */
const provider = async (schoolId) => ((await status(schoolId)).enabled ? 'ai' : null);

module.exports = { askJSON, provider };
