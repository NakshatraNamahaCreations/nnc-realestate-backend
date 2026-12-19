/**
 * End-to-end smoke test over the real Express app against an in-memory MongoDB.
 * Run: node tests/smoke.test.mjs
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test_secret_for_smoke_run';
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

  console.log('\n── Auth ───────────────────────────────');
  const admin = await api.post('/api/auth/register')
    .send({ name: 'Admin', email: 'admin@test.com', password: 'admin123' });
  check('First registered user becomes admin', admin.body.data?.role === 'admin', JSON.stringify(admin.body));
  const adminToken = admin.body.token;

  const auth = (t) => ({ Authorization: `Bearer ${t}` });

  const bad = await api.post('/api/auth/login').send({ email: 'admin@test.com', password: 'wrong' });
  check('Wrong password is rejected with 401', bad.status === 401);

  const noToken = await api.get('/api/leads');
  check('Protected route rejects a missing token', noToken.status === 401);

  console.log('\n── Users / agents ─────────────────────');
  const agentIds = [];
  for (const n of ['Karthik', 'Divya', 'Arun']) {
    const r = await api.post('/api/users').set(auth(adminToken))
      .send({ name: n, email: `${n.toLowerCase()}@test.com`, password: 'agent123', role: 'agent' });
    agentIds.push(r.body.data?._id);
  }
  check('Admin created 3 agents', agentIds.filter(Boolean).length === 3);

  const agentLogin = await api.post('/api/auth/login')
    .send({ email: 'karthik@test.com', password: 'agent123' });
  const agentToken = agentLogin.body.token;
  check('Agent can log in', !!agentToken);

  console.log('\n── Assignment rules ───────────────────');
  const rules = await api.put('/api/assignment/settings').set(auth(adminToken))
    .send({ autoAssignEnabled: true, strategy: 'round_robin', eligibleAgents: agentIds });
  check('Round-robin rule saved', rules.body.data?.strategy === 'round_robin');

  console.log('\n── Property ───────────────────────────');
  const prop = await api.post('/api/properties').set(auth(adminToken)).send({
    title: '3 BHK Adyar', propertyType: 'apartment', listingType: 'sale',
    price: 14500000, area: 1620, bedrooms: 3,
    address: { locality: 'Adyar', city: 'Chennai' },
  });
  check('Property created', prop.status === 201, JSON.stringify(prop.body));
  check('pricePerSqft auto-calculated', prop.body.data?.pricePerSqft === Math.round(14500000 / 1620));
  const propId = prop.body.data?._id;

  console.log('\n── Auto-assignment (round robin) ──────');
  const created = [];
  for (let i = 0; i < 4; i++) {
    const r = await api.post('/api/leads').set(auth(adminToken)).send({
      name: `Lead ${i + 1}`, phone: `98765432${10 + i}`, source: 'website',
      requirement: { propertyType: 'apartment', listingType: 'sale', bedrooms: 3,
                     budgetMin: 12000000, budgetMax: 16000000,
                     preferredLocalities: ['Adyar'], city: 'Chennai',
                     possessionTimeline: 'immediate', loanApproved: true },
    });
    created.push(r.body);
  }
  const assignedAgents = created.map((c) => c.data?.assignedTo?._id);
  check('All 4 leads got auto-assigned', assignedAgents.every(Boolean));
  check('Round-robin cycled through all 3 agents',
    new Set(assignedAgents).size === 3, `got ${new Set(assignedAgents).size} distinct agents`);
  check('Round-robin wrapped around (lead 4 = lead 1 agent)',
    assignedAgents[3] === assignedAgents[0]);
  check('Lead score computed', created[0].data?.score > 0, `score=${created[0].data?.score}`);

  const leadId = created[0].data._id;

  console.log('\n── Duplicate phone warning ────────────');
  const dup = await api.post('/api/leads').set(auth(adminToken))
    .send({ name: 'Dup', phone: '9876543210', source: 'walk_in' });
  check('Duplicate phone returns a warning', !!dup.body.warning, JSON.stringify(dup.body.warning));

  console.log('\n── Manual assignment ──────────────────');
  const manual = await api.put(`/api/leads/${leadId}/assign`).set(auth(adminToken))
    .send({ agentId: agentIds[2], reason: 'Client knows this agent' });
  check('Manual assign worked', manual.body.data?.assignedTo?._id === agentIds[2]);

  const full = await api.get(`/api/leads/${leadId}`).set(auth(adminToken));
  check('Assignment history has 2 entries', full.body.data?.lead?.assignmentHistory?.length === 2,
    `got ${full.body.data?.lead?.assignmentHistory?.length}`);
  check('Reassign recorded as mode=reassign',
    full.body.data?.lead?.assignmentHistory?.[1]?.mode === 'reassign');

  const agentReassign = await api.put(`/api/leads/${leadId}/assign`).set(auth(agentToken))
    .send({ agentId: agentIds[0] });
  check('Agent is blocked from reassigning (403)', agentReassign.status === 403);

  console.log('\n── Follow-up contact persons ──────────');
  const c1 = await api.post(`/api/leads/${leadId}/contacts`).set(auth(adminToken))
    .send({ name: 'Meena', phone: '9876500001', relation: 'spouse', isPrimary: true });
  check('Contact person added', c1.status === 201 && c1.body.data.length === 1);

  const c2 = await api.post(`/api/leads/${leadId}/contacts`).set(auth(adminToken))
    .send({ name: 'CA Vignesh', phone: '9876500002', relation: 'other', isPrimary: true });
  check('Second contact added', c2.body.data.length === 2);
  check('Only one contact stays primary',
    c2.body.data.filter((c) => c.isPrimary).length === 1);

  const delC = await api.delete(`/api/leads/${leadId}/contacts/${c2.body.data[0]._id}`).set(auth(adminToken));
  check('Contact person deleted', delC.body.data.length === 1);

  console.log('\n── Activities (follow-up log) ─────────');
  const act = await api.post('/api/activities').set(auth(adminToken)).send({
    type: 'call', subject: 'Intro call', notes: 'Budget confirmed',
    lead: leadId, status: 'completed', outcome: 'interested',
  });
  check('Activity logged', act.status === 201);

  console.log('\n── Tasks ──────────────────────────────');
  const task = await api.post('/api/tasks').set(auth(adminToken)).send({
    title: 'Share floor plans', category: 'follow_up', priority: 'high',
    dueDate: new Date().toISOString(), lead: leadId, assignedTo: agentIds[0],
  });
  check('Task created and assigned', task.status === 201 && task.body.data?.assignedTo?._id === agentIds[0]);
  const taskId = task.body.data._id;

  const overdueTask = await api.post('/api/tasks').set(auth(adminToken)).send({
    title: 'Overdue one', dueDate: new Date(Date.now() - 3 * 864e5).toISOString(), assignedTo: agentIds[0],
  });
  check('isOverdue virtual works', overdueTask.body.data?.isOverdue === true);

  const summary = await api.get('/api/tasks/summary').set(auth(adminToken));
  check('Task summary counts today + overdue',
    summary.body.data?.today === 1 && summary.body.data?.overdue === 1,
    JSON.stringify(summary.body.data));

  const agentTasks = await api.get('/api/tasks').set(auth(agentToken));
  check('Agent sees only their own tasks',
    agentTasks.body.data.every((t) => t.assignedTo?._id === agentIds[0] || t.assignedTo === agentIds[0]) ||
    agentTasks.body.data.length === 0,
    `agent got ${agentTasks.body.data.length} tasks`);

  const done = await api.put(`/api/tasks/${taskId}`).set(auth(adminToken))
    .send({ status: 'completed', completionNote: 'Sent on WhatsApp' });
  check('Task completion stamps completedAt', !!done.body.data?.completedAt);

  console.log('\n── Daily updates ──────────────────────');
  // Move the lead back to an agent we hold a token for
  await api.put(`/api/leads/${leadId}/assign`).set(auth(adminToken)).send({ agentId: agentIds[0] });

  const du = await api.post('/api/daily-updates').set(auth(agentToken)).send({
    lead: leadId, contactMade: true, contactMode: 'call',
    leadStatus: 'contacted', sentiment: 'positive',
    update: 'Spoke to client, sharing options today.',
    nextAction: 'Send shortlist', nextActionDate: new Date(Date.now() + 864e5).toISOString(),
  });
  check('Daily update posted', du.status === 201, JSON.stringify(du.body.message));

  const duAgain = await api.post('/api/daily-updates').set(auth(agentToken)).send({
    lead: leadId, leadStatus: 'qualified', update: 'Revised: client moved to qualified.',
  });
  check('Second post same day revises instead of duplicating',
    duAgain.status === 200 && duAgain.body.message?.includes('revised'), JSON.stringify(duAgain.body.message));

  const leadAfter = await api.get(`/api/leads/${leadId}`).set(auth(adminToken));
  check('Lead status synced from the update', leadAfter.body.data?.lead?.status === 'qualified');
  check('lastDailyUpdateAt stamped on the lead', !!leadAfter.body.data?.lead?.lastDailyUpdateAt);
  check('dailyUpdateDone virtual is true', leadAfter.body.data?.lead?.dailyUpdateDone === true);

  const pending = await api.get('/api/daily-updates/pending').set(auth(adminToken));
  check('Pending-update list excludes the updated lead',
    !pending.body.data.pending.some((l) => l._id === leadId),
    `pending=${pending.body.data.pendingCount}`);
  check('Compliance percentage returned', typeof pending.body.data.compliance === 'number');

  const compliance = await api.get('/api/daily-updates/compliance').set(auth(adminToken));
  check('Per-agent compliance report works', Array.isArray(compliance.body.data) && compliance.body.data.length === 3);

  const agentCompliance = await api.get('/api/daily-updates/compliance').set(auth(agentToken));
  check('Agent cannot read the compliance report (403)', agentCompliance.status === 403);

  console.log('\n── Lead ↔ property matching ───────────');
  const matches = await api.get(`/api/leads/${leadId}/matches`).set(auth(adminToken));
  check('Matching properties found for the lead',
    matches.body.data?.some((p) => p._id === propId), `found ${matches.body.count}`);

  const revMatches = await api.get(`/api/properties/${propId}/matches`).set(auth(adminToken));
  check('Matching leads found for the property', revMatches.body.count > 0, `found ${revMatches.body.count}`);

  console.log('\n── Pipeline / bulk / unassigned ───────');
  const pipeline = await api.get('/api/leads/pipeline').set(auth(adminToken));
  check('Pipeline groups by all 7 stages', Object.keys(pipeline.body.data).length === 7);

  // The duplicate lead has no requirement -> created unassigned? It was auto-assigned, so make one manually
  await api.post('/api/leads').set(auth(adminToken))
    .send({ name: 'Unassigned One', phone: '9000000001', assignedTo: null });

  const bulk = await api.post('/api/leads/bulk-assign').set(auth(adminToken))
    .send({ leadIds: [leadId], agentId: agentIds[1], reason: 'Load balancing' });
  check('Bulk assign works', bulk.body.count === 1);

  const autoAll = await api.post('/api/leads/auto-assign-all').set(auth(adminToken));
  check('Auto-assign-all endpoint responds', autoAll.status === 200, JSON.stringify(autoAll.body.message));

  console.log('\n── Workload & dashboard ───────────────');
  const workload = await api.get('/api/assignment/workload').set(auth(adminToken));
  check('Workload report lists agents', workload.body.data?.agents?.length === 3);
  check('Workload counts active leads', workload.body.data.agents.some((a) => a.active > 0));

  const stats = await api.get('/api/dashboard/stats').set(auth(adminToken));
  const cards = stats.body.data?.cards;
  check('Dashboard stats returned', stats.status === 200);
  check('Dashboard has lead counts', cards?.totalLeads > 0, `totalLeads=${cards?.totalLeads}`);
  check('Dashboard has task counts', typeof cards?.tasksOverdue === 'number', `tasksOverdue=${cards?.tasksOverdue}`);
  check('Dashboard has update compliance', typeof cards?.updateCompliance === 'number', `compliance=${cards?.updateCompliance}%`);
  check('Dashboard charts present',
    Array.isArray(stats.body.data?.charts?.leadsByStatus) &&
    Array.isArray(stats.body.data?.charts?.monthlyTrend));

  const perf = await api.get('/api/dashboard/agent-performance').set(auth(adminToken));
  check('Agent performance report works', Array.isArray(perf.body.data) && perf.body.data.length > 0);

  console.log('\n── Deal flow ──────────────────────────');
  const deal = await api.post('/api/deals').set(auth(adminToken))
    .send({ lead: leadId, property: propId, dealValue: 14000000, commissionPercent: 2 });
  check('Deal created', deal.status === 201, JSON.stringify(deal.body.message || deal.body));
  check('Commission auto-calculated', deal.body.data?.commissionAmount === 280000,
    `got ${deal.body.data?.commissionAmount}`);

  const propAfterDeal = await api.get(`/api/properties/${propId}`).set(auth(adminToken));
  check('Property moved to under_offer', propAfterDeal.body.data?.status === 'under_offer');

  const closed = await api.put(`/api/deals/${deal.body.data._id}`).set(auth(adminToken))
    .send({ stage: 'closed_won' });
  check('Deal closed as won', closed.body.data?.stage === 'closed_won');

  const propSold = await api.get(`/api/properties/${propId}`).set(auth(adminToken));
  check('Property marked sold on close', propSold.body.data?.status === 'sold');

  const leadWon = await api.get(`/api/leads/${leadId}`).set(auth(adminToken));
  check('Lead marked won on close', leadWon.body.data?.lead?.status === 'won');

  console.log('\n── Validation & errors ────────────────');
  const invalid = await api.post('/api/leads').set(auth(adminToken)).send({ name: 'No Phone' });
  check('Missing required field returns 400', invalid.status === 400, JSON.stringify(invalid.body.message));

  const badId = await api.get('/api/leads/not-a-valid-id').set(auth(adminToken));
  check('Invalid ObjectId returns 404', badId.status === 404);

  const dupEmail = await api.post('/api/users').set(auth(adminToken))
    .send({ name: 'X', email: 'admin@test.com', password: 'xxxxxx' });
  check('Duplicate email rejected', dupEmail.status === 400);

  const notFound = await api.get('/api/nope').set(auth(adminToken));
  check('Unknown route returns 404', notFound.status === 404);

  console.log(`\n${'─'.repeat(42)}`);
  console.log(`  PASSED: ${pass}   FAILED: ${fail}`);
  console.log('─'.repeat(42));

  await mongoose.connection.close();
  await mongo.stop();
  process.exit(fail ? 1 : 0);
};

run().catch((e) => { console.error('\n💥 Test run crashed:', e); process.exit(1); });
