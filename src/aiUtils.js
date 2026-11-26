/**
 * src/aiUtils.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Utility helpers for AI response handling.
 *
 * Problem: Ollama (mistral) does not enforce strict JSON output even with
 * `format: "json"`. Malformed responses silently broke the pipeline.
 *
 * Solution: extractJSON() locates the first {...} block in any AI response,
 * regardless of surrounding prose or markdown code fences, and parses it
 * safely. Callers receive a detailed error on failure instead of a silent skip.
 */

/**
 * Extracts and parses the first JSON object found in a raw AI response string.
 * Handles common model quirks:
 *  - JSON wrapped in ```json ... ``` fences
 *  - JSON preceded or followed by explanatory prose
 *  - Trailing commas in some model outputs (stripped via regex)
 *
 * @param {string} raw  - Raw string response from Ollama or Gemini
 * @returns {Object}    - Parsed JavaScript object
 * @throws {Error}      - If no JSON block is found or JSON.parse fails
 */
export function extractJSON(raw) {
  if (!raw || typeof raw !== 'string') {
    throw new Error(`extractJSON: input is not a string (got ${typeof raw})`);
  }

  // Strip markdown code fences if present (```json ... ``` or ``` ... ```)
  const stripped = raw
    .replace(/^```(?:json)?\s*/im, '')
    .replace(/\s*```\s*$/im, '')
    .trim();

  // Find the outermost JSON object
  const start = stripped.indexOf('{');
  const end   = stripped.lastIndexOf('}');

  if (start === -1 || end === -1 || end < start) {
    throw new Error(
      `extractJSON: No JSON object found in AI response.\n` +
      `First 300 chars of raw output:\n${raw.slice(0, 300)}`
    );
  }

  const jsonBlock = stripped.slice(start, end + 1);

  // Fix trailing commas (common Mistral quirk): ,} → } and ,] → ]
  const cleaned = jsonBlock
    .replace(/,\s*([\]}])/g, '$1');

  try {
    return JSON.parse(cleaned);
  } catch (parseErr) {
    throw new Error(
      `extractJSON: JSON.parse failed — ${parseErr.message}\n` +
      `Attempted to parse:\n${cleaned.slice(0, 400)}`
    );
  }
}

/**
 * Validates that a parsed AI response object has the required fields
 * for the job tailoring pipeline.
 *
 * @param {Object} obj - Parsed AI response
 * @returns {{ valid: boolean, missing: string[] }}
 */
export function validateAiResponse(obj) {
  const required = [
    'fit_score',
    'match_summary',
    'tailored_summary',
    'tailored_experience',
    'cover_letter'
  ];

  const missing = required.filter(key => !(key in obj));
  return { valid: missing.length === 0, missing };
}
