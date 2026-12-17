import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

// Small JSON-file store for off-chain data (published content and verified
// submissions). The blockchain stays the source of truth for rewards.
export class JsonStore {
  constructor(file) {
    this.file = file;
    this.data = { content: {}, submissions: {} };
    try {
      this.data = JSON.parse(readFileSync(file, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    this.data.content ??= {};
    this.data.submissions ??= {};
  }

  save() {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file + ".tmp", JSON.stringify(this.data, null, 2));
    renameSync(this.file + ".tmp", this.file); // atomic replace
  }

  get content() { return this.data.content; }
  get submissions() { return this.data.submissions; }
}
