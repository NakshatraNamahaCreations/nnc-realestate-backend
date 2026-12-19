/**
 * A lead captured in the field: the agent who entered it keeps it in sight and
 * can keep working it until a manager hands it to someone, and the filter
 * groups (scope, search, update-pending) compose instead of overwriting.
 * Run: node tests/fieldcapture.test.mjs
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test_secret_for_fieldcapture_run';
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

  const mk = async (name, role) => {
    const r = await api.post('/api/users').set(auth(T))
      .send({ name, email: `${name.toLowerCase()}@test.com`, password: 'agent123', role });
    const login = await api.post('/api/auth/login')
      .send({ email: `${name.toLowerCase()}@test.com`, password: 'agent123' });
    return { id: r.body.data._id, token: login.body.token, name };
  };
  const karthik = await mk('Karthik', 'agent');
  const divya = await mk('Divya', 'agent');
  const priya = await mk('Priya', 'manager');

  // The field app never asks who owns a lead, so the switch must be off for
  // the lead to land unassigned — that is the case this suite is about.
  await api.put('/api/assignment/settings').set(auth(T)).send({ autoAssignEnabled: false });

  const newLead = (token, name, extra = {}) => api.post('/api/leads').set(auth(token))
    .send({ name, phone: '9876500000', source: 'walk_in', priority: 'warm', ...extra });

  /* ───────────── capture ───────────── */
  console.log('\n── Captured in the field ──────────────');
  const cap = await newLead(karthik.token, 'Field Captured Buyer');
  check('An agent can create a lead from the app', cap.status === 201, JSON.stringify(cap.body).slice(0, 200));
  const leadId = cap.body.data?._id;
  check('It is created with no owner', !cap.body.data?.assignedTo, String(cap.body.data?.assignedTo));

  /* ───────────── it stays in sight ───────────── */
  console.log('\n── The person who typed it still sees it ──');
  const mineK = await api.get('/api/leads?mine=true&limit=100').set(auth(karthik.token));
  const inMine = (mineK.body.data || []).some((l) => String(l._id) === String(leadId));
  check('It is on the capturing agent’s own list', inMine);

  const plainK = await api.get('/api/leads?limit=100').set(auth(karthik.token));
  check('And on their unfiltered list too',
    (plainK.body.data || []).some((l) => String(l._id) === String(leadId)));

  const mineD = await api.get('/api/leads?mine=true&limit=100').set(auth(divya.token));
  check('Another agent does not see it',
    !(mineD.body.data || []).some((l) => String(l._id) === String(leadId)));

  const unassigned = await api.get('/api/leads?unassigned=true').set(auth(T));
  check('A manager finds it in the unassigned queue',
    (unassigned.body.data || []).some((l) => String(l._id) === String(leadId)));

  /* ───────────── and stays workable ───────────── */
  console.log('\n── Still workable before assignment ───');
  const stage = await api.put(`/api/leads/${leadId}`).set(auth(karthik.token)).send({ status: 'contacted' });
  check('The capturing agent can move the stage', stage.status === 200, JSON.stringify(stage.body).slice(0, 160));

  const upd = await api.post('/api/daily-updates').set(auth(karthik.token))
    .send({ lead: leadId, update: 'Called from the field, wants a Velachery 2 BHK', contactMode: 'call' });
  check('And can post a daily update', upd.status === 201, JSON.stringify(upd.body).slice(0, 160));

  const otherEdit = await api.put(`/api/leads/${leadId}`).set(auth(divya.token)).send({ status: 'qualified' });
  check('A different agent still cannot touch it', otherEdit.status === 403, String(otherEdit.status));

  const otherUpd = await api.post('/api/daily-updates').set(auth(divya.token))
    .send({ lead: leadId, update: 'Not mine to update', contactMode: 'call' });
  check('Nor post an update on it', otherUpd.status === 403, String(otherUpd.status));

  /* ───────────── handing it over ───────────── */
  console.log('\n── Once a manager assigns it ──────────');
  const assign = await api.put(`/api/leads/${leadId}/assign`).set(auth(priya.token))
    .send({ agentId: divya.id, reason: 'Divya covers Velachery' });
  check('A manager can assign it', assign.status === 200, JSON.stringify(assign.body).slice(0, 160));

  const afterK = await api.put(`/api/leads/${leadId}`).set(auth(karthik.token)).send({ status: 'qualified' });
  check('The capturing agent loses write access', afterK.status === 403, String(afterK.status));

  const afterD = await api.put(`/api/leads/${leadId}`).set(auth(divya.token)).send({ status: 'qualified' });
  check('The new owner has it', afterD.status === 200, String(afterD.status));

  const listK = await api.get('/api/leads?mine=true&limit=100').set(auth(karthik.token));
  check('And it leaves the capturing agent’s list',
    !(listK.body.data || []).some((l) => String(l._id) === String(leadId)));

  /* ───────────── filter groups compose ───────────── */
  console.log('\n── Filters no longer overwrite each other ──');
  await newLead(karthik.token, 'Searchable Ramesh');
  await newLead(karthik.token, 'Searchable Suresh');

  const searchOnly = await api.get('/api/leads?mine=true&search=Searchable&limit=100').set(auth(karthik.token));
  check('Scope and search both apply', (searchOnly.body.data || []).length === 2,
    'got ' + (searchOnly.body.data || []).length);
  check('Every hit really matches the search',
    (searchOnly.body.data || []).every((l) => /Searchable/.test(l.name)));

  const both = await api.get('/api/leads?mine=true&search=Ramesh&updatePending=true&limit=100')
    .set(auth(karthik.token));
  check('Search survives alongside update-pending', (both.body.data || []).length === 1,
    'got ' + (both.body.data || []).length);
  check('And it is the right one', both.body.data?.[0]?.name === 'Searchable Ramesh');

  const assignedToWins = await api.get(`/api/leads?assignedTo=${divya.id}&limit=100`).set(auth(T));
  check('An explicit assignedTo filter still works',
    (assignedToWins.body.data || []).every((l) => String(l.assignedTo?._id || l.assignedTo) === String(divya.id)));

  console.log('\n──────────────────────────────────────────');
  console.log(`  PASSED: ${pass}   FAILED: ${fail}`);
  console.log('──────────────────────────────────────────');

  await mongoose.disconnect();
  await mongo.stop();
  process.exit(fail ? 1 : 0);
};

run().catch((err) => { console.error(err); process.exit(1); });
