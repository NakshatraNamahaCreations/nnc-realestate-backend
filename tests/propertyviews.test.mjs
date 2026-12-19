/**
 * The saved Properties views — mine / available / today / followups / backlog —
 * and the summary counts the menu badges read.
 * Run: node tests/propertyviews.test.mjs
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test_secret_for_propertyviews_run';
process.env.NODE_ENV = 'test';

let pass = 0, fail = 0;
const check = (label, condition, detail = '') => {
  if (condition) { pass++; console.log(`  ✅ ${label}`); }
  else { fail++; console.log(`  ❌ ${label}${detail ? ' → ' + detail : ''}`); }
};

const at = (days, hour = 12) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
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

  const agent = await api.post('/api/users').set(auth(T))
    .send({ name: 'Divya', email: 'divya@test.com', password: 'agent123', role: 'agent' });
  const agentId = agent.body.data._id;
  const agentLogin = await api.post('/api/auth/login').send({ email: 'divya@test.com', password: 'agent123' });
  const AT = agentLogin.body.token;

  const base = { propertyType: 'apartment', listingType: 'sale', price: 5000000, area: 1000 };
  const make = (title, extra) => api.post('/api/properties').set(auth(T)).send({ ...base, title, ...extra });

  /* ─────────────── fixtures ─────────────── */
  console.log('\n── Listings ───────────────────────────');
  const dueToday    = await make('Due today',     { nextFollowUp: at(0, 10), assignedTo: agentId });
  const dueTodayLate= await make('Due today late',{ nextFollowUp: at(0, 23), assignedTo: adminId });
  const ahead       = await make('Booked ahead',  { nextFollowUp: at(4), assignedTo: agentId, status: 'under_offer' });
  const overdue1    = await make('Overdue one',   { nextFollowUp: at(-2), assignedTo: agentId });
  const overdue2    = await make('Overdue two',   { nextFollowUp: at(-9), assignedTo: adminId });
  const noDate      = await make('No follow-up',  { assignedTo: adminId, status: 'sold' });

  check('All six listings were created',
    [dueToday, dueTodayLate, ahead, overdue1, overdue2, noDate].every((r) => r.status === 201),
    [dueToday, dueTodayLate, ahead, overdue1, overdue2, noDate].map((r) => r.status).join(','));
  check('nextFollowUp is stored on the model', !!dueToday.body.data?.nextFollowUp);
  check('followUpNote and lastFollowUpAt exist on the schema',
    'followUpNote' in mongoose.model('Property').schema.paths
    && 'lastFollowUpAt' in mongoose.model('Property').schema.paths);

  const list = (q, token = T) => api.get(`/api/properties${q}`).set(auth(token));
  const titles = (r) => (r.body.data || []).map((p) => p.title).sort();

  /* ─────────────── each view ─────────────── */
  console.log('\n── Views ──────────────────────────────');

  const all = await list('');
  check('No view returns every listing', all.body.total === 6, String(all.body.total));

  const allView = await list('?view=all');
  check('view=all returns every listing', allView.body.total === 6, String(allView.body.total));

  const today = await list('?view=today');
  check('view=today returns only today, whatever the hour',
    JSON.stringify(titles(today)) === JSON.stringify(['Due today', 'Due today late']),
    JSON.stringify(titles(today)));

  const backlog = await list('?view=backlog');
  check('view=backlog returns only past dates',
    JSON.stringify(titles(backlog)) === JSON.stringify(['Overdue one', 'Overdue two']),
    JSON.stringify(titles(backlog)));
  check('Backlog leaves out listings with no date at all',
    !titles(backlog).includes('No follow-up'));

  const upcoming = await list('?view=followups');
  check('view=followups covers today and later',
    JSON.stringify(titles(upcoming)) === JSON.stringify(['Booked ahead', 'Due today', 'Due today late']),
    JSON.stringify(titles(upcoming)));
  check('Upcoming excludes the backlog', !titles(upcoming).some((t) => t.startsWith('Overdue')));

  const available = await list('?view=available');
  check('view=available returns only status available',
    (available.body.data || []).every((p) => p.status === 'available'));
  check('view=available leaves out sold and under offer', available.body.total === 4,
    String(available.body.total));

  const mineAdmin = await list('?view=mine');
  check('view=mine is per user — admin sees their own three', mineAdmin.body.total === 3,
    String(mineAdmin.body.total));
  const mineAgent = await list('?view=mine', AT);
  check('view=mine for the agent returns the other three', mineAgent.body.total === 3,
    String(mineAgent.body.total));
  check('The two "mine" sets do not overlap',
    !titles(mineAdmin).some((t) => titles(mineAgent).includes(t)));

  const bad = await list('?view=not_a_view');
  check('An unknown view falls back to everything rather than erroring',
    bad.status === 200 && bad.body.total === 6, `${bad.status} ${bad.body.total}`);

  /* ─────────── views compose with filters ─────────── */
  console.log('\n── Views + filters ────────────────────');
  const backlogMine = await list('?view=backlog&assignedTo=' + agentId);
  check('A view narrows further with an ordinary filter',
    JSON.stringify(titles(backlogMine)) === JSON.stringify(['Overdue one']),
    JSON.stringify(titles(backlogMine)));

  const availableSold = await list('?view=available&status=sold');
  check('An explicit status wins over the one the view implies',
    availableSold.body.total === 1 && titles(availableSold)[0] === 'No follow-up',
    JSON.stringify(titles(availableSold)));

  const searchInView = await list('?view=backlog&search=Overdue two');
  check('Search still applies inside a view', searchInView.body.total === 1,
    String(searchInView.body.total));

  const sorted = await list('?view=backlog&sort=nextFollowUp');
  check('Backlog sorts oldest first when asked',
    sorted.body.data?.[0]?.title === 'Overdue two', sorted.body.data?.[0]?.title);

  /* ─────────────── summary ─────────────── */
  console.log('\n── Summary counts ─────────────────────');
  const sum = await api.get('/api/properties/summary').set(auth(T));
  check('GET /api/properties/summary answers', sum.status === 200, String(sum.status));
  const d = sum.body.data || {};
  check('summary.all = 6', d.all === 6, String(d.all));
  check('summary.today = 2', d.today === 2, String(d.today));
  check('summary.backlog = 2', d.backlog === 2, String(d.backlog));
  check('summary.followups = 3', d.followups === 3, String(d.followups));
  check('summary.available = 4', d.available === 4, String(d.available));
  check('summary.mine is the caller\'s own', d.mine === 3, String(d.mine));

  const agentSum = await api.get('/api/properties/summary').set(auth(AT));
  check('summary.mine differs per user', agentSum.body.data?.mine === 3
    && agentSum.body.data?.all === 6, JSON.stringify(agentSum.body.data));

  check('/summary is not read as an id', sum.body.data?.all !== undefined && !sum.body.data?._id);

  /* ─────────── setting and clearing a date ─────────── */
  console.log('\n── Setting the date ───────────────────');
  const set = await api.put(`/api/properties/${noDate.body.data._id}`).set(auth(T))
    .send({ nextFollowUp: at(0, 9) });
  check('A follow-up date can be set on a listing', !!set.body.data?.nextFollowUp);
  const todayAfter = await list('?view=today');
  check('It shows up in Today straight away', todayAfter.body.total === 3,
    String(todayAfter.body.total));

  const cleared = await api.put(`/api/properties/${noDate.body.data._id}`).set(auth(T))
    .send({ nextFollowUp: null });
  check('Sending null clears the date', !cleared.body.data?.nextFollowUp);
  const todayCleared = await list('?view=today');
  check('And it leaves Today again', todayCleared.body.total === 2,
    String(todayCleared.body.total));

  const sumAfter = await api.get('/api/properties/summary').set(auth(T));
  check('The summary follows the change', sumAfter.body.data?.today === 2,
    String(sumAfter.body.data?.today));

  /* ─────────────── auth ─────────────── */
  console.log('\n── Access ─────────────────────────────');
  const anon = await api.get('/api/properties/summary');
  check('The summary needs a token', anon.status === 401, String(anon.status));

  console.log('\n──────────────────────────────────────────');
  console.log(`  PASSED: ${pass}   FAILED: ${fail}`);
  console.log('──────────────────────────────────────────');

  await mongoose.disconnect();
  await mongo.stop();
  process.exit(fail ? 1 : 0);
};

run().catch((err) => { console.error(err); process.exit(1); });
