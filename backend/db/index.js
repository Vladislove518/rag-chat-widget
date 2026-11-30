// PostgreSQL - замена Supabase. Совместимый API через QueryBuilder.
const { Pool, types } = require('pg');
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });

// pg по умолчанию возвращает Date-объекты для timestamp полей.
// Настраиваем чтобы возвращало ISO-строки - как Supabase JS client.
// Это предотвращает ошибки вида "created_at.slice is not a function"
types.setTypeParser(1114, val => val); // timestamp without timezone
types.setTypeParser(1184, val => val); // timestamp with timezone
types.setTypeParser(1082, val => val); // date

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.query('SELECT 1')
  .then(() => console.log('✅ PostgreSQL подключён'))
  .catch(e => console.error('❌ PostgreSQL:', e.message));

class QB {
  constructor(table) {
    this._table = table;
    this._selectCols = '*';
    this._wheres = [];
    this._whereVals = [];
    this._orderCol = null;
    this._orderAsc = true;
    this._limitN = null;
    this._single = false;
    this._maybeSingle = false;
    this._countExactHead = false;
    this._op = 'select';
    this._data = null;
    this._returnCols = null;
    this._upsertConflict = null;
  }

  select(cols, opts) {
    if (opts?.count === 'exact' && opts?.head) {
      this._countExactHead = true;
      return this;
    }
    if (this._op === 'insert' || this._op === 'update' || this._op === 'upsert') {
      this._returnCols = cols || '*';
    } else {
      this._selectCols = cols || '*';
    }
    return this;
  }

  _nextIdx() { return this._whereVals.length + 1; }

  eq(col, val) {
    if (col.includes('->>')) {
      const [jsonCol, jsonKey] = col.split('->>');
      this._wheres.push(`"${jsonCol}"->>'${jsonKey.replace(/'/g, '')}' = $${this._nextIdx()}`);
    } else {
      this._wheres.push(`"${col}" = $${this._nextIdx()}`);
    }
    this._whereVals.push(val);
    return this;
  }

  neq(col, val) {
    this._wheres.push(`"${col}" != $${this._nextIdx()}`);
    this._whereVals.push(val);
    return this;
  }

  gte(col, val) {
    this._wheres.push(`"${col}" >= $${this._nextIdx()}`);
    this._whereVals.push(val);
    return this;
  }

  lte(col, val) {
    this._wheres.push(`"${col}" <= $${this._nextIdx()}`);
    this._whereVals.push(val);
    return this;
  }

  gt(col, val) {
    this._wheres.push(`"${col}" > $${this._nextIdx()}`);
    this._whereVals.push(val);
    return this;
  }

  lt(col, val) {
    this._wheres.push(`"${col}" < $${this._nextIdx()}`);
    this._whereVals.push(val);
    return this;
  }

  ilike(col, val) {
    this._wheres.push(`"${col}" ILIKE $${this._nextIdx()}`);
    this._whereVals.push(val);
    return this;
  }

  not(col, op, val) {
    if (op === 'is' && val === null) {
      this._wheres.push(`"${col}" IS NOT NULL`);
    } else if (op === 'ilike') {
      this._wheres.push(`"${col}" NOT ILIKE $${this._nextIdx()}`);
      this._whereVals.push(val);
    } else if (op === 'eq') {
      this._wheres.push(`"${col}" != $${this._nextIdx()}`);
      this._whereVals.push(val);
    }
    return this;
  }

  is(col, val) {
    this._wheres.push(`"${col}" IS ${val === null ? 'NULL' : 'NOT NULL'}`);
    return this;
  }

  in(col, vals) {
    if (!vals || !vals.length) { this._wheres.push('1=0'); return this; }
    const start = this._nextIdx();
    const placeholders = vals.map((_, i) => `$${start + i}`).join(', ');
    this._wheres.push(`"${col}" IN (${placeholders})`);
    this._whereVals.push(...vals);
    return this;
  }

  order(col, opts) {
    this._orderCol = col;
    this._orderAsc = opts?.ascending !== false;
    return this;
  }

  limit(n) { this._limitN = n; return this; }

  range(from, to) {
    this._rangeFrom = from;
    this._rangeTo = to;
    return this;
  }

  single() { this._single = true; this._limitN = 1; return this; }
  maybeSingle() { this._maybeSingle = true; this._limitN = 1; return this; }

  insert(data) { this._op = 'insert'; this._data = data; return this; }
  update(data) { this._op = 'update'; this._data = data; return this; }
  delete() { this._op = 'delete'; return this; }

  upsert(data, opts) {
    this._op = 'upsert';
    this._data = data;
    this._upsertConflict = opts?.onConflict;
    return this;
  }

  _buildWhere(offset = 0) {
    if (!this._wheres.length) return '';
    if (offset === 0) return ' WHERE ' + this._wheres.join(' AND ');
    const reindexed = this._wheres.map(w =>
      w.replace(/\$(\d+)/g, (_, n) => `$${parseInt(n) + offset}`)
    );
    return ' WHERE ' + reindexed.join(' AND ');
  }

  async _execute() {
    try {
      const where = this._buildWhere();

      if (this._op === 'select') {
        if (this._countExactHead) {
          const r = await pool.query(`SELECT COUNT(*) FROM "${this._table}"${where}`, this._whereVals);
          return { count: parseInt(r.rows[0].count), data: null, error: null };
        }
        let sql = `SELECT ${this._selectCols} FROM "${this._table}"${where}`;
        if (this._orderCol) sql += ` ORDER BY "${this._orderCol}" ${this._orderAsc ? 'ASC' : 'DESC'}`;
        if (this._rangeTo != null) {
          sql += ` LIMIT ${this._rangeTo - (this._rangeFrom || 0) + 1} OFFSET ${this._rangeFrom || 0}`;
        } else if (this._limitN) {
          sql += ` LIMIT ${this._limitN}`;
        }
        const r = await pool.query(sql, this._whereVals);
        if (this._single) {
          return r.rows[0]
            ? { data: r.rows[0], error: null }
            : { data: null, error: { message: 'Row not found', code: 'PGRST116' } };
        }
        if (this._maybeSingle) return { data: r.rows[0] || null, error: null };
        return { data: r.rows, error: null };

      } else if (this._op === 'insert') {
        const keys = Object.keys(this._data);
        const vals = Object.values(this._data);
        const cols = keys.map(k => `"${k}"`).join(', ');
        const phs = keys.map((_, i) => `$${i + 1}`).join(', ');
        const ret = this._returnCols != null ? ` RETURNING ${this._returnCols}` : ' RETURNING *';
        const r = await pool.query(`INSERT INTO "${this._table}" (${cols}) VALUES (${phs})${ret}`, vals);
        if (this._single || this._maybeSingle) return { data: r.rows[0] || null, error: null };
        return { data: r.rows, error: null };

      } else if (this._op === 'update') {
        const keys = Object.keys(this._data);
        const vals = Object.values(this._data);
        const sets = keys.map((k, i) => `"${k}" = $${i + 1}`).join(', ');
        const whereOff = this._buildWhere(keys.length);
        const ret = this._returnCols != null ? ` RETURNING ${this._returnCols}` : '';
        const r = await pool.query(
          `UPDATE "${this._table}" SET ${sets}${whereOff}${ret}`,
          [...vals, ...this._whereVals]
        );
        if (ret) {
          if (this._single || this._maybeSingle) return { data: r.rows[0] || null, error: null };
          return { data: r.rows, error: null };
        }
        return { data: null, error: null };

      } else if (this._op === 'delete') {
        await pool.query(`DELETE FROM "${this._table}"${where}`, this._whereVals);
        return { data: null, error: null };

      } else if (this._op === 'upsert') {
        const keys = Object.keys(this._data);
        const vals = Object.values(this._data);
        const cols = keys.map(k => `"${k}"`).join(', ');
        const phs = keys.map((_, i) => `$${i + 1}`).join(', ');
        const conflict = this._upsertConflict ? `("${this._upsertConflict}")` : '';
        const updates = keys.map(k => `"${k}" = EXCLUDED."${k}"`).join(', ');
        const ret = this._returnCols != null ? ` RETURNING ${this._returnCols}` : ' RETURNING *';
        const r = await pool.query(
          `INSERT INTO "${this._table}" (${cols}) VALUES (${phs}) ON CONFLICT ${conflict} DO UPDATE SET ${updates}${ret}`,
          vals
        );
        if (this._single || this._maybeSingle) return { data: r.rows[0] || null, error: null };
        return { data: r.rows, error: null };
      }
    } catch (e) {
      console.error(`[DB] ${this._op} "${this._table}":`, e.message);
      return { data: null, error: { message: e.message, code: e.code } };
    }
  }

  then(res, rej) { return this._execute().then(res, rej); }
}

const from = (table) => new QB(table);
const query = (sql, params) => pool.query(sql, params);

// Совместимость с Supabase db.rpc() - вызов хранимой функции PostgreSQL
async function rpc(fnName, params = {}) {
  try {
    const keys = Object.keys(params);
    const vals = keys.map(k => params[k]);
    const args = keys.map((k, i) => `${k} => $${i + 1}`).join(', ');
    const r = await pool.query(`SELECT * FROM ${fnName}(${args})`, vals);
    return { data: r.rows, error: null };
  } catch (e) {
    return { data: null, error: { message: e.message } };
  }
}

module.exports = { from, query, rpc, pool };
