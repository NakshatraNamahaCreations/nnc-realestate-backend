/**
 * Property ownership: the assign endpoint, the history trail and the workload
 * numbers the dialog shows. Run: node tests/propertyassign.test.mjs
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test_secret_for_propertyassign_run';
process.env.NODE_ENV = 'test';

let pass = 0, fail = 0;
const check = (label, condition, detail = '') => {
  if (condition) { pass++; console.log(`  ✅ ${label}`); }
  else { fail++; console.log(`  ❌ ${label}${detail ? ' → ' + detail : ''}`); }
};

const run = async () => {
  const mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());

  const { default: app } = await import('../src/app.js');
  const api = request(app);
  const auth = (t) => ({ Authorization: `Bearer ${t}` });

  const admin = await api.post('/api/auth/register')
    .send({ name: 'Admin', email: 'admin@test.com', password: 'admin123' });
  const T = admin.body.token;
  const adminId = admin.body.data?._id || admin.body.user?._id;

  const mk = async (name, role) => {
    const r = await api.post('/api/users').set(auth(T))
      .send({ name, email: `${name.toLowerCase()}@test.com`, password: 'agent123', role });
    const login = await api.post('/api/auth/login')
      .send({ email: `${name.toLowerCase()}@test.com`, password: 'agent123' });
    return { id: r.body.data._id, token: login.body.token };
  };
  const divya = await mk('Divya', 'agent');
  const karthik = await mk('Karthik', 'agent');
  const priya = await mk('Priya', 'manager');

  const base = { propertyType: 'apartment', listingType: 'sale', price: 5000000, area: 1000 };
  const make = (title, extra = {}) => api.post('/api/properties').set(auth(T)).send({ ...base, title, ...extra });

  /* ───────────── create stamps the first owner ───────────── */
  console.log('\n── Created listings ───────────────────');
  const p1 = await make('Assignable One', { assignedTo: divya.id });
  check('Create accepts an owner', String(p1.body.data?.assignedTo) === String(divya.id));
  check('Create stamps assignedAt', !!p1.body.data?.assignedAt);
  check('Create opens the history', p1.body.data?.assignmentHistory?.length === 1,
    JSON.stringify(p1.body.data?.assignmentHistory));
  check('The first entry says why', p1.body.data?.assignmentHistory?.[0]?.reason === 'Listing created');

  const p2 = await make('Assignable Two');
  check('With no owner given, the creator holds it',
    String(p2.body.data?.assignedTo) === String(adminId));

  const id = p1.body.data._id;

  /* ───────────── assigning ───────────── */
  console.log('\n── PUT /:id/assign ────────────────────');
  const a1 = await api.put(`/api/properties/${id}/assign`).set(auth(T))
    .send({ agentId: karthik.id, reason: 'Divya is on leave' });
  check('A manager can reassign', a1.status === 200, String(a1.status));
  check('The response names the new holder', /assigned to Karthik/i.test(a1.body.message || ''), a1.body.message);
  check('The owner actually moved',
    String(a1.body.data?.assignedTo?._id || a1.body.data?.assignedTo) === String(karthik.id));
  check('assignedAt moved with it', !!a1.body.data?.assignedAt);
  check('History grew to two entries', a1.body.data?.assignmentHistory?.length === 2,
    String(a1.body.data?.assignmentHistory?.length));
  const last = a1.body.data?.assignmentHistory?.[1];
  check('The new entry keeps the reason', last?.reason === 'Divya is on leave', last?.reason);
  check('The new entry records who did it', !!last?.assignedBy);
  check('History is populated with names on read',
    !!last?.agent?.name && !!last?.assignedBy?.name, JSON.stringify(last));

  const same = await api.put(`/api/properties/${id}/assign`).set(auth(T)).send({ agentId: karthik.id });
  check('Assigning to the current holder is refused', same.status === 400, String(same.status));
  check('And says so plainly', /already holds/i.test(same.body.message || ''), same.body.message);

  const none = await api.put(`/api/properties/${id}/assign`).set(auth(T)).send({});
  check('An empty agent is refused', none.status === 400, String(none.status));

  const ghost = await api.put(`/api/properties/${id}/assign`).set(auth(T))
    .send({ agentId: new mongoose.Types.ObjectId().toString() });
  check('An unknown user is refused', ghost.status === 400, String(ghost.status));

  const missing = await api.put(`/api/properties/${new mongoose.Types.ObjectId()}/assign`).set(auth(T))
    .send({ agentId: divya.id });
  check('An unknown listing is a 404', missing.status === 404, String(missing.status));

  /* ───────────── who may do it ───────────── */
  console.log('\n── Who may assign ─────────────────────');
  const byAgent = await api.put(`/api/properties/${id}/assign`).set(auth(divya.token))
    .send({ agentId: divya.id });
  check('An agent cannot reassign', byAgent.status === 403, String(byAgent.status));

  const byManager = await api.put(`/api/properties/${id}/assign`).set(auth(priya.token))
    .send({ agentId: divya.id, reason: 'Back from leave' });
  check('A manager can', byManager.status === 200, String(byManager.status));
  check('Owner is back with Divya',
    String(byManager.body.data?.assignedTo?._id || byManager.body.data?.assignedTo) === String(divya.id));

  const after = await api.get(`/api/properties/${id}`).set(auth(T));
  check('The detail read returns the whole trail', after.body.data?.assignmentHistory?.length === 3,
    String(after.body.data?.assignmentHistory?.length));
  check('Trail is oldest first',
    after.body.data.assignmentHistory[0].agent?.name === 'Divya'
    && after.body.data.assignmentHistory[2].agent?.name === 'Divya',
    after.body.data.assignmentHistory.map((h) => h.agent?.name).join(' → '));

  /* ───────────── an ordinary edit ───────────── */
  console.log('\n── Editing the owner ──────────────────');
  const edited = await api.put(`/api/properties/${id}`).set(auth(T))
    .send({ assignedTo: karthik.id, assignReason: 'Swapped on the edit form' });
  check('An edit may still move the owner',
    String(edited.body.data?.assignedTo?._id || edited.body.data?.assignedTo) === String(karthik.id));
  const afterEdit = await api.get(`/api/properties/${id}`).set(auth(T));
  check('And it is recorded, not silent', afterEdit.body.data?.assignmentHistory?.length === 4,
    String(afterEdit.body.data?.assignmentHistory?.length));
  check('With the reason from the form',
    afterEdit.body.data.assignmentHistory[3].reason === 'Swapped on the edit form');

  const noop = await api.put(`/api/properties/${id}`).set(auth(T)).send({ price: 5500000 });
  const afterNoop = await api.get(`/api/properties/${id}`).set(auth(T));
  check('An edit that leaves the owner alone adds no entry',
    afterNoop.body.data?.assignmentHistory?.length === 4,
    String(afterNoop.body.data?.assignmentHistory?.length));
  check('That edit still saved its other fields', afterNoop.body.data?.price === 5500000,
    String(afterNoop.body.data?.price));

  const agentSelfEdit = await api.put(`/api/properties/${id}`).set(auth(karthik.token))
    .send({ assignedTo: divya.id });
  check('An agent cannot reassign through the edit route either',
    agentSelfEdit.status === 403, String(agentSelfEdit.status));

  /* ───────────── workload ───────────── */
  console.log('\n── Workload ───────────────────────────');
  const wl = await api.get('/api/properties/workload').set(auth(T));
  check('GET /api/properties/workload answers', wl.status === 200, String(wl.status));
  const agents = wl.body.data?.agents || [];
  check('It lists everyone who can hold a listing', agents.length === 4, String(agents.length));
  const byName = Object.fromEntries(agents.map((a) => [a.name, a.active]));
  check('Karthik holds the one live listing', byName.Karthik === 1, JSON.stringify(byName));
  check('Divya holds none now', byName.Divya === 0, JSON.stringify(byName));
  check('Admin still holds the second listing', byName.Admin === 1, JSON.stringify(byName));

  await api.put(`/api/properties/${id}`).set(auth(T)).send({ status: 'sold' });
  const wl2 = await api.get('/api/properties/workload').set(auth(T));
  const byName2 = Object.fromEntries((wl2.body.data?.agents || []).map((a) => [a.name, a.active]));
  check('A sold listing drops out of the workload', byName2.Karthik === 0, JSON.stringify(byName2));

  check('/workload is not read as an id', !wl.body.data?._id);

  console.log('\n──────────────────────────────────────────');
  console.log(`  PASSED: ${pass}   FAILED: ${fail}`);
  console.log('──────────────────────────────────────────');

  await mongoose.disconnect();
  await mongo.stop();
  process.exit(fail ? 1 : 0);
};

run().catch((err) => { console.error(err); process.exit(1); });
