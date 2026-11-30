// Password policy, the same in the browser (the meter under the field) and on the server (the decision).
// Entropy is estimated as length × log2(size of the alphabets used). Character classes (a-z, A-Z, 0-9) are
// required only while the entropy is below `classesUntil`: a long passphrase does not need digits.

export const DEFAULT_POLICY = { minLength: 12, minEntropy: 48, classesUntil: 64 };

const COMMON = ["password", "qwerty", "123456", "111111", "letmein", "welcome", "admin", "iloveyou", "monkey", "dragon",
  "football", "abc123", "passw0rd", "sunshine", "princess", "shadow", "master", "superman", "trustno1", "georgia", "tbilisi", "batumi"];

export function alphabet(pw) {
  let n = 0;
  if (/[a-z]/.test(pw)) n += 26;
  if (/[A-Z]/.test(pw)) n += 26;
  if (/[0-9]/.test(pw)) n += 10;
  if (/[^\w\s]|_/.test(pw.replace(/[^\x00-\x7f]/g, ""))) n += 33;
  if (/\s/.test(pw)) n += 1;
  if (/[^\x00-\x7f]/.test(pw)) n += 33; // Georgian, Cyrillic and other letters: one more alphabet
  return n;
}

export function entropy(pw) {
  const s = String(pw ?? "");
  if (!s) return 0;
  // Runs of one character and plain sequences count once: "aaaaaa" or "123456" is not long.
  const squeezed = s.replace(/(.)\1+/g, "$1").replace(/(?:0123|1234|2345|3456|4567|5678|6789|abcd|bcde|qwer|asdf)/gi, "x");
  return Math.round([...squeezed].length * Math.log2(Math.max(alphabet(s), 2)));
}

/**
 * { ok, bits, problems: [...] } — problems are keys of the interface dictionary:
 * pw.length, pw.lower, pw.upper, pw.digit, pw.weak, pw.common, pw.personal.
 */
export function checkPassword(pw, policy = DEFAULT_POLICY, { email = "", name = "", login = "" } = {}) {
  const p = { ...DEFAULT_POLICY, ...policy };
  const s = String(pw ?? "");
  const bits = entropy(s);
  const problems = [];
  if ([...s].length < p.minLength) problems.push("pw.length");
  if (bits < p.classesUntil) {
    if (!/[a-z]/.test(s)) problems.push("pw.lower");
    if (!/[A-Z]/.test(s)) problems.push("pw.upper");
    if (!/[0-9]/.test(s)) problems.push("pw.digit");
  }
  if (bits < p.minEntropy) problems.push("pw.weak");
  const low = s.toLowerCase();
  if (COMMON.some((c) => low.includes(c) && c.length >= low.length - 4)) problems.push("pw.common");
  const parts = [email.split("@")[0], login.split("/").pop(), ...String(name).split(/\s+/)].map((x) => String(x ?? "").toLowerCase()).filter((x) => x.length >= 4);
  if (parts.some((x) => low.includes(x))) problems.push("pw.personal");
  return { ok: problems.length === 0, bits, problems, policy: p };
}
