/**
 * End-to-end test for the modules added alongside the sidebar rebuild:
 * Contacts, Prospects, Projects, Site Visits, Mailbox/Messages and Opportunities.
 * Run: node tests/modules.test.mjs
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test_secret_for_modules_run';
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

  console.log('\n── Setup ──────────────────────────────');
  const admin = await api.post('/api/auth/register')
    .send({ name: 'Admin', email: 'admin@test.com', password: 'admin123' });
  const adminToken = admin.body.token;
  check('Admin registered', admin.body.data?.role === 'admin');

  const agentRes = await api.post('/api/users').set(auth(adminToken))
    .send({ name: 'Karthik', email: 'karthik@test.com', password: 'agent123', role: 'agent' });
  const agentId = agentRes.body.data?._id;
  const agentToken = (await api.post('/api/auth/login')
    .send({ email: 'karthik@test.com', password: 'agent123' })).body.token;

  const otherRes = await api.post('/api/users').set(auth(adminToken))
    .send({ name: 'Divya', email: 'divya@test.com', password: 'agent123', role: 'agent' });
  const otherId = otherRes.body.data?._id;
  check('Two agents created', !!agentId && !!otherId);

  await api.put('/api/assignment/settings').set(auth(adminToken))
    .send({ autoAssignEnabled: true, strategy: 'round_robin', eligibleAgents: [agentId, otherId] });

  const propRes = await api.post('/api/properties').set(auth(adminToken)).send({
    title: 'Test 3 BHK Adyar', propertyType: 'apartment', listingType: 'sale',
    price: 19000000, area: 1450, areaUnit: 'sqft', bedrooms: 3,
    address: { locality: 'Adyar', city: 'Chennai' },
  });
  const propertyId = propRes.body.data?._id;

  const leadRes = await api.post('/api/leads').set(auth(adminToken)).send({
    name: 'Test Buyer', phone: '9000000001', source: 'website',
    requirement: { purpose: 'end_use', propertyType: 'apartment', budgetMin: 15000000, budgetMax: 20000000 },
  });
  const leadId = leadRes.body.data?._id;
  check('Property and lead created for linking', !!propertyId && !!leadId, JSON.stringify(leadRes.body).slice(0, 200));

  /* ───────────────────────── Contacts ───────────────────────── */
  console.log('\n── Contacts ───────────────────────────');
  const c1 = await api.post('/api/contacts').set(auth(adminToken)).send({
    name: 'Rajesh Iyer', phone: '9840012345', email: 'rajesh@test.com',
    contactType: 'owner', company: 'Self', source: 'referral',
    address: { locality: 'Adyar', city: 'Chennai' },
    assignedTo: agentId, linkedProperties: [propertyId],
  });
  check('Contact created', c1.status === 201 && c1.body.data?.name === 'Rajesh Iyer', JSON.stringify(c1.body));
  const contactId = c1.body.data?._id;

  const cDup = await api.post('/api/contacts').set(auth(adminToken))
    .send({ name: 'Rajesh Again', phone: '9840012345', contactType: 'owner' });
  check('Duplicate phone returns a warning note', !!cDup.body.duplicateNote, JSON.stringify(cDup.body.duplicateNote));

  await api.post('/api/contacts').set(auth(adminToken))
    .send({ name: 'Deepa Banker', phone: '9845067890', contactType: 'banker', assignedTo: otherId });

  const cList = await api.get('/api/contacts').set(auth(adminToken));
  check('Contact list returns all three', cList.body.total === 3, `total=${cList.body.total}`);

  const cSearch = await api.get('/api/contacts?search=Rajesh%20Iyer').set(auth(adminToken));
  check('Contact search filters by name', cSearch.body.total === 1, `total=${cSearch.body.total}`);

  const cType = await api.get('/api/contacts?contactType=banker').set(auth(adminToken));
  check('Contact filter by type works', cType.body.total === 1);

  const cAgent = await api.get('/api/contacts').set(auth(agentToken));
  check('Agent only sees their own contacts', cAgent.body.data.every((c) => String(c.assignedTo?._id) === String(agentId)),
    `got ${cAgent.body.total}`);

  const cSummary = await api.get('/api/contacts/summary').set(auth(adminToken));
  check('Contact summary counts by type', cSummary.body.data?.total === 3 && cSummary.body.data.byType.length >= 2,
    JSON.stringify(cSummary.body.data));

  const cOne = await api.get(`/api/contacts/${contactId}`).set(auth(adminToken));
  check('Contact detail populates linked property',
    cOne.body.data?.linkedProperties?.[0]?.title === 'Test 3 BHK Adyar');

  const cFav = await api.put(`/api/contacts/${contactId}`).set(auth(adminToken))
    .send({ isFavourite: true, designation: 'Property owner' });
  check('Contact update saves', cFav.body.data?.isFavourite === true && cFav.body.data?.designation === 'Property owner');

  const cConv = await api.post(`/api/contacts/${contactId}/convert`).set(auth(adminToken))
    .send({ requirement: { purpose: 'end_use', city: 'Chennai' } });
  check('Contact converts into a lead', cConv.status === 201 && cConv.body.data?.name === 'Rajesh Iyer',
    JSON.stringify(cConv.body.message));
  const cAfter = await api.get(`/api/contacts/${contactId}`).set(auth(adminToken));
  check('Converted lead is linked back on the contact', cAfter.body.data?.linkedLeads?.length === 1);

  const cDelAgent = await api.delete(`/api/contacts/${contactId}`).set(auth(agentToken));
  check('Agent cannot delete a contact', cDelAgent.status === 403);

  /* ───────────────────────── Prospects ──────────────────────── */
  console.log('\n── Prospects ──────────────────────────');
  const p1 = await api.post('/api/prospects').set(auth(adminToken)).send({
    name: 'Vignesh Kumar', phone: '9900011111', source: 'portal_99acres',
    enquiryFor: 'buy', interestedIn: '2 BHK in Velachery', budgetText: '60-70 Lakhs',
    city: 'Chennai', assignedTo: agentId,
  });
  check('Prospect created with status new', p1.status === 201 && p1.body.data?.status === 'new', JSON.stringify(p1.body));
  const prospectId = p1.body.data?._id;

  await api.post('/api/prospects').set(auth(adminToken))
    .send({ name: 'Junk Caller', phone: '9900066666', source: 'cold_call', status: 'junk', assignedTo: otherId });

  const pAttempt = await api.post(`/api/prospects/${prospectId}/attempt`).set(auth(agentToken))
    .send({ reached: false, nextFollowUp: new Date(Date.now() + 86400000) });
  check('Logging a failed attempt moves new → attempted',
    pAttempt.body.data?.status === 'attempted' && pAttempt.body.data?.callAttempts === 1,
    JSON.stringify({ s: pAttempt.body.data?.status, n: pAttempt.body.data?.callAttempts }));

  const pReached = await api.post(`/api/prospects/${prospectId}/attempt`).set(auth(agentToken))
    .send({ reached: true });
  check('Reaching them moves it to contacted and counts the attempt',
    pReached.body.data?.status === 'contacted' && pReached.body.data?.callAttempts === 2);

  const pSummary = await api.get('/api/prospects/summary').set(auth(adminToken));
  check('Prospect summary splits the funnel',
    pSummary.body.data?.working === 1 && pSummary.body.data?.junk === 1,
    JSON.stringify(pSummary.body.data));

  const pView = await api.get('/api/prospects?view=junk').set(auth(adminToken));
  check('Prospect view=junk filters correctly', pView.body.total === 1);

  const pAgent = await api.get('/api/prospects').set(auth(agentToken));
  check('Agent only sees their own prospects', pAgent.body.total === 1, `got ${pAgent.body.total}`);

  const pConv = await api.post(`/api/prospects/${prospectId}/convert`).set(auth(adminToken))
    .send({ requirement: { budgetMin: 6000000, budgetMax: 7000000, preferredLocalities: ['Velachery'] } });
  check('Prospect converts into an auto-assigned lead',
    pConv.status === 201 && !!pConv.body.data?.assignedTo && pConv.body.data?.source === 'portal_99acres',
    JSON.stringify({ s: pConv.status, a: pConv.body.data?.assignedTo }));
  check('Converted prospect carries the requirement across',
    pConv.body.data?.requirement?.budgetMax === 7000000 && pConv.body.data?.requirement?.purpose === 'end_use');
  check('Prospect is marked converted', pConv.body.prospect?.status === 'converted' && !!pConv.body.prospect?.convertedToLead);

  const pTwice = await api.post(`/api/prospects/${prospectId}/convert`).set(auth(adminToken)).send({});
  check('A prospect cannot be converted twice', pTwice.status === 400);

  /* ───────────────────────── Projects ───────────────────────── */
  console.log('\n── Projects ───────────────────────────');
  const pr1 = await api.post('/api/projects').set(auth(adminToken)).send({
    name: 'Casagrand Orchard', builderName: 'Casagrand', projectType: 'residential_apartment',
    status: 'under_construction', reraNumber: 'TN/29/Building/0123/2024',
    address: { locality: 'Velachery', city: 'Chennai' },
    unitTypes: [
      { name: '2 BHK', bedrooms: 2, builtUpArea: 1065, price: 7900000, totalUnits: 60, availableUnits: 22 },
      { name: '3 BHK', bedrooms: 3, builtUpArea: 1450, price: 10800000, totalUnits: 40, availableUnits: 15 },
    ],
    amenities: ['Clubhouse', 'Gym'], assignedTo: agentId,
  });
  check('Project created', pr1.status === 201, JSON.stringify(pr1.body).slice(0, 200));
  const projectId = pr1.body.data?._id;

  check('Project price band computed from unit types',
    pr1.body.data?.priceMin === 7900000 && pr1.body.data?.priceMax === 10800000,
    `${pr1.body.data?.priceMin}-${pr1.body.data?.priceMax}`);
  check('Project unit totals computed from unit types',
    pr1.body.data?.totalUnits === 100 && pr1.body.data?.availableUnits === 37,
    `${pr1.body.data?.availableUnits}/${pr1.body.data?.totalUnits}`);

  const prAgent = await api.post('/api/projects').set(auth(agentToken)).send({ name: 'Nope' });
  check('Agent cannot create a project', prAgent.status === 403);

  await api.post('/api/projects').set(auth(adminToken)).send({
    name: 'Green Acres Plots', builderName: 'Alliance', projectType: 'plotted_development',
    status: 'upcoming', address: { locality: 'Sholinganallur', city: 'Chennai' },
  });

  const prSearch = await api.get('/api/projects?search=Casagrand').set(auth(adminToken));
  check('Project search finds by builder name', prSearch.body.total === 1, `total=${prSearch.body.total}`);

  const prStatus = await api.get('/api/projects?status=upcoming').set(auth(adminToken));
  check('Project status filter works', prStatus.body.total === 1);

  const prSummary = await api.get('/api/projects/summary').set(auth(adminToken));
  check('Project summary aggregates units',
    prSummary.body.data?.total === 2 && prSummary.body.data?.availableUnits === 37,
    JSON.stringify(prSummary.body.data));

  const prOne = await api.get(`/api/projects/${projectId}`).set(auth(adminToken));
  check('Project detail returns matching listings', Array.isArray(prOne.body.properties));

  const prUpd = await api.put(`/api/projects/${projectId}`).set(auth(adminToken))
    .send({ status: 'ready_to_move', isFeatured: true });
  check('Project update saves', prUpd.body.data?.status === 'ready_to_move' && prUpd.body.data?.isFeatured === true);

  /* ─────────────────────── Site visits ──────────────────────── */
  console.log('\n── Site visits ────────────────────────');
  const tomorrow = new Date(Date.now() + 86400000);
  const v1 = await api.post('/api/site-visits').set(auth(adminToken)).send({
    lead: leadId, property: propertyId, project: projectId,
    visitDate: tomorrow, visitStatus: 'scheduled', timeIn: '10:30',
    remark: 'Pick up from the MRTS station', visitorCount: 2, assignedTo: agentId,
  });
  check('Site visit created', v1.status === 201 && v1.body.data?.visitStatus === 'scheduled', JSON.stringify(v1.body).slice(0, 200));
  const visitId = v1.body.data?._id;

  const leadAfterVisit = await api.get(`/api/leads/${leadId}`).set(auth(adminToken));
  check('Scheduling a visit moves the lead to site_visit',
    leadAfterVisit.body.data?.lead?.status === 'site_visit', leadAfterVisit.body.data?.lead?.status);

  const actsAfterVisit = await api.get(`/api/activities?lead=${leadId}`).set(auth(adminToken));
  check('Site visit is mirrored onto the lead timeline',
    actsAfterVisit.body.data?.some((a) => a.type === 'site_visit'),
    JSON.stringify(actsAfterVisit.body.data?.map((a) => a.type)));

  const vMissing = await api.post('/api/site-visits').set(auth(adminToken)).send({ lead: leadId });
  check('Site visit without a date is rejected', vMissing.status === 400);

  const vUpcoming = await api.get('/api/site-visits?view=upcoming').set(auth(adminToken));
  check('Upcoming view lists the scheduled visit', vUpcoming.body.total === 1, `total=${vUpcoming.body.total}`);

  const vDone = await api.put(`/api/site-visits/${visitId}`).set(auth(agentToken)).send({
    visitStatus: 'completed', timeIn: '10:30', timeOut: '11:50',
    interestLevel: 'very_interested', rating: 5, feedback: 'Ready to block the unit',
    objections: ['Maintenance charge'], nextAction: 'Collect token advance',
  });
  check('Agent can complete their own visit', vDone.status === 200 && vDone.body.data?.visitStatus === 'completed',
    JSON.stringify(vDone.body).slice(0, 200));
  check('Visit duration is computed from time in/out', vDone.body.data?.durationMinutes === 80,
    String(vDone.body.data?.durationMinutes));

  const actsAfterDone = await api.get(`/api/activities?lead=${leadId}`).set(auth(adminToken));
  const visitActs = actsAfterDone.body.data?.filter((a) => a.type === 'site_visit') || [];
  check('Completion logs a second timeline entry with a mapped outcome',
    visitActs.length === 2 && visitActs.some((a) => a.outcome === 'interested'),
    JSON.stringify(visitActs.map((a) => a.outcome)));

  const vSummary = await api.get('/api/site-visits/summary').set(auth(adminToken));
  check('Site visit summary counts completions', vSummary.body.data?.completed === 1, JSON.stringify(vSummary.body.data));

  const vAgentOther = await api.put(`/api/site-visits/${visitId}`).set(auth(
    (await api.post('/api/auth/login').send({ email: 'divya@test.com', password: 'agent123' })).body.token
  )).send({ remark: 'not mine' });
  check('An agent cannot edit someone else\'s visit', vAgentOther.status === 403);

  /* ────────────────── Mailbox and messages ─────────────────── */
  console.log('\n── Mailbox / Messages ─────────────────');
  const m1 = await api.post('/api/messages').set(auth(adminToken)).send({
    channel: 'email', direction: 'outbound', lead: leadId,
    subject: 'Shortlisted properties for you', body: 'Dear Sir, here are three options in Adyar.',
  });
  check('Email created and filed as sent', m1.status === 201 && m1.body.data?.folder === 'sent',
    JSON.stringify(m1.body).slice(0, 200));
  const messageId = m1.body.data?._id;

  check('Recipient resolved from the linked lead',
    m1.body.data?.to?.[0]?.phone === '9000000001', JSON.stringify(m1.body.data?.to));
  check('Outbound mail is marked logged, not sent for real',
    m1.body.data?.deliveryStatus === 'logged' && /provider/i.test(m1.body.data?.deliveryNote || ''));

  const actsAfterMail = await api.get(`/api/activities?lead=${leadId}`).set(auth(adminToken));
  check('Sent email lands on the lead timeline',
    actsAfterMail.body.data?.some((a) => a.type === 'email'),
    JSON.stringify(actsAfterMail.body.data?.map((a) => a.type)));

  const draft = await api.post('/api/messages').set(auth(adminToken)).send({
    channel: 'email', subject: 'Site visit this Saturday?', body: 'Would Saturday 11 AM work?',
    to: [{ name: 'Meera', email: 'meera@test.com' }], send: false,
  });
  check('send:false files the mail as a draft', draft.body.data?.folder === 'draft');

  const inbound = await api.post('/api/messages').set(auth(adminToken)).send({
    channel: 'email', direction: 'inbound', folder: 'inbox',
    subject: 'Enquiry about the 3 BHK', body: 'Is it still available?',
    from: { name: 'Preethi', email: 'preethi@test.com' }, lead: leadId,
  });
  const inboundId = inbound.body.data?._id;
  check('Inbound mail starts unread', inbound.body.data?.isRead === false);

  const mSummary = await api.get('/api/messages/summary').set(auth(adminToken));
  check('Mailbox summary counts each folder',
    mSummary.body.data?.inbox === 1 && mSummary.body.data?.sent === 1
      && mSummary.body.data?.draft === 1 && mSummary.body.data?.unread === 1,
    JSON.stringify(mSummary.body.data));

  const mOpen = await api.get(`/api/messages/${inboundId}`).set(auth(adminToken));
  check('Opening an inbox mail marks it read', mOpen.body.data?.isRead === true);
  const mSummary2 = await api.get('/api/messages/summary').set(auth(adminToken));
  check('Unread count drops after reading', mSummary2.body.data?.unread === 0);

  const reply = await api.post(`/api/messages/${inboundId}/reply`).set(auth(adminToken))
    .send({ body: 'Yes, still available. Saturday 11 AM?' });
  check('Reply prefixes the subject with Re:', reply.body.data?.subject === 'Re: Enquiry about the 3 BHK',
    reply.body.data?.subject);
  check('Reply joins the original thread',
    String(reply.body.data?.thread) === String(inbound.body.data?.thread));
  check('Reply addresses the original sender',
    reply.body.data?.to?.[0]?.email === 'preethi@test.com', JSON.stringify(reply.body.data?.to));

  const mThread = await api.get(`/api/messages/${inboundId}`).set(auth(adminToken));
  check('Thread view returns the reply', mThread.body.thread?.length === 1);

  const internal = await api.post('/api/messages').set(auth(adminToken)).send({
    channel: 'internal', body: 'Team, clear all pending daily updates before 7 PM.',
    to: [{ user: agentId, name: 'Karthik' }], participants: [agentId],
  });
  check('Internal team message created', internal.status === 201 && internal.body.data?.channel === 'internal');

  const mEmailOnly = await api.get('/api/messages?channel=email').set(auth(adminToken));
  check('Mailbox view excludes internal messages',
    mEmailOnly.body.data.every((m) => m.channel === 'email') && mEmailOnly.body.total === 4,
    `total=${mEmailOnly.body.total}`);

  const mInternalOnly = await api.get('/api/messages?channel=internal').set(auth(agentToken));
  check('Agent sees an internal message addressed to them', mInternalOnly.body.total === 1,
    `total=${mInternalOnly.body.total}`);

  const mSearch = await api.get('/api/messages?channel=all&search=Saturday').set(auth(adminToken));
  check('Message search spans subject and body', mSearch.body.total === 2, `total=${mSearch.body.total}`);

  const mStar = await api.put(`/api/messages/${messageId}`).set(auth(adminToken)).send({ isStarred: true });
  check('Starring a message saves', mStar.body.data?.isStarred === true);

  const mTrash = await api.delete(`/api/messages/${draft.body.data?._id}`).set(auth(adminToken));
  check('Delete moves a message to trash first', mTrash.body.data?.folder === 'trash');
  const mPurge = await api.delete(`/api/messages/${draft.body.data?._id}?permanent=true`).set(auth(adminToken));
  check('A second delete removes it for good', mPurge.body.message === 'Message deleted');

  const mNoBody = await api.post('/api/messages').set(auth(adminToken)).send({ channel: 'email', subject: 'Empty' });
  check('A message without a body is rejected', mNoBody.status === 400);

  /* ─────────────────────── Templates ────────────────────────── */
  console.log('\n── Message templates ──────────────────');
  const t1 = await api.post('/api/messages/templates').set(auth(adminToken)).send({
    name: 'Site visit confirmation', channel: 'whatsapp', category: 'site_visit',
    body: 'Hi {{leadName}}, your visit is confirmed for {{visitDate}} at {{visitTime}}. — {{agentName}}',
  });
  check('Template created', t1.status === 201, JSON.stringify(t1.body).slice(0, 160));
  check('Placeholders extracted from the body',
    ['leadName', 'visitDate', 'visitTime', 'agentName'].every((k) => t1.body.data?.placeholders?.includes(k)),
    JSON.stringify(t1.body.data?.placeholders));

  const tAgent = await api.post('/api/messages/templates').set(auth(agentToken)).send({ name: 'X', body: 'Y' });
  check('Agent cannot create a template', tAgent.status === 403);

  const tList = await api.get('/api/messages/templates?channel=whatsapp').set(auth(agentToken));
  check('Agents can read templates', tList.status === 200 && tList.body.count === 1);

  const mWithTemplate = await api.post('/api/messages').set(auth(adminToken)).send({
    channel: 'whatsapp', lead: leadId, body: 'Hi Test Buyer, your visit is confirmed.',
    templateId: t1.body.data?._id,
  });
  check('Sending from a template bumps its usage count', mWithTemplate.status === 201);
  const tAfter = await api.get('/api/messages/templates').set(auth(adminToken));
  check('Usage count incremented',
    tAfter.body.data?.find((t) => t.name === 'Site visit confirmation')?.usageCount === 1);

  const tUpd = await api.put(`/api/messages/templates/${t1.body.data?._id}`).set(auth(adminToken))
    .send({ body: 'Hi {{leadName}}, confirmed for {{visitDate}}.' });
  check('Template edit re-extracts placeholders',
    tUpd.body.data?.placeholders?.length === 2, JSON.stringify(tUpd.body.data?.placeholders));

  /* ──────────────── Opportunities (existing deals API) ─────────────── */
  console.log('\n── Opportunities ──────────────────────');
  const d1 = await api.post('/api/deals').set(auth(adminToken)).send({
    title: 'Adyar 3 BHK — Test Buyer', lead: leadId, property: propertyId,
    dealValue: 19000000, commissionPercent: 2, stage: 'proposal',
    expectedCloseDate: new Date(Date.now() + 30 * 86400000), assignedTo: agentId,
  });
  check('Opportunity created with commission computed',
    d1.status === 201 && d1.body.data?.commissionAmount === 380000,
    String(d1.body.data?.commissionAmount));

  const dList = await api.get('/api/deals').set(auth(adminToken));
  check('Opportunity list returns it', dList.body.count >= 1);

  /* ─────────────── 404s on the new resources ───────────────── */
  console.log('\n── Error handling ─────────────────────');
  const fakeId = new mongoose.Types.ObjectId().toString();
  for (const [label, path] of [
    ['contact', `/api/contacts/${fakeId}`],
    ['prospect', `/api/prospects/${fakeId}`],
    ['project', `/api/projects/${fakeId}`],
    ['site visit', `/api/site-visits/${fakeId}`],
    ['message', `/api/messages/${fakeId}`],
  ]) {
    const r = await api.get(path).set(auth(adminToken));
    check(`Unknown ${label} returns 404`, r.status === 404, `got ${r.status}`);
  }

  console.log(`\n${'─'.repeat(42)}`);
  console.log(`  PASSED: ${pass}   FAILED: ${fail}`);
  console.log('─'.repeat(42));

  await mongoose.connection.close();
  await mongo.stop();
  process.exit(fail ? 1 : 0);
};

run().catch((e) => { console.error('\n💥 Test run crashed:', e); process.exit(1); });
