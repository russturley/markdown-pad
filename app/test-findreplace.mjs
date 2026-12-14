// Headless unit tests for the find & replace matcher (src/findreplace.ts).
// Run: node --experimental-strip-types test-findreplace.mjs
import { findMatches, selectionMatchesQuery } from "./src/findreplace.ts";

let failures = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    console.log(`ok   ${name}`);
  } else {
    failures++;
    console.error(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`);
  }
}

const CI = { caseSensitive: false, wholeWord: false };
const CS = { caseSensitive: true, wholeWord: false };
const WW = { caseSensitive: false, wholeWord: true };
const CSWW = { caseSensitive: true, wholeWord: true };

check("basic", findMatches("hello world hello", "hello", CI), [[0, 5], [12, 17]]);
check("case-insensitive", findMatches("Hello hello HELLO", "hello", CI), [[0, 5], [6, 11], [12, 17]]);
check("case-sensitive", findMatches("Hello hello HELLO", "hello", CS), [[6, 11]]);
check("empty query", findMatches("anything", "", CI), []);
check("no match", findMatches("abc", "zzz", CI), []);
check("overlapping non-overlap", findMatches("aaaa", "aa", CI), [[0, 2], [2, 4]]);
check("regex chars literal", findMatches("a.b axb axb", "a.b", CI), [[0, 3]]);
check("whole word skips substring", findMatches("cat category cat", "cat", WW), [[0, 3], [13, 16]]);
check("whole word punctuation", findMatches("cat, Cat. scatter (cat)", "cat", WW), [[0, 3], [5, 8], [19, 22]]);
check("whole word case+word", findMatches("Cat cat CAT", "cat", CSWW), [[4, 7]]);
check("newlines in haystack", findMatches("one\ntwo\none", "one", CI), [[0, 3], [8, 11]]);
check("selection match CI", selectionMatchesQuery("HeLLo", "hello", CI), true);
check("selection mismatch CS", selectionMatchesQuery("Hello", "hello", CS), false);
check("selection empty query", selectionMatchesQuery("x", "", CI), false);

if (failures) {
  console.error(`\n${failures} FAILURE(S)`);
  process.exit(1);
}
console.log("\nall findreplace tests passed");
