const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');

function runtime() {
  const sql = new DatabaseSync(':memory:');
  const migrations = fs.readdirSync(path.join(root, 'drizzle')).filter(name => name.endsWith('.sql')).sort();
  for (const name of migrations) sql.exec(fs.readFileSync(path.join(root, 'drizzle', name), 'utf8'));

  const DB = {
    prepare(statement) {
      let values = [];
      return {
        statement,
        bind(...args) { values = args; return this; },
        async first(column) {
          const row = sql.prepare(statement).get(...values);
          if (!row) return null;
          return column === undefined ? row : row[column];
        },
        async all() { return { results: sql.prepare(statement).all(...values) }; },
        async run() { return { meta: { changes: Number(sql.prepare(statement).run(...values).changes) } }; },
      };
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = [];
        for (const entry of statements) results.push(await entry.run());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };

  const env = { DB };
  const modules = new Map();
  function load(file) {
    if (modules.has(file)) return modules.get(file);
    const module = { exports: {} };
    const source = fs.readFileSync(path.resolve(root, file), 'utf8');
    const requireApp = id => {
      if (id === 'cloudflare:workers') return { env };
      if (id.startsWith('@/')) return load(id.slice(2) + '.ts');
      if (id.startsWith('.')) return load(path.join(path.dirname(file), id) + '.ts');
      throw Error('Unexpected test import ' + id);
    };
    const { outputText } = ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } });
    vm.runInNewContext(outputText, {
      module, exports: module.exports, require: requireApp, crypto: globalThis.crypto,
      TextEncoder, URL, Request, Response, File, Blob, FormData, btoa, atob, console,
    }, { filename: file });
    modules.set(file, module.exports);
    return module.exports;
  }
  return { sql, env, load };
}

async function call(route, resource, token, body) {
  const request = new Request('https://test.invalid/api/' + resource, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const response = await route[request.method](request);
  return { status: response.status, body: await response.json() };
}

function ok(result) {
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body;
}

test('catálogo de cargos, sesiones y fichas existentes', async t => {
  const { sql, env, load } = runtime();
  t.after(() => sql.close());
  const server = load('lib/personnel-server.ts');
  const auth = load('app/api/admin-auth/route.ts');
  const self = load('app/api/self/route.ts');
  const route = load('app/api/data/route.ts');
  env.GP_ACCESS_HASH = await server.hash('clave-sintetica');
  env.GP_ADMIN_SETUP_HASH = await server.hash('alta-sintetica');

  const master = ok(await call(auth, 'admin-auth', '', {
    action: 'setup', username: 'admin', password: 'contraseña de prueba', setupToken: 'alta-sintetica',
  })).token;
  const data = (body, token = master) => call(route, 'data', token, body);
  const change = (action, name, token = master) => data({ type: 'jobTitle', action, name }, token);
  const person = (suffix, role) => ({
    id: 'fixture-person-' + suffix, document: '000' + suffix, firstName: 'Funcionario',
    firstSurname: 'Ficticio', company: 'SK', status: 'Disponible', role,
  });
  const save = (record, token = master) => data({ type: 'person', record }, token);
  const initial = ok(await data());
  assert.equal(initial.canManageJobTitles, true);
  assert.ok(initial.jobTitles.includes('Supervisor'));
  const supervisor = person(1, 'Supervisor');
  ok(await save(supervisor));
  const invitation = ok(await data({ type: 'invite', personId: supervisor.id, accessRole: 'Administrador' }));
  const delegate = ok(await call(self, 'self', '', {
    action: 'activate', document: supervisor.document, password: 'contraseña delegada',
    invitation: invitation.url.split('#activate=')[1],
  })).token;

  const freshName = 'Técnico de mantenimiento';
  const assigned = person(2, freshName);
  await t.test('el administrador delegado puede consultar, y solo el maestro puede modificar el catálogo', async () => {
    const delegated = ok(await data(undefined, delegate));
    assert.equal(delegated.canManageJobTitles, false);
    assert.deepEqual(delegated.jobTitles, initial.jobTitles);
    for (const token of [delegate, '']) {
      assert.ok([401, 403].includes((await change('add', freshName, token)).status));
      assert.ok([401, 403].includes((await change('remove', 'Supervisor', token)).status));
    }
    assert.deepEqual(ok(await data()).jobTitles, initial.jobTitles);
  });

  await t.test('da de alta un cargo, evita duplicados y permite asignarlo al registrar', async () => {
    const added = ok(await change('add', '  Técnico   de mantenimiento  '));
    assert.ok(added.jobTitles.includes(freshName));
    const duplicate = await change('add', 'TECNICO DE MANTENIMIENTO');
    assert.equal(duplicate.status, 409, JSON.stringify(duplicate.body));
    const titles = ok(await data(undefined, delegate)).jobTitles;
    assert.equal(titles.length, initial.jobTitles.length + 1);
    assert.ok(titles.includes(freshName));
    ok(await save(assigned, delegate));
    assert.equal(ok(await data()).people.find(p => p.id === assigned.id).role, freshName);
  });

  await t.test('al retirar mantiene la ficha original y rechaza asignaciones nuevas o cambios hacia ese cargo', async () => {
    const removed = ok(await change('remove', freshName));
    assert.ok(!removed.jobTitles.includes(freshName));
    assert.equal(ok(await data()).people.find(p => p.id === assigned.id).role, freshName);
    ok(await save({ ...assigned, notes: 'Actualización de la ficha existente' }));
    const created = await save(person(3, freshName));
    assert.ok(created.status >= 400 && created.status < 500);
    const reassigned = await save({ ...supervisor, role: freshName });
    assert.ok(reassigned.status >= 400 && reassigned.status < 500);
    const people = ok(await data()).people;
    assert.ok(!people.some(p => p.document === person(3, freshName).document));
    assert.equal(people.find(p => p.id === supervisor.id).role, 'Supervisor');
    assert.equal(people.find(p => p.id === assigned.id).notes, 'Actualización de la ficha existente');
  });

  await t.test('persiste el catálogo vacío y recupera el nombre original al reactivar', async () => {
    for (const name of ok(await data()).jobTitles) ok(await change('remove', name));
    assert.deepEqual(ok(await data(undefined, delegate)).jobTitles, []);
    ok(await save({ ...supervisor, notes: 'Conserva Supervisor' }));
    assert.ok((await save(person(4, 'Supervisor'))).status >= 400);
    const restored = ok(await change('add', '  TECNICO  DE MANTENIMIENTO  '));
    assert.deepEqual(restored.jobTitles, [freshName]);
    ok(await save(person(4, freshName)));
  });

  await t.test('una baja confirmada durante el registro impide guardar la asignación', async () => {
    const originalBatch = env.DB.batch;
    let removed = false;
    env.DB.batch = async statements => {
      if (!removed && statements.some(({ statement }) => /INSERT\s+INTO\s+people\b/i.test(statement))) {
        const result = sql.prepare('UPDATE job_title_options SET active = 0 WHERE name = ?').run(freshName);
        assert.equal(result.changes, 1);
        removed = true;
      }
      return originalBatch.call(env.DB, statements);
    };
    try {
      const result = await save(person(5, freshName));
      assert.ok(removed);
      assert.ok([400, 409].includes(result.status), JSON.stringify(result.body));
      assert.ok(!ok(await data()).people.some(p => p.id === person(5, freshName).id));
    } finally {
      env.DB.batch = originalBatch;
    }
  });
});
