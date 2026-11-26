/**
 * scripts/test_ai_utils.js
 * Smoke tests for the AI JSON safety wrapper (src/aiUtils.js).
 * Run: node scripts/test_ai_utils.js
 */
import { extractJSON, validateAiResponse } from '../src/aiUtils.js';

let passed = 0;
let failed = 0;

function assert(label, condition) {
  if (condition) {
    console.log(`  ✅ ${label}`);
    passed++;
  } else {
    console.error(`  ❌ ${label}`);
    failed++;
  }
}

function assertThrows(label, fn) {
  try {
    fn();
    console.error(`  ❌ ${label} (expected throw, got none)`);
    failed++;
  } catch {
    console.log(`  ✅ ${label}`);
    passed++;
  }
}

console.log('\n🧪 Testing AI Utils (src/aiUtils.js)...\n');

// ─── extractJSON tests ───────────────────────────────────────────────────────

// 1. Plain JSON object
const plain = '{"fit_score": 75, "match_summary": "Good match"}';
assert('Parses plain JSON string', extractJSON(plain).fit_score === 75);

// 2. JSON wrapped in prose
const withProse = 'Here is my analysis:\n{"fit_score": 80, "match_summary": "Strong match"}\nHope this helps!';
assert('Extracts JSON from surrounding prose', extractJSON(withProse).fit_score === 80);

// 3. JSON wrapped in markdown fences
const fenced = '```json\n{"fit_score": 65, "match_summary": "Partial match"}\n```';
assert('Strips markdown code fences', extractJSON(fenced).fit_score === 65);

// 4. Trailing comma (Mistral quirk)
const trailingComma = '{"fit_score": 70, "match_summary": "Decent match",}';
assert('Handles trailing comma (Mistral quirk)', extractJSON(trailingComma).fit_score === 70);

// 5. Empty string throws
assertThrows('Throws on empty string', () => extractJSON(''));

// 6. No JSON block throws
assertThrows('Throws when no JSON object found', () => extractJSON('Here is my response without any braces.'));

// 7. Malformed JSON throws
assertThrows('Throws on malformed JSON', () => extractJSON('{"fit_score": 70, "broken": }'));

// ─── validateAiResponse tests ────────────────────────────────────────────────

// 8. Valid response
const validResp = {
  fit_score: 75,
  match_summary: 'Good',
  tailored_summary: 'Summary',
  tailored_experience: [],
  cover_letter: {}
};
const { valid, missing } = validateAiResponse(validResp);
assert('validateAiResponse: valid response has valid=true', valid === true);
assert('validateAiResponse: valid response has no missing keys', missing.length === 0);

// 9. Missing fields
const partial = { fit_score: 75 };
const { valid: v2, missing: m2 } = validateAiResponse(partial);
assert('validateAiResponse: partial response has valid=false', v2 === false);
assert('validateAiResponse: missing fields detected', m2.length > 0);

console.log(`\n📊 Results: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
