// Seed training content for the four built-in on-chain challenges.
// Answers stay on the server: they are never sent to the browser.
// NOTE: because this file is in the public repository, these demo answers are
// visible to anyone who reads the source. Real training content would be kept
// in protected server storage instead.
export const SEEDED_CONTENT = {
  1: {
    category: "Networking",
    difficulty: "Beginner",
    description: "Inspect a DNS resolver log and identify the failed resolution response.",
    evidence:
      "10:04:03 client=10.0.0.15 query=portal.example.test type=A rcode=NOERROR\n" +
      "10:04:04 client=10.0.0.15 query=missing.example.test type=A rcode=NXDOMAIN",
    question: "Which response code means the requested domain name does not exist?",
    answer: "NXDOMAIN",
  },
  2: {
    category: "SOC",
    difficulty: "Beginner",
    description: "Triage a Windows authentication event using its Event ID.",
    evidence:
      "TimeCreated: 2026-12-17T10:12:04Z\nProvider: Microsoft-Windows-Security-Auditing\nEventID: 4625\n" +
      "TargetUserName: analyst01\nLogonType: 3\nIpAddress: 192.0.2.17\nStatus: 0xC000006D",
    question: "Which Event ID in the sample identifies a failed logon? Enter the numeric value.",
    answer: "4625",
  },
  3: {
    category: "DFIR",
    difficulty: "Intermediate",
    description: "Analyze a Registry artifact and recognize persistence through automatic execution.",
    evidence:
      "Key: HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\nValue: UpdateService\n" +
      "Data: C:\\Users\\Student\\AppData\\Roaming\\updater.exe",
    question: "What is the final component of the Registry key used in this example?",
    answer: "Run",
  },
  4: {
    category: "SOC",
    difficulty: "Advanced",
    description: "Investigate a synthetic authentication log and identify a likely password-spraying source.",
    evidence:
      "10:00:01 src=192.0.2.45 user=alice result=FAIL\n10:00:02 src=192.0.2.45 user=bob result=FAIL\n" +
      "10:00:03 src=192.0.2.45 user=charlie result=FAIL\n10:00:04 src=198.51.100.10 user=alice result=SUCCESS\n" +
      "10:00:05 src=192.0.2.45 user=david result=FAIL",
    question: "Which source IP should you prioritize for suspected password spraying?",
    answer: "192.0.2.45",
  },
};

export function normalizeAnswer(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

// Public view of a challenge's content. The answer is never included.
export function publicContent(content, withDetail = false) {
  if (!content) return { available: false, category: "Custom", difficulty: "Unrated" };
  const { category, difficulty, description, question, evidence } = content;
  return { available: true, category, difficulty, description, ...(withDetail ? { question, evidence } : {}) };
}
