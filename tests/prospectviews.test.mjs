/**
 * Prospect saved views: the menu's Today / Backlog / Shortlisted, the counts
 * behind the badges and tiles, Sort By / Order By, and the advance-search
 * fields. Run: node tests/prospectviews.test.mjs
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test_secret_for_prospectviews_run';
process.env.NODE_ENV = 'test';

let pass = 0, fail = 0;
const check = (label, condition, detail = '') => {
  if (condition) { pass++; console.log(`  ✅ ${label}`); }
  else { fail++; console.log(`  ❌ ${label}${detail ? ' → ' + detail : ''}`); }
};

const at = (h) => { const d = new Date(); d.setHours(h, 0, 0, 0); return d; };
const daysAgo = (n) => new Date(Date.now() - n * 864e5);
const daysAhead = (n) => new Date(Date.now() + n * 864e5);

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
  const karthik = await mk('Karthik', 'agent');
  const divya = await mk('Divya', 'agent');

  const make = (body) => api.post('/api/prospects').set(auth(T)).send(body);

  /* ───────────── the data each view should pick up ───────────── */
  console.log('\n── Enquiries to sort into views ───────');
  const rows = [
    { name: 'Today One',   phone: '9000000001', status: 'attempted', nextFollowUp: at(10), source: 'website',      city: 'Chennai' },
    { name: 'Today Two',   phone: '9000000002', status: 'contacted', nextFollowUp: at(17), source: 'referral',     city: 'Chennai' },
    { name: 'Late One',    phone: '9000000003', status: 'attempted', nextFollowUp: daysAgo(2), source: 'website',  city: 'Coimbatore' },
    { name: 'Late Two',    phone: '9000000004', status: 'contacted', nextFollowUp: daysAgo(5), source: 'walk_in',  city: 'Chennai' },
    { name: 'Upcoming',    phone: '9000000005', status: 'qualified', nextFollowUp: daysAhead(4), source: 'website' },
    { name: 'Untouched',   phone: '9000000006', status: 'new',       source: 'social_media' },
    { name: 'Done Deal',   phone: '9000000007', status: 'converted', nextFollowUp: daysAgo(9), source: 'cold_call' },
    { name: 'Wrong Number', phone: '9000000008', status: 'junk',     nextFollowUp: daysAgo(9), source: 'cold_call' },
  ];
  const made = {};
  for (const r of rows) {
    const res = await make(r);
    made[r.name] = res.body.data?._id;
    if (res.status !== 201) check('created ' + r.name, false, JSON.stringify(res.body).slice(0, 160));
  }
  check('All eight enquiries were captured', Object.values(made).every(Boolean));

  const list = async (qs, token = T) => {
    const res = await api.get('/api/prospects' + qs).set(auth(token));
    return { status: res.status, names: (res.body.data || []).map((p) => p.name), total: res.body.total };
  };

  /* ───────────── each view ───────────── */
  console.log("\n── Today's follow-ups ─────────────────");
  let r = await list('?view=today');
  check('Picks up only today', r.names.sort().join(',') === 'Today One,Today Two', r.names.join(','));

  console.log('\n── Backlog (Pending) ──────────────────');
  r = await list('?view=backlog');
  check('Picks up the dates that went by', r.names.sort().join(',') === 'Late One,Late Two', r.names.join(','));
  check('A converted enquiry is not backlog', !r.names.includes('Done Deal'));
  check('Junk is not backlog', !r.names.includes('Wrong Number'));

  console.log('\n── Due (today and the backlog) ────────');
  r = await list('?view=due');
  check('Is the two together', r.names.length === 4, r.names.join(','));

  console.log('\n── The rest ───────────────────────────');
  r = await list('?view=new');
  check('New shows only untouched', r.names.join(',') === 'Untouched', r.names.join(','));
  r = await list('?view=converted');
  check('Converted shows the converted', r.names.join(',') === 'Done Deal', r.names.join(','));
  r = await list('?view=junk');
  check('Junk shows the dead ones', r.names.join(',') === 'Wrong Number', r.names.join(','));
  r = await list('?view=all');
  check('All shows everything', r.total === 8, String(r.total));
  r = await list('');
  check('No view is the same as all', r.total === 8, String(r.total));

  /* ───────────── shortlisting ───────────── */
  console.log('\n── Shortlisting ───────────────────────');
  r = await list('?view=shortlisted');
  check('Starts empty', r.names.length === 0, r.names.join(','));

  let put = await api.put(`/api/prospects/${made['Today One']}/shortlist`).set(auth(T)).send({});
  check('A bare call toggles the star on', put.body.data?.shortlisted === true, JSON.stringify(put.body).slice(0, 120));

  put = await api.put(`/api/prospects/${made['Untouched']}/shortlist`).set(auth(T)).send({ shortlisted: true });
  check('An explicit value sets it', put.body.data?.shortlisted === true);

  r = await list('?view=shortlisted');
  check('The view now has both', r.names.sort().join(',') === 'Today One,Untouched', r.names.join(','));

  put = await api.put(`/api/prospects/${made['Today One']}/shortlist`).set(auth(T)).send({});
  check('Toggling again takes it off', put.body.data?.shortlisted === false);
  r = await list('?view=shortlisted');
  check('And it leaves the view', r.names.join(',') === 'Untouched', r.names.join(','));

  const bad = await api.put(`/api/prospects/${made['Late One']}/shortlist`).set(auth(karthik.token)).send({});
  check('An agent cannot star someone else’s enquiry', bad.status === 403, String(bad.status));

  const missing = await api.put('/api/prospects/5f2a1e3b4c5d6e7f8a9b0c1d/shortlist').set(auth(T)).send({});
  check('An unknown enquiry is a 404', missing.status === 404, String(missing.status));

  /* ───────────── summary counts ───────────── */
  console.log('\n── Summary, one count per view ────────');
  const sum = (await api.get('/api/prospects/summary').set(auth(T))).body.data;
  check('today = 2', sum.today === 2, String(sum.today));
  check('backlog = 2', sum.backlog === 2, String(sum.backlog));
  check('due = 4', sum.due === 4, String(sum.due));
  check('new = 1', sum.new === 1, String(sum.new));
  check('converted = 1', sum.converted === 1, String(sum.converted));
  check('junk = 1', sum.junk === 1, String(sum.junk));
  check('shortlisted = 1', sum.shortlisted === 1, String(sum.shortlisted));
  check('total = 8', sum.total === 8, String(sum.total));
  check('all matches total', sum.all === sum.total);
  check('addedToday counts the ones entered today', sum.addedToday === 8, String(sum.addedToday));
  check('bySource is still reported', Array.isArray(sum.bySource) && sum.bySource.length > 0);

  /* ───────────── sort by / order by ───────────── */
  console.log('\n── Sort By and Order By ───────────────');
  r = await list('?view=all&sortBy=name&order=asc');
  check('Name ascending starts at Done Deal', r.names[0] === 'Done Deal', r.names.join(','));
  r = await list('?view=all&sortBy=name&order=desc');
  check('Name descending starts at Wrong Number', r.names[0] === 'Wrong Number', r.names.join(','));
  r = await list('?view=all&sortBy=nextFollowUp&order=asc');
  // Mongo puts the undated rows first on an ascending sort; the point of the
  // check is that the ones that do carry a date come through oldest first.
  const dated = r.names.filter((n) => n !== 'Untouched');
  check('Follow-up ascending runs oldest to newest',
    dated.join(',') === 'Done Deal,Wrong Number,Late Two,Late One,Today One,Today Two,Upcoming'
      || dated.join(',') === 'Wrong Number,Done Deal,Late Two,Late One,Today One,Today Two,Upcoming',
    dated.join(','));
  const unsorted = await list('?view=all&sortBy=; drop everything&order=sideways');
  check('A junk sort field is ignored rather than passed on', unsorted.status === 200 && unsorted.total === 8,
    unsorted.status + '/' + unsorted.total);

  /* ───────────── advance search ───────────── */
  console.log('\n── Advance search ─────────────────────');
  r = await list('?view=all&source=website');
  check('Filters by source', r.names.sort().join(',') === 'Late One,Today One,Upcoming', r.names.join(','));
  r = await list('?view=all&city=chennai');
  check('Filters by city, case ignored', r.names.sort().join(',') === 'Late Two,Today One,Today Two',
    r.names.join(','));
  r = await list('?view=backlog&source=website');
  check('A view and a filter compose', r.names.join(',') === 'Late One', r.names.join(','));
  r = await list('?view=all&search=Today');
  check('Search still works', r.names.length === 2, r.names.join(','));
  r = await list('?view=all&from=' + new Date().toISOString().slice(0, 10));
  check('A from-date keeps today’s entries', r.total === 8, String(r.total));
  r = await list('?view=all&to=' + daysAgo(1).toISOString().slice(0, 10));
  check('A to-date in the past excludes them', r.total === 0, String(r.total));

  /* ───────────── scope ───────────── */
  console.log('\n── Who sees what ──────────────────────');
  await api.put(`/api/prospects/${made['Today One']}`).set(auth(T)).send({ assignedTo: karthik.id });
  r = await list('?view=all', karthik.token);
  check('An agent sees only their own', r.names.join(',') === 'Today One', r.names.join(','));
  const kSum = (await api.get('/api/prospects/summary').set(auth(karthik.token))).body.data;
  check('And their summary is scoped too', kSum.total === 1, String(kSum.total));
  r = await list('?view=all', divya.token);
  check('Another agent sees none of them', r.names.length === 0, r.names.join(','));

  console.log('\n──────────────────────────────────────────');
  console.log(`  PASSED: ${pass}   FAILED: ${fail}`);
  console.log('──────────────────────────────────────────');

  await mongoose.disconnect();
  await mongo.stop();
  process.exit(fail ? 1 : 0);
};

run().catch((err) => { console.error(err); process.exit(1); });
