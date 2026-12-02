export class FakeD1Statement {
  constructor(store, query) {
    this.store = store;
    this.query = query;
    this.values = [];
  }

  bind(...values) {
    this.values = values;
    return this;
  }

  async first() {
    if (this.query.startsWith("SELECT value FROM app_state")) {
      const row = this.store.rows.get(this.values[0]);
      return row ? { value: row.value } : null;
    }

    throw new Error(`Unsupported first() query: ${this.query}`);
  }

  async run() {
    if (this.query.startsWith("INSERT INTO app_state")) {
      const [id, value, updatedAt] = this.values;
      this.store.rows.set(id, { value, updatedAt });
      return { success: true };
    }

    throw new Error(`Unsupported run() query: ${this.query}`);
  }
}

export class FakeD1Database {
  constructor() {
    this.rows = new Map();
  }

  prepare(query) {
    return new FakeD1Statement(this, query);
  }
}
