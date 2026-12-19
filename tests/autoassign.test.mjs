/**
 * The auto-assignment master switch: with it off, nothing may pick an owner
 * by itself — on any path. Run: node tests/autoassign.test.mjs
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test_secret_for_autoassign_run';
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

  const agentIds = [];
  for (const n of ['Karthik', 'Divya']) {
    const r = await api.post('/api/users').set(auth(T))
      .send({ name: n, email: `${n.toLowerCase()}@test.com`, password: 'agent123', role: 'agent' });
    agentIds.push(r.body.data._id);
  }

  const setSwitch = (on, extra = {}) =>
    api.put('/api/assignment/settings').set(auth(T))
      .send({ autoAssignEnabled: on, strategy: 'round_robin', eligibleAgents: agentIds, ...extra });

  const newLead = (name) => api.post('/api/leads').set(auth(T))
    .send({ name, phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`, source: 'website' });

  /* ───────────────── switch ON ───────────────── */
  console.log('\n── Switch ON ──────────────────────────');
  const on = await setSwitch(true);
  check('Settings report the switch as on', on.body.data?.autoAssignEnabled === true);

  const l1 = await newLead('On One');
  check('New lead is auto-assigned', !!l1.body.data?.assignedTo,
    JSON.stringify(l1.body.assignmentNote));
  check('The note names the agent and strategy',
    /auto-assigned to .+ via round_robin/i.test(l1.body.assignmentNote || ''), l1.body.assignmentNote);
  check('Assignment history records the auto move',
    l1.body.data?.assignmentHistory?.[0]?.mode === 'auto');

  const l2 = await newLead('On Two');
  check('Round robin moves to the next agent',
    String(l2.body.data?.assignedTo?._id || l2.body.data?.assignedTo)
      !== String(l1.body.data?.assignedTo?._id || l1.body.data?.assignedTo));

  /* ───────────────── switch OFF ──────────────── */
  console.log('\n── Switch OFF ─────────────────────────');
  const off = await setSwitch(false);
  check('Settings report the switch as off', off.body.data?.autoAssignEnabled === false);

  const l3 = await newLead('Off One');
  check('New lead is left unassigned', !l3.body.data?.assignedTo,
    String(l3.body.data?.assignedTo));
  check('The note says why',
    /turned off/i.test(l3.body.assignmentNote || ''), l3.body.assignmentNote);
  check('No assignment history is written', (l3.body.data?.assignmentHistory || []).length === 0);

  // An explicit owner must still work while the switch is off
  const l4 = await api.post('/api/leads').set(auth(T))
    .send({ name: 'Off Manual', phone: '9888800001', source: 'website', assignedTo: agentIds[0] });
  check('An explicitly named owner is still honoured',
    String(l4.body.data?.assignedTo?._id || l4.body.data?.assignedTo) === String(agentIds[0]),
    JSON.stringify(l4.body.data?.assignedTo));

  // Manual assignment from the Leads screen must still work
  const manual = await api.put(`/api/leads/${l3.body.data._id}/assign`).set(auth(T))
    .send({ agentId: agentIds[1], reason: 'By hand while auto is off' });
  check('Manual assign still works while off',
    String(manual.body.data?.assignedTo?._id || manual.body.data?.assignedTo) === String(agentIds[1]),
    JSON.stringify(manual.body).slice(0, 160));

  // Single auto-assign must refuse
  const one = await api.post(`/api/leads/${l3.body.data._id}/auto-assign`).set(auth(T));
  check('Single auto-assign is refused', one.status === 400 && /turned off/i.test(one.body.message || ''),
    `${one.status} ${one.body.message}`);

  // Bulk distribute must refuse, not silently report zero
  await newLead('Off Two');
  await newLead('Off Three');
  const all = await api.post('/api/leads/auto-assign-all').set(auth(T));
  check('Bulk distribute is refused', all.status === 400 && /turned off/i.test(all.body.message || ''),
    `${all.status} ${all.body.message}`);
  const stillUnassigned = await api.get('/api/leads?unassigned=true').set(auth(T));
  check('Unassigned leads stayed unassigned', (stillUnassigned.body.total ?? stillUnassigned.body.count) >= 2,
    String(stillUnassigned.body.total));

  // Prospect conversion must not assign
  const pr = await api.post('/api/prospects').set(auth(T))
    .send({ name: 'Off Prospect', phone: '9888800002', source: 'website', enquiryFor: 'buy' });
  const prConv = await api.post(`/api/prospects/${pr.body.data._id}/convert`).set(auth(T)).send({});
  check('Prospect conversion leaves the lead unassigned', !prConv.body.data?.assignedTo,
    String(prConv.body.data?.assignedTo));
  check('Conversion says why', /turned off/i.test(prConv.body.assignmentNote || ''), prConv.body.assignmentNote);

  // …but an explicit agent on conversion still works
  const pr2 = await api.post('/api/prospects').set(auth(T))
    .send({ name: 'Off Prospect 2', phone: '9888800003', source: 'website', enquiryFor: 'buy' });
  const prConv2 = await api.post(`/api/prospects/${pr2.body.data._id}/convert`).set(auth(T))
    .send({ assignedTo: agentIds[0] });
  check('Explicit agent on conversion is honoured',
    String(prConv2.body.data?.assignedTo) === String(agentIds[0]));

  // Contact conversion must not inherit the owner while off
  const ct = await api.post('/api/contacts').set(auth(T))
    .send({ name: 'Off Contact', phone: '9888800004', contactType: 'owner', assignedTo: agentIds[1] });
  const ctConv = await api.post(`/api/contacts/${ct.body.data._id}/convert`).set(auth(T)).send({});
  check('Contact conversion leaves the lead unassigned', !ctConv.body.data?.assignedTo,
    String(ctConv.body.data?.assignedTo));
  check('Contact conversion says why', /auto-assignment is off/i.test(ctConv.body.message || ''), ctConv.body.message);

  /* ─────────────── switch back ON ────────────── */
  console.log('\n── Switched back ON ───────────────────');
  await setSwitch(true);

  const l5 = await newLead('Back On');
  check('Auto-assignment resumes', !!l5.body.data?.assignedTo, l5.body.assignmentNote);

  const all2 = await api.post('/api/leads/auto-assign-all').set(auth(T));
  check('Bulk distribute works again', all2.status === 200 && /were distributed/.test(all2.body.message || ''),
    `${all2.status} ${all2.body.message}`);
  const leftOver = await api.get('/api/leads?unassigned=true').set(auth(T));
  check('Everything got an owner', (leftOver.body.total ?? 0) === 0, String(leftOver.body.total));

  const ct2 = await api.post('/api/contacts').set(auth(T))
    .send({ name: 'On Contact', phone: '9888800005', contactType: 'owner', assignedTo: agentIds[1] });
  const ctConv2 = await api.post(`/api/contacts/${ct2.body.data._id}/convert`).set(auth(T)).send({});
  check('Contact conversion inherits the owner again',
    String(ctConv2.body.data?.assignedTo) === String(agentIds[1]));

  /* ─────────────── permissions ───────────────── */
  console.log('\n── Who may flip it ────────────────────');
  const agentToken = (await api.post('/api/auth/login')
    .send({ email: 'karthik@test.com', password: 'agent123' })).body.token;
  const agentTry = await api.put('/api/assignment/settings').set(auth(agentToken))
    .send({ autoAssignEnabled: false });
  check('An agent cannot flip the switch', agentTry.status === 403, String(agentTry.status));
  const after = await api.get('/api/assignment/settings').set(auth(T));
  check('The switch is unchanged after that attempt', after.body.data?.autoAssignEnabled === true);

  console.log(`\n${'─'.repeat(42)}`);
  console.log(`  PASSED: ${pass}   FAILED: ${fail}`);
  console.log('─'.repeat(42));

  await mongoose.connection.close();
  await mongo.stop();
  process.exit(fail ? 1 : 0);
};

run().catch((e) => { console.error('\n💥 Test run crashed:', e); process.exit(1); });
