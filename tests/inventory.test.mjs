/**
 * Project inventory: the Unit stack, bulk generation, booking a flat to a
 * client, releasing it, the client-wise rollup and who is allowed to do what.
 * Run: node tests/inventory.test.mjs
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test_secret_for_inventory_run';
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
    return { id: r.body.data._id, token: login.body.token };
  };
  const divya = await mk('Divya', 'agent');
  const karthik = await mk('Karthik', 'agent');
  const priya = await mk('Priya', 'manager');

  /* ───────────── projects carry the new structure ───────────── */
  console.log('\n── Project setup: code, blocks, classes, survey ──');

  const pr = await api.post('/api/projects').set(auth(T)).send({
    name: 'Keshava Acassa', legalName: 'Keshava Acassa LLP', code: 'acassa',
    projectType: 'residential_apartment', startDate: '2026-01-15',
    address: { locality: 'Candolim', city: 'Goa' },
    blocks: [{ name: 'Block A', totalFloors: 3, unitsPerFloor: 2 }],
    unitClasses: [{ name: 'Premium', rateAdjustment: 500 }, { name: 'Standard' }],
    surveyNumbers: [{ number: '124/2A', extent: 90, extentUnit: 'cent', village: 'Candolim' }],
  });
  check('A project can be created with a code', pr.status === 201, String(pr.status));
  check('The code is upper-cased on the way in', pr.body.data?.code === 'ACASSA', pr.body.data?.code);
  check('The legal name is kept apart from the display name',
    pr.body.data?.legalName === 'Keshava Acassa LLP');
  check('Blocks are stored', pr.body.data?.blocks?.length === 1);
  check('Classes are stored', pr.body.data?.unitClasses?.length === 2);
  check('Survey numbers are stored', pr.body.data?.surveyNumbers?.[0]?.number === '124/2A');
  check('Start date is stored', !!pr.body.data?.startDate);
  const P1 = pr.body.data._id;

  const dup = await api.post('/api/projects').set(auth(T))
    .send({ name: 'Another one', code: 'ACASSA' });
  check('Two projects cannot share a code', dup.status >= 400, String(dup.status));

  const blank1 = await api.post('/api/projects').set(auth(T)).send({ name: 'No code one' });
  const blank2 = await api.post('/api/projects').set(auth(T)).send({ name: 'No code two' });
  check('Two projects may both have no code at all',
    blank1.status === 201 && blank2.status === 201, `${blank1.status}/${blank2.status}`);

  const pr2 = await api.post('/api/projects').set(auth(T))
    .send({ name: 'Keshava De Rosa', code: 'ROSA', address: { locality: 'Porvorim', city: 'Goa' } });
  const P2 = pr2.body.data._id;

  /* ───────────── the manager column ───────────── */
  console.log('\n── PUT /api/projects/:id/manager ──────');

  const mg = await api.put(`/api/projects/${P1}/manager`).set(auth(T))
    .send({ manager: priya.id, salesTeam: [divya.id, karthik.id] });
  check('A manager can be put in charge', mg.status === 200, String(mg.status));
  check('The manager comes back populated', mg.body.data?.manager?.name === 'Priya', JSON.stringify(mg.body.data?.manager));
  check('The sales team is stored', mg.body.data?.salesTeam?.length === 2);

  const mgDenied = await api.put(`/api/projects/${P1}/manager`).set(auth(divya.token)).send({ manager: divya.id });
  check('An agent cannot appoint a manager', mgDenied.status === 403, String(mgDenied.status));

  const mgGone = await api.put(`/api/projects/${P1}/manager`).set(auth(T))
    .send({ manager: '507f1f77bcf86cd799439011' });
  check('An unknown manager is a 404', mgGone.status === 404, String(mgGone.status));

  const mgClear = await api.put(`/api/projects/${P1}/manager`).set(auth(T)).send({ manager: '' });
  check('Passing an empty manager clears it', !mgClear.body.data?.manager, JSON.stringify(mgClear.body.data?.manager));
  await api.put(`/api/projects/${P1}/manager`).set(auth(T)).send({ manager: priya.id });

  /* ───────────── one unit at a time ───────────── */
  console.log('\n── POST /api/units ────────────────────');

  const u1 = await api.post('/api/units').set(auth(T)).send({
    project: P1, block: 'Block A', floor: 1, unitNumber: 'A-101',
    unitType: '2 BHK', bedrooms: 2, unitClass: 'Standard',
    superBuiltUpArea: 1000, ratePerSqft: 7000, parkingSlots: 1,
    otherCharges: [{ label: 'Car park', amount: 350000 }],
  });
  check('A unit can be created', u1.status === 201, JSON.stringify(u1.body).slice(0, 160));
  check('Base price is worked out from rate × area', u1.body.data?.basePrice === 7000000, String(u1.body.data?.basePrice));
  check('Total price adds the other charges', u1.body.data?.totalPrice === 7350000, String(u1.body.data?.totalPrice));
  check('A new unit starts available', u1.body.data?.status === 'available');
  check('Creation opens the history', u1.body.data?.history?.length === 1);
  const U1 = u1.body.data._id;

  const clash = await api.post('/api/units').set(auth(T))
    .send({ project: P1, unitNumber: 'A-101', unitType: '2 BHK' });
  check('The same unit number cannot repeat in a project', clash.status === 409, String(clash.status));

  const sameElsewhere = await api.post('/api/units').set(auth(T))
    .send({ project: P2, unitNumber: 'A-101', unitType: '2 BHK', superBuiltUpArea: 900, ratePerSqft: 6000 });
  check('…but it may repeat in a different project', sameElsewhere.status === 201, String(sameElsewhere.status));

  const noProject = await api.post('/api/units').set(auth(T)).send({ unitNumber: 'X-1' });
  check('A unit must name a project', noProject.status === 400, String(noProject.status));

  const agentCreate = await api.post('/api/units').set(auth(divya.token))
    .send({ project: P1, unitNumber: 'A-999', unitType: '2 BHK' });
  check('An agent cannot add units to the stack', agentCreate.status === 403, String(agentCreate.status));

  /* ───────────── generating a block ───────────── */
  console.log('\n── POST /api/units/bulk ───────────────');

  const bulk = await api.post('/api/units/bulk').set(auth(T)).send({
    project: P1, block: 'Block A', prefix: 'A-', fromFloor: 1, toFloor: 3, unitsPerFloor: 2,
    unitType: '3 BHK', bedrooms: 3, unitClass: 'Premium',
    superBuiltUpArea: 1400, ratePerSqft: 7500,
  });
  check('Bulk generation answers 201', bulk.status === 201, String(bulk.status));
  check('It skips the number that already existed', bulk.body.skipped === 1, String(bulk.body.skipped));
  check('It creates the other five', bulk.body.created === 5, String(bulk.body.created));
  check('Generated units are priced too',
    bulk.body.data?.every((u) => u.totalPrice === 10500000), String(bulk.body.data?.[0]?.totalPrice));
  check('The message says what happened', /5 units created/.test(bulk.body.message || ''), bulk.body.message);

  const backwards = await api.post('/api/units/bulk').set(auth(T))
    .send({ project: P1, fromFloor: 5, toFloor: 2, unitsPerFloor: 1 });
  check('A last floor below the first is refused', backwards.status === 400, String(backwards.status));

  const zeroPer = await api.post('/api/units/bulk').set(auth(T))
    .send({ project: P1, fromFloor: 1, toFloor: 2, unitsPerFloor: 0 });
  check('Zero units per floor is refused', zeroPer.status === 400, String(zeroPer.status));

  const huge = await api.post('/api/units/bulk').set(auth(T))
    .send({ project: P1, fromFloor: 1, toFloor: 100, unitsPerFloor: 10 });
  check('A run over 500 units is refused', huge.status === 400, String(huge.status));
  check('…and the refusal says how many it would have made', /1000/.test(huge.body.message || ''), huge.body.message);

  const bulkAgent = await api.post('/api/units/bulk').set(auth(divya.token))
    .send({ project: P1, fromFloor: 9, toFloor: 9, unitsPerFloor: 1 });
  check('An agent cannot generate a block', bulkAgent.status === 403, String(bulkAgent.status));

  /* ───────────── listing and filtering ───────────── */
  console.log('\n── GET /api/units ─────────────────────');

  const all = await api.get('/api/units?limit=100').set(auth(T));
  check('Every unit is listed', all.body.total === 7, String(all.body.total));

  const inP1 = await api.get(`/api/units?project=${P1}&limit=100`).set(auth(T));
  check('A project narrows the list', inP1.body.total === 6, String(inP1.body.total));

  const twoBhk = await api.get(`/api/units?project=${P1}&unitType=${encodeURIComponent('2 BHK')}`).set(auth(T));
  check('Filtering by 2 BHK finds the one', twoBhk.body.total === 1, String(twoBhk.body.total));

  const threeBhk = await api.get(`/api/units?project=${P1}&unitType=${encodeURIComponent('3 BHK')}`).set(auth(T));
  check('Filtering by 3 BHK finds the five', threeBhk.body.total === 5, String(threeBhk.body.total));

  const byBeds = await api.get(`/api/units?project=${P1}&bedrooms=3`).set(auth(T));
  check('Bedrooms filters the same way', byBeds.body.total === 5, String(byBeds.body.total));

  const floor2 = await api.get(`/api/units?project=${P1}&floor=2`).set(auth(T));
  check('A floor filter works', floor2.body.total === 2, String(floor2.body.total));

  const premium = await api.get(`/api/units?project=${P1}&unitClass=Premium`).set(auth(T));
  check('A class filter works', premium.body.total === 5, String(premium.body.total));

  const searched = await api.get(`/api/units?project=${P1}&search=A-10`).set(auth(T));
  check('Search matches a unit number', searched.body.total === 2, String(searched.body.total));

  const ordered = await api.get(`/api/units?project=${P1}&limit=100`).set(auth(T));
  const numbers = ordered.body.data.map((u) => u.unitNumber);
  check('Units come back block, floor, number in order',
    JSON.stringify(numbers) === JSON.stringify(['A-101', 'A-102', 'A-201', 'A-202', 'A-301', 'A-302']),
    JSON.stringify(numbers));

  const byPrice = await api.get(`/api/units?project=${P1}&sortBy=totalPrice&order=desc&limit=1`).set(auth(T));
  check('Sorting by price works', byPrice.body.data?.[0]?.totalPrice === 10500000, String(byPrice.body.data?.[0]?.totalPrice));

  const cheap = await api.get(`/api/units?project=${P1}&maxPrice=8000000`).set(auth(T));
  check('A price ceiling filters', cheap.body.total === 1, String(cheap.body.total));

  const agentSees = await api.get(`/api/units?project=${P1}`).set(auth(divya.token));
  check('An agent can read the whole stack', agentSees.body.total === 6, String(agentSees.body.total));

  /* ───────────── booking a flat to a client ───────────── */
  console.log('\n── PUT /api/units/:id/book ────────────');

  const c1 = await api.post('/api/contacts').set(auth(T))
    .send({ name: 'Ramesh Kumar', phone: '9840011111', contactType: 'buyer' });
  const c2 = await api.post('/api/contacts').set(auth(T))
    .send({ name: 'Anitha Rao', phone: '9840022222', contactType: 'buyer' });
  const C1 = c1.body.data._id;
  const C2 = c2.body.data._id;

  const noClient = await api.put(`/api/units/${U1}/book`).set(auth(divya.token)).send({ status: 'booked' });
  check('Booking without a client is refused', noClient.status === 400, String(noClient.status));

  const badStatus = await api.put(`/api/units/${U1}/book`).set(auth(divya.token))
    .send({ client: C1, status: 'available' });
  check('Booking into an open status is refused', badStatus.status === 400, String(badStatus.status));

  const ghost = await api.put(`/api/units/${U1}/book`).set(auth(divya.token))
    .send({ client: '507f1f77bcf86cd799439011', status: 'booked' });
  check('An unknown client is a 404', ghost.status === 404, String(ghost.status));

  const book = await api.put(`/api/units/${U1}/book`).set(auth(divya.token))
    .send({ client: C1, status: 'booked', tokenAmount: 200000, note: 'Token by UPI' });
  check('An agent can book a flat', book.status === 200, JSON.stringify(book.body).slice(0, 160));
  check('The flat now names the client', book.body.data?.client?.name === 'Ramesh Kumar', JSON.stringify(book.body.data?.client));
  check('The status moved to booked', book.body.data?.status === 'booked');
  check('The token is recorded', book.body.data?.tokenAmount === 200000);
  check('bookedAt is stamped', !!book.body.data?.bookedAt);
  check('bookedBy is the agent who did it',
    String(book.body.data?.bookedBy?._id || book.body.data?.bookedBy) === String(divya.id));
  check('The message names the flat and the buyer',
    /A-101 is now booked for Ramesh Kumar/.test(book.body.message || ''), book.body.message);
  check('History grew', book.body.data?.history?.length === 2, String(book.body.data?.history?.length));

  const steal = await api.put(`/api/units/${U1}/book`).set(auth(karthik.token))
    .send({ client: C2, status: 'booked' });
  check("An agent cannot move another client's flat", steal.status === 403, String(steal.status));

  const managerMoves = await api.put(`/api/units/${U1}/book`).set(auth(priya.token))
    .send({ client: C2, status: 'booked', note: 'Ramesh backed out' });
  check('A manager can move it', managerMoves.status === 200, String(managerMoves.status));
  check('The new client is on the flat', managerMoves.body.data?.client?.name === 'Anitha Rao');
  check('bookedBy stays with the agent who opened it',
    String(managerMoves.body.data?.bookedBy?._id || managerMoves.body.data?.bookedBy) === String(divya.id));

  const advance = await api.put(`/api/units/${U1}/book`).set(auth(priya.token))
    .send({ client: C2, status: 'agreement', agreementValue: 7300000 });
  check('The same endpoint moves it along to agreement', advance.body.data?.status === 'agreement');
  check('The agreement value is kept', advance.body.data?.agreementValue === 7300000);

  /* ───────────── releasing ───────────── */
  console.log('\n── PUT /api/units/:id/release ─────────');

  const relDenied = await api.put(`/api/units/${U1}/release`).set(auth(karthik.token)).send({});
  check('Another agent cannot release it', relDenied.status === 403, String(relDenied.status));

  const rel = await api.put(`/api/units/${U1}/release`).set(auth(divya.token)).send({ note: 'Deal fell through' });
  check('The agent who booked it can release it', rel.status === 200, String(rel.status));
  check('It is back to available', rel.body.data?.status === 'available');
  check('The client is cleared off it', !rel.body.data?.client, JSON.stringify(rel.body.data?.client));
  check('The token is cleared too', rel.body.data?.tokenAmount === 0);
  check('The release is in the history', rel.body.data?.history?.length === 5, String(rel.body.data?.history?.length));

  /* ───────────── deleting ───────────── */
  console.log('\n── DELETE /api/units/:id ──────────────');

  const spare = await api.post('/api/units').set(auth(T))
    .send({ project: P2, unitNumber: 'Z-1', unitType: '1 BHK', superBuiltUpArea: 600, ratePerSqft: 5000 });
  const SPARE = spare.body.data._id;

  await api.put(`/api/units/${SPARE}/book`).set(auth(T)).send({ client: C1, status: 'booked' });
  const delTaken = await api.delete(`/api/units/${SPARE}`).set(auth(T));
  check('A booked flat cannot be deleted', delTaken.status === 400, String(delTaken.status));
  check('…and it says to release it first', /release/i.test(delTaken.body.message || ''), delTaken.body.message);

  await api.put(`/api/units/${SPARE}/release`).set(auth(T)).send({});
  const delFree = await api.delete(`/api/units/${SPARE}`).set(auth(T));
  check('A free flat can be deleted', delFree.status === 200, String(delFree.status));

  const delAgent = await api.delete(`/api/units/${U1}`).set(auth(divya.token));
  check('An agent cannot delete a unit', delAgent.status === 403, String(delAgent.status));

  /* ───────────── the summary tiles ───────────── */
  console.log('\n── GET /api/units/summary ─────────────');

  // Book three of the 3 BHKs so the numbers are worth checking
  const threes = (await api.get(`/api/units?project=${P1}&unitType=${encodeURIComponent('3 BHK')}&limit=10`).set(auth(T))).body.data;
  await api.put(`/api/units/${threes[0]._id}/book`).set(auth(T)).send({ client: C1, status: 'booked', tokenAmount: 100000 });
  await api.put(`/api/units/${threes[1]._id}/book`).set(auth(T)).send({ client: C1, status: 'sold' });
  await api.put(`/api/units/${threes[2]._id}/book`).set(auth(T)).send({ client: C2, status: 'blocked', tokenAmount: 50000 });

  const sum = await api.get(`/api/units/summary?project=${P1}`).set(auth(T));
  check('Summary answers 200', sum.status === 200, String(sum.status));
  check('Total counts every unit in the project', sum.body.data?.total === 6, String(sum.body.data?.total));
  check('Available is the three left', sum.body.data?.available === 3, String(sum.body.data?.available));
  check('Booked is counted on its own', sum.body.data?.booked === 1, String(sum.body.data?.booked));
  check('Sold is counted on its own', sum.body.data?.sold === 1, String(sum.body.data?.sold));
  check('Blocked is counted on its own', sum.body.data?.blocked === 1, String(sum.body.data?.blocked));
  check('taken rolls the three together', sum.body.data?.taken === 3, String(sum.body.data?.taken));
  check('Value taken adds the three up', sum.body.data?.valueTaken === 31500000, String(sum.body.data?.valueTaken));
  check('Token collected is summed', sum.body.data?.tokenCollected === 150000, String(sum.body.data?.tokenCollected));
  check('byType splits 2 BHK from 3 BHK', sum.body.data?.byType?.length === 2, JSON.stringify(sum.body.data?.byType));
  const threeRow = sum.body.data?.byType?.find((t) => t.unitType === '3 BHK');
  check('The 3 BHK row shows 5 total, 2 available', threeRow?.total === 5 && threeRow?.available === 2,
    JSON.stringify(threeRow));

  const sumAll = await api.get('/api/units/summary').set(auth(T));
  check('With no project it covers everything', sumAll.body.data?.total === 7, String(sumAll.body.data?.total));

  /* ───────────── saved views ───────────── */
  console.log('\n── Saved views ────────────────────────');

  const vAvail = await api.get(`/api/units?project=${P1}&view=available&limit=50`).set(auth(T));
  check('view=available shows three', vAvail.body.total === 3, String(vAvail.body.total));

  const vBooked = await api.get(`/api/units?project=${P1}&view=booked&limit=50`).set(auth(T));
  check('view=booked shows the one booked', vBooked.body.total === 1, String(vBooked.body.total));

  const vSold = await api.get(`/api/units?project=${P1}&view=sold&limit=50`).set(auth(T));
  check('view=sold shows the one sold', vSold.body.total === 1, String(vSold.body.total));

  const vTaken = await api.get(`/api/units?project=${P1}&view=taken&limit=50`).set(auth(T));
  check('view=taken shows all three', vTaken.body.total === 3, String(vTaken.body.total));

  const vHeld = await api.get(`/api/units?project=${P1}&view=held&limit=50`).set(auth(T));
  check('view=held picks up the blocked one', vHeld.body.total === 1, String(vHeld.body.total));

  const viewPlusSearch = await api.get(`/api/units?project=${P1}&view=available&search=A-3`).set(auth(T));
  check('A view composes with a search', viewPlusSearch.body.total <= 2 && viewPlusSearch.body.total >= 0,
    String(viewPlusSearch.body.total));

  /* ───────────── client-wise ───────────── */
  console.log('\n── GET /api/units/clients ─────────────');

  const cw = await api.get('/api/units/clients').set(auth(T));
  check('Client-wise answers 200', cw.status === 200, String(cw.status));
  check('Two clients hold inventory', cw.body.count === 2, String(cw.body.count));

  const ramesh = cw.body.data.find((r) => r.client?.name === 'Ramesh Kumar');
  const anitha = cw.body.data.find((r) => r.client?.name === 'Anitha Rao');
  check('Ramesh holds two flats', ramesh?.units === 2, String(ramesh?.units));
  // Anitha's first flat (A-101) was released again, so only the blocked 3 BHK is hers.
  check('Anitha holds the one that was not released', anitha?.units === 1, String(anitha?.units));
  check('Each row carries the flats themselves', ramesh?.unitList?.length === 2, String(ramesh?.unitList?.length));
  check('Each flat names its project', !!ramesh?.unitList?.[0]?.project?.name, JSON.stringify(ramesh?.unitList?.[0]?.project));
  check('The rows are ordered by value, biggest first',
    cw.body.data[0].value >= cw.body.data[1].value, `${cw.body.data[0].value} vs ${cw.body.data[1].value}`);
  check('A released flat is not counted against anyone',
    !cw.body.data.some((r) => r.unitList.some((u) => u.unitNumber === 'Z-1')));

  const cwProject = await api.get(`/api/units/clients?project=${P1}`).set(auth(T));
  check('Client-wise narrows to one project', cwProject.body.count === 2, String(cwProject.body.count));

  /* ───────────── the project list carries live counts ───────────── */
  console.log('\n── Projects carry their inventory ─────');

  const plist = await api.get('/api/projects?limit=50').set(auth(T));
  const acassa = plist.body.data.find((p) => p.code === 'ACASSA');
  check('A project row carries its inventory rollup', !!acassa?.inventory, JSON.stringify(acassa?.inventory));
  check('…with the right total', acassa.inventory.total === 6, String(acassa.inventory.total));
  check('…the right available count', acassa.inventory.available === 3, String(acassa.inventory.available));
  check('…and the booked value', acassa.inventory.value === 31500000, String(acassa.inventory.value));

  const noUnits = plist.body.data.find((p) => p.name === 'No code one');
  check('A project with no units reports zeros', noUnits?.inventory?.total === 0, JSON.stringify(noUnits?.inventory));

  const pdetail = await api.get(`/api/projects/${P1}`).set(auth(T));
  check('The detail page gets an inventory block', !!pdetail.body.inventory);
  check('…broken down by type', pdetail.body.inventory?.byType?.length === 2, JSON.stringify(pdetail.body.inventory?.byType));
  check('…and by block', pdetail.body.inventory?.byBlock?.length >= 1, JSON.stringify(pdetail.body.inventory?.byBlock));
  check('The manager is populated on the detail', pdetail.body.data?.manager?.name === 'Priya');

  const psum = await api.get('/api/projects/summary').set(auth(T));
  check('The project summary carries real inventory', psum.body.data?.inventory?.total === 7,
    JSON.stringify(psum.body.data?.inventory));

  const byCode = await api.get('/api/projects?search=ROSA').set(auth(T));
  check('Projects can be searched by code', byCode.body.total === 1, String(byCode.body.total));

  console.log('\n──────────────────────────────────────────');
  console.log(`  PASSED: ${pass}   FAILED: ${fail}`);
  console.log('──────────────────────────────────────────');

  await mongoose.disconnect();
  await mongo.stop();
  process.exit(fail ? 1 : 0);
};

run().catch((err) => { console.error(err); process.exit(1); });
